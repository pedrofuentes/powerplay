import { Command } from "commander";
import {
  loadConfig,
  loadTeamFile,
  type SerializedTeamConfig,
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
import { TaskStore, type Task } from "@copilot-leader/core";

// ── Status command ──────────────────────────────────────────────────────────

export function createStatusCommand(): Command {
  return new Command("status")
    .description("Show team and task status")
    .action(async () => {
      try {
        const config = loadConfig();
        const teamName = config.defaultTeam;

        if (!teamName) {
          warn("No active team. Run: leader team use <name>");
          return;
        }

        const team = loadTeamFile(teamName);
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

function displayStatus(team: SerializedTeamConfig): void {
  // Team overview
  header(`Team: ${team.name}`);

  const leader = team.leader as Record<string, unknown>;
  const memberCount = (team.members?.length ?? 0) + 1; // +1 for leader
  info(`Agents: ${memberCount}`);
  info(`Created: ${new Date(team.createdAt).toLocaleString()}`);
  console.log();

  // Agent table
  header("Agents");
  const agentHeaders = ["Agent", "Role", "Status", "Current Task"];
  const agentRows: string[][] = [];

  // Leader row
  const leaderRole = leader["role"] as Record<string, unknown>;
  agentRows.push([
    agentStatus(String(leader["name"] ?? "Leader"), "active"),
    String(leaderRole?.["title"] ?? "Leader"),
    "active",
    "—",
  ]);

  // Member rows
  for (const member of team.members ?? []) {
    const agent = member["agent"] as Record<string, unknown>;
    const role = agent?.["role"] as Record<string, unknown>;
    const status = String(member["status"] ?? "idle");
    const currentTask = (member["currentTask"] as string) ?? "—";

    agentRows.push([
      agentStatus(String(agent?.["name"] ?? "Agent"), status, undefined),
      String(role?.["title"] ?? "Unknown"),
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
    dim("No active tasks. Run: leader plan <objective>");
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
