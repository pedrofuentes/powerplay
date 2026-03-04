import { Command } from "commander";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import { header, error, table } from "../utils/output.js";
import { TaskStore } from "@powerplay/core";

// ── Agents command ──────────────────────────────────────────────────────────

export function createAgentsCommand(): Command {
  const cmd = new Command("agents").description("Agent management and statistics");

  cmd.addCommand(createStatsSubcommand());

  return cmd;
}

// ── stats subcommand ────────────────────────────────────────────────────────

function createStatsSubcommand(): Command {
  return new Command("stats")
    .description("Show per-agent task statistics")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (opts: { team?: string }) => {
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

        // Collect all agents: manager + members
        const agents: Array<{ id: string; name: string; role: string }> = [
          { id: team.manager.id, name: team.manager.name, role: team.manager.role.title },
        ];
        for (const member of team.members) {
          agents.push({
            id: member.agent.id,
            name: member.agent.name,
            role: member.agent.role.title,
          });
        }

        header("Agent Statistics");

        const headers = ["Agent", "Role", "Completed", "Rejected"];
        const rows = agents.map((agent) => {
          const agentTasks = tasks.filter((t) => t.assignee === agent.id);
          const completed = agentTasks.filter((t) => t.status === "completed").length;
          const rejected = agentTasks.filter((t) => t.status === "rejected").length;
          return [agent.name, agent.role, String(completed), String(rejected)];
        });

        table(headers, rows);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}
