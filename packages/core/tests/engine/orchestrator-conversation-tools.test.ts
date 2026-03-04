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
    skills: [{ name: "project-management", level: "senior", description: "PM" }],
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
    skills: [{ name: "typescript", level: "senior", description: "TS" }],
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

describe("Orchestrator conversation tools", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("start_conversation tool creates a conversation and returns id", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let toolResult = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "start_conversation",
              input: {
                to: "architect",
                topic: "API design discussion",
                message: "How should we structure the REST endpoints?",
              },
            },
          ]);
        }
        // Get the tool result from the previous messages
        toolResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    // Extract JSON from tool result string
    const jsonMatch = toolResult.match(/\{.*\}/s);
    expect(jsonMatch).toBeTruthy();
    const parsed = JSON.parse(jsonMatch![0]);
    expect(parsed.success).toBe(true);
    expect(parsed.conversationId).toBeTruthy();
    expect(parsed.status).toBe("started");
  });

  it("check_conversations tool returns agent's conversations", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let checkResult = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          // First, start a conversation
          return makeToolUseResponse([
            {
              name: "start_conversation",
              input: {
                to: "dev-2",
                topic: "DB schema",
                message: "Let's discuss the schema",
              },
            },
          ]);
        }
        if (callCount === 2) {
          // Then check conversations
          return makeToolUseResponse([{ name: "check_conversations", input: {} }]);
        }
        checkResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    const jsonMatch = checkResult.match(/\{.*\}/s);
    expect(jsonMatch).toBeTruthy();
    const parsed = JSON.parse(jsonMatch![0]);
    expect(parsed.success).toBe(true);
    expect(parsed.conversations).toBeDefined();
    expect(parsed.conversations.length).toBeGreaterThanOrEqual(1);
  });

  it("get_conversation tool returns conversation details", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let convId = "";
    let getResult = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "start_conversation",
              input: {
                to: "architect",
                topic: "Architecture review",
                message: "Let's review the architecture",
              },
            },
          ]);
        }
        if (callCount === 2) {
          // Extract conversation ID from previous response
          const prevMsg = params.messages[params.messages.length - 1].content;
          const match = prevMsg.match(/"conversationId":"([^"]+)"/);
          convId = match ? match[1] : "";
          return makeToolUseResponse([
            { name: "get_conversation", input: { conversationId: convId } },
          ]);
        }
        getResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    const jsonMatch = getResult.match(/\{.*\}/s);
    expect(jsonMatch).toBeTruthy();
    const parsed = JSON.parse(jsonMatch![0]);
    expect(parsed.success).toBe(true);
    expect(parsed.conversation).toBeDefined();
    expect(parsed.conversation.topic).toBe("Architecture review");
    expect(parsed.conversation.turns.length).toBeGreaterThanOrEqual(1);
  });

  it("end_conversation tool completes a conversation", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let endResult = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "start_conversation",
              input: {
                to: "dev-2",
                topic: "Quick question",
                message: "What's the DB status?",
              },
            },
          ]);
        }
        if (callCount === 2) {
          const prevMsg = params.messages[params.messages.length - 1].content;
          const match = prevMsg.match(/"conversationId":"([^"]+)"/);
          const convId = match ? match[1] : "";
          return makeToolUseResponse([
            { name: "end_conversation", input: { conversationId: convId } },
          ]);
        }
        endResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    const jsonMatch = endResult.match(/\{.*\}/s);
    expect(jsonMatch).toBeTruthy();
    const parsed = JSON.parse(jsonMatch![0]);
    expect(parsed.success).toBe(true);
    expect(parsed.status).toBe("completed");
  });

  it("start_conversation with invalid agent returns error", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let toolResult = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          return makeToolUseResponse([
            {
              name: "start_conversation",
              input: {
                to: "nonexistent",
                topic: "Test",
                message: "Hello",
              },
            },
          ]);
        }
        toolResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    const jsonMatch = toolResult.match(/\{.*\}/s);
    expect(jsonMatch).toBeTruthy();
    const parsed = JSON.parse(jsonMatch![0]);
    expect(parsed.success).toBe(false);
    expect(parsed.error).toContain("not found");
  });

  it("collaboration context mentions conversation tools", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let systemPrompt = "";
    let callCount = 0;
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        callCount++;
        if (callCount === 1) {
          // Capture the full prompt which includes collaboration context
          systemPrompt = params.messages[0].content;
        }
        return makeTextResponse("Done");
      },
    );

    await orchestrator.runTask(task.id);

    expect(systemPrompt).toContain("start_conversation");
  });
});
