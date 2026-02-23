#!/usr/bin/env node

import { Command } from "commander";
import { VERSION } from "@copilot-leader/core";

const program = new Command();

program
  .name("leader")
  .description("Manage a team of AI agents — delegate, plan, and collaborate from your terminal")
  .version(VERSION);

program
  .command("team")
  .description("Manage your agent team")
  .action(() => {
    console.log("Team management coming soon. Use: leader team create | list | show | edit | delete");
  });

program
  .command("chat [agent]")
  .description("Chat with an agent (defaults to team leader)")
  .action((agent?: string) => {
    console.log(`Chat with ${agent ?? "leader"} coming soon.`);
  });

program
  .command("plan <objective>")
  .description("Ask the leader to decompose an objective into tasks")
  .action((objective: string) => {
    console.log(`Planning: "${objective}" — coming soon.`);
  });

program
  .command("status")
  .description("Show team and task status dashboard")
  .action(() => {
    console.log("Status dashboard coming soon.");
  });

program
  .command("approve [taskId]")
  .description("Approve a pending plan or task")
  .action((taskId?: string) => {
    console.log(`Approve ${taskId ?? "pending items"} — coming soon.`);
  });

program
  .command("run [taskId]")
  .description("Execute approved tasks")
  .action((taskId?: string) => {
    console.log(`Run ${taskId ?? "all approved tasks"} — coming soon.`);
  });

program
  .command("init")
  .description("AI-assisted onboarding — set up your team interactively")
  .action(() => {
    console.log("Onboarding wizard coming soon.");
  });

program.parse();
