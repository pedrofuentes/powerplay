import { describe, it, expect, beforeEach, vi } from "vitest";
import { TaskBoard } from "../../src/tasks/board.js";
import { MessageBus } from "../../src/messages/bus.js";
import { LeaderAgent } from "../../src/engine/leader.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { ExecutionContext, AgentRunResult } from "../../src/engine/types.js";
import type { AgentExecutor } from "../../src/engine/executor.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeLeaderDef(
  overrides: Partial<AgentDefinition> = {},
): AgentDefinition {
  return {
    id: "leader-1",
    name: "Team Leader",
    role: {
      id: "role-leader",
      title: "Team Leader",
      domain: "management",
      responsibilities: ["coordinate team", "decompose objectives"],
      systemPrompt: "You are a team leader. Coordinate your team effectively.",
    },
    skills: [
      {
        name: "project-management",
        level: "senior",
        description: "Project management expertise",
      },
    ],
    personality: "Organized and decisive",
    tools: ["create_task", "assign_task", "check_status"],
    model: "claude-sonnet",
    ...overrides,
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
    skills: [
      {
        name: "typescript",
        level: "senior",
        description: "TypeScript expertise",
      },
    ],
    personality: "Helpful",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
  };
}

function makeRunResult(
  overrides: Partial<AgentRunResult> = {},
): AgentRunResult {
  return {
    sessionId: "session-1",
    response: "Done",
    toolCalls: [],
    stopReason: "end_turn",
    usage: { inputTokens: 100, outputTokens: 50 },
    ...overrides,
  };
}

