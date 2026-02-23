import { Command } from "commander";
import { loadConfig, loadTeamFile, getApiKey } from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
  taskStatus as formatTaskStatus,
  progressBar,
} from "../utils/output.js";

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

        // Attempt to use the Orchestrator (Phase 2)
        try {
          const core = await import("@copilot-leader/core");

          if ("Orchestrator" in core) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const OrchestratorClass = (core as any).Orchestrator;
            const orchestrator = new OrchestratorClass({
              team,
              apiKey,
            });

            // Subscribe to task events for live progress
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            if (typeof (orchestrator as any).on === "function") {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (orchestrator as any).on("task:start", (evt: any) => {
                info(
                  `Starting: ${String(evt.title ?? evt.taskId ?? "task")}`,
                );
              });
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (orchestrator as any).on("task:progress", (evt: any) => {
                const current = Number(evt.current ?? 0);
                const total = Number(evt.total ?? 1);
                process.stdout.write(
                  `\r  ${progressBar(current, total)} ${String(evt.title ?? "")}`,
                );
              });
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (orchestrator as any).on("task:complete", (evt: any) => {
                console.log();
                success(
                  `Completed: ${String(evt.title ?? evt.taskId ?? "task")}`,
                );
              });
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (orchestrator as any).on("task:error", (evt: any) => {
                console.log();
                error(
                  `Failed: ${String(evt.title ?? evt.taskId ?? "task")} — ${String(evt.error ?? "unknown error")}`,
                );
              });
            }

            if (taskId) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (orchestrator as any).runTask(taskId);
            } else {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (orchestrator as any).execute();
            }

            console.log();
            success("Execution complete.");
          } else {
            showRunPending(taskId);
          }
        } catch {
          showRunPending(taskId);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function showRunPending(taskId?: string): void {
  warn(
    "The Orchestrator module is not yet available (Phase 2 — being built in parallel).",
  );
  console.log();
  info("Once available, this command will:");
  if (taskId) {
    dim(`  1. Load task ${taskId}`);
    dim("  2. Assign it to the appropriate agent");
    dim("  3. Execute and show live progress");
  } else {
    dim("  1. Find all approved tasks");
    dim("  2. Execute them in dependency order");
    dim("  3. Show live progress with status updates");
  }
  console.log();
  dim("Example progress:");
  dim("  " + formatTaskStatus("in_progress") + " Building API endpoints");
  dim("  " + progressBar(3, 5));
  dim("  " + formatTaskStatus("completed") + "  Database schema migration");
}
