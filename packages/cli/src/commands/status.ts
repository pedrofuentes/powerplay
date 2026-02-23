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

  // Task status — attempt to load from orchestrator if available
  displayTaskStatus(team);
}

function displayTaskStatus(team: SerializedTeamConfig): void {
  // Try to get tasks from the orchestrator
  try {
    // Synchronous check — the orchestrator may not be loaded yet
    header("Tasks");

    // Since orchestrator is Phase 2 (parallel), show a placeholder
    dim("No active tasks. Run: leader plan <objective>");
    console.log();

    // Show status legend
    dim("Status legend:");
    const statuses = [
      "pending",
      "planned",
      "approved",
      "in_progress",
      "review",
      "completed",
      "rejected",
    ];
    for (const s of statuses) {
      console.log(`  ${formatTaskStatus(s)}`);
    }
    console.log();

    // Show example progress bar
    dim("Progress: " + progressBar(0, 0));
  } catch {
    warn("Could not load task status.");
  }
}
