import { Command } from "commander";
import { loadConfig } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import { header, error, info, table, taskStatus as formatTaskStatus } from "../utils/output.js";
import { TaskStore } from "@powerplay/core";

// ── History command ─────────────────────────────────────────────────────────

export function createHistoryCommand(): Command {
  return new Command("history")
    .description("Show execution history for the active team")
    .option("-l, --limit <n>", "Maximum number of entries to show", "20")
    .action(async (opts: { limit?: string }) => {
      try {
        const config = loadConfig();
        const team = resolveActiveTeam(config);
        if (!team) return;

        const taskStore = new TaskStore();
        const tasks = taskStore.listByTeam(team.id);

        const history = tasks
          .filter((t) => t.status === "completed" || t.status === "rejected")
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

        if (history.length === 0) {
          info("No completed or rejected tasks found.");
          return;
        }

        const limit = parseInt(opts.limit ?? "20", 10);
        const limited = history.slice(0, limit);

        header("Execution History");

        const headers = ["Task", "Status", "Assignee", "Completed"];
        const rows = limited.map((t) => [
          t.title,
          formatTaskStatus(t.status),
          t.assignee ?? "unassigned",
          new Date(t.updatedAt).toLocaleDateString(),
        ]);

        table(headers, rows);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
