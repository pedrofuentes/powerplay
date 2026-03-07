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
import type { StreamEvent } from "../../src/engine/types.js";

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

/**
 * Create a SessionStore mock that returns a persisted session with task execution history.
 * This simulates an agent that was previously running a task (like in a background worker).
 */
function makeTaskSessionStore(agentId: string, sessionId: string) {
  const taskSession = {
    id: sessionId,
    agentId,
    teamId: "team-1",
    messages: [
      {
        role: "user" as const,
        content:
          "Execute the following task:\n\nTitle: Write PRD for feature X\nDescription: Create a comprehensive PRD\nPriority: high\n\nProvide a detailed result of your work.",
      },
      {
        role: "assistant" as const,
        content:
          "I'll start working on the PRD for feature X. Let me first outline the key sections...",
      },
      {
        role: "user" as const,
        content: 'Tool scratchpad_write (id: tool-1): Successfully wrote to scratchpad "prd-draft"',
      },
      {
        role: "assistant" as const,
        content:
          "I've written the initial draft to the scratchpad. Now let me continue with the user stories section...",
      },
    ],
    purpose: "task" as const,
    status: "active" as const,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-02"),
  };

  return {
    save: vi.fn(),
    get: vi.fn((id: string) => (id === sessionId ? taskSession : null)),
    list: vi.fn(() => [taskSession]),
    listByTeam: vi.fn(() => [taskSession]),
    listByAgent: vi.fn((id: string) => {
      if (id === agentId) return [taskSession];
      return [];
    }),
    delete: vi.fn(),
    clear: vi.fn(),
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

function asyncIterableFrom<T>(items: T[]): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next(): Promise<IteratorResult<T>> {
          if (i < items.length) return { value: items[i++], done: false };
          return { value: undefined as T, done: true };
        },
      };
    },
  };
}

function makeRawStreamEvents(...texts: string[]) {
  const events: unknown[] = [
    { type: "message_start", message: { id: "msg-stream-1" } },
    { type: "content_block_start", index: 0, content_block: { type: "text" } },
  ];
  for (const text of texts) {
    events.push({
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text },
    });
  }
  events.push({ type: "content_block_stop", index: 0 }, { type: "message_stop" });
  return asyncIterableFrom(events);
}

