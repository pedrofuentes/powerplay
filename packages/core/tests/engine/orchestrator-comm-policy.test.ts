import { describe, it, expect, beforeEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";

// ── Mock @anthropic-ai/sdk ──────────────────────────────────────────────────

const mockCreate = vi.fn();
const mockStream = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: class MockAnthropic {
      messages = {
        create: mockCreate,
        stream: mockStream,
      };
    },
  };
});

// Must import after vi.mock
import { Orchestrator } from "../../src/engine/orchestrator.js";
import type { CommunicationPolicy } from "../../src/security/communication-policy.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeManagerDef(): AgentDefinition {
  return {
    id: "leader-1",
    name: "Team Leader",
    role: {
      id: "role-leader",
      title: "Team Leader",
      domain: "management",
      responsibilities: ["coordinate team"],
      systemPrompt: "You are a team manager.",
    },
    skills: [{ name: "project-management", level: "senior", description: "PM expertise" }],
    personality: "Organized",
    tools: ["create_task", "assign_task"],
    model: "claude-sonnet",
  };
}

function makeMemberDef(id: string, name: string, domain = "engineering"): AgentDefinition {
  return {
    id,
    name,
    role: {
      id: `role-${id}`,
      title: name,
      domain,
      responsibilities: ["write code"],
      systemPrompt: `You are ${name}.`,
    },
    skills: [{ name: "typescript", level: "senior", description: "TS expertise" }],
    personality: "Helpful",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
  };
}

