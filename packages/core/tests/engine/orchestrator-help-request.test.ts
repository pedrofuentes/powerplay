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

describe("Mid-task help requests", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("help_request triggers recipient agent execution and returns response", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          // dev-1 asks architect for help
          return makeToolUseResponse([
            {
              name: "send_message",
              input: {
                to: "architect",
                content: "How should I structure the API endpoints?",
                type: "help_request",
              },
            },
          ]);
        }
        if (callCount === 2) {
          // This is the architect responding to the help request
          const lastMsg = params.messages[params.messages.length - 1].content;
          expect(lastMsg).toContain("How should I structure the API endpoints?");
          return makeTextResponse("Use RESTful conventions with /api/v1/ prefix.");
        }
        // dev-1 continues with the answer
        return makeTextResponse("Done, implemented RESTful API.");
      },
    );

    await orchestrator.runTask(task.id);

    // Should have been called 3 times: dev-1 first call, architect help, dev-1 continue
    expect(callCount).toBe(3);
  });

  it("help response is returned to requesting agent as tool result", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let toolResultSentBack = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "send_message",
              input: {
                to: "architect",
                content: "What pattern should I use?",
                type: "help_request",
              },
            },
          ]);
        }
        if (callCount === 2) {
          // Architect responds
          return makeTextResponse("Use the repository pattern.");
        }
        // dev-1 gets the response
        toolResultSentBack = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    expect(toolResultSentBack).toContain("Use the repository pattern");
    expect(toolResultSentBack).toContain("architect");
  });

  it("help response is published to MessageBus for audit trail", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const bus = orchestrator.getMessageBus();

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return makeToolUseResponse([
          {
            name: "send_message",
            input: {
              to: "dev-2",
              content: "Help me with database schema",
              type: "help_request",
            },
          },
        ]);
      }
      if (callCount === 2) {
        return makeTextResponse("Use normalized tables.");
      }
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // Check MessageBus has both the request and response
    const allMessages = bus.getMessagesFor("dev-2");
    const helpRequest = allMessages.find((m) => m.type === "help_request");
    expect(helpRequest).toBeDefined();
    expect(helpRequest!.from).toBe("dev-1");

    const helpResponse = bus.getMessagesFor("dev-1").find((m) => m.type === "help_response");
    expect(helpResponse).toBeDefined();
    expect(helpResponse!.from).toBe("dev-2");
    expect(helpResponse!.content).toContain("Use normalized tables");
  });

  it("help request respects message rate limits", async () => {
    orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      maxMessagesPerAgentPerTask: 1,
    });
    const task = prepareTask(orchestrator, "dev-1");

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        // First message (uses up the limit)
        return makeToolUseResponse([
          { name: "send_message", input: { to: "dev-2", content: "Hello", type: "chat" } },
        ]);
      }
      if (callCount === 2) {
        // Second message (help request, should be rate-limited)
        return makeToolUseResponse([
          {
            name: "send_message",
            input: { to: "architect", content: "Help?", type: "help_request" },
          },
        ]);
      }
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // The help request should have been rate-limited
    const bus = orchestrator.getMessageBus();
    const helpRequests = bus.getMessagesFor("architect").filter((m) => m.type === "help_request");
    expect(helpRequests).toHaveLength(0);
  });

  it("non-existent recipient returns error", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let toolResult = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "send_message",
              input: {
                to: "nonexistent-agent",
                content: "Help!",
                type: "help_request",
              },
            },
          ]);
        }
        toolResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    expect(toolResult).toContain("not found");
  });

  it("help request includes requester context (name, role)", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let architectPrompt = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "send_message",
              input: {
                to: "architect",
                content: "What framework should I use?",
                type: "help_request",
              },
            },
          ]);
        }
        if (callCount === 2) {
          architectPrompt = params.messages[params.messages.length - 1].content;
          return makeTextResponse("Use Next.js.");
        }
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    // Architect should see who is asking
    expect(architectPrompt).toContain("dev-1");
    expect(architectPrompt).toContain("Frontend Dev");
  });
});
