import { Command } from "commander";
import { loadConfig, loadTeamFile, getApiKey } from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../utils/output.js";
import { createInterface } from "node:readline/promises";
import {
  Orchestrator,
  TaskStore,
  type TeamConfig,
} from "@copilot-leader/core";

// ── Chat command ────────────────────────────────────────────────────────────

export function createChatCommand(): Command {
  return new Command("chat")
    .argument("[agent]", "Agent to chat with (default: leader)")
    .description("Chat with an agent")
    .action(async (agentName?: string) => {
      try {
        // Validate API key
        let apiKey: string;
        try {
          apiKey = getApiKey();
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: leader config set anthropic-key <key>",
          );
          return;
        }

        // Load active team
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

        // Resolve target agent name
        const targetAgent = agentName ?? "leader";
        const resolvedAgent = resolveAgent(team, targetAgent);
        if (!resolvedAgent) {
          error(`Agent "${targetAgent}" not found in team "${teamName}".`);
          listAvailableAgents(team);
          return;
        }

        // Create orchestrator for chat
        const taskStore = new TaskStore();
        const orchestrator = new Orchestrator({
          team: team as unknown as TeamConfig,
          apiKey,
          taskStore,
        });

        await startChatLoop(team, resolvedAgent, orchestrator);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Chat loop ───────────────────────────────────────────────────────────────

interface ResolvedAgent {
  id: string;
  name: string;
  isLeader: boolean;
}

async function startChatLoop(
  team: ReturnType<typeof loadTeamFile>,
  agent: ResolvedAgent,
  orchestrator: Orchestrator,
): Promise<void> {
  header(`Chat with ${agent.name}`);
  dim("Commands: /exit, /switch <agent>, /status, /help");
  console.log();

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let currentAgent = agent;

  try {
    while (true) {
      const input = await rl.question(`you → ${currentAgent.name}: `);
      const trimmed = input.trim();

      if (!trimmed) continue;

      // Handle slash commands
      if (trimmed.startsWith("/")) {
        const [command, ...args] = trimmed.slice(1).split(" ");

        switch (command) {
          case "exit":
          case "quit":
            info("Ending chat session.");
            return;

          case "switch": {
            const switchTo = args.join(" ").trim();
            if (!switchTo) {
              warn("Usage: /switch <agent-name>");
              listAvailableAgents(team);
              break;
            }
            const newAgent = resolveAgent(team, switchTo);
            if (!newAgent) {
              error(`Agent "${switchTo}" not found.`);
              listAvailableAgents(team);
            } else {
              currentAgent = newAgent;
              success(`Switched to ${currentAgent.name}.`);
            }
            break;
          }

          case "status":
            info(`Chatting with: ${currentAgent.name}`);
            info(`Team: ${team?.name ?? "Unknown"}`);
            break;

          case "help":
            dim("Available commands:");
            dim("  /exit     — End chat session");
            dim("  /switch   — Switch to another agent");
            dim("  /status   — Show current chat status");
            dim("  /help     — Show this help");
            break;

          default:
            warn(`Unknown command: /${command}. Type /help for available commands.`);
        }

        continue;
      }

      // Send message to agent via orchestrator
      try {
        let response: string;
        if (currentAgent.isLeader) {
          response = await orchestrator.chatWithLeader(trimmed);
        } else {
          response = await orchestrator.chatWithAgent(currentAgent.id, trimmed);
        }
        console.log(`${currentAgent.name}: ${response}`);
      } catch (chatErr) {
        error(
          `Chat error: ${chatErr instanceof Error ? chatErr.message : String(chatErr)}`,
        );
      }

      console.log();
    }
  } finally {
    rl.close();
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function resolveAgent(
  team: ReturnType<typeof loadTeamFile>,
  name: string,
): ResolvedAgent | undefined {
  if (!team) return undefined;

  const leader = team.leader as Record<string, unknown>;
  const leaderRole = leader["role"] as Record<string, unknown> | undefined;

  // Check if asking for leader
  if (
    name === "leader" ||
    String(leader["name"] ?? "").toLowerCase() === name.toLowerCase() ||
    String(leaderRole?.["id"] ?? "").toLowerCase() === name.toLowerCase()
  ) {
    return {
      id: String(leader["id"] ?? "leader"),
      name: String(leader["name"] ?? leaderRole?.["title"] ?? "Leader"),
      isLeader: true,
    };
  }

  // Search members
  for (const member of (team.members ?? []) as Record<string, unknown>[]) {
    const agent = member["agent"] as Record<string, unknown>;
    if (!agent) continue;

    const role = agent["role"] as Record<string, unknown> | undefined;
    const agentName = String(agent["name"] ?? "").toLowerCase();
    const agentRoleId = String(role?.["id"] ?? "").toLowerCase();
    const agentRoleTitle = String(role?.["title"] ?? "").toLowerCase();

    if (
      agentName === name.toLowerCase() ||
      agentRoleId === name.toLowerCase() ||
      agentRoleTitle === name.toLowerCase()
    ) {
      return {
        id: String(agent["id"] ?? ""),
        name: String(agent["name"] ?? role?.["title"] ?? "Agent"),
        isLeader: false,
      };
    }
  }

  return undefined;
}

function listAvailableAgents(team: ReturnType<typeof loadTeamFile>): void {
  if (!team) return;

  const leader = team.leader as Record<string, unknown>;
  const leaderRole = leader["role"] as Record<string, unknown> | undefined;
  dim("Available agents:");
  dim(
    `  leader — ${String(leader["name"] ?? leaderRole?.["title"] ?? "Leader")}`,
  );
  for (const member of (team.members ?? []) as Record<string, unknown>[]) {
    const agent = member["agent"] as Record<string, unknown>;
    if (!agent) continue;
    const role = agent["role"] as Record<string, unknown>;
    dim(
      `  ${String(role?.["id"] ?? "unknown")} — ${String(agent["name"] ?? role?.["title"] ?? "Agent")}`,
    );
  }
}
