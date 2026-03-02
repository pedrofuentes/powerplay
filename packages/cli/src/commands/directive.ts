import { Command } from "commander";
import { nanoid } from "nanoid";
import { DirectiveStore } from "@powerplay/core";
import { loadConfig } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import { success, error, info } from "../utils/output.js";

export function createDirectiveCommand(): Command {
  const cmd = new Command("directive").description("Manage team directives");

  cmd
    .command("add <text>")
    .description("Add a directive for the active team")
    .action(async (text: string) => {
      const config = loadConfig();
      const team = resolveActiveTeam(config);
      if (!team) return;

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
    .action(async () => {
      const config = loadConfig();
      const team = resolveActiveTeam(config);
      if (!team) return;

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
    .action(async (id: string) => {
      const config = loadConfig();
      const team = resolveActiveTeam(config);
      if (!team) return;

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
