import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Command } from "commander";
import chalk from "chalk";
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
import { JobStore, isProcessAlive } from "../utils/jobs.js";
import { resolveAgentDisplay } from "../utils/agent-resolver.js";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  QuestionStore,
  createProvider,
  TokenTracker,
  type OrchestratorEvent,
  type UserQuestion,
  type ModelPricing,
  type TaskStatus,
  type Task,
  type ExecutionCostEstimate,
  SecurityManager,
  getDefaultSecurityPolicy,
  detectProjectRoot,
  estimateExecutionCost,
  resolveModelPricing,
} from "@powerplay/core";

// Session-level trust (cleared when CLI exits)
const sessionTrustedDirs = new Set<string>();

// ── Foreground User Input Callback ──────────────────────────────────────────

/**
 * Prompt the user in the terminal when an agent asks a clarification question.
 * Returns the user's answer, or null if they skip.
 */
async function promptUserForAnswer(question: UserQuestion): Promise<string | null> {
  console.log();
  console.log(chalk.magenta(`🤔 ${chalk.bold(question.agentName)} (${question.agentRole}) asks:`));
  console.log(chalk.white(`   ${question.question}`));
  if (question.context) {
    console.log(chalk.dim(`   Context: ${question.context}`));
  }

  if (question.options && question.options.length > 0) {
    console.log(chalk.dim("   Options:"));
    for (let i = 0; i < question.options.length; i++) {
      console.log(chalk.dim(`     [${i + 1}] ${question.options[i]}`));
    }
    console.log(chalk.dim(`     [${question.options.length + 1}] Custom answer`));
    console.log(chalk.dim("     [s] Skip (agent proceeds with best judgment)"));
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const raw = await rl.question(chalk.cyan("   > Your answer: "));
    const trimmed = raw.trim();

    if (!trimmed || trimmed.toLowerCase() === "s") {
      console.log(chalk.dim("   Skipped — agent will proceed with best judgment."));
      return null;
    }

    // If options were provided and user entered a number, resolve it
    if (question.options && question.options.length > 0) {
      const num = parseInt(trimmed, 10);
      if (!isNaN(num) && num >= 1 && num <= question.options.length) {
        const selected = question.options[num - 1];
        console.log(chalk.dim(`   → Selected: ${selected}`));
        return selected;
      }
    }

    return trimmed;
  } finally {
    rl.close();
  }
}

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
    .option("--foreground", "Run in foreground with live output (default: background)")
    .option("--dry-run", "Preview what would execute without making AI calls")
    .option("--estimate", "Show cost estimate for pending tasks and exit")
    .option("--budget <tokens>", "Maximum token budget for this run", parseInt)
    .option(
      "--cost-limit <dollars>",
      "Abort if estimated cost exceeds this dollar amount",
      parseFloat,
    )
    .option("-y, --yes", "Skip cost confirmation prompt")
    .option("--concurrent <n>", "Maximum parallel tasks/conversations (0 = unlimited)", parseInt)
    .option("--trust", "Trust current directory for this session")
    .option("--trust-always", "Permanently trust current directory")
    .action(
      async (
        taskId: string | undefined,
        opts: {
          stream: boolean;
          foreground?: boolean;
          dryRun?: boolean;
          estimate?: boolean;
          budget?: number;
          costLimit?: number;
          yes?: boolean;
          concurrent?: number;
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

          // Dry-run and estimate both show cost estimation and exit
          if (opts.dryRun || opts.estimate) {
            const isDryRun = opts.dryRun;
            info(isDryRun ? "DRY RUN — no AI calls will be made\n" : "COST ESTIMATE\n");
            const taskStore = new TaskStore();
            const allTasks = taskStore.listByTeam(team.id);
            const approved = allTasks.filter((t) => t.status === "approved");
            const pending = allTasks.filter(
              (t) => t.status === "pending" || t.status === "planned",
            );
            const completed = allTasks.filter((t) => t.status === "completed");

            // Show task list in dry-run mode
            if (isDryRun) {
              if (taskId) {
                const task = allTasks.find((t) => t.id === taskId);
                if (!task) {
                  error(`Task "${taskId}" not found.`);
                  return;
                }
                info(`Would execute: [${task.status}] ${task.title}`);
                if (task.assignee) dim(`  Assignee: ${resolveAgentDisplay(task.assignee, team)}`);
                if (task.description) dim(`  Description: ${task.description}`);
                if (task.dependencies?.length) {
                  dim(`  Depends on: ${task.dependencies.join(", ")}`);
                }
              } else {
                info(`Approved tasks ready to execute: ${approved.length}`);
                for (const t of approved) {
                  info(`  • ${t.title} (${t.id})`);
                  if (t.assignee) dim(`    Assignee: ${resolveAgentDisplay(t.assignee, team)}`);
                  if (t.dependencies?.length) {
                    dim(`    Depends on: ${t.dependencies.join(", ")}`);
                  }
                }
                if (pending.length > 0) {
                  console.log();
                  warn(`${pending.length} tasks still pending approval.`);
                }
              }
            }

            // Cost estimation
            const tasksToEstimate = taskId ? approved.filter((t) => t.id === taskId) : approved;
            const estimate = computeCostEstimate(tasksToEstimate, completed, config);

            if (estimate) {
              console.log();
              displayCostEstimate(estimate);

              // Check cost limit (also applies in dry-run/estimate mode)
              if (opts.costLimit !== undefined && estimate.total.totalCost > opts.costLimit) {
                console.log();
                error(
                  `Estimated cost $${estimate.total.totalCost.toFixed(4)} exceeds --cost-limit $${opts.costLimit.toFixed(2)}.`,
                );
              }
            } else if (tasksToEstimate.length === 0) {
              info("No approved tasks to estimate.");
            } else {
              const modelId = config.defaultModel ?? "claude-sonnet";
              warn(`No pricing data available for model "${modelId}".`);
            }

            if (opts.budget) {
              dim(`\nToken budget: ${opts.budget.toLocaleString()} tokens`);
            }

            console.log();
            success(isDryRun ? "Dry run complete — no changes made." : "Cost estimate complete.");
            return;
          }

          // Background by default — delegate unless --foreground
          if (!opts.foreground) {
            // Prevent duplicate workers for the same team
            const jobStore = new JobStore();
            jobStore.detectStaleJobs();
            const existingJob = jobStore
              .list()
              .find(
                (j) =>
                  j.status === "running" &&
                  j.command === "run" &&
                  (j.args as Record<string, unknown>).teamName === config.defaultTeam &&
                  j.pid != null &&
                  isProcessAlive(j.pid),
              );
            if (existingJob) {
              warn(
                `A background worker is already running for team "${team.name}" (job ${existingJob.id}).`,
              );
              dim(`Watch it: powerplay jobs watch ${existingJob.id}`);
              dim("Or stop it first: powerplay stop");
              return;
            }

            await delegateToWorker("run", { taskId, teamName: config.defaultTeam! });
            dim("Monitor progress: powerplay status --watch");
            return;
          }

          // ── Foreground execution path ─────────────────────────────

          header("Executing Tasks");
          if (config.teamSource === "project") {
            dim(`Using team "${team.name}" from .powerplay.json`);
          }
          info(`Team: ${team.name}`);

          // Auto-recover orphaned in_progress tasks from previous interrupted runs
          // Skip if another worker is actively running tasks for this team
          const recoveryStore = new TaskStore();
          const orphaned = recoveryStore
            .listByTeam(team.id)
            .filter((t) => t.status === "in_progress");
          if (orphaned.length > 0) {
            const jobStore = new JobStore();
            const hasLiveWorker = jobStore
              .list()
              .some(
                (j) =>
                  j.status === "running" &&
                  j.command === "run" &&
                  (j.args as Record<string, unknown>).teamName === team.name &&
                  j.pid != null &&
                  isProcessAlive(j.pid),
              );

            if (hasLiveWorker) {
              warn(
                `Found ${orphaned.length} in-progress task(s) but another worker is running for this team — skipping recovery.`,
              );
            } else {
              warn(
                `Found ${orphaned.length} task(s) from a previous interrupted run — resetting to approved.`,
              );
              for (const task of orphaned) {
                task.status = "approved" as TaskStatus;
                task.executionId = undefined;
                task.updatedAt = new Date();
                recoveryStore.save(task);
                dim(`  Reset: ${task.title} (${task.id.slice(0, 8)})`);
              }
            }
            console.log();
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

          const questionStore = new QuestionStore();
          const questionTimeoutSec = config.questionTimeout ?? 300;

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
            maxConcurrentTasks: opts.concurrent ?? config.maxConcurrentTasks,
            userInputCallback: promptUserForAnswer,
            questionStore,
            maxQuestionsPerAgentPerTask: config.maxQuestionsPerAgentPerTask ?? 3,
            userQuestionTimeoutMs: questionTimeoutSec > 0 ? questionTimeoutSec * 1000 : 0,
          });

          // Graceful shutdown: reset in-progress tasks on interrupt
          const shutdownHandler = () => {
            warn("\nInterrupted — resetting in-progress tasks to approved...");
            const resetIds = orchestrator.resetExecutingTasks();
            if (resetIds.length > 0) {
              dim(`Reset ${resetIds.length} task(s). Run "powerplay run" to retry.`);
            }
            process.exit(0);
          };
          process.on("SIGINT", shutdownHandler);
          process.on("SIGTERM", shutdownHandler);

          // Pre-execution cost estimate and confirmation prompt
          if (!taskId && !opts.yes) {
            const preEstimateStore = new TaskStore();
            const allTasks = preEstimateStore.listByTeam(team.id);
            const approvedForEstimate = allTasks.filter((t) => t.status === "approved");
            const completedForEstimate = allTasks.filter((t) => t.status === "completed");

            const estimate = computeCostEstimate(approvedForEstimate, completedForEstimate, config);

            if (estimate && estimate.total.totalCost > 0) {
              info(
                `Estimated cost: ~$${estimate.total.totalCost.toFixed(4)} for ${approvedForEstimate.length} task${approvedForEstimate.length !== 1 ? "s" : ""} (~${estimate.totalTokens.toLocaleString()} tokens)`,
              );
              dim(
                `Confidence: ${estimate.confidence} (based on ${estimate.historicalTaskCount} past task${estimate.historicalTaskCount !== 1 ? "s" : ""})`,
              );

              // Check cost limit
              if (opts.costLimit !== undefined && estimate.total.totalCost > opts.costLimit) {
                error(
                  `Estimated cost $${estimate.total.totalCost.toFixed(4)} exceeds --cost-limit $${opts.costLimit.toFixed(2)}. Aborting.`,
                );
                return;
              }

              // Interactive confirmation
              const rl = createInterface({ input: process.stdin, output: process.stdout });
              try {
                const answer = await rl.question("Proceed? [Y/n]: ");
                const choice = answer.toLowerCase().trim();
                if (choice === "n" || choice === "no") {
                  info("Aborted by user.");
                  return;
                }
              } finally {
                rl.close();
              }
            }
          }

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
                case "task_started": {
                  const t = taskStore.get(event.taskId);
                  if (t) {
                    const agent = t.assignee ? resolveAgentDisplay(t.assignee, team) : "unassigned";
                    info(`Starting: "${t.title}" [${agent}]`);
                  } else {
                    info(`Starting: ${event.taskId}`);
                  }
                  break;
                }
                case "task_completed": {
                  const t = taskStore.get(event.taskId);
                  if (t) {
                    const agent = t.assignee ? resolveAgentDisplay(t.assignee, team) : "unassigned";
                    success(`Completed: "${t.title}" [${agent}]`);
                  } else {
                    success(`Completed: ${event.taskId}`);
                  }
                  break;
                }
                case "task_failed": {
                  const t = taskStore.get(event.taskId);
                  if (t) {
                    const agent = t.assignee ? resolveAgentDisplay(t.assignee, team) : "unassigned";
                    error(`Failed: "${t.title}" [${agent}] — ${event.error}`);
                  } else {
                    error(`Failed: ${event.taskId} — ${event.error}`);
                  }
                  break;
                }
                case "execution_complete":
                  console.log();
                  dim("Summary:");
                  dim(event.summary);
                  break;
                case "message": {
                  const fromName = resolveAgentDisplay(event.from, team);
                  const toName = resolveAgentDisplay(event.to, team);
                  dim(`💬 ${fromName} → ${toName}: ${event.content}`);
                  break;
                }
                case "agent_status_changed": {
                  const agentName = resolveAgentDisplay(event.agentId, team);
                  if (event.waitingOn) {
                    const waitingOnName = resolveAgentDisplay(event.waitingOn, team);
                    dim(`◑ ${agentName} is now ${event.status} (waiting on: ${waitingOnName})`);
                  } else {
                    dim(`◉ ${agentName} is now ${event.status}`);
                  }
                  break;
                }
                case "user_answer":
                  dim(`Answer received for question ${event.questionId.slice(0, 8)}`);
                  break;
                case "question_timeout":
                  warn(
                    `Question ${event.questionId.slice(0, 8)} timed out — agent proceeding with best judgment`,
                  );
                  break;
              }
            });

            await orchestrator.execute();
          }

          console.log();
          success("Execution complete.");

          // Clean up shutdown handlers
          process.removeListener("SIGINT", shutdownHandler);
          process.removeListener("SIGTERM", shutdownHandler);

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

