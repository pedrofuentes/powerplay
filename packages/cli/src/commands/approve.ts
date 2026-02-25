import { Command } from "commander";
import { loadConfig, getTeamStore, resolveProviderConfig } from "../utils/config.js";
import {
  success,
  error,
  warn,
  info,
} from "../utils/output.js";
import {
  Orchestrator,
  TaskStore,
  createProvider,
} from "@powerplay/core";

// ── Approve command ─────────────────────────────────────────────────────────

export function createApproveCommand(): Command {
  return new Command("approve")
    .argument("[taskId]", "Specific task ID to approve (default: all planned)")
    .description("Approve a pending plan or task")
    .action(async (taskId?: string) => {
      try {
        let providerConfig;
        try {
          providerConfig = resolveProviderConfig();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: powerplay config set anthropic-key <key>",
          );
          return;
        }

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

        const taskStore = new TaskStore();
        const provider = createProvider(providerConfig);
        const orchestrator = new Orchestrator({
          team,
          provider,
          taskStore,
        });

        if (taskId) {
          orchestrator.approveTask(taskId);
          success(`Task ${taskId} approved.`);
        } else {
          await orchestrator.approvePlan();
          success("All planned tasks approved.");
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
        let providerConfig;
        try {
          providerConfig = resolveProviderConfig();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: powerplay config set anthropic-key <key>",
          );
          return;
        }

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

        const reason = opts?.reason ?? "Rejected by user";

        const taskStore = new TaskStore();
        const provider = createProvider(providerConfig);
        const orchestrator = new Orchestrator({
          team,
          provider,
          taskStore,
        });

        if (taskId) {
          orchestrator.rejectTask(taskId, reason);
          success(`Task ${taskId} rejected.`);
        } else {
          await orchestrator.rejectPlan(reason);
          success("All planned tasks rejected.");
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
