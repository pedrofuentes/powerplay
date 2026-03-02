import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { loadEffectiveConfig } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import {
  header,
  success,
  error,
  info,
  table,
  taskStatus as formatTaskStatus,
} from "../utils/output.js";
import { TaskStore, type Task } from "@powerplay/core";

// ── Tasks command ───────────────────────────────────────────────────────────

export function createTasksCommand(): Command {
  const cmd = new Command("tasks").description("Manage tasks for the active team");

  cmd.addCommand(createClearSubcommand());
  cmd.addCommand(createListSubcommand());

  return cmd;
}

// ── clear subcommand ────────────────────────────────────────────────────────

function createClearSubcommand(): Command {
  return new Command("clear")
    .description("Clear all tasks for the active team")
    .option("-y, --yes", "Skip confirmation prompt")
    .action(async (options: { yes?: boolean }) => {
      try {
        const config = loadEffectiveConfig();
        const team = resolveActiveTeam(config);
        if (!team) return;

        if (!options.yes) {
          const rl = createInterface({
            input: process.stdin,
            output: process.stdout,
          });

          try {
            const answer = await rl.question(`Clear all tasks for team "${team.name}"? (yes/no): `);
            if (answer.trim().toLowerCase() !== "yes") {
              info("Clear aborted.");
              return;
            }
          } finally {
            rl.close();
          }
        }

        const taskStore = new TaskStore();
        taskStore.clearByTeam(team.id);
        success(`All tasks for team "${team.name}" have been cleared.`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── list subcommand ─────────────────────────────────────────────────────────

function createListSubcommand(): Command {
  return new Command("list").description("List tasks for the active team").action(async () => {
    try {
      const config = loadEffectiveConfig();
      const team = resolveActiveTeam(config);
      if (!team) return;

      const taskStore = new TaskStore();
      const tasks: Task[] = taskStore.listByTeam(team.id);

      if (tasks.length === 0) {
        info("No tasks found for this team.");
        return;
      }

      header("Tasks");

      const headers = ["#", "Task", "Assignee", "Status", "Priority"];
      const rows = tasks.map((task, idx) => [
        String(idx + 1),
        task.title,
        task.assignee ?? "unassigned",
        formatTaskStatus(task.status),
        task.priority ?? "medium",
      ]);

      table(headers, rows);
      info(`${tasks.length} task(s) total.`);
    } catch (err) {
      error(err instanceof Error ? err.message : String(err));
    }
  });
}
