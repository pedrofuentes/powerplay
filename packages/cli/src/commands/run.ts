import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Command } from "commander";
import {
  loadEffectiveConfig,
  isDirectoryTrusted,
  trustDirectory,
  wouldTrustHomeDirectory,
  loadProjectConfig,
  saveProjectConfig,
  hasProjectConfig,
} from "../utils/config.js";
import { resolveActiveTeam, resolveProviderOrWarn } from "../utils/resolve.js";
import { header, success, error, info, warn, dim } from "../utils/output.js";
import { renderStream } from "../utils/stream-renderer.js";
import { delegateToWorker } from "../utils/jobs.js";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  createProvider,
  TokenTracker,
  type OrchestratorEvent,
  type ModelPricing,
  SecurityManager,
  getDefaultSecurityPolicy,
  detectProjectRoot,
} from "@powerplay/core";

// Session-level trust (cleared when CLI exits)
const sessionTrustedDirs = new Set<string>();

/**
 * Check directory trust and prompt user if needed.
 * Returns true if trusted (or user approved), false if denied.
 */
async function checkDirectoryTrust(dir: string = process.cwd()): Promise<boolean> {
  // Already trusted permanently
  if (isDirectoryTrusted(dir)) {
    return true;
  }

  // Already trusted for this session
  if (sessionTrustedDirs.has(dir)) {
    return true;
  }

  // Warn if it's the home directory
  if (wouldTrustHomeDirectory(dir)) {
    warn("⚠️  Running from your home directory is not recommended.");
    warn("   Agents could access all your personal files.");
    console.log();
  }

  // Prompt user
  console.log();
  warn(`Directory not trusted: ${dir}`);
  info("Agents will have read/write access to files in this directory.");

  // Suggest project root if different from cwd
  const projectRoot = detectProjectRoot(dir);
  if (projectRoot && projectRoot !== dir) {
    console.log();
    info(`Detected project root: ${projectRoot}. Trust this directory?`);
  }

  console.log();

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question("Trust this directory? [y]es / [a]lways / [n]o: ");
    const choice = answer.toLowerCase().trim();

    if (choice === "y" || choice === "yes") {
      sessionTrustedDirs.add(dir);
      return true;
    }

    if (choice === "a" || choice === "always") {
      trustDirectory(dir);
      success(`Trusted: ${dir}`);
      return true;
    }

    // Denied
    return false;
  } finally {
    rl.close();
  }
}

// ── Run command ─────────────────────────────────────────────────────────────

