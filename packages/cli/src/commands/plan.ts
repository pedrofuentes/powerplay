import { Command } from "commander";
import {
  loadConfig,
  loadTeamFile,
  getApiKey,
} from "../utils/config.js";
import {
  header,
  error,
  info,
  warn,
  dim,
  taskStatus as formatTaskStatus,
  table,
} from "../utils/output.js";

// ── Plan command ────────────────────────────────────────────────────────────

export function createPlanCommand(): Command {
  return new Command("plan")
    .argument("<objective>", "The objective to plan")
    .description("Ask the leader to decompose an objective into tasks")
    .action(async (objective: string) => {
      try {
        // Validate API key
        let _apiKey: string;
        try {
          _apiKey = getApiKey();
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

        header(`Planning: ${objective}`);
        info(`Team: ${team.name}`);
        dim("Asking the leader to decompose the objective into tasks...");
        console.log();

        // Attempt to use the Orchestrator (Phase 2, being built in parallel)
        try {
          const core = await import("@copilot-leader/core");

          if ("Orchestrator" in core) {
            // Orchestrator is available — use it
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const OrchestratorClass = (core as any).Orchestrator;
            const orchestrator = new OrchestratorClass({ team, apiKey: _apiKey });
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const plan = await (orchestrator as any).plan(objective);
            displayPlan(plan);
          } else {
            showOrchestratorPending(objective, team);
          }
        } catch {
          showOrchestratorPending(objective, team);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function displayPlan(plan: any): void {
  if (!plan || !plan.tasks) {
    warn("The leader returned an empty plan.");
    return;
  }

  header("Task Plan");

  const headers = ["#", "Task", "Assignee", "Status", "Priority"];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = plan.tasks.map((task: any, idx: number) => [
    String(idx + 1),
    String(task.title ?? task.description ?? ""),
    String(task.assignee ?? "unassigned"),
    formatTaskStatus(String(task.status ?? "planned")),
    String(task.priority ?? "medium"),
  ]);

  table(headers, rows);
  console.log();
  info(
    `${plan.tasks.length} task(s) planned. Run "leader approve" to approve or "leader reject" to reject.`,
  );
}

function showOrchestratorPending(
  objective: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  team: any,
): void {
  warn(
    "The Orchestrator module is not yet available (Phase 2 — being built in parallel).",
  );
  console.log();
  info("Once available, this command will:");
  dim(`  1. Send objective to the team leader: "${objective}"`);
  dim(
    `  2. Decompose into tasks assigned to ${team.name}'s ${(team.members?.length ?? 0) + 1} agents`,
  );
  dim("  3. Present the task tree for your approval");
  console.log();
  info("In the meantime, you can manage your team with: leader team show");
}
