#!/usr/bin/env node

import { Command } from "commander";
import { VERSION } from "@powerplay/core";
import { createConfigCommand } from "./commands/config.js";
import { createTeamCommand } from "./commands/team.js";
import { createPlanCommand } from "./commands/plan.js";
import { createApproveCommand, createRejectCommand } from "./commands/approve.js";
import { createStatusCommand } from "./commands/status.js";
import { createChatCommand } from "./commands/chat.js";
import { createRunCommand } from "./commands/run.js";
import { createInitCommand } from "./commands/init.js";
import { createModelsCommand } from "./commands/models.js";
import { createJobsCommand } from "./commands/jobs.js";
import { createUpdateCommand } from "./commands/update.js";
import { createSecurityCommand } from "./commands/security.js";
import { createCredentialsCommand } from "./commands/credentials.js";
import { createResetCommand } from "./commands/reset.js";
import { createTasksCommand } from "./commands/tasks.js";
import { createOverviewCommand } from "./commands/overview.js";
import { createDirectiveCommand } from "./commands/directive.js";
import { createStopCommand } from "./commands/stop.js";
import { createHistoryCommand } from "./commands/history.js";
import { createAgentsCommand } from "./commands/agents.js";
import { createAnswerCommand } from "./commands/answer.js";

const program = new Command();

program
  .name("powerplay")
  .description("Manage a team of AI agents — delegate, plan, and collaborate from your terminal")
  .version(VERSION)
  .option("-v, --verbose", "enable debug logging")
  .hook("preAction", (thisCommand) => {
    if (thisCommand.opts()["verbose"]) {
      process.env["POWERPLAY_LOG_LEVEL"] = "DEBUG";
    }
  });

program.addCommand(createConfigCommand());
program.addCommand(createTeamCommand());
program.addCommand(createPlanCommand());
program.addCommand(createApproveCommand());
program.addCommand(createRejectCommand());
program.addCommand(createStatusCommand());
program.addCommand(createChatCommand());
program.addCommand(createRunCommand());
program.addCommand(createInitCommand());
program.addCommand(createModelsCommand());
program.addCommand(createJobsCommand());
program.addCommand(createUpdateCommand());
program.addCommand(createSecurityCommand());
program.addCommand(createCredentialsCommand());
program.addCommand(createResetCommand());
program.addCommand(createTasksCommand());
program.addCommand(createOverviewCommand());
program.addCommand(createDirectiveCommand());
program.addCommand(createStopCommand());
program.addCommand(createHistoryCommand());
program.addCommand(createAgentsCommand());
program.addCommand(createAnswerCommand());

// ── Graceful Shutdown ────────────────────────────────────────────────────────

function handleShutdown(signal: string): void {
  console.error(`\nReceived ${signal}. Shutting down gracefully...`);
  // Give pending I/O operations time to complete
  setTimeout(() => {
    process.exit(0);
  }, 1000);
}

process.on("SIGINT", () => handleShutdown("SIGINT"));
process.on("SIGTERM", () => handleShutdown("SIGTERM"));

program.parse();
