#!/usr/bin/env node

import { Command } from "commander";
import { VERSION } from "@copilot-leader/core";
import { createConfigCommand } from "./commands/config.js";
import { createTeamCommand } from "./commands/team.js";
import { createPlanCommand } from "./commands/plan.js";
import {
  createApproveCommand,
  createRejectCommand,
} from "./commands/approve.js";
import { createStatusCommand } from "./commands/status.js";
import { createChatCommand } from "./commands/chat.js";
import { createRunCommand } from "./commands/run.js";
import { createInitCommand } from "./commands/init.js";

const program = new Command();

program
  .name("leader")
  .description(
    "Manage a team of AI agents — delegate, plan, and collaborate from your terminal",
  )
  .version(VERSION);

program.addCommand(createConfigCommand());
program.addCommand(createTeamCommand());
program.addCommand(createPlanCommand());
program.addCommand(createApproveCommand());
program.addCommand(createRejectCommand());
program.addCommand(createStatusCommand());
program.addCommand(createChatCommand());
program.addCommand(createRunCommand());
program.addCommand(createInitCommand());

program.parse();
