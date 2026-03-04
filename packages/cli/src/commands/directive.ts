import { Command } from "commander";
import { nanoid } from "nanoid";
import { DirectiveStore } from "@powerplay/core";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import { success, error, info } from "../utils/output.js";

export function createDirectiveCommand(): Command {
  const cmd = new Command("directive").description("Manage team directives");

  cmd
    .command("add <text>")
    .description("Add a directive for the active team")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (text: string, opts: { team?: string }) => {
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

      const store = new DirectiveStore();
      store.save({
        id: nanoid(),
        teamId: team.id,
        content: text,
        createdAt: new Date().toISOString(),
      });

      success(`Directive added: "${text}"`);
    });

  cmd
    .command("list")
    .description("List all directives for the active team")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (opts: { team?: string }) => {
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

      const store = new DirectiveStore();
      const directives = store.listByTeam(team.id);

      if (directives.length === 0) {
        info("No directives for this team.");
        return;
      }

      for (const d of directives) {
        info(`[${d.id}] ${d.content}`);
      }
    });

  cmd
    .command("remove <id>")
    .description("Remove a directive by ID")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (id: string, opts: { team?: string }) => {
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

      const store = new DirectiveStore();
      const deleted = store.delete(id);
      if (deleted) {
        success(`Directive ${id} removed.`);
      } else {
        error(`Directive "${id}" not found.`);
      }
    });

  return cmd;
}
