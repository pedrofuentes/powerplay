import { Command } from "commander";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import { header, error, info, table, taskStatus as formatTaskStatus } from "../utils/output.js";
import { TaskStore } from "@powerplay/core";
import { resolveAgentDisplay } from "../utils/agent-resolver.js";

// ── History command ─────────────────────────────────────────────────────────

export function createHistoryCommand(): Command {
  return new Command("history")
    .description("Show execution history for the active team")
    .option("-l, --limit <n>", "Maximum number of entries to show", "20")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (opts: { limit?: string; team?: string }) => {
      try {
        const config = loadEffectiveConfig();

        let team;
        if (opts.team) {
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
          t.assignee ? resolveAgentDisplay(t.assignee, team) : "unassigned",
          new Date(t.updatedAt).toLocaleDateString(),
        ]);

        table(headers, rows);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