function createMockExecutor(): AgentExecutor {
  return {
    createSession: vi.fn().mockReturnValue({
      id: "session-1",
      agentId: "leader-1",
      agentDefinition: makeLeaderDef(),
      history: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
    getSession: vi.fn(),
    getSessionOrThrow: vi.fn(),
    listSessions: vi.fn().mockReturnValue([]),
    endSession: vi.fn(),
    buildSystemPrompt: vi.fn().mockReturnValue("system prompt"),
    mapModelId: vi.fn().mockReturnValue("claude-sonnet-4-20250514"),
    run: vi.fn().mockResolvedValue(makeRunResult()),
    stream: vi.fn(),
  } as unknown as AgentExecutor;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("LeaderAgent", () => {
  let taskBoard: TaskBoard;
  let messageBus: MessageBus;
  let context: ExecutionContext;
  let mockExecutor: AgentExecutor;
  let leader: LeaderAgent;

  beforeEach(() => {
    taskBoard = new TaskBoard();
    messageBus = new MessageBus();
    context = {
      taskBoard,
      messageBus,
      teamId: "team-1",
      members: [
        makeMemberDef("dev-1", "Frontend Dev"),
        makeMemberDef("dev-2", "Backend Dev"),
      ],
    };
    mockExecutor = createMockExecutor();
    leader = new LeaderAgent(makeLeaderDef(), context, mockExecutor);
  });

  // ── getLeaderTools ────────────────────────────────────────────────────

  describe("getLeaderTools", () => {
    it("returns all 6 leader tools", () => {
      const tools = leader.getLeaderTools();
      expect(tools).toHaveLength(6);
    });

    it("includes create_task tool", () => {
      const tools = leader.getLeaderTools();
      const createTask = tools.find((t) => t.name === "create_task");
      expect(createTask).toBeDefined();
      expect(createTask!.description).toContain("Create a new task");
      expect(createTask!.input_schema.required).toContain("title");
      expect(createTask!.input_schema.required).toContain("description");
    });

    it("includes assign_task tool", () => {
      const tools = leader.getLeaderTools();
      const assignTask = tools.find((t) => t.name === "assign_task");
      expect(assignTask).toBeDefined();
      expect(assignTask!.input_schema.required).toContain("taskId");
      expect(assignTask!.input_schema.required).toContain("agentId");
    });

    it("includes check_status tool", () => {
      const tools = leader.getLeaderTools();
      const checkStatus = tools.find((t) => t.name === "check_status");
      expect(checkStatus).toBeDefined();
    });

    it("includes send_message tool", () => {
      const tools = leader.getLeaderTools();
      const sendMessage = tools.find((t) => t.name === "send_message");
      expect(sendMessage).toBeDefined();
      expect(sendMessage!.input_schema.required).toContain("to");
      expect(sendMessage!.input_schema.required).toContain("content");
    });

    it("includes request_approval tool", () => {
      const tools = leader.getLeaderTools();
      const requestApproval = tools.find(
        (t) => t.name === "request_approval",
      );
      expect(requestApproval).toBeDefined();
      expect(requestApproval!.input_schema.required).toContain("summary");
      expect(requestApproval!.input_schema.required).toContain("taskIds");
    });

    it("includes mark_complete tool", () => {
      const tools = leader.getLeaderTools();
      const markComplete = tools.find((t) => t.name === "mark_complete");
      expect(markComplete).toBeDefined();
      expect(markComplete!.input_schema.required).toContain("taskId");
      expect(markComplete!.input_schema.required).toContain("result");
    });

    it("all tools have valid input_schema with type object", () => {
      const tools = leader.getLeaderTools();
      for (const tool of tools) {
        expect(tool.input_schema.type).toBe("object");
        expect(tool.input_schema.properties).toBeDefined();
      }
    });
  });

  // ── handleToolCall ────────────────────────────────────────────────────

  describe("handleToolCall", () => {
    it("create_task creates a task on the board", async () => {
      const result = await leader.handleToolCall("create_task", {
        title: "Build login page",
        description: "Create a login page with email/password",
        priority: "high",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.taskId).toBeDefined();
      expect(parsed.title).toBe("Build login page");
      expect(parsed.status).toBe("pending");
      expect(taskBoard.size).toBe(1);
    });

    it("create_task with dependencies", async () => {
      const first = taskBoard.createTask({
        title: "First",
        description: "First task",
        createdBy: "leader-1",
      });

      const result = await leader.handleToolCall("create_task", {
        title: "Second",
        description: "Depends on first",
        dependencies: [first.id],
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      const task = taskBoard.getTask(parsed.taskId);
      expect(task!.dependencies).toContain(first.id);
    });

    it("assign_task assigns a task to an agent", async () => {
      const task = taskBoard.createTask({
        title: "Test task",
        description: "For testing",
        createdBy: "leader-1",
      });

      const result = await leader.handleToolCall("assign_task", {
        taskId: task.id,
        agentId: "dev-1",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.assignee).toBe("dev-1");

      const updated = taskBoard.getTask(task.id);
      expect(updated!.assignee).toBe("dev-1");
    });

    it("assign_task throws for non-existent task", async () => {
      await expect(
        leader.handleToolCall("assign_task", {
          taskId: "nonexistent",
          agentId: "dev-1",
        }),
      ).rejects.toThrow('Task "nonexistent" not found');
    });

    it("check_status returns specific task info", async () => {
      const task = taskBoard.createTask({
        title: "Check this",
        description: "For checking",
        createdBy: "leader-1",
      });

      const result = await leader.handleToolCall("check_status", {
        taskId: task.id,
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.task.id).toBe(task.id);
      expect(parsed.task.title).toBe("Check this");
      expect(parsed.task.status).toBe("pending");
    });

    it("check_status returns all tasks when no taskId", async () => {
      taskBoard.createTask({
        title: "Task A",
        description: "A",
        createdBy: "leader-1",
      });
      taskBoard.createTask({
        title: "Task B",
        description: "B",
        createdBy: "leader-1",
      });

      const result = await leader.handleToolCall("check_status", {});

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.tasks).toHaveLength(2);
    });

    it("check_status returns error for non-existent task", async () => {
      const result = await leader.handleToolCall("check_status", {
        taskId: "no-such-task",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("not found");
    });

    it("send_message publishes to message bus", async () => {
      const result = await leader.handleToolCall("send_message", {
        to: "dev-1",
        content: "Please start your task",
        type: "delegation",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.messageId).toBeDefined();
      expect(messageBus.messageCount).toBe(1);
    });

    it("send_message defaults type to chat", async () => {
      await leader.handleToolCall("send_message", {
        to: "dev-1",
        content: "Hello there",
      });

      const history = messageBus.getHistory("team-1-comms");
      expect(history).toHaveLength(1);
      expect(history[0].type).toBe("chat");
    });

    it("request_approval publishes an approval request", async () => {
      const task = taskBoard.createTask({
        title: "Task",
        description: "Desc",
        createdBy: "leader-1",
      });

      const result = await leader.handleToolCall("request_approval", {
        summary: "Plan to build login system",
        taskIds: [task.id],
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.awaitingApproval).toBe(true);

      const approvalMsgs = messageBus.getHistory("team-1-approvals");
      expect(approvalMsgs).toHaveLength(1);
      expect(approvalMsgs[0].type).toBe("approval_request");
      expect(approvalMsgs[0].to).toBe("user");
    });

    it("mark_complete completes a task in in_progress status", async () => {
      const task = taskBoard.createTask({
        title: "To complete",
        description: "Will be completed",
        createdBy: "leader-1",
        status: "in_progress",
      });

      const result = await leader.handleToolCall("mark_complete", {
        taskId: task.id,
        result: "Successfully completed the work",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.status).toBe("completed");

      const updated = taskBoard.getTask(task.id);
      expect(updated!.status).toBe("completed");
      expect(updated!.result).toBe("Successfully completed the work");
    });

    it("mark_complete completes a task in review status", async () => {
      const task = taskBoard.createTask({
        title: "In review",
        description: "Being reviewed",
        createdBy: "leader-1",
        status: "review",
      });

      const result = await leader.handleToolCall("mark_complete", {
        taskId: task.id,
        result: "Review passed",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.status).toBe("completed");
    });

    it("mark_complete fails for pending task", async () => {
      const task = taskBoard.createTask({
        title: "Pending",
        description: "Still pending",
        createdBy: "leader-1",
      });

      const result = await leader.handleToolCall("mark_complete", {
        taskId: task.id,
        result: "Cant complete this",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("pending");
    });

    it("returns error for unknown tool", async () => {
      const result = await leader.handleToolCall("unknown_tool", {});
      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Unknown tool");
    });
  });

  // ── decompose ─────────────────────────────────────────────────────────

  describe("decompose", () => {
    it("creates tasks from leader tool calls", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      // First call: leader returns tool calls to create tasks
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          toolCalls: [
            {
              id: "tc-1",
              name: "create_task",
              input: {
                title: "Setup project",
                description: "Initialize the project structure",
                priority: "high",
              },
            },
            {
              id: "tc-2",
              name: "create_task",
              input: {
                title: "Build API",
                description: "Create REST API endpoints",
                priority: "medium",
              },
            },
          ],
        }),
      );
      // Second call: leader confirms done (no more tool calls)
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          response: "I have created 2 tasks.",
          toolCalls: [],
        }),
      );

      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const tasks = await leader.decompose("Build a web application");

      expect(tasks).toHaveLength(2);
      expect(tasks[0].title).toBe("Setup project");
      expect(tasks[1].title).toBe("Build API");
      expect(taskBoard.size).toBe(2);
    });

    it("calls executor.run with tools", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await leader.decompose("Build something");

      expect(mockRun).toHaveBeenCalledOnce();
      const callArgs = mockRun.mock.calls[0];
      expect(callArgs[0]).toBe("session-1"); // sessionId
      expect(callArgs[1]).toContain("Build something"); // prompt includes objective
      expect(callArgs[2]).toHaveLength(6); // all leader tools
    });

    it("creates a session if none exists", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await leader.decompose("Test");

      expect(mockExecutor.createSession).toHaveBeenCalledOnce();
    });
  });

  // ── chat ──────────────────────────────────────────────────────────────

  describe("chat", () => {
    it("returns the response from executor", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          response: "The project is going well.",
          toolCalls: [],
        }),
      );
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const result = await leader.chat("How is the project going?");

      expect(result).toBe("The project is going well.");
    });

    it("handles tool calls during chat", async () => {
      const task = taskBoard.createTask({
        title: "Existing task",
        description: "Already exists",
        createdBy: "leader-1",
      });

      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          response: "Here is the status.",
          toolCalls: [
            {
              id: "tc-1",
              name: "check_status",
              input: { taskId: task.id },
            },
          ],
        }),
      );
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const result = await leader.chat("Check task status");
      expect(result).toBe("Here is the status.");
    });
  });

  // ── Error handling ────────────────────────────────────────────────────

  describe("error handling", () => {
    it("propagates executor errors in decompose", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockRejectedValueOnce(new Error("API error"));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(
        leader.decompose("Build something"),
      ).rejects.toThrow("API error");
    });

    it("propagates executor errors in chat", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockRejectedValueOnce(new Error("Network error"));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(leader.chat("Hello")).rejects.toThrow(
        "Network error",
      );
    });
  });
});
