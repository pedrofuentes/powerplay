import { Command } from "commander";
import {
  loadConfig,
  getTeamStore,
} from "../utils/config.js";
import {
  header,
  error,
  info,
  warn,
  dim,
  table,
  agentStatus,
  taskStatus as formatTaskStatus,
  progressBar,
} from "../utils/output.js";
import { TaskStore, type Task, type TeamConfig } from "@powerplay/core";

// ── Status command ──────────────────────────────────────────────────────────

export function createStatusCommand(): Command {
  return new Command("status")
    .description("Show team and task status")
    .action(async () => {
      try {
        const config = loadConfig();
        const teamName = config.defaultTeam;

        if (!teamName) {
          warn("No active team. Run: powerplay team use <name>");
          return;
        }

        const team = getTeamStore().findByName(teamName);
        if (!team) {
          error(`Team "${teamName}" not found.`);
          return;
        }

        displayStatus(team);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Display helpers ─────────────────────────────────────────────────────────

function displayStatus(team: TeamConfig): void {
  // Team overview
  header(`Team: ${team.name}`);

  const memberCount = team.members.length + 1; // +1 for manager
  info(`Agents: ${memberCount}`);
  info(`Created: ${team.createdAt.toLocaleString()}`);
  console.log();

  // Agent table
  header("Agents");
  const agentHeaders = ["Agent", "Role", "Status", "Current Task"];
  const agentRows: string[][] = [];

  // Manager row
  agentRows.push([
    agentStatus(team.manager.name, "active"),
    team.manager.role.title,
    "active",
    "—",
  ]);

  // Member rows
  for (const member of team.members) {
    const status = member.status;
    const currentTask = member.currentTask ?? "—";

    agentRows.push([
      agentStatus(member.agent.name, status, undefined),
      member.agent.role.title,
      status,
      currentTask,
    ]);
  }

  table(agentHeaders, agentRows);
  console.log();

  // Task status from persistent store
  displayTaskStatus();
}

function displayTaskStatus(): void {
  header("Tasks");

  const taskStore = new TaskStore();
  const tasks = taskStore.list();

  if (tasks.length === 0) {
    dim("No active tasks. Run: powerplay plan <objective>");
    console.log();
    return;
  }

  // Count tasks by status
  const statusCounts: Record<string, number> = {};
  for (const t of tasks) {
    statusCounts[t.status] = (statusCounts[t.status] ?? 0) + 1;
  }

  const completed = statusCounts["completed"] ?? 0;
  const total = tasks.length;

  info(`Total: ${total} | Completed: ${completed}`);
  dim(`Progress: ${progressBar(completed, total)}`);
  console.log();

  // Task table
  const taskHeaders = ["ID", "Task", "Status", "Assignee", "Priority"];
  const taskRows = tasks.map((t: Task) => [
    t.id.slice(0, 8),
    t.title.length > 40 ? t.title.slice(0, 37) + "..." : t.title,
    formatTaskStatus(t.status),
    t.assignee ?? "unassigned",
    t.priority ?? "medium",
  ]);

  table(taskHeaders, taskRows);
  console.log();
}
