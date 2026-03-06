import { Command } from "commander";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import { resolveActiveTeam, resolveProviderOrWarn } from "../utils/resolve.js";
import { checkDirectoryTrust } from "../utils/trust.js";
import { header, success, error, info, warn, dim } from "../utils/output.js";
import { renderStream } from "../utils/stream-renderer.js";
import { createInterface } from "node:readline/promises";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  QuestionStore,
  DirectiveStore,
  SecurityManager,
  getDefaultSecurityPolicy,
  createProvider,
  type TeamConfig,
} from "@powerplay/core";

// ── Chat command────────────────────────────────────────────────────────────

export function createChatCommand(): Command {
  return new Command("chat")
    .argument("[agent]", "Agent to chat with (default: manager)")
    .description("Chat with an agent")
    .option("--no-stream", "Disable streaming (wait for full response)")
    .option("--delegate", "Run in background and exit immediately")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(
      async (
        agentName: string | undefined,
        opts: { stream: boolean; delegate?: boolean; team?: string },
      ) => {
        try {
          const config = loadEffectiveConfig();
          const providerConfig = resolveProviderOrWarn(config);
          if (!providerConfig) return;

          let team: TeamConfig | null;
          if (opts.team) {
            team = getTeamStore().findByName(opts.team);
            if (!team) {
              error(`Team "${opts.team}" not found.`);
              return;
            }
          } else {
            team = resolveActiveTeam(config, { useProjectConfig: true });
            if (!team) return;
          }

          // Resolve target agent name
          const targetAgent = agentName ?? "manager";
          const resolvedAgent = resolveAgent(team, targetAgent);
          if (!resolvedAgent) {
            error(`Agent "${targetAgent}" not found in team "${team.name}".`);
            listAvailableAgents(team);
            return;
          }

          // Background delegation
          if (opts.delegate) {
            warn("Chat mode does not support --delegate (interactive input required).");
            return;
          }

          // Check directory trust before allowing agent file access
          let trustMode: "full" | "read-only" = "full";
          if (!config.devMode) {
            const trustResult = await checkDirectoryTrust(process.cwd());
            if (!trustResult.trusted) {
              error("Directory not trusted. Use 'powerplay security trust <path>' to trust it.");
              return;
            }
            trustMode = trustResult.mode ?? "full";
          }

          // Create orchestrator for chat with full tool access
          const taskStore = new TaskStore();
          const sessionStore = new SessionStore();
          const knowledgeStore = new KnowledgeStore();
          const questionStore = new QuestionStore();
          const provider = createProvider(providerConfig);

          // Security setup: mirror run command
          const defaultPolicy = getDefaultSecurityPolicy();
          const securityPolicy = config.security ?? defaultPolicy;
          let workingDirectory = process.cwd();
          if (config.devMode) {
            const sandboxPath = config.sandboxPath
              ? resolve(config.sandboxPath)
              : resolve(process.cwd(), "sandbox");
            if (!existsSync(sandboxPath)) {
              mkdirSync(sandboxPath, { recursive: true });
            }
            workingDirectory = sandboxPath;
            dim(`Dev mode: file operations sandboxed to ${workingDirectory}`);
          }
          const policyWithCwd = {
            ...securityPolicy,
            fileSystemPolicy: {
              ...securityPolicy.fileSystemPolicy,
              workingDirectory,
            },
          };
          const securityManager = new SecurityManager({ policy: policyWithCwd });

          const directiveStore = new DirectiveStore();
          const orchestrator = new Orchestrator({
            team,
            provider,
            defaultModel: config.defaultModel,
            taskStore,
            sessionStore,
            knowledgeStore,
            directiveStore,
            securityManager,
            workingDirectory,
            trustMode,
            questionStore,
            maxQuestionsPerAgentPerTask: config.maxQuestionsPerAgentPerTask ?? 3,
          });

          await startChatLoop(team, resolvedAgent, orchestrator, opts.stream);
        } catch (err) {
          error(err instanceof Error ? err.message : String(err));
        }
      },
    );
}

// ── Chat loop ───────────────────────────────────────────────────────────────

interface ResolvedAgent {
  id: string;
  name: string;
  isManager: boolean;
}

async function startChatLoop(
  team: TeamConfig,
  agent: ResolvedAgent,
  orchestrator: Orchestrator,
  streaming: boolean,
): Promise<void> {
  header(`Chat with ${agent.name}`);
  dim(
    streaming
      ? "Commands: /exit, /switch <agent>, /status, /help"
      : "Commands: /exit, /switch <agent>, /status, /help  (streaming disabled)",
  );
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
            info(`Team: ${team.name}`);
            info(`Streaming: ${streaming ? "on" : "off"}`);
            break;

          case "help":
            dim("Available commands:");
            dim("  /exit     — End chat session");
            dim("  /switch   — Switch to another agent");
            dim("  /team     — Switch team (hint)");
            dim("  /status   — Show current chat status");
            dim("  /help     — Show this help");
            break;

          case "team":
            info(
              "Switching teams mid-chat is not supported. Use --team flag to start chat with a different team:",
            );
            info("  powerplay chat --team <name>");
            break;

          default:
            warn(`Unknown command: /${command}. Type /help for available commands.`);
        }

        continue;
      }

      // Send message to agent via orchestrator
      try {
        if (streaming) {
          // Stream response in real-time
          const stream = currentAgent.isManager
            ? orchestrator.streamChatWithManager(trimmed)
            : orchestrator.streamChatWithAgent(currentAgent.id, trimmed);
          await renderStream(stream, { prefix: currentAgent.name, showToolCalls: false });
        } else {
          // Non-streaming: wait for full response
          let response: string;
          if (currentAgent.isManager) {
            response = await orchestrator.chatWithManager(trimmed);
          } else {
            response = await orchestrator.chatWithAgent(currentAgent.id, trimmed);
          }
          console.log(`${currentAgent.name}: ${response}`);
        }
      } catch (chatErr) {
        error(`Chat error: ${chatErr instanceof Error ? chatErr.message : String(chatErr)}`);
      }

      console.log();
    }
  } finally {
    rl.close();
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function resolveAgent(team: TeamConfig, name: string): ResolvedAgent | undefined {
  // Check if asking for manager
  if (
    name === "manager" ||
    team.manager.name.toLowerCase() === name.toLowerCase() ||
    team.manager.role.id.toLowerCase() === name.toLowerCase()
  ) {
    return {
      id: team.manager.id,
      name: team.manager.name,
      isManager: true,
    };
  }

  // Search members
  for (const member of team.members) {
    const agent = member.agent;
    if (
      agent.name.toLowerCase() === name.toLowerCase() ||
      agent.role.id.toLowerCase() === name.toLowerCase() ||
      agent.role.title.toLowerCase() === name.toLowerCase()
    ) {
      return {
        id: agent.id,
        name: agent.name,
        isManager: false,
      };
    }
  }

  return undefined;
}

function listAvailableAgents(team: TeamConfig): void {
  dim("Available agents:");
  dim(`  manager — ${team.manager.name}`);
  for (const member of team.members) {
    dim(`  ${member.agent.role.id} — ${member.agent.name}`);
  }
}
