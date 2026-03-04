import { Command } from "commander";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import { header, info, table } from "../utils/output.js";
import { TaskStore, type Task } from "@powerplay/core";

// ── Overview command ─────────────────────────────────────────────────────────

export function createOverviewCommand(): Command {
  return new Command("overview")
    .description("Show a cross-team overview with task stats")
    .action(async () => {
      try {
        const config = loadEffectiveConfig();
        const teams = getTeamStore().list();

        if (teams.length === 0) {
          info("No teams found. Run: powerplay team create");
          return;
        }

        const taskStore = new TaskStore();

        header("Team Overview");

        const headers = ["Team", "Members", "Pending", "In Progress", "Completed", "Active"];
        const rows = teams.map((team) => {
          const tasks: Task[] = taskStore.listByTeam(team.id);
          const pending = tasks.filter((t) => t.status === "pending").length;
          const inProgress = tasks.filter((t) => t.status === "in_progress").length;
          const completed = tasks.filter((t) => t.status === "completed").length;
          const isActive = config.defaultTeam?.toLowerCase() === team.name.toLowerCase();

          return [
            team.name,
            String(team.members.length),
            String(pending),
            String(inProgress),
            String(completed),
            isActive ? "✦ active" : "",
          ];
        });

        table(headers, rows);
        info(`${teams.length} team(s) total.`);
      } catch (err) {
        info(err instanceof Error ? err.message : String(err));
      }
    });
}