/**
 * Resolve pricing and compute a cost estimate for a set of tasks.
 * Returns null if pricing can't be resolved or no tasks to estimate.
 */
function computeCostEstimate(
  tasksToEstimate: Task[],
  historicalTasks: Task[],
  config: { defaultModel?: string; modelPricing?: Record<string, string> },
): ExecutionCostEstimate | null {
  if (tasksToEstimate.length === 0) return null;

  const modelId = config.defaultModel ?? "claude-sonnet";
  const pricingOverrides = parseModelPricing(config.modelPricing);
  const pricing = resolveModelPricing(modelId, pricingOverrides ?? undefined);
  if (!pricing) return null;

  return estimateExecutionCost(tasksToEstimate, {
    modelId,
    pricing,
    historicalTasks,
  });
}

/** Display a cost estimate summary to the console. */
function displayCostEstimate(estimate: ExecutionCostEstimate): void {
  info("Cost Estimate:");
  for (const t of estimate.tasks) {
    dim(
      `  ${t.title}: ~${(t.estimatedInputTokens + t.estimatedOutputTokens).toLocaleString()} tokens (~$${t.estimatedCost.totalCost.toFixed(4)}) [${t.basis}]`,
    );
  }
  console.log();
  info(
    `Total: ~${estimate.totalTokens.toLocaleString()} tokens (~$${estimate.total.totalCost.toFixed(4)})`,
  );
  dim(
    `Confidence: ${estimate.confidence} (based on ${estimate.historicalTaskCount} past task${estimate.historicalTaskCount !== 1 ? "s" : ""})`,
  );
  dim("Dollar estimates are approximate — verify on your provider's billing dashboard.");
}
