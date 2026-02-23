import { Command } from "commander";
import { loadConfig, loadTeamFile, getApiKey } from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../utils/output.js";
import {
  Orchestrator,
  TaskStore,
  type TeamConfig,
  type OrchestratorEvent,
} from "@copilot-leader/core";

// ── Run command ─────────────────────────────────────────────────────────────

export function createRunCommand(): Command {
  return new Command("run")
    .argument("[taskId]", "Specific task to run")
    .description("Execute approved tasks")
    .action(async (taskId?: string) => {
      try {
        // Validate API key
        let apiKey: string;
        try {
          apiKey = getApiKey();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: leader config set anthropic-key <key>",
          );
          return;
        }

        // Load active team
        const config = loadConfig();
        const teamName = config.defaultTeam;
        if (!teamName) {
          warn("No active team. Run: leader team use <name>");
          return;
        }

        const team = loadTeamFile(teamName);
        if (!team) {
          error(`Team "${teamName}" not found.`);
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
        const orchestrator = new Orchestrator({
          team: team as unknown as TeamConfig,
          apiKey,
          taskStore,
        });

        // Subscribe to orchestrator events for live progress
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

        if (taskId) {
          await orchestrator.runTask(taskId);
        } else {
          await orchestrator.execute();
        }

        console.log();
        success("Execution complete.");
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
