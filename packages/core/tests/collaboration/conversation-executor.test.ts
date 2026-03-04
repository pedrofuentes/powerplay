import { describe, it, expect, beforeEach, vi } from "vitest";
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
import { AgentExecutor } from "../../src/engine/executor.js";
import { ConversationManager } from "../../src/collaboration/conversation-manager.js";
import { ConversationExecutor } from "../../src/collaboration/conversation-executor.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeAgent(id: string, name: string): AgentDefinition {
  return {
    id,
    name,
    role: {
      id: `role-${id}`,
      title: name,
      domain: "engineering",
      responsibilities: ["write code"],
      systemPrompt: `You are ${name}.`,
    },
    skills: [{ name: "typescript", level: "senior", description: "TS" }],
    personality: "Helpful",
    tools: [],
    model: "claude-sonnet",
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

// ── Tests ───────────────────────────────────────────────────────────────────

describe("ConversationExecutor", () => {
  let executor: AgentExecutor;
  let manager: ConversationManager;
  let convExecutor: ConversationExecutor;
  const agentA = makeAgent("agent-a", "Frontend Dev");
  const agentB = makeAgent("agent-b", "Backend Dev");

  beforeEach(() => {
    vi.clearAllMocks();
    executor = new AgentExecutor({ apiKey: "test-key" });
    manager = new ConversationManager();
    convExecutor = new ConversationExecutor(executor, manager);
  });

  it("executes a multi-turn conversation between two agents", async () => {
    const conv = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "API design",
      message: "How should we structure the REST endpoints?",
      maxTurns: 4,
    });

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      switch (callCount) {
        case 1:
          return makeTextResponse("Use /api/v1 prefix with resource-based URLs.");
        case 2:
          return makeTextResponse("Good idea. Should we use nested routes?");
        case 3:
          return makeTextResponse("[END_CONVERSATION] Yes, for related resources.");
        default:
          return makeTextResponse("Done");
      }
    });

    const result = await convExecutor.executeConversation(conv.id, agentA, agentB);

    expect(result.status).toBe("completed");
    // 1 initial turn + up to 3 more from the executor
    expect(result.turns.length).toBeGreaterThanOrEqual(2);
    expect(result.turns.length).toBeLessThanOrEqual(4);
  });

  it("stops when maxTurns is reached", async () => {
    const conv = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "Quick chat",
      message: "Hello",
      maxTurns: 3,
    });

    mockCreate.mockImplementation(async () => {
      return makeTextResponse("Response");
    });

    const result = await convExecutor.executeConversation(conv.id, agentA, agentB);

    expect(result.status).toBe("completed");
    expect(result.turns).toHaveLength(3);
  });

  it("stops when agent signals END_CONVERSATION", async () => {
    const conv = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "Short discussion",
      message: "What do you think?",
      maxTurns: 10,
    });

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return makeTextResponse("[END_CONVERSATION] I agree with your approach.");
      }
      return makeTextResponse("More text");
    });

    const result = await convExecutor.executeConversation(conv.id, agentA, agentB);

    expect(result.status).toBe("completed");
    // Original turn + 1 response that ended conversation
    expect(result.turns).toHaveLength(2);
  });

  it("creates isolated sessions for each agent", async () => {
    const conv = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "Test",
      message: "Hello",
      maxTurns: 2,
    });

    mockCreate.mockImplementation(async () => makeTextResponse("Reply"));

    const sessionsBefore = executor.listSessions().length;
    await convExecutor.executeConversation(conv.id, agentA, agentB);

    // Conversation sessions should be cleaned up
    const sessionsAfter = executor.listSessions();
    expect(sessionsAfter.length).toBe(sessionsBefore);
  });

  it("runs multiple conversations in parallel", async () => {
    const agentC = makeAgent("agent-c", "DevOps");
    const agentD = makeAgent("agent-d", "Designer");

    const conv1 = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "API discussion",
      message: "Let's discuss APIs",
      maxTurns: 2,
    });
    const conv2 = manager.startConversation({
      initiator: "agent-c",
      participant: "agent-d",
      topic: "Design review",
      message: "Let's review the design",
      maxTurns: 2,
    });

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      await new Promise((r) => setTimeout(r, 10));
      return makeTextResponse(`Response ${callCount}`);
    });

    // Run both conversations in parallel
    const [result1, result2] = await Promise.all([
      convExecutor.executeConversation(conv1.id, agentA, agentB),
      convExecutor.executeConversation(conv2.id, agentC, agentD),
    ]);

    expect(result1.status).toBe("completed");
    expect(result2.status).toBe("completed");
    expect(result1.turns).toHaveLength(2);
    expect(result2.turns).toHaveLength(2);
  });

  it("handles executor errors gracefully", async () => {
    const conv = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "Error test",
      message: "Hello",
      maxTurns: 5,
    });

    mockCreate.mockRejectedValue(new Error("API error"));

    const result = await convExecutor.executeConversation(conv.id, agentA, agentB);

    expect(result.status).toBe("cancelled");
  });

  it("tracks total token usage across turns", async () => {
    const conv = manager.startConversation({
      initiator: "agent-a",
      participant: "agent-b",
      topic: "Token test",
      message: "Hello",
      maxTurns: 3,
    });

    mockCreate.mockImplementation(async () => makeTextResponse("Reply"));

    const usage = await convExecutor.executeConversationWithUsage(conv.id, agentA, agentB);

    expect(usage.conversation.status).toBe("completed");
    expect(usage.totalInputTokens).toBeGreaterThan(0);
    expect(usage.totalOutputTokens).toBeGreaterThan(0);
  });
});
