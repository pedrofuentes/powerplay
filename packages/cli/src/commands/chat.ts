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

        // Resolve target agent
        const targetAgent = agentName ?? "leader";
        const resolvedAgent = resolveAgent(team, targetAgent);
        if (!resolvedAgent) {
          error(`Agent "${targetAgent}" not found in team "${teamName}".`);
          listAvailableAgents(team);
          return;
        }

        // Attempt to use AgentExecutor from core (Phase 2)
        let agentExecutor: AgentChatInterface | undefined;
        try {
          const core = await import("@copilot-leader/core");
          if ("AgentExecutor" in core) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const AgentExecutorClass = (core as any).AgentExecutor;
            agentExecutor = new AgentExecutorClass({
              agent: resolvedAgent,
              apiKey,
            }) as AgentChatInterface;
          }
        } catch {
          // AgentExecutor not available yet
        }

        await startChatLoop(team, resolvedAgent, agentExecutor);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Types ───────────────────────────────────────────────────────────────────

interface AgentChatInterface {
  chat(message: string): Promise<string>;
}

// ── Chat loop ───────────────────────────────────────────────────────────────

async function startChatLoop(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  team: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  agent: any,
  executor?: AgentChatInterface,
): Promise<void> {
  const agentName = String(agent["name"] ?? agent["role"]?.["title"] ?? "Agent");

  header(`Chat with ${agentName}`);
  dim("Commands: /exit, /switch <agent>, /status, /help");
  console.log();

  if (!executor) {
    warn(
      "AgentExecutor not available yet (Phase 2). Running in echo mode — messages are not sent to AI.",
    );
    console.log();
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let currentAgent = agent;
  let currentExecutor = executor;
  let currentName = agentName;

  try {
    while (true) {
      const input = await rl.question(`you → ${currentName}: `);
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
              currentName = String(
                currentAgent["name"] ??
                  currentAgent["role"]?.["title"] ??
                  "Agent",
              );
              currentExecutor = undefined; // Would need to create new executor
              success(`Switched to ${currentName}.`);
            }
            break;
          }

          case "status":
            info(`Chatting with: ${currentName}`);
            info(`Team: ${String(team["name"] ?? "Unknown")}`);
            dim(
              `Executor: ${currentExecutor ? "active" : "not available (echo mode)"}`,
            );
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

      // Send message to agent
      if (currentExecutor) {
        try {
          const response = await currentExecutor.chat(trimmed);
          console.log(`${currentName}: ${response}`);
        } catch (chatErr) {
          error(
            `Chat error: ${chatErr instanceof Error ? chatErr.message : String(chatErr)}`,
          );
        }
      } else {
        // Echo mode — no AI backend
        dim(
          `[${currentName} received your message. AI responses require the AgentExecutor module (Phase 2).]`,
        );
      }

      console.log();
    }
  } finally {
    rl.close();
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveAgent(team: any, name: string): Record<string, unknown> | undefined {
  const leader = team["leader"] as Record<string, unknown>;

  // Check if asking for leader
  if (
    name === "leader" ||
    String(leader["name"]).toLowerCase() === name.toLowerCase() ||
    String((leader["role"] as Record<string, unknown>)?.["id"]).toLowerCase() ===
      name.toLowerCase()
  ) {
    return leader;
  }

  // Search members
  for (const member of (team["members"] ?? []) as Record<string, unknown>[]) {
    const agent = member["agent"] as Record<string, unknown>;
    if (!agent) continue;

    const agentName = String(agent["name"] ?? "").toLowerCase();
    const agentRoleId = String(
      (agent["role"] as Record<string, unknown>)?.["id"] ?? "",
    ).toLowerCase();
    const agentRoleTitle = String(
      (agent["role"] as Record<string, unknown>)?.["title"] ?? "",
    ).toLowerCase();

    if (
      agentName === name.toLowerCase() ||
      agentRoleId === name.toLowerCase() ||
      agentRoleTitle === name.toLowerCase()
    ) {
      return agent;
    }
  }

  return undefined;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function listAvailableAgents(team: any): void {
  const leader = team["leader"] as Record<string, unknown>;
  dim("Available agents:");
  dim(
    `  leader — ${String(leader["name"] ?? (leader["role"] as Record<string, unknown>)?.["title"] ?? "Leader")}`,
  );
  for (const member of (team["members"] ?? []) as Record<string, unknown>[]) {
    const agent = member["agent"] as Record<string, unknown>;
    if (!agent) continue;
    const role = agent["role"] as Record<string, unknown>;
    dim(
      `  ${String(role?.["id"] ?? "unknown")} — ${String(agent["name"] ?? role?.["title"] ?? "Agent")}`,
    );
  }
}
