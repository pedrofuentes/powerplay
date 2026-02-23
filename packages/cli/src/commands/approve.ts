import { Command } from "commander";
import { loadConfig, loadTeamFile, getApiKey } from "../utils/config.js";
import {
  success,
  error,
  warn,
  info,
  dim,
} from "../utils/output.js";

// ── Approve command ─────────────────────────────────────────────────────────

export function createApproveCommand(): Command {
  return new Command("approve")
    .argument("[taskId]", "Specific task ID to approve (default: all planned)")
    .description("Approve a pending plan or task")
    .action(async (taskId?: string) => {
      try {
        let _apiKey: string;
        try {
          _apiKey = getApiKey();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: leader config set anthropic-key <key>",
          );
          return;
        }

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

        // Attempt to use the Orchestrator / TaskBoard
        try {
          const core = await import("@copilot-leader/core");

          if ("Orchestrator" in core) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const OrchestratorClass = (core as any).Orchestrator;
            const orchestrator = new OrchestratorClass({
              team,
              apiKey: _apiKey,
            });

            if (taskId) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (orchestrator as any).approve(taskId);
              success(`Task ${taskId} approved.`);
            } else {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (orchestrator as any).approveAll();
              success("All planned tasks approved.");
            }
          } else {
            showPendingMessage("approve", taskId);
          }
        } catch {
          showPendingMessage("approve", taskId);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Reject command ──────────────────────────────────────────────────────────

export function createRejectCommand(): Command {
  return new Command("reject")
    .argument("[taskId]", "Specific task ID to reject")
    .option("-r, --reason <reason>", "Reason for rejection")
    .description("Reject a pending plan or task")
    .action(async (taskId?: string, opts?: { reason?: string }) => {
      try {
        let _apiKey: string;
        try {
          _apiKey = getApiKey();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: leader config set anthropic-key <key>",
          );
          return;
        }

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

        const reason = opts?.reason ?? "Rejected by user";

        // Attempt to use the Orchestrator
        try {
          const core = await import("@copilot-leader/core");

          if ("Orchestrator" in core) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const OrchestratorClass = (core as any).Orchestrator;
            const orchestrator = new OrchestratorClass({
              team,
              apiKey: _apiKey,
            });

            if (taskId) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (orchestrator as any).reject(taskId, reason);
              success(`Task ${taskId} rejected.`);
            } else {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (orchestrator as any).rejectAll(reason);
              success("All planned tasks rejected.");
            }
          } else {
            showPendingMessage("reject", taskId);
          }
        } catch {
          showPendingMessage("reject", taskId);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function showPendingMessage(action: string, taskId?: string): void {
  warn(
    "The Orchestrator module is not yet available (Phase 2 — being built in parallel).",
  );
  const target = taskId ? `task ${taskId}` : "all planned tasks";
  info(`Once available, this command will ${action} ${target}.`);
  dim("Run: leader plan <objective>  to create a plan first.");
}
