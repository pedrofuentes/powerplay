import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { Command } from "commander";
import { loadEffectiveConfig, getTeamStore, resolveProviderConfig, hasProjectConfig } from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../utils/output.js";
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
  SecurityManager,
  getDefaultSecurityPolicy,
} from "@powerplay/core";

// ── Run command ─────────────────────────────────────────────────────────────

export function createRunCommand(): Command {
  return new Command("run")
    .argument("[taskId]", "Specific task to run")
    .description("Execute approved tasks")
    .option("--no-stream", "Disable streaming (wait for full response)")
    .option("--delegate", "Run in background and exit immediately")
    .option("--dry-run", "Preview what would execute without making AI calls")
    .option("--budget <tokens>", "Maximum token budget for this run", parseInt)
    .action(async (taskId: string | undefined, opts: { stream: boolean; delegate?: boolean; dryRun?: boolean; budget?: number }) => {
      try {
        // Load active team first (check team before provider for better UX)
        const config = loadEffectiveConfig();
        const teamName = config.defaultTeam;
        if (!teamName) {
          if (hasProjectConfig()) {
            error("Project .powerplay.json is missing 'team' field.");
          } else {
            warn("No team configured. Run: powerplay init project");
          }
          return;
        }

        const team = getTeamStore().findByName(teamName);
        if (!team) {
          error(`Team "${teamName}" not found.`);
          return;
        }

        // Resolve provider
        let providerConfig;
        try {
          providerConfig = resolveProviderConfig(config);
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: powerplay config set anthropic-key <key>",
          );
          return;
        }

        // Background delegation
        if (opts.delegate) {
          await delegateToWorker("run", { taskId, teamName: teamName! });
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
          const allTasks = taskStore.list();
          const approved = allTasks.filter((t) => t.status === "approved");
          const pending = allTasks.filter((t) => t.status === "pending" || t.status === "planned");

          if (taskId) {
            const task = allTasks.find((t) => t.id === taskId);
            if (!task) {
              error(`Task "${taskId}" not found.`);
              return;
            }
            info(`Would execute: [${task.status}] ${task.title}`);
            if (task.assignee) dim(`  Assignee: ${task.assignee}`);
            if (task.description) dim(`  Description: ${task.description}`);
          } else {
            info(`Approved tasks ready to execute: ${approved.length}`);
            for (const t of approved) {
              info(`  • ${t.title} (${t.id})`);
              if (t.assignee) dim(`    Assignee: ${t.assignee}`);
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

        // Budget from flag or config
        const tokenBudget = opts.budget ?? config.tokenBudget;
        const tokenTracker = tokenBudget ? new TokenTracker(tokenBudget) : undefined;
        if (tokenTracker) {
          dim(`Token budget: ${tokenBudget!.toLocaleString()} tokens`);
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
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
