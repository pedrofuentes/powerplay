#!/usr/bin/env node

import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  QuestionStore,
  DirectiveStore,
  TokenTracker,
  SecurityManager,
  getDefaultSecurityPolicy,
  createProvider,
} from "@powerplay/core";
import {
  loadConfig,
  getTeamStore,
  resolveProviderConfig,
  loadProjectConfig,
  saveProjectConfig,
  hasProjectConfig,
} from "./utils/config.js";
import { renderStream } from "./utils/stream-renderer.js";
import { JobStore, isProcessAlive } from "./utils/jobs.js";

// ── Worker errors ────────────────────────────────────────────────────────────

class WorkerError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "WorkerError";
    this.code = code;
  }
}

// ── Worker entry point ──────────────────────────────────────────────────────

async function main(): Promise<void> {
  const jobId = process.env["POWERPLAY_JOB_ID"];
  const command = process.env["POWERPLAY_JOB_COMMAND"];
  const argsJson = process.env["POWERPLAY_JOB_ARGS"];
  const logFile = process.env["POWERPLAY_JOB_LOG"];

  if (!jobId || !command || !argsJson || !logFile) {
    process.exit(1);
  }

  const args = JSON.parse(argsJson) as Record<string, unknown>;
  const store = new JobStore();

  // Open log file for streaming output
  const logStream = createWriteStream(logFile, { flags: "a" });
  const log = (msg: string) => logStream.write(msg + "\n");

  let tokenTracker: InstanceType<typeof TokenTracker> | undefined;

  try {
    log(`[${new Date().toISOString()}] Starting job ${jobId}: ${command}`);
    log(`Args: ${JSON.stringify(args)}`);
    log("");

    // Resolve provider and team
    const providerConfig = resolveProviderConfig();
    const config = loadConfig();
    const teamName = (args.teamName as string) ?? config.defaultTeam;
    if (!teamName) {
      throw new WorkerError(
        "NO_TEAM",
        "No team specified and no default team configured. Run `powerplay config set default-team <name>` or pass --team.",
      );
    }

    const team = getTeamStore().findByName(teamName);
    if (!team) {
      throw new WorkerError(
        "TEAM_NOT_FOUND",
        `Team "${teamName}" not found. Run \`powerplay team list\` to see available teams.`,
      );
    }

    const provider = createProvider(providerConfig);
    const taskStore = new TaskStore();
    const sessionStore = new SessionStore();
    const knowledgeStore = new KnowledgeStore();
    const questionStore = new QuestionStore();

    // Budget: use project budget if available
    const projectConfig = hasProjectConfig() ? loadProjectConfig() : null;
    let effectiveBudget: number | undefined;
    if (projectConfig?.tokenBudget) {
      const projectUsage = projectConfig.tokenUsage ?? 0;
      effectiveBudget = Math.max(0, projectConfig.tokenBudget - projectUsage);
    }
    tokenTracker = new TokenTracker(effectiveBudget);

    // Security: mirror run command's setup
    const defaultPolicy = getDefaultSecurityPolicy();
    const securityPolicy = config.security ?? defaultPolicy;
    let workingDirectory = process.cwd();
    if (config.devMode) {
      const sandboxPath = config.sandboxPath
        ? resolve(config.sandboxPath)
        : resolve(process.cwd(), "sandbox");
      if (!existsSync(sandboxPath)) {
        mkdirSync(sandboxPath, { recursive: true });
      }
      workingDirectory = sandboxPath;
      log(`Dev mode: file operations sandboxed to ${workingDirectory}`);
    }
    const policyWithCwd = {
      ...securityPolicy,
      fileSystemPolicy: {
        ...securityPolicy.fileSystemPolicy,
        workingDirectory,
      },
    };
    const securityManager = new SecurityManager({ policy: policyWithCwd });

    const questionTimeoutSec =
      typeof config.questionTimeout === "number" ? config.questionTimeout : 300;

    const directiveStore = new DirectiveStore();
    const workerTrustMode = (args.trustMode as "full" | "read-only" | undefined) ?? "full";
    const orchestrator = new Orchestrator({
      team,
      provider,
      defaultModel: config.defaultModel,
      taskStore,
      sessionStore,
      knowledgeStore,
      directiveStore,
      securityManager,
      workingDirectory,
      trustMode: workerTrustMode,
      tokenTracker,
      questionStore,
      maxConcurrentTasks: config.maxConcurrentTasks,
      maxQuestionsPerAgentPerTask: config.maxQuestionsPerAgentPerTask ?? 3,
      userQuestionTimeoutMs: questionTimeoutSec > 0 ? questionTimeoutSec * 1000 : 0,
    });

    // Execute the requested command
    switch (command) {
      case "plan": {
        const objective = args.objective as string;
        if (!objective)
          throw new WorkerError("MISSING_OBJECTIVE", "No objective specified for plan");
        log(`Planning: ${objective}`);
        log("");
        await renderStream(orchestrator.streamPlan(objective), {
          output: logStream,
        });
        const tasks = orchestrator.listAllTasks();
        log("");
        log(`Plan complete — ${tasks.length} task(s):`);
        for (const task of tasks) {
          log(`  - ${task.title} [${task.status}]`);
        }
        break;
      }

      case "run": {
        // Auto-recover orphaned in_progress tasks from previous interrupted runs
        // Skip if another worker is actively running tasks for this team
        const orphaned = taskStore.listByTeam(team.id).filter((t) => t.status === "in_progress");
        if (orphaned.length > 0) {
          const hasLiveWorker = store
            .list()
            .some(
              (j) =>
                j.status === "running" &&
                j.command === "run" &&
                j.id !== jobId &&
                (j.args as Record<string, unknown>).teamName === teamName &&
                j.pid != null &&
                isProcessAlive(j.pid),
            );

          if (hasLiveWorker) {
            log(
              `Found ${orphaned.length} in-progress task(s) but another worker is running — skipping recovery.`,
            );
          } else {
            log(`Recovering ${orphaned.length} orphaned task(s) from previous run...`);
            for (const task of orphaned) {
              task.status = "approved";
              task.executionId = undefined;
              task.updatedAt = new Date();
              taskStore.save(task);
              log(`  Reset: ${task.title} (${task.id.slice(0, 8)})`);
            }
            log("");
          }
        }

        const taskId = args.taskId as string | undefined;
        if (taskId) {
          log(`Running task: ${taskId}`);
          log("");
          const result = await orchestrator.runTask(taskId);
          log(`Task result: ${result.response}`);
        } else {
          log("Running all approved tasks...");
          log("");
          orchestrator.subscribe((event) => {
            switch (event.type) {
              case "task_started":
                log(`[started] ${event.taskId}`);
                break;
              case "task_completed":
                log(`[completed] ${event.taskId}`);
                break;
              case "task_failed":
                log(`[failed] ${event.taskId}: ${event.error}`);
                break;
              case "execution_complete":
                log("");
                log(`Summary: ${event.summary}`);
                break;
            }
          });
          await orchestrator.execute();
        }
        break;
      }

      case "chat": {
        const message = args.message as string;
        if (!message) throw new WorkerError("MISSING_MESSAGE", "No message specified for chat");
        log(`Chat message: ${message}`);
        log("");
        await renderStream(orchestrator.streamChatWithManager(message), {
          output: logStream,
        });
        break;
      }

      default:
        throw new WorkerError("UNKNOWN_COMMAND", `Unknown command: ${command}`);
    }

    // Mark job as completed
    log("");
    log(`[${new Date().toISOString()}] Job ${jobId} completed.`);

    // Persist token usage to project config
    if (hasProjectConfig()) {
      const updatedConfig = loadProjectConfig();
      if (updatedConfig) {
        const tokensThisRun = tokenTracker.totalTokens;
        if (tokensThisRun > 0) {
          updatedConfig.tokenUsage = (updatedConfig.tokenUsage ?? 0) + tokensThisRun;
        }
        saveProjectConfig(updatedConfig);
        if (tokensThisRun > 0) {
          log(
            `Token usage: ${tokensThisRun.toLocaleString()} tokens this run, ${updatedConfig.tokenUsage?.toLocaleString() ?? "0"} total`,
          );
        }
      }
    }

    const job = store.get(jobId);
    if (job) {
      job.status = "completed";
      job.completedAt = new Date().toISOString();
      store.save(job);
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    log("");
    log(`[${new Date().toISOString()}] Job ${jobId} failed: ${errorMsg}`);

    // Persist partial token usage even on failure
    try {
      if (tokenTracker && tokenTracker.totalTokens > 0 && hasProjectConfig()) {
        const updatedConfig = loadProjectConfig();
        if (updatedConfig) {
          updatedConfig.tokenUsage = (updatedConfig.tokenUsage ?? 0) + tokenTracker.totalTokens;
          saveProjectConfig(updatedConfig);
        }
      }
    } catch {
      // Don't let token persistence errors mask the original error
    }

    const job = store.get(jobId);
    if (job) {
      job.status = "failed";
      job.completedAt = new Date().toISOString();
      job.error = errorMsg;
      store.save(job);
    }
  } finally {
    logStream.end();
  }
}

main().catch(() => process.exit(1));
