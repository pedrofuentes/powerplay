import { Command } from "commander";
import { loadConfig, getTeamStore, resolveProviderConfig } from "../utils/config.js";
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
  type OrchestratorEvent,
} from "@powerplay/core";

// ── Run command ─────────────────────────────────────────────────────────────

export function createRunCommand(): Command {
  return new Command("run")
    .argument("[taskId]", "Specific task to run")
    .description("Execute approved tasks")
    .option("--no-stream", "Disable streaming (wait for full response)")
    .option("--delegate", "Run in background and exit immediately")
    .action(async (taskId: string | undefined, opts: { stream: boolean; delegate?: boolean }) => {
      try {
        // Resolve provider
        let providerConfig;
        try {
          providerConfig = resolveProviderConfig();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: powerplay config set anthropic-key <key>",
          );
          return;
        }

        // Load active team
        const config = loadConfig();
        const teamName = config.defaultTeam;
        if (!teamName) {
          warn("No active team. Run: powerplay team use <name>");
          return;
        }

        const team = getTeamStore().findByName(teamName);
        if (!team) {
          error(`Team "${teamName}" not found.`);
          return;
        }

        // Background delegation
        if (opts.delegate) {
          await delegateToWorker("run", { taskId, teamName: teamName! });
          return;
        }

        header("Executing Tasks");
        info(`Team: ${team.name}`);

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
        const orchestrator = new Orchestrator({
          team,
          provider,
          taskStore,
          sessionStore,
          knowledgeStore,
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
