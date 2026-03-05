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

function makeTeamConfig(memberCount = 2): TeamConfig {
  const now = new Date();
  const members = [
    { agent: makeMemberDef("dev-1", "Frontend Dev"), status: "idle" as const },
    { agent: makeMemberDef("dev-2", "Backend Dev"), status: "idle" as const },
    { agent: makeMemberDef("architect", "Architect", "architecture"), status: "idle" as const },
  ].slice(0, memberCount);
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeManagerDef(),
    members,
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

function prepareTask(
  orchestrator: Orchestrator,
  agentId: string,
  title: string,
  status: "in_progress" | "approved" | "pending" | "planned" | "review" = "in_progress",
) {
  const board = orchestrator.getTaskBoard();
  board.createTask({
    title,
    description: `Work on ${title}`,
    createdBy: "leader-1",
    dependencies: [],
  });
  const task = board.listTasks().find((t) => t.title === title)!;
  board.assignTask(task.id, agentId);

  // Transition through states up to the target
  const transitions: Record<string, string[]> = {
    pending: [],
    planned: ["planned"],
    approved: ["planned", "approved"],
    in_progress: ["planned", "approved", "in_progress"],
    review: ["planned", "approved", "in_progress", "review"],
  };

  for (const s of transitions[status]) {
    board.transition(task.id, s as "planned" | "approved" | "in_progress" | "review");
  }

  return task;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Chat task context injection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("injects in-progress task details into chat prompt on new session", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Sure, I can discuss the login page.");
    });

    await orchestrator.chatWithAgent("dev-1", "How is the login page going?");

    expect(capturedPrompt).toContain("Build login page");
    expect(capturedPrompt).toContain("IN_PROGRESS");
  });

  it("injects approved tasks into chat prompt", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Setup CI pipeline", "approved");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("I'll start on that soon.");
    });

    await orchestrator.chatWithAgent("dev-1", "What tasks do you have?");

    expect(capturedPrompt).toContain("Setup CI pipeline");
    expect(capturedPrompt).toContain("APPROVED");
  });

  it("injects multiple tasks with different statuses", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");
    prepareTask(orchestrator, "dev-1", "Write unit tests", "approved");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("I'm working on login and tests are next.");
    });

    await orchestrator.chatWithAgent("dev-1", "What are you working on?");

    expect(capturedPrompt).toContain("Build login page");
    expect(capturedPrompt).toContain("Write unit tests");
  });

  it("does not inject task context when agent has no assigned tasks", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    // dev-1 has no tasks

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("I have no tasks right now.");
    });

    await orchestrator.chatWithAgent("dev-1", "What are you working on?");

    // Should NOT contain a task section header
    expect(capturedPrompt).not.toContain("Your current tasks");
  });

  it("does not inject completed or rejected tasks", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    // Create a completed task
    const board = orchestrator.getTaskBoard();
    board.createTask({
      title: "Old completed task",
      description: "Already done",
      createdBy: "leader-1",
      dependencies: [],
    });
    const completedTask = board.listTasks().find((t) => t.title === "Old completed task")!;
    board.assignTask(completedTask.id, "dev-1");
    board.transition(completedTask.id, "planned");
    board.transition(completedTask.id, "approved");
    board.transition(completedTask.id, "in_progress");
    board.transition(completedTask.id, "completed");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Nothing active.");
    });

    await orchestrator.chatWithAgent("dev-1", "Any active work?");

    expect(capturedPrompt).not.toContain("Old completed task");
  });

  it("does not inject tasks assigned to other agents", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-2", "Backend API work", "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("I have nothing assigned.");
    });

    await orchestrator.chatWithAgent("dev-1", "What are you working on?");

    expect(capturedPrompt).not.toContain("Backend API work");
  });

  it("includes task priority and description in context", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const board = orchestrator.getTaskBoard();
    board.createTask({
      title: "Critical bugfix",
      description: "Fix the authentication bypass vulnerability",
      createdBy: "leader-1",
      dependencies: [],
      priority: "critical",
    });
    const task = board.listTasks().find((t) => t.title === "Critical bugfix")!;
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Working on it.");
    });

    await orchestrator.chatWithAgent("dev-1", "Tell me about the bug");

    expect(capturedPrompt).toContain("Critical bugfix");
    expect(capturedPrompt).toContain("critical");
    expect(capturedPrompt).toContain("authentication bypass");
  });

  it("injects task context into streaming chat on new session", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

    let capturedPrompt = "";

    // Stream path uses messages.stream(), not messages.create()
    mockStream.mockImplementation((params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      // Return an async iterable of Anthropic stream events
      const events: unknown[] = [
        { type: "message_start", message: { id: "msg-stream-1" } },
        { type: "content_block_start", index: 0, content_block: { type: "text" } },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Working on it." },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];
      return {
        [Symbol.asyncIterator]() {
          let i = 0;
          return {
            async next(): Promise<IteratorResult<unknown>> {
              if (i < events.length) return { value: events[i++], done: false };
              return { value: undefined, done: true };
            },
          };
        },
      };
    });

    // Consume the stream
    const stream = orchestrator.streamChatWithAgent("dev-1", "How's the login page?");
    for await (const _event of stream) {
      // consume
    }

    expect(capturedPrompt).toContain("Build login page");
    expect(capturedPrompt).toContain("IN_PROGRESS");
  });

  it("does not re-inject task context on subsequent messages in same session", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

    const capturedPrompts: string[] = [];
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompts.push(params.messages[params.messages.length - 1].content);
      return makeTextResponse("OK");
    });

    // First message — should inject context
    await orchestrator.chatWithAgent("dev-1", "First message");
    // Second message — should NOT re-inject
    await orchestrator.chatWithAgent("dev-1", "Second message");

    expect(capturedPrompts[0]).toContain("Your current tasks");
    expect(capturedPrompts[1]).not.toContain("Your current tasks");
  });

  it("injects pending messages alongside task context", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

    // Send a message from dev-2 to dev-1
    const bus = orchestrator.getMessageBus();
    bus.publish({
      from: "dev-2",
      to: "dev-1",
      channel: "team-1-comms",
      content: "I finished the API endpoint you need",
      type: "status_update",
    });

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Great, thanks for the update.");
    });

    await orchestrator.chatWithAgent("dev-1", "Any updates?");

    // Both task context and messages should be present
    expect(capturedPrompt).toContain("Build login page");
    expect(capturedPrompt).toContain("finished the API endpoint");
  });

  it("includes review tasks in context", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    prepareTask(orchestrator, "dev-1", "Review PR #42", "review");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("I'm reviewing it.");
    });

    await orchestrator.chatWithAgent("dev-1", "Status?");

    expect(capturedPrompt).toContain("Review PR #42");
    expect(capturedPrompt).toContain("REVIEW");
  });
});