async function collectEvents(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
  const result: StreamEvent[] = [];
  for await (const event of gen) {
    result.push(event);
  }
  return result;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Chat session isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a fresh chat session without task execution history when agent has a resumed task session", async () => {
    const store = makeTaskSessionStore("dev-1", "task-session-abc");
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      sessionStore: store as never,
    });

    mockCreate.mockResolvedValueOnce(makeTextResponse("Hey! I'm working on the PRD."));

    await orchestrator.chatWithAgent("dev-1", "Hey, what are you doing?");

    // The chat session should NOT contain the task execution history
    const callArgs = mockCreate.mock.calls[0][0];
    const allMessageContent = callArgs.messages
      .map((m: { content: string }) => m.content)
      .join(" ");

    // Should NOT contain task execution messages from the resumed session
    expect(allMessageContent).not.toContain("Execute the following task");
    expect(allMessageContent).not.toContain('Successfully wrote to scratchpad "prd-draft"');
    expect(allMessageContent).not.toContain("Provide a detailed result of your work");

    // SHOULD contain the user's chat message
    expect(allMessageContent).toContain("Hey, what are you doing?");
  });

  it("injects chat guidance when agent has a resumed task session", async () => {
    const store = makeTaskSessionStore("dev-1", "task-session-xyz");
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      sessionStore: store as never,
    });

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("I'm working on the PRD.");
    });

    await orchestrator.chatWithAgent("dev-1", "What are you up to?");

    // Chat guidance should be present even though a task session exists
    expect(capturedPrompt).toContain("Chat mode");
    expect(capturedPrompt).toContain("What are you up to?");
  });

  it("provides task context in chat so agent knows what it is working on", async () => {
    const store = makeTaskSessionStore("dev-1", "task-session-ctx");
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      sessionStore: store as never,
    });
    prepareTask(orchestrator, "dev-1", "Write PRD for feature X", "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Working on the PRD.");
    });

    await orchestrator.chatWithAgent("dev-1", "Status update?");

    // Should include task awareness (from buildTaskContext)
    expect(capturedPrompt).toContain("Write PRD for feature X");
    expect(capturedPrompt).toContain("IN_PROGRESS");
    // But not the raw task execution instructions
    expect(capturedPrompt).not.toContain("Execute the following task");
  });

  it("reuses the chat session across multiple chat messages", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");

    mockCreate
      .mockResolvedValueOnce(makeTextResponse("First reply"))
      .mockResolvedValueOnce(makeTextResponse("Second reply"));

    await orchestrator.chatWithAgent("dev-1", "Hello");
    await orchestrator.chatWithAgent("dev-1", "Follow up");

    // Second call should have conversation history from first call
    const secondCallArgs = mockCreate.mock.calls[1][0];
    expect(secondCallArgs.messages.length).toBeGreaterThan(1);
  });

  it("does not re-inject chat guidance on subsequent messages in same chat session", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
    prepareTask(orchestrator, "dev-1", "Build feature", "in_progress");

    const capturedPrompts: string[] = [];
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompts.push(params.messages[params.messages.length - 1].content);
      return makeTextResponse("OK");
    });

    await orchestrator.chatWithAgent("dev-1", "First message");
    await orchestrator.chatWithAgent("dev-1", "Second message");

    // First message should have guidance and context
    expect(capturedPrompts[0]).toContain("Chat mode");
    expect(capturedPrompts[0]).toContain("Your current tasks");

    // Second message should be raw (no re-injection)
    expect(capturedPrompts[1]).not.toContain("Chat mode");
    expect(capturedPrompts[1]).not.toContain("Your current tasks");
    expect(capturedPrompts[1]).toBe("Second message");
  });

  it("task execution still uses the task session, not the chat session", async () => {
    const store = makeTaskSessionStore("dev-1", "task-session-persist");
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      sessionStore: store as never,
    });
    prepareTask(orchestrator, "dev-1", "Build feature", "in_progress");
    const task = orchestrator.getTaskBoard().listTasks()[0];

    // First, chat with the agent (creates a chat session)
    mockCreate.mockResolvedValueOnce(makeTextResponse("Sure, let's chat."));
    await orchestrator.chatWithAgent("dev-1", "Hey!");

    // Then run a task (should use the task session, which has the resumed history)
    mockCreate.mockResolvedValueOnce(makeTextResponse("Task completed."));
    await orchestrator.runTask(task.id);

    // The task execution call should have the resumed session's history
    const taskCallArgs = mockCreate.mock.calls[1][0];
    const taskMessages = taskCallArgs.messages.map((m: { content: string }) => m.content).join(" ");

    // Task session should have the resumed history (task execution messages)
    expect(taskMessages).toContain("Execute the following task");

    // Task session should NOT contain the chat message
    expect(taskMessages).not.toContain("Hey!");
  });

  describe("streamChatWithAgent", () => {
    it("creates a fresh chat session without task execution history when agent has a resumed task session", async () => {
      const store = makeTaskSessionStore("dev-1", "task-session-stream");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });

      let capturedMessages: Array<{ role: string; content: string }> = [];
      mockStream.mockImplementation(
        (params: { messages: Array<{ role: string; content: string }> }) => {
          capturedMessages = params.messages;
          return makeRawStreamEvents("Hi there!");
        },
      );

      await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hello from VP"));

      const allContent = capturedMessages.map((m) => m.content).join(" ");

      // Should NOT contain task execution history from the resumed session
      expect(allContent).not.toContain("Execute the following task");
      expect(allContent).not.toContain('Successfully wrote to scratchpad "prd-draft"');

      // SHOULD contain the user's message
      expect(allContent).toContain("Hello from VP");
    });

    it("injects chat guidance when agent has a resumed task session", async () => {
      const store = makeTaskSessionStore("dev-1", "task-session-stream-2");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });

      let capturedPrompt = "";
      mockStream.mockImplementation((params: { messages: Array<{ content: string }> }) => {
        capturedPrompt = params.messages[params.messages.length - 1].content;
        return makeRawStreamEvents("I'm here!");
      });

      await collectEvents(orchestrator.streamChatWithAgent("dev-1", "What's up?"));

      expect(capturedPrompt).toContain("Chat mode");
      expect(capturedPrompt).toContain("What's up?");
    });
  });

  // ── Chat Session Persistence ──────────────────────────────────────────

  describe("chat session persistence", () => {
    /**
     * Create a SessionStore mock that returns a persisted CHAT session with conversation history.
     * Simulates a previous `pp chat` invocation's persisted session.
     */
    function makeChatSessionStore(agentId: string, sessionId: string) {
      return {
        save: vi.fn(),
        get: vi.fn((id: string) => {
          if (id === sessionId) {
            return {
              id: sessionId,
              agentId,
              teamId: "team-1",
              messages: [
                { role: "user", content: "Hey, how are you?" },
                { role: "assistant", content: "I'm doing great, working on the login page!" },
              ],
              purpose: "chat",
              status: "paused" as const,
              createdAt: new Date("2025-01-01"),
              updatedAt: new Date("2025-01-02"),
            };
          }
          return null;
        }),
        list: vi.fn(() => []),
        listByTeam: vi.fn(() => []),
        listByAgent: vi.fn((id: string) => {
          if (id === agentId) {
            return [
              {
                id: sessionId,
                agentId,
                teamId: "team-1",
                messages: [
                  { role: "user", content: "Hey, how are you?" },
                  { role: "assistant", content: "I'm doing great, working on the login page!" },
                ],
                purpose: "chat",
                status: "paused" as const,
                createdAt: new Date("2025-01-01"),
                updatedAt: new Date("2025-01-02"),
              },
            ];
          }
          return [];
        }),
        delete: vi.fn(),
        clear: vi.fn(),
      };
    }

    /**
     * SessionStore with both a task session and a chat session for the same agent.
     */
    function makeDualSessionStore(agentId: string) {
      const taskSession = {
        id: "task-session-1",
        agentId,
        teamId: "team-1",
        messages: [
          {
            role: "user" as const,
            content:
              "Execute the following task:\n\nTitle: Build login\nDescription: Create login page\nPriority: high\n\nProvide a detailed result of your work.",
          },
          { role: "assistant" as const, content: "I'll start building the login page." },
        ],
        purpose: "task" as const,
        status: "paused" as const,
        createdAt: new Date("2025-01-01"),
        updatedAt: new Date("2025-01-03"),
      };
      const chatSession = {
        id: "chat-session-1",
        agentId,
        teamId: "team-1",
        messages: [
          { role: "user" as const, content: "How's the login going?" },
          { role: "assistant" as const, content: "Making good progress!" },
        ],
        purpose: "chat" as const,
        status: "paused" as const,
        createdAt: new Date("2025-01-02"),
        updatedAt: new Date("2025-01-04"),
      };

      return {
        save: vi.fn(),
        get: vi.fn((id: string) => {
          if (id === "task-session-1") return taskSession;
          if (id === "chat-session-1") return chatSession;
          return null;
        }),
        list: vi.fn(() => [taskSession, chatSession]),
        listByTeam: vi.fn(() => [taskSession, chatSession]),
        listByAgent: vi.fn((id: string) => {
          if (id === agentId) return [taskSession, chatSession];
          return [];
        }),
        delete: vi.fn(),
        clear: vi.fn(),
      };
    }

    it("resumes a persisted chat session across orchestrator instances", async () => {
      const store = makeChatSessionStore("dev-1", "chat-session-abc");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });

      mockCreate.mockResolvedValueOnce(makeTextResponse("Welcome back!"));

      await orchestrator.chatWithAgent("dev-1", "I'm back!");

      // Should have conversation history from the persisted chat session
      const callArgs = mockCreate.mock.calls[0][0];
      const allContent = callArgs.messages.map((m: { content: string }) => m.content).join(" ");

      expect(allContent).toContain("Hey, how are you?");
      expect(allContent).toContain("working on the login page");
      expect(allContent).toContain("I'm back!");
    });

    it("chat and task sessions coexist without interference", async () => {
      const store = makeDualSessionStore("dev-1");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });
      prepareTask(orchestrator, "dev-1", "Build login", "in_progress");
      const task = orchestrator.getTaskBoard().listTasks()[0];

      // Chat should use chat session (with chat history)
      mockCreate.mockResolvedValueOnce(makeTextResponse("Chat reply"));
      await orchestrator.chatWithAgent("dev-1", "Hey!");

      const chatArgs = mockCreate.mock.calls[0][0];
      const chatContent = chatArgs.messages.map((m: { content: string }) => m.content).join(" ");
      expect(chatContent).toContain("How's the login going?"); // chat history
      expect(chatContent).not.toContain("Execute the following task"); // no task history

      // Task should use task session (with task history)
      mockCreate.mockResolvedValueOnce(makeTextResponse("Task done"));
      await orchestrator.runTask(task.id);

      const taskArgs = mockCreate.mock.calls[1][0];
      const taskContent = taskArgs.messages.map((m: { content: string }) => m.content).join(" ");
      expect(taskContent).toContain("Execute the following task"); // task execution
      expect(taskContent).not.toContain("Hey!"); // no chat messages
    });

    it("task session resume ignores chat-purpose sessions", async () => {
      // Only a chat session exists — task execution should NOT resume it
      const store = makeChatSessionStore("dev-1", "chat-only-session");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });
      prepareTask(orchestrator, "dev-1", "Build feature", "in_progress");
      const task = orchestrator.getTaskBoard().listTasks()[0];

      mockCreate.mockResolvedValueOnce(makeTextResponse("Starting fresh task."));
      await orchestrator.runTask(task.id);

      // Task execution should have a fresh session (no chat history)
      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.messages.length).toBe(1); // only the task prompt
      const content = callArgs.messages[0].content;
      expect(content).toContain("Execute the following task");
      expect(content).not.toContain("Hey, how are you?"); // no chat history
    });

    it("old sessions without purpose field are treated as task sessions", async () => {
      // Legacy session with no purpose field
      const store = {
        save: vi.fn(),
        get: vi.fn(),
        list: vi.fn(() => []),
        listByTeam: vi.fn(() => []),
        listByAgent: vi.fn((id: string) => {
          if (id === "dev-1") {
            return [
              {
                id: "legacy-session",
                agentId: "dev-1",
                teamId: "team-1",
                messages: [
                  { role: "user", content: "Old task message" },
                  { role: "assistant", content: "Old response" },
                ],
                // NO purpose field — legacy session
                status: "paused" as const,
                createdAt: new Date("2025-01-01"),
                updatedAt: new Date("2025-01-02"),
              },
            ];
          }
          return [];
        }),
        delete: vi.fn(),
        clear: vi.fn(),
      };
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });

      // Chat should NOT resume a legacy (no-purpose) session
      mockCreate.mockResolvedValueOnce(makeTextResponse("Fresh chat!"));
      await orchestrator.chatWithAgent("dev-1", "Hello");

      const callArgs = mockCreate.mock.calls[0][0];
      const allContent = callArgs.messages.map((m: { content: string }) => m.content).join(" ");
      expect(allContent).not.toContain("Old task message");
      expect(allContent).not.toContain("Old response");
    });
  });

  // ── Task Execution Awareness ────────────────────────────────────────

  describe("task execution awareness in chat", () => {
    it("injects recent task execution activity into chat context", async () => {
      const store = makeTaskSessionStore("dev-1", "task-session-activity");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });
      prepareTask(orchestrator, "dev-1", "Write PRD for feature X", "in_progress");

      let capturedPrompt = "";
      mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
        capturedPrompt = params.messages[params.messages.length - 1].content;
        return makeTextResponse("I've been writing the PRD.");
      });

      await orchestrator.chatWithAgent("dev-1", "What have you been doing?");

      // Should contain task execution activity from the persisted task session
      expect(capturedPrompt).toContain("recent");
      expect(capturedPrompt).toContain("PRD for feature X");
    });

    it("does not inject task execution context when agent has no task session", async () => {
      // No persisted sessions at all
      const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");

      let capturedPrompt = "";
      mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
        capturedPrompt = params.messages[params.messages.length - 1].content;
        return makeTextResponse("No tasks right now.");
      });

      await orchestrator.chatWithAgent("dev-1", "What's up?");

      expect(capturedPrompt).not.toContain("recent");
    });

    it("shows task execution activity in streaming chat too", async () => {
      const store = makeTaskSessionStore("dev-1", "task-session-stream-activity");
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });
      prepareTask(orchestrator, "dev-1", "Write PRD for feature X", "in_progress");

      let capturedPrompt = "";
      mockStream.mockImplementation((params: { messages: Array<{ content: string }> }) => {
        capturedPrompt = params.messages[params.messages.length - 1].content;
        return makeRawStreamEvents("Working on it!");
      });

      await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Status?"));

      expect(capturedPrompt).toContain("recent");
      expect(capturedPrompt).toContain("PRD for feature X");
    });
  });
});
