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
import {
  Orchestrator,
  TaskStore,
  type Task,
  type TeamConfig,
} from "@copilot-leader/core";

// ── Plan command ────────────────────────────────────────────────────────────

export function createPlanCommand(): Command {
  return new Command("plan")
    .argument("<objective>", "The objective to plan")
    .description("Ask the leader to decompose an objective into tasks")
    .action(async (objective: string) => {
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

        header(`Planning: ${objective}`);
        info(`Team: ${team.name}`);
        dim("Asking the leader to decompose the objective into tasks...");
        console.log();

        const taskStore = new TaskStore();
        const orchestrator = new Orchestrator({
          team: team as unknown as TeamConfig,
          apiKey,
          taskStore,
        });

        const tasks = await orchestrator.plan(objective);
        displayPlan(tasks);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function displayPlan(tasks: Task[]): void {
  if (!tasks || tasks.length === 0) {
    warn("The leader returned an empty plan.");
    return;
  }

  header("Task Plan");

  const headers = ["#", "Task", "Assignee", "Status", "Priority"];
  const rows = tasks.map((task, idx) => [
    String(idx + 1),
    task.title,
    task.assignee ?? "unassigned",
    formatTaskStatus(task.status),
    task.priority ?? "medium",
  ]);

  table(headers, rows);
  console.log();
  info(
    `${tasks.length} task(s) planned. Run "leader approve" to approve or "leader reject" to reject.`,
  );
}
