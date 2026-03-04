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
import { MessageBus } from "../../src/messages/bus.js";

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

function makeMemberDef(id: string, name: string): AgentDefinition {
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

// ── Tests ───────────────────────────────────────────────────────────────────

describe("MessageBus read tracking", () => {
  let bus: MessageBus;

  beforeEach(() => {
    bus = new MessageBus();
  });

  it("getUnreadFor returns messages not yet marked as read", () => {
    bus.publish({
      from: "agent-a",
      to: "agent-b",
      channel: "team-1-comms",
      content: "Hello",
      type: "chat",
    });
    bus.publish({
      from: "agent-c",
      to: "agent-b",
      channel: "team-1-comms",
      content: "Hi there",
      type: "chat",
    });

    const unread = bus.getUnreadFor("agent-b");
    expect(unread).toHaveLength(2);
    expect(unread[0].content).toBe("Hello");
    expect(unread[1].content).toBe("Hi there");
  });

  it("markAsRead removes messages from unread", () => {
    const msg = bus.publish({
      from: "agent-a",
      to: "agent-b",
      channel: "team-1-comms",
      content: "Hello",
      type: "chat",
    });

    bus.markAsRead(msg.id, "agent-b");

    const unread = bus.getUnreadFor("agent-b");
    expect(unread).toHaveLength(0);
  });

  it("markAsRead is recipient-specific (other recipients still see unread)", () => {
    const msg = bus.publish({
      from: "agent-a",
      to: "all",
      channel: "team-1-comms",
      content: "Broadcast",
      type: "chat",
    });

    bus.markAsRead(msg.id, "agent-b");

    // agent-c should still see it as unread
    const unreadC = bus.getUnreadFor("agent-c");
    expect(unreadC).toHaveLength(1);

    // agent-b marked it read
    const unreadB = bus.getUnreadFor("agent-b");
    expect(unreadB).toHaveLength(0);
  });

  it("getUnreadFor with limit caps results", () => {
    for (let i = 0; i < 25; i++) {
      bus.publish({
        from: "agent-a",
        to: "agent-b",
        channel: "team-1-comms",
        content: `Message ${i}`,
        type: "chat",
      });
    }

    const unread = bus.getUnreadFor("agent-b", 5);
    expect(unread).toHaveLength(5);
    // Returns most recent 5
    expect(unread[0].content).toBe("Message 20");
  });

  it("getUnreadFor returns empty array when no messages exist", () => {
    const unread = bus.getUnreadFor("agent-b");
    expect(unread).toHaveLength(0);
  });

  it("markAsRead with non-existent messageId is a no-op", () => {
    expect(() => bus.markAsRead("non-existent", "agent-b")).not.toThrow();
  });

  it("messages to 'all' appear as unread for any agent", () => {
    bus.publish({
      from: "agent-a",
      to: "all",
      channel: "team-1-comms",
      content: "Broadcast",
      type: "chat",
    });

    expect(bus.getUnreadFor("agent-b")).toHaveLength(1);
    expect(bus.getUnreadFor("agent-c")).toHaveLength(1);
    expect(bus.getUnreadFor("agent-d")).toHaveLength(1);
  });

  it("sender's own messages are not returned as unread", () => {
    bus.publish({
      from: "agent-a",
      to: "agent-a",
      channel: "team-1-comms",
      content: "Self message",
      type: "chat",
    });

    // Even though to=agent-a, sender shouldn't see own messages as unread
    const unread = bus.getUnreadFor("agent-a");
    expect(unread).toHaveLength(0);
  });
});

describe("Orchestrator message injection into task prompt", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("injects unread messages into the task prompt", async () => {
    const bus = orchestrator.getMessageBus();
    const board = orchestrator.getTaskBoard();

    // Publish a message to dev-1
    bus.publish({
      from: "dev-2",
      to: "dev-1",
      channel: "team-1-comms",
      content: "I finished the API schema, check the docs.",
      type: "status_update",
    });

    // Create and prepare a task for dev-1
    board.createTask({
      title: "Build UI",
      description: "Build the frontend UI",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    // Mock the provider to capture the prompt
    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done building UI");
    });

    await orchestrator.runTask(task.id);

    // The prompt should contain the injected message
    expect(capturedPrompt).toContain("I finished the API schema");
    expect(capturedPrompt).toContain("dev-2");
    expect(capturedPrompt).toContain("status_update");
  });

  it("does not inject messages when there are no unread messages", async () => {
    const board = orchestrator.getTaskBoard();

    board.createTask({
      title: "Build UI",
      description: "Build the frontend UI",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // The prompt should NOT contain message injection header
    expect(capturedPrompt).not.toContain("Pending messages");
    expect(capturedPrompt).not.toContain("📨");
  });

  it("marks injected messages as read after injection", async () => {
    const bus = orchestrator.getMessageBus();
    const board = orchestrator.getTaskBoard();

    bus.publish({
      from: "dev-2",
      to: "dev-1",
      channel: "team-1-comms",
      content: "Check the docs",
      type: "chat",
    });

    board.createTask({
      title: "Build UI",
      description: "Build the frontend UI",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    mockCreate.mockResolvedValue(makeTextResponse("Done"));

    await orchestrator.runTask(task.id);

    // After injection, messages should be marked as read
    const unread = bus.getUnreadFor("dev-1");
    expect(unread).toHaveLength(0);
  });

  it("injects multiple messages formatted with sender and type", async () => {
    const bus = orchestrator.getMessageBus();
    const board = orchestrator.getTaskBoard();

    bus.publish({
      from: "dev-2",
      to: "dev-1",
      channel: "team-1-comms",
      content: "First message",
      type: "chat",
    });
    bus.publish({
      from: "leader-1",
      to: "dev-1",
      channel: "team-1-comms",
      content: "Priority update",
      type: "status_update",
    });

    board.createTask({
      title: "Build UI",
      description: "Build the frontend UI",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    expect(capturedPrompt).toContain("First message");
    expect(capturedPrompt).toContain("Priority update");
    expect(capturedPrompt).toContain("dev-2");
    expect(capturedPrompt).toContain("leader-1");
  });

  it("caps injected messages to most recent 20", async () => {
    const bus = orchestrator.getMessageBus();
    const board = orchestrator.getTaskBoard();

    // Publish 25 messages to dev-1
    for (let i = 0; i < 25; i++) {
      bus.publish({
        from: "dev-2",
        to: "dev-1",
        channel: "team-1-comms",
        content: `Message ${i}`,
        type: "chat",
      });
    }

    board.createTask({
      title: "Build UI",
      description: "Build the frontend UI",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // Should have most recent 20, not all 25
    expect(capturedPrompt).toContain("Message 24");
    expect(capturedPrompt).toContain("Message 5");
    expect(capturedPrompt).not.toContain("Message 4");
  });
});
