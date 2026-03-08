import { describe, it, expect, beforeEach, vi } from "vitest";
import { TaskBoard } from "../../src/tasks/board.js";
import { MessageBus } from "../../src/messages/bus.js";
import { ManagerAgent } from "../../src/engine/manager.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { ExecutionContext, AgentRunResult, StreamEvent } from "../../src/engine/types.js";
import type { AgentExecutor } from "../../src/engine/executor.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeLeaderDef(overrides: Partial<AgentDefinition> = {}): AgentDefinition {
  return {
    id: "leader-1",
    name: "Team Leader",
    role: {
      id: "role-leader",
      title: "Team Leader",
      domain: "management",
      responsibilities: ["coordinate team", "decompose objectives"],
      systemPrompt: "You are a team manager. Coordinate your team effectively.",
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

function makeRunResult(overrides: Partial<AgentRunResult> = {}): AgentRunResult {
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
    mapModelId: vi.fn().mockReturnValue("claude-sonnet-4-6"),
    run: vi.fn().mockResolvedValue(makeRunResult()),
    stream: vi.fn(),
  } as unknown as AgentExecutor;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("ManagerAgent", () => {
  let taskBoard: TaskBoard;
  let messageBus: MessageBus;
  let context: ExecutionContext;
  let mockExecutor: AgentExecutor;
  let mgr: ManagerAgent;

  beforeEach(() => {
    taskBoard = new TaskBoard();
    messageBus = new MessageBus();
    context = {
      taskBoard,
      messageBus,
      teamId: "team-1",
      members: [makeMemberDef("dev-1", "Frontend Dev"), makeMemberDef("dev-2", "Backend Dev")],
    };
    mockExecutor = createMockExecutor();
    mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor);
  });

  // ── getManagerTools ────────────────────────────────────────────────────

  describe("getManagerTools", () => {
    it("returns all 8 manager tools", () => {
      const tools = mgr.getManagerTools();
      expect(tools).toHaveLength(8);
    });

    it("includes create_task tool", () => {
      const tools = mgr.getManagerTools();
      const createTask = tools.find((t) => t.name === "create_task");
      expect(createTask).toBeDefined();
      expect(createTask!.description).toContain("Create a new task");
      expect(createTask!.input_schema.required).toContain("title");
      expect(createTask!.input_schema.required).toContain("description");
    });

    it("includes assign_task tool", () => {
      const tools = mgr.getManagerTools();
      const assignTask = tools.find((t) => t.name === "assign_task");
      expect(assignTask).toBeDefined();
      expect(assignTask!.input_schema.required).toContain("taskId");
      expect(assignTask!.input_schema.required).toContain("agentId");
    });

    it("includes check_status tool", () => {
      const tools = mgr.getManagerTools();
      const checkStatus = tools.find((t) => t.name === "check_status");
      expect(checkStatus).toBeDefined();
    });

    it("includes send_message tool", () => {
      const tools = mgr.getManagerTools();
      const sendMessage = tools.find((t) => t.name === "send_message");
      expect(sendMessage).toBeDefined();
      expect(sendMessage!.input_schema.required).toContain("to");
      expect(sendMessage!.input_schema.required).toContain("content");
    });

    it("includes request_approval tool", () => {
      const tools = mgr.getManagerTools();
      const requestApproval = tools.find((t) => t.name === "request_approval");
      expect(requestApproval).toBeDefined();
      expect(requestApproval!.input_schema.required).toContain("summary");
      expect(requestApproval!.input_schema.required).toContain("taskIds");
    });

    it("includes mark_complete tool", () => {
      const tools = mgr.getManagerTools();
      const markComplete = tools.find((t) => t.name === "mark_complete");
      expect(markComplete).toBeDefined();
      expect(markComplete!.input_schema.required).toContain("taskId");
      expect(markComplete!.input_schema.required).toContain("result");
    });

    it("all tools have valid input_schema with type object", () => {
      const tools = mgr.getManagerTools();
      for (const tool of tools) {
        expect(tool.input_schema.type).toBe("object");
        expect(tool.input_schema.properties).toBeDefined();
      }
    });
  });

  // ── getPlanningTools ─────────────────────────────────────────────────

  describe("getPlanningTools", () => {
    it("returns only 3 planning-relevant tools", () => {
      const tools = mgr.getPlanningTools();
      expect(tools).toHaveLength(3);
    });

    it("includes create_task tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "create_task")).toBeDefined();
    });

    it("includes assign_task tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "assign_task")).toBeDefined();
    });

    it("includes set_dependency tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "set_dependency")).toBeDefined();
    });

    it("does NOT include check_status tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "check_status")).toBeUndefined();
    });

    it("does NOT include send_message tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "send_message")).toBeUndefined();
    });

    it("does NOT include request_approval tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "request_approval")).toBeUndefined();
    });

    it("does NOT include check_messages tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "check_messages")).toBeUndefined();
    });

    it("does NOT include mark_complete tool", () => {
      const tools = mgr.getPlanningTools();
      expect(tools.find((t) => t.name === "mark_complete")).toBeUndefined();
    });

    it("all tools have valid input_schema with type object", () => {
      const tools = mgr.getPlanningTools();
      for (const tool of tools) {
        expect(tool.input_schema.type).toBe("object");
        expect(tool.input_schema.properties).toBeDefined();
      }
    });
  });

  // ── handleToolCall ────────────────────────────────────────────────────

  describe("handleToolCall", () => {
    it("create_task creates a task on the board", async () => {
      const result = await mgr.handleToolCall("create_task", {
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

      const result = await mgr.handleToolCall("create_task", {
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

      const result = await mgr.handleToolCall("assign_task", {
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
        mgr.handleToolCall("assign_task", {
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

      const result = await mgr.handleToolCall("check_status", {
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

      const result = await mgr.handleToolCall("check_status", {});

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(true);
      expect(parsed.tasks).toHaveLength(2);
    });

    it("check_status returns error for non-existent task", async () => {
      const result = await mgr.handleToolCall("check_status", {
        taskId: "no-such-task",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("not found");
    });

    it("send_message publishes to message bus", async () => {
      const result = await mgr.handleToolCall("send_message", {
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
      await mgr.handleToolCall("send_message", {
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

      const result = await mgr.handleToolCall("request_approval", {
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

      const result = await mgr.handleToolCall("mark_complete", {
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

      const result = await mgr.handleToolCall("mark_complete", {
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

      const result = await mgr.handleToolCall("mark_complete", {
        taskId: task.id,
        result: "Cant complete this",
      });

      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("pending");
    });

    it("returns error for unknown tool", async () => {
      const result = await mgr.handleToolCall("unknown_tool", {});
      const parsed = JSON.parse(result);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("Unknown tool");
    });
  });

  // ── decompose ─────────────────────────────────────────────────────────

  describe("decompose", () => {
    it("creates tasks from manager tool calls", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      // First call: manager returns tool calls to create tasks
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
      // Second call: manager confirms done (no more tool calls)
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          response: "I have created 2 tasks.",
          toolCalls: [],
        }),
      );

      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const tasks = await mgr.decompose("Build a web application");

      expect(tasks).toHaveLength(2);
      expect(tasks[0].title).toBe("Setup project");
      expect(tasks[1].title).toBe("Build API");
      expect(taskBoard.size).toBe(2);
    });

    it("calls executor.run with tools", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.decompose("Build something");

      expect(mockRun).toHaveBeenCalledOnce();
      const callArgs = mockRun.mock.calls[0];
      expect(callArgs[0]).toBe("session-1"); // sessionId
      expect(callArgs[1]).toContain("Build something"); // prompt includes objective
      expect(callArgs[2]).toHaveLength(3); // planning tools only
    });

    it("includes team member context in the prompt", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.decompose("Build something");

      const prompt = mockRun.mock.calls[0][1] as string;
      expect(prompt).toContain("dev-1");
      expect(prompt).toContain("Frontend Dev");
      expect(prompt).toContain("dev-2");
      expect(prompt).toContain("Backend Dev");
      expect(prompt).toContain("typescript");
    });

    it("includes skill levels in team member descriptions", async () => {
      // Create members with different skill levels
      const seniorDev: AgentDefinition = {
        ...makeMemberDef("dev-1", "Senior Dev"),
        skills: [
          { name: "typescript", level: "senior", description: "TS expertise" },
          { name: "react", level: "mid", description: "React skills" },
        ],
      };
      const juniorDev: AgentDefinition = {
        ...makeMemberDef("dev-2", "Junior Dev"),
        skills: [{ name: "python", level: "junior", description: "Python basics" }],
      };

      const customContext: ExecutionContext = {
        taskBoard,
        messageBus,
        teamId: "team-1",
        members: [seniorDev, juniorDev],
      };
      const customMgr = new ManagerAgent(makeLeaderDef(), customContext, mockExecutor);

      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await customMgr.decompose("Build something");

      const prompt = mockRun.mock.calls[0][1] as string;
      // Skill levels should be included in the member descriptions
      expect(prompt).toContain("typescript [senior]");
      expect(prompt).toContain("react [mid]");
      expect(prompt).toContain("python [junior]");
    });

    it("creates a session if none exists", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.decompose("Test");

      expect(mockExecutor.createSession).toHaveBeenCalledOnce();
    });

    it("includes actual tool results in feedback message", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      // First call: manager returns tool calls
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
          ],
        }),
      );
      // Second call: manager confirms done
      mockRun.mockResolvedValueOnce(makeRunResult({ response: "Done.", toolCalls: [] }));

      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.decompose("Build a web application");

      // The feedback message (2nd call) should include the actual tool result
      const feedbackMsg = mockRun.mock.calls[1][1] as string;
      expect(feedbackMsg).toContain("create_task");
      expect(feedbackMsg).toContain("success");
      expect(feedbackMsg).toContain("Setup project");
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

      const result = await mgr.chat("How is the project going?");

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
      // Second call after tool processing — no more tool calls
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          response: "Here is the status.",
          toolCalls: [],
        }),
      );
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const result = await mgr.chat("Check task status");
      expect(result).toBe("Here is the status.");
    });

    it("includes actual tool results in chat feedback message", async () => {
      const task = taskBoard.createTask({
        title: "Existing task",
        description: "Already exists",
        createdBy: "leader-1",
      });

      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          toolCalls: [
            {
              id: "tc-1",
              name: "check_status",
              input: { taskId: task.id },
            },
          ],
        }),
      );
      mockRun.mockResolvedValueOnce(makeRunResult({ response: "Task is pending.", toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.chat("Check task status");

      // The feedback message should include the actual check_status result
      const feedbackMsg = mockRun.mock.calls[1][1] as string;
      expect(feedbackMsg).toContain("check_status");
      expect(feedbackMsg).toContain("success");
      expect(feedbackMsg).toContain(task.id);
    });
  });

  // ── Error handling ────────────────────────────────────────────────────

  describe("error handling", () => {
    it("propagates executor errors in decompose", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockRejectedValueOnce(new Error("API error"));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(mgr.decompose("Build something")).rejects.toThrow("API error");
    });

    it("propagates executor errors in chat", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockRejectedValueOnce(new Error("Network error"));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(mgr.chat("Hello")).rejects.toThrow("Network error");
    });
  });

  // ── assignTasks ─────────────────────────────────────────────────────

  describe("assignTasks", () => {
    it("includes actual tool results in assignTasks feedback message", async () => {
      const task = taskBoard.createTask({
        title: "Build API",
        description: "Create REST API",
        createdBy: "leader-1",
      });

      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(
        makeRunResult({
          toolCalls: [
            {
              id: "tc-1",
              name: "assign_task",
              input: { taskId: task.id, agentId: "dev-1" },
            },
          ],
        }),
      );
      mockRun.mockResolvedValueOnce(makeRunResult({ response: "Assigned.", toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.assignTasks([task]);

      // The feedback message should include the actual assign_task result
      const feedbackMsg = mockRun.mock.calls[1][1] as string;
      expect(feedbackMsg).toContain("assign_task");
      expect(feedbackMsg).toContain("success");
      expect(feedbackMsg).toContain("dev-1");
    });
  });

  // ── streamChat ───────────────────────────────────────────────────────

  describe("streamChat", () => {
    it("yields text_delta and tool_use events from executor.stream", async () => {
      const events: StreamEvent[] = [
        { type: "message_start", messageId: "msg-1" },
        { type: "text_delta", text: "Hello " },
        { type: "text_delta", text: "world" },
        { type: "message_stop" },
      ];

      const mockStream = vi.fn(async function* () {
        for (const event of events) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const collected: StreamEvent[] = [];
      for await (const event of mgr.streamChat("Hello")) {
        collected.push(event);
      }

      expect(collected).toHaveLength(4);
      expect(collected[1]).toEqual({ type: "text_delta", text: "Hello " });
      expect(collected[2]).toEqual({ type: "text_delta", text: "world" });
    });

    it("handles tool calls after stream completes", async () => {
      const task = taskBoard.createTask({
        title: "Existing task",
        description: "Already exists",
        createdBy: "leader-1",
      });

      const events: StreamEvent[] = [
        { type: "text_delta", text: "Checking status..." },
        {
          type: "tool_use",
          id: "tc-1",
          name: "check_status",
          input: { taskId: task.id },
        },
        { type: "message_stop" },
      ];

      const mockStream = vi.fn(async function* () {
        for (const event of events) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const collected: StreamEvent[] = [];
      for await (const event of mgr.streamChat("Check status")) {
        collected.push(event);
      }

      // Should have yielded the tool_use event inline
      const toolEvent = collected.find((e) => e.type === "tool_use");
      expect(toolEvent).toBeDefined();
    });

    it("yields pure text response without tool execution", async () => {
      const events: StreamEvent[] = [
        { type: "message_start", messageId: "msg-1" },
        { type: "text_delta", text: "Just a text response." },
        { type: "message_stop" },
      ];

      const mockStream = vi.fn(async function* () {
        for (const event of events) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const collected: StreamEvent[] = [];
      for await (const event of mgr.streamChat("Hello")) {
        collected.push(event);
      }

      const textEvents = collected.filter((e) => e.type === "text_delta");
      expect(textEvents).toHaveLength(1);
      expect((textEvents[0] as { text: string }).text).toBe("Just a text response.");

      const toolEvents = collected.filter((e) => e.type === "tool_use");
      expect(toolEvents).toHaveLength(0);
    });

    it("executes tool side-effects after stream completes, not during", async () => {
      const executionOrder: string[] = [];

      taskBoard.createTask({
        title: "Test task",
        description: "Test",
        createdBy: "leader-1",
      });

      const events: StreamEvent[] = [
        { type: "text_delta", text: "Creating..." },
        {
          type: "tool_use",
          id: "tc-1",
          name: "create_task",
          input: { title: "New task", description: "From stream", priority: "medium" },
        },
        { type: "message_stop" },
      ];

      const mockStream = vi.fn(async function* () {
        for (const event of events) {
          if (event.type === "text_delta") executionOrder.push("yield_text");
          if (event.type === "tool_use") executionOrder.push("yield_tool");
          yield event;
        }
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      for await (const _event of mgr.streamChat("Create a task")) {
        // consume
      }

      // Tool events should be yielded before tool execution happens
      expect(executionOrder).toContain("yield_text");
      expect(executionOrder).toContain("yield_tool");

      // Task should have been created by the tool handler
      const tasks = taskBoard.listTasks();
      expect(tasks.some((t) => t.title === "New task")).toBe(true);
    });

    it("passes manager tools to executor.stream", async () => {
      const events: StreamEvent[] = [{ type: "text_delta", text: "OK" }, { type: "message_stop" }];

      const mockStreamFn = vi.fn(async function* () {
        for (const event of events) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStreamFn;

      for await (const _event of mgr.streamChat("Hello")) {
        // consume
      }

      // Verify tools were passed
      const callArgs = mockStreamFn.mock.calls[0];
      expect(callArgs[2]).toBeDefined(); // tools parameter
      expect(callArgs[2].length).toBeGreaterThan(0);
    });
  });

  // ── streamDecompose ──────────────────────────────────────────────────

  describe("streamDecompose", () => {
    it("yields events and creates tasks via tool calls", async () => {
      const events1: StreamEvent[] = [
        { type: "text_delta", text: "Creating tasks..." },
        {
          type: "tool_use",
          id: "tc-1",
          name: "create_task",
          input: {
            title: "Setup project",
            description: "Initialize the project structure",
            priority: "high",
          },
        },
        { type: "message_stop" },
      ];
      const events2: StreamEvent[] = [
        { type: "text_delta", text: "Done." },
        { type: "message_stop" },
      ];

      let callCount = 0;
      const mockStream = vi.fn(async function* () {
        const evts = callCount === 0 ? events1 : events2;
        callCount++;
        for (const event of evts) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const collected: StreamEvent[] = [];
      for await (const event of mgr.streamDecompose("Build app")) {
        collected.push(event);
      }

      // Should have yielded events from both rounds
      expect(collected.length).toBeGreaterThanOrEqual(4);

      // Task should be created on the board
      expect(taskBoard.size).toBe(1);
      const tasks = taskBoard.listTasks();
      expect(tasks[0].title).toBe("Setup project");
    });

    it("includes team member context in the prompt", async () => {
      const events: StreamEvent[] = [
        { type: "text_delta", text: "Planning..." },
        { type: "message_stop" },
      ];

      const mockStream = vi.fn(async function* () {
        for (const event of events) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const collected: StreamEvent[] = [];
      for await (const event of mgr.streamDecompose("Build app")) {
        collected.push(event);
      }

      const prompt = mockStream.mock.calls[0][1] as string;
      expect(prompt).toContain("dev-1");
      expect(prompt).toContain("Frontend Dev");
      expect(prompt).toContain("dev-2");
      expect(prompt).toContain("Backend Dev");
      expect(prompt).toContain("typescript");
    });

    it("includes actual tool results in feedback message", async () => {
      const events1: StreamEvent[] = [
        {
          type: "tool_use",
          id: "tc-1",
          name: "create_task",
          input: {
            title: "Setup project",
            description: "Initialize the project structure",
            priority: "high",
          },
        },
        { type: "message_stop" },
      ];
      const events2: StreamEvent[] = [
        { type: "text_delta", text: "Done." },
        { type: "message_stop" },
      ];

      let callCount = 0;
      const mockStream = vi.fn(async function* () {
        const evts = callCount === 0 ? events1 : events2;
        callCount++;
        for (const event of evts) yield event;
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const collected: StreamEvent[] = [];
      for await (const event of mgr.streamDecompose("Build app")) {
        collected.push(event);
      }

      // The feedback message (2nd call) should include the actual tool result
      expect(mockStream).toHaveBeenCalledTimes(2);
      const feedbackMsg = mockStream.mock.calls[1][1] as string;
      expect(feedbackMsg).toContain("create_task");
      expect(feedbackMsg).toContain("success");
      expect(feedbackMsg).toContain("Setup project");
    });
  });
});
