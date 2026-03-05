import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { loadEffectiveConfig } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import {
  header,
  success,
  error,
  info,
  dim,
  table,
  taskStatus as formatTaskStatus,
} from "../utils/output.js";
import { TaskStore, type Task } from "@powerplay/core";
import { resolveAgentDisplay } from "../utils/agent-resolver.js";
import { buildTaskIndex, resolveTaskRef } from "../utils/numbered-refs.js";

// ── Tasks command ───────────────────────────────────────────────────────────

export function createTasksCommand(): Command {
  const cmd = new Command("tasks").description("Manage tasks for the active team");

  cmd.addCommand(createClearSubcommand());
  cmd.addCommand(createListSubcommand());
  cmd.addCommand(createShowSubcommand());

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

      const headers = ["#", "ID", "Task", "Assignee", "Status", "Priority"];
      const rows = tasks.map((task, idx) => [
        String(idx + 1),
        task.id.slice(0, 8),
        task.title,
        task.assignee ? resolveAgentDisplay(task.assignee, team) : "unassigned",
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

// ── show subcommand ──────────────────────────────────────────────────────────

function createShowSubcommand(): Command {
  return new Command("show")
    .description("Show detailed information about a task")
    .argument("<taskId>", "Task ID, prefix, or #N reference")
    .action(async (taskId: string) => {
      try {
        const taskStore = new TaskStore();
        let resolvedId = taskId;

        // Resolve #N or bare number references
        if (/^#?\d+$/.test(taskId)) {
          const config = loadEffectiveConfig();
          const team = resolveActiveTeam(config);
          if (team) {
            const tasks = taskStore.listByTeam(team.id);
            const index = buildTaskIndex(tasks.map((t) => ({ id: t.id, title: t.title })));
            const resolved = resolveTaskRef(taskId, index);
            if (resolved) {
              resolvedId = resolved;
            }
          }
        }

        let task = taskStore.get(resolvedId);

        // Fall back to prefix matching if exact match fails
        if (!task) {
          try {
            task = taskStore.findByPrefix(resolvedId);
          } catch (err) {
            error(err instanceof Error ? err.message : String(err));
            return;
          }
        }

        if (!task) {
          error(`Task "${taskId}" not found.`);
          return;
        }

        header(task.title);
        info(`ID: ${task.id}`);
        info(`Status: ${task.status}`);
        info(`Priority: ${task.priority ?? "medium"}`);

        // Resolve assignee to readable name if team is available
        const config2 = loadEffectiveConfig();
        const showTeam = resolveActiveTeam(config2);
        const assigneeDisplay =
          task.assignee && showTeam
            ? resolveAgentDisplay(task.assignee, showTeam)
            : (task.assignee ?? "unassigned");
        info(`Assignee: ${assigneeDisplay}`);
        info(`Description: ${task.description}`);

        if (task.dependencies.length > 0) {
          info(`Dependencies: ${task.dependencies.join(", ")}`);
        }

        if (task.result) {
          info(`Result: ${task.result}`);
        }

        dim(`Created: ${task.createdAt.toISOString()}`);
        dim(`Updated: ${task.updatedAt.toISOString()}`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