function makeTeamConfig(): TeamConfig {
  const now = new Date();
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeManagerDef(),
    members: [
      { agent: makeMemberDef("dev-1", "Frontend Dev"), status: "idle" },
      { agent: makeMemberDef("dev-2", "Backend Dev"), status: "idle" },
      { agent: makeMemberDef("architect", "Architect", "architecture"), status: "idle" },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function makeTextResponse(text: string) {
  return {
    id: "msg-123",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

function makeToolUseResponse(
  calls: Array<{ name: string; input: Record<string, unknown> }>,
  text = "",
) {
  const content: Array<Record<string, unknown>> = [];
  if (text) {
    content.push({ type: "text", text });
  }
  for (let i = 0; i < calls.length; i++) {
    content.push({
      type: "tool_use",
      id: `tool-call-${i}`,
      name: calls[i].name,
      input: calls[i].input,
    });
  }
  return {
    id: "msg-456",
    content,
    stop_reason: "tool_use",
    usage: { input_tokens: 150, output_tokens: 75 },
  };
}

/** Extract the JSON payload from the orchestrator's wrapped tool result format: "Tool name (id: ...): {json}" */
function extractToolResultJson(wrappedResult: string): Record<string, unknown> {
  const match = wrappedResult.match(/\):\s*([\s\S]*)$/);
  if (!match) throw new Error(`Cannot extract JSON from tool result: ${wrappedResult}`);
  return JSON.parse(match[1]) as Record<string, unknown>;
}

function prepareTask(orchestrator: Orchestrator, agentId: string, title = "Build UI") {
  const board = orchestrator.getTaskBoard();
  board.createTask({
    title,
    description: `Work on ${title}`,
    createdBy: "leader-1",
    dependencies: [],
  });
  const task = board.listTasks().find((t) => t.title === title)!;
  board.assignTask(task.id, agentId);
  board.transition(task.id, "planned");
  board.transition(task.id, "approved");
  board.transition(task.id, "in_progress");
  return task;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Communication policy enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── No policy (backward compatible) ─────────────────────────────────────

  describe("no policy (default)", () => {
    it("allows all send_message calls when no policy is set", async () => {
      const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-2", content: "Hello", type: "chat" } },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done"));

      await orchestrator.runTask(task.id);

      const messages = bus.getMessagesFor("dev-2");
      expect(messages).toHaveLength(1);
      expect(messages[0].from).toBe("dev-1");
    });

    it("allows all start_conversation calls when no policy is set", async () => {
      const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
      const task = prepareTask(orchestrator, "dev-1");

      let conversationResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "start_conversation",
              input: { to: "dev-2", topic: "API design", message: "Let's discuss" },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            // Capture the tool result sent back to the agent
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              conversationResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(conversationResult);
      expect(parsed.success).toBe(true);
    });
  });

  // ── allowedPairs ────────────────────────────────────────────────────────

  describe("allowedPairs policy", () => {
    it("allows send_message for permitted pairs", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-2", content: "Hello", type: "chat" } },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done"));

      await orchestrator.runTask(task.id);

      const messages = bus.getMessagesFor("dev-2");
      expect(messages).toHaveLength(1);
      expect(messages[0].from).toBe("dev-1");
    });

    it("blocks send_message for unpermitted pairs", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "send_message",
              input: { to: "architect", content: "Hello", type: "chat" },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");

      // Message should NOT have been published
      const messages = bus.getMessagesFor("architect");
      expect(messages).toHaveLength(0);
    });

    it("treats pairs as directional (A:B does not allow B:A)", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      // dev-2 sends to dev-1 — NOT in allowedPairs
      const task = prepareTask(orchestrator, "dev-2", "Backend work");
      const bus = orchestrator.getMessageBus();

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-1", content: "Reverse", type: "chat" } },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");

      const messages = bus.getMessagesFor("dev-1");
      expect(messages).toHaveLength(0);
    });

    it("blocks start_conversation for unpermitted pairs", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "start_conversation",
              input: { to: "architect", topic: "Design", message: "Let's talk" },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");
    });

    it("allows start_conversation for permitted pairs", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:architect"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "start_conversation",
              input: { to: "architect", topic: "Design", message: "Let's talk" },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(true);
      expect(parsed.conversationId).toBeDefined();
    });
  });

  // ── requireManagerRelay ─────────────────────────────────────────────────

  describe("requireManagerRelay policy", () => {
    it("allows messages to the manager", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: true,
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "send_message",
              input: { to: "leader-1", content: "Status update", type: "chat" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done"));

      await orchestrator.runTask(task.id);

      const messages = bus.getMessagesFor("leader-1");
      expect(messages).toHaveLength(1);
      expect(messages[0].from).toBe("dev-1");
    });

    it("allows messages from the manager", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: true,
      };
      const team = makeTeamConfig();
      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        communicationPolicy: policy,
      });

      // Directly publish a message from manager to test — the manager
      // uses its own tool path, but we can verify via the message bus.
      // For this test, we simulate an agent task where the manager ID is the sender.
      // Since manager doesn't run tasks like agents, we'll test by adding manager as a member.
      const teamWithManagerAsMember: TeamConfig = {
        ...team,
        members: [
          ...team.members,
          { agent: { ...team.manager, tools: ["read_file"] }, status: "idle" },
        ],
      };

      const orchWithMgr = new Orchestrator({
        team: teamWithManagerAsMember,
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchWithMgr, "leader-1", "Manager task");
      const bus = orchWithMgr.getMessageBus();

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "send_message",
              input: { to: "dev-1", content: "Do this work", type: "chat" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done"));

      await orchWithMgr.runTask(task.id);

      const messages = bus.getMessagesFor("dev-1");
      expect(messages).toHaveLength(1);
      expect(messages[0].from).toBe("leader-1");
    });

    it("blocks direct agent-to-agent messages when relay required", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: true,
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-2", content: "Direct", type: "chat" } },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");

      const messages = bus.getMessagesFor("dev-2");
      expect(messages).toHaveLength(0);
    });

    it("blocks start_conversation between non-manager agents", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: true,
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "start_conversation",
              input: { to: "dev-2", topic: "API", message: "Let's discuss" },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");
    });
  });

  // ── Both policies combined ──────────────────────────────────────────────

  describe("allowedPairs + requireManagerRelay combined", () => {
    it("allowedPairs takes precedence — allows listed non-manager pair", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: true,
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-2", content: "Override", type: "chat" } },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done"));

      await orchestrator.runTask(task.id);

      const messages = bus.getMessagesFor("dev-2");
      expect(messages).toHaveLength(1);
    });

    it("blocks pairs not in allowedPairs even if manager involved", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: true,
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "send_message",
              input: { to: "leader-1", content: "To manager", type: "chat" },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");
    });
  });

  // ── help_request respects policy ────────────────────────────────────────

  describe("help_request respects policy", () => {
    it("blocks help_request to non-allowed agent", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:dev-2"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "send_message",
              input: {
                to: "architect",
                content: "Help me with design",
                type: "help_request",
              },
            },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");

      // No messages should have been published
      const messages = bus.getMessagesFor("architect");
      expect(messages).toHaveLength(0);
    });

    it("allows help_request to allowed agent", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: ["dev-1:architect"],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "send_message",
              input: {
                to: "architect",
                content: "Help with design",
                type: "help_request",
              },
            },
          ]),
        )
        // Architect's help response
        .mockResolvedValueOnce(makeTextResponse("Use repository pattern."))
        // dev-1 continues
        .mockResolvedValueOnce(makeTextResponse("Done, thanks."));

      await orchestrator.runTask(task.id);

      // Should have 3 calls: dev-1 request, architect help, dev-1 continue
      expect(mockCreate).toHaveBeenCalledTimes(3);
    });
  });

  // ── Empty allowedPairs blocks all ───────────────────────────────────────

  describe("edge cases", () => {
    it("empty allowedPairs array blocks all communication", async () => {
      const policy: CommunicationPolicy = {
        allowedPairs: [],
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");

      let toolResult = "";
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-2", content: "Hello", type: "chat" } },
          ]),
        )
        .mockImplementationOnce(
          async (params: { messages: Array<{ role: string; content: string }> }) => {
            const lastMsg = params.messages[params.messages.length - 1];
            if (typeof lastMsg.content === "string") {
              toolResult = lastMsg.content;
            }
            return makeTextResponse("Done");
          },
        );

      await orchestrator.runTask(task.id);

      const parsed = extractToolResultJson(toolResult);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Communication not allowed");
    });

    it("policy with only requireManagerRelay=false allows all (same as no policy)", async () => {
      const policy: CommunicationPolicy = {
        requireManagerRelay: false,
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        communicationPolicy: policy,
      });
      const task = prepareTask(orchestrator, "dev-1");
      const bus = orchestrator.getMessageBus();

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "send_message", input: { to: "dev-2", content: "Hello", type: "chat" } },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done"));

      await orchestrator.runTask(task.id);

      const messages = bus.getMessagesFor("dev-2");
      expect(messages).toHaveLength(1);
    });
  });
});