export function createRunCommand(): Command {
  return new Command("run")
    .argument("[taskId]", "Specific task to run")
    .description("Execute approved tasks")
    .option("--no-stream", "Disable streaming (wait for full response)")
    .option("--delegate", "Run in background and exit immediately")
    .option("--dry-run", "Preview what would execute without making AI calls")
    .option("--budget <tokens>", "Maximum token budget for this run", parseInt)
    .option("--trust", "Trust current directory for this session")
    .option("--trust-always", "Permanently trust current directory")
    .action(
      async (
        taskId: string | undefined,
        opts: {
          stream: boolean;
          delegate?: boolean;
          dryRun?: boolean;
          budget?: number;
          trust?: boolean;
          trustAlways?: boolean;
        },
      ) => {
        try {
          // Handle trust flags
          const cwd = process.cwd();
          if (opts.trustAlways) {
            if (!isDirectoryTrusted(cwd)) {
              trustDirectory(cwd);
              success(`Permanently trusted: ${cwd}`);
            }
          } else if (opts.trust) {
            sessionTrustedDirs.add(cwd);
          }

          // Check directory trust (skip in dev mode - sandbox is isolated)
          const config = loadEffectiveConfig();
          if (!config.devMode) {
            const trusted = await checkDirectoryTrust(cwd);
            if (!trusted) {
              error("Directory not trusted. Run with --trust or --trust-always to proceed.");
              return;
            }
          }

          const team = resolveActiveTeam(config, { useProjectConfig: true });
          if (!team) return;

          const providerConfig = resolveProviderOrWarn(config);
          if (!providerConfig) return;

          // Background delegation
          if (opts.delegate) {
            await delegateToWorker("run", { taskId, teamName: config.defaultTeam! });
            return;
          }

          header("Executing Tasks");
          if (config.teamSource === "project") {
            dim(`Using team "${team.name}" from .powerplay.json`);
          }
          info(`Team: ${team.name}`);

          // Dry-run mode: show what would execute without calling AI
          if (opts.dryRun) {
            info("DRY RUN — no AI calls will be made\n");
            const taskStore = new TaskStore();
            const allTasks = taskStore.listByTeam(team.id);
            const approved = allTasks.filter((t) => t.status === "approved");
            const pending = allTasks.filter(
              (t) => t.status === "pending" || t.status === "planned",
            );

            if (taskId) {
              const task = allTasks.find((t) => t.id === taskId);
              if (!task) {
                error(`Task "${taskId}" not found.`);
                return;
              }
              info(`Would execute: [${task.status}] ${task.title}`);
              if (task.assignee) dim(`  Assignee: ${task.assignee}`);
              if (task.description) dim(`  Description: ${task.description}`);
              if (task.dependencies?.length) {
                dim(`  Depends on: ${task.dependencies.join(", ")}`);
              }
            } else {
              info(`Approved tasks ready to execute: ${approved.length}`);
              for (const t of approved) {
                info(`  • ${t.title} (${t.id})`);
                if (t.assignee) dim(`    Assignee: ${t.assignee}`);
                if (t.dependencies?.length) {
                  dim(`    Depends on: ${t.dependencies.join(", ")}`);
                }
              }
              if (pending.length > 0) {
                console.log();
                warn(`${pending.length} tasks still pending approval.`);
              }
            }

            if (opts.budget) {
              dim(`\nToken budget: ${opts.budget.toLocaleString()} tokens`);
            }

            console.log();
            success("Dry run complete — no changes made.");
            return;
          }

          // Budget: min(per-run budget, project remaining budget)
          const runBudget = opts.budget ?? config.tokenBudget;
          const projectConfig = loadProjectConfig();
          let effectiveBudget = runBudget;

          if (projectConfig?.tokenBudget) {
            const projectUsage = projectConfig.tokenUsage ?? 0;
            const projectRemaining = Math.max(0, projectConfig.tokenBudget - projectUsage);
            if (effectiveBudget !== undefined) {
              effectiveBudget = Math.min(effectiveBudget, projectRemaining);
            } else {
              effectiveBudget = projectRemaining;
            }
            dim(
              `Project budget: ${projectUsage.toLocaleString()} / ${projectConfig.tokenBudget.toLocaleString()} tokens used`,
            );
          }

          const tokenTracker = effectiveBudget ? new TokenTracker(effectiveBudget) : undefined;
          if (tokenTracker) {
            dim(`Token budget for this run: ${effectiveBudget!.toLocaleString()} tokens`);
          }

          if (taskId) {
            info(`Running task: ${taskId}`);
          } else {
            info("Running all approved tasks...");
          }

          console.log();

          const taskStore = new TaskStore();
          const sessionStore = new SessionStore();
          const knowledgeStore = new KnowledgeStore();
          const provider = createProvider(providerConfig);

          // Create security manager from config
          const defaultPolicy = getDefaultSecurityPolicy();
          const securityPolicy = config.security ?? defaultPolicy;
          // Ensure working directory is set — use sandbox in dev mode
          let workingDirectory = process.cwd();
          if (config.devMode) {
            const sandboxPath = config.sandboxPath
              ? resolve(config.sandboxPath)
              : resolve(process.cwd(), "sandbox");
            if (!existsSync(sandboxPath)) {
              mkdirSync(sandboxPath, { recursive: true });
            }
            workingDirectory = sandboxPath;
            dim(`Dev mode: file operations sandboxed to ${workingDirectory}`);
          }
          const policyWithCwd = {
            ...securityPolicy,
            fileSystemPolicy: {
              ...securityPolicy.fileSystemPolicy,
              workingDirectory,
            },
          };
          const securityManager = new SecurityManager({ policy: policyWithCwd });

          const orchestrator = new Orchestrator({
            team,
            provider,
            defaultModel: config.defaultModel,
            taskStore,
            sessionStore,
            knowledgeStore,
            securityManager,
            workingDirectory,
            tokenTracker,
            modelPricing: parseModelPricing(config.modelPricing),
          });

          if (taskId && opts.stream) {
            // Stream a single task in real-time
            info(`Streaming task: ${taskId}`);
            await renderStream(orchestrator.streamRunTask(taskId));
          } else if (taskId) {
            // Non-streaming single task
            await orchestrator.runTask(taskId);
          } else {
            // Execute all tasks — use event subscription for lifecycle events
            orchestrator.subscribe((event: OrchestratorEvent) => {
              switch (event.type) {
                case "task_started":
                  info(`Starting: ${event.taskId}`);
                  break;
                case "task_completed":
                  success(`Completed: ${event.taskId}`);
                  break;
                case "task_failed":
                  error(`Failed: ${event.taskId} — ${event.error}`);
                  break;
                case "execution_complete":
                  console.log();
                  dim("Summary:");
                  dim(event.summary);
                  break;
              }
            });

            await orchestrator.execute();
          }

          console.log();
          success("Execution complete.");

          // Save cumulative token usage to project config
          if (tokenTracker && hasProjectConfig()) {
            const updatedProjectConfig = loadProjectConfig();
            if (updatedProjectConfig) {
              const tokensUsedThisRun = tokenTracker.totalTokens;
              updatedProjectConfig.tokenUsage =
                (updatedProjectConfig.tokenUsage ?? 0) + tokensUsedThisRun;
              saveProjectConfig(updatedProjectConfig);
              if (updatedProjectConfig.tokenBudget) {
                const remaining = Math.max(
                  0,
                  updatedProjectConfig.tokenBudget - updatedProjectConfig.tokenUsage,
                );
                dim(
                  `Project usage: ${updatedProjectConfig.tokenUsage.toLocaleString()} / ${updatedProjectConfig.tokenBudget.toLocaleString()} tokens (${remaining.toLocaleString()} remaining)`,
                );
              }
            }
          }
        } catch (err) {
          error(err instanceof Error ? err.message : String(err));
        }
      },
    );
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Parse config modelPricing strings ("3.00/15.00") into ModelPricing objects. */
function parseModelPricing(raw?: Record<string, string>): Record<string, ModelPricing> | undefined {
  if (!raw) return undefined;
  const result: Record<string, ModelPricing> = {};
  for (const [model, value] of Object.entries(raw)) {
    const parts = value.split("/");
    if (parts.length === 2) {
      const inputPer1M = parseFloat(parts[0]);
      const outputPer1M = parseFloat(parts[1]);
      if (!isNaN(inputPer1M) && !isNaN(outputPer1M)) {
        result[model] = { inputPer1M, outputPer1M };
      }
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
