import { Command } from "commander";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import { success, error, info } from "../utils/output.js";
import { TaskStore } from "@powerplay/core";

// ── Stop command ────────────────────────────────────────────────────────────

export function createStopCommand(): Command {
  return new Command("stop")
    .argument("[taskId]", "Specific task ID to stop (default: all in-progress)")
    .description("Stop execution of in-progress tasks")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (taskId?: string, opts?: { team?: string }) => {
      try {
        const config = loadEffectiveConfig();

        let team;
        if (opts?.team) {
          team = getTeamStore().findByName(opts.team);
          if (!team) {
            error(`Team "${opts.team}" not found.`);
            return;
          }
        } else {
          team = resolveActiveTeam(config, { useProjectConfig: true });
          if (!team) return;
        }

        const taskStore = new TaskStore();

        if (taskId) {
          let task = taskStore.get(taskId);
          if (!task) {
            try {
              task = taskStore.findByPrefix(taskId);
            } catch (err) {
              error(err instanceof Error ? err.message : String(err));
              return;
            }
          }
          if (!task) {
            error(`Task "${taskId}" not found.`);
            return;
          }

          if (task.status !== "in_progress") {
            info(`Task "${taskId}" is not in progress (current status: ${task.status}).`);
            return;
          }

          task.status = "approved";
          task.updatedAt = new Date();
          taskStore.save(task);
          success(`Task "${taskId}" stopped and set back to approved.`);
        } else {
          const tasks = taskStore.listByTeam(team.id);
          const inProgress = tasks.filter((t) => t.status === "in_progress");

          if (inProgress.length === 0) {
            info("No in-progress tasks to stop.");
            return;
          }

          for (const task of inProgress) {
            task.status = "approved";
            task.updatedAt = new Date();
            taskStore.save(task);
          }
          success(`Stopped ${inProgress.length} task(s) and set back to approved.`);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
