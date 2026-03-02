import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import {
  TeamStore,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  DirectiveStore,
} from "@powerplay/core";
import { loadConfig, saveConfig } from "../utils/config.js";
import { success, warn, info } from "../utils/output.js";

export function createResetCommand(): Command {
  const cmd = new Command("reset")
    .description("Wipe all powerplay data (teams, tasks, sessions, knowledge)")
    .option("-y, --yes", "Skip confirmation prompts")
    .action(async (options: { yes?: boolean }) => {
      if (!options.yes) {
        warn("⚠️  This will permanently delete ALL powerplay data:");
        warn("   • All teams and their configurations");
        warn("   • All tasks and execution history");
        warn("   • All agent sessions and conversation history");
        warn("   • All knowledge base entries");
        console.log();

        const rl = createInterface({
          input: process.stdin,
          output: process.stdout,
        });

        try {
          const first = await rl.question(
            "Are you sure you want to reset ALL powerplay data? (yes/no): ",
          );
          if (first.trim().toLowerCase() !== "yes") {
            info("Reset aborted.");
            return;
          }

          const second = await rl.question("This cannot be undone. Type 'RESET' to confirm: ");
          if (second.trim() !== "RESET") {
            info("Reset aborted. You must type exactly 'RESET' to confirm.");
            return;
          }
        } finally {
          rl.close();
        }
      }

      // Clear all stores
      const teamStore = new TeamStore();
      const taskStore = new TaskStore();
      const sessionStore = new SessionStore();
      const knowledgeStore = new KnowledgeStore();
      const directiveStore = new DirectiveStore();

      teamStore.clear();
      taskStore.clear();
      sessionStore.clear();
      knowledgeStore.clear();
      directiveStore.clear();

      // Reset config
      const config = loadConfig();
      config.defaultTeam = undefined;
      config.activeTeamId = undefined;
      saveConfig(config);

      success("All powerplay data has been reset.");
      info("You can start fresh with: powerplay init");
    });

  return cmd;
}
