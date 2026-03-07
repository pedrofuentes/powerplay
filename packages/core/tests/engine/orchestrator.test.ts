import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { AgentRunResult, StreamEvent } from "../../src/engine/types.js";
import type { OrchestratorEvent } from "../../src/engine/orchestrator.js";
import { logger } from "../../src/logger.js";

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

import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { TaskStore } from "../../src/persistence/tasks.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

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
      responsibilities: ["coordinate team", "decompose objectives"],
      systemPrompt: "You are a team manager.",
    },
    skills: [
      {
        name: "project-management",
        level: "senior",
        description: "PM expertise",
      },
    ],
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
    skills: [
      {
        name: "typescript",
        level: "senior",
        description: "TS expertise",
      },
    ],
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

describe("Orchestrator", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.resetAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  // ── Accessors ─────────────────────────────────────────────────────────

  describe("accessors", () => {
    it("provides access to the task board", () => {
      const board = orchestrator.getTaskBoard();
      expect(board).toBeDefined();
      expect(board.size).toBe(0);
    });

    it("provides access to the message bus", () => {
      const bus = orchestrator.getMessageBus();
      expect(bus).toBeDefined();
      expect(bus.messageCount).toBe(0);
    });

    it("exposes a traceId (correlationId)", () => {
      const id = orchestrator.traceId;
      expect(typeof id).toBe("string");
      expect(id.length).toBeGreaterThan(0);
    });

    it("returns a stable traceId across calls", () => {
      expect(orchestrator.traceId).toBe(orchestrator.traceId);
    });

    it("returns unique traceIds for different instances", () => {
      const other = new Orchestrator(makeTeamConfig(), "test-key");
      expect(orchestrator.traceId).not.toBe(other.traceId);
    });
  });

  // ── Correlation Logging ────────────────────────────────────────────────

  describe("correlation logging", () => {
    it("logs planning started and plan created with correlationId", async () => {
      const infoSpy = vi.spyOn(logger, "info");
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "T1", description: "d", priority: "high" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Build something");

      const calls = infoSpy.mock.calls;
      const planStart = calls.find(([msg]) => msg === "Planning started");
      expect(planStart).toBeDefined();
      expect(planStart![1]).toMatchObject({
        correlationId: orchestrator.traceId,
        objective: "Build something",
      });

      const planCreated = calls.find(([msg]) => msg === "Plan created");
      expect(planCreated).toBeDefined();
      expect(planCreated![1]).toMatchObject({
        correlationId: orchestrator.traceId,
        taskCount: 1,
      });

      infoSpy.mockRestore();
    });

    it("logs execution started and completed with correlationId", async () => {
      const infoSpy = vi.spyOn(logger, "info");
      // Create and approve a task first
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "T1", description: "d" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Planned."));

      await orchestrator.plan("Do work");
      infoSpy.mockClear();

      // Approve
      await orchestrator.approvePlan();

      // Execute — manager assigns, agent runs, manager synthesizes
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "assign_task",
              input: {
                taskId: orchestrator.getTaskBoard().listTasks()[0].id,
                agentId: "dev-1",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockResolvedValueOnce(makeTextResponse("Task result"))
        .mockResolvedValueOnce(makeTextResponse("Summary"));

      await orchestrator.execute();

      const calls = infoSpy.mock.calls;
      const execStart = calls.find(([msg]) => msg === "Execution started");
      expect(execStart).toBeDefined();
      expect(execStart![1]).toHaveProperty("correlationId", orchestrator.traceId);

      const execDone = calls.find(([msg]) => msg === "Execution completed");
      expect(execDone).toBeDefined();
      expect(execDone![1]).toHaveProperty("correlationId", orchestrator.traceId);
      expect(execDone![1]).toHaveProperty("completedTaskCount");

      infoSpy.mockRestore();
    });
  });

  // ── plan() ────────────────────────────────────────────────────────────

  describe("plan", () => {
    it("calls manager.decompose and returns tasks", async () => {
      // Manager creates tasks via tool calls, then confirms
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Task A",
                description: "First task",
                priority: "high",
              },
            },
            {
              name: "create_task",
              input: {
                title: "Task B",
                description: "Second task",
                priority: "medium",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("I have created 2 tasks for the objective."));

      const tasks = await orchestrator.plan("Build a web app");

      expect(tasks).toHaveLength(2);
      expect(tasks[0].title).toBe("Task A");
      expect(tasks[1].title).toBe("Task B");
      expect(orchestrator.getTaskBoard().size).toBe(2);
    });

    it("emits plan_created event", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Single task",
                description: "A task",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      await orchestrator.plan("Do something");

      const planEvent = events.find((e) => e.type === "plan_created");
      expect(planEvent).toBeDefined();
      if (planEvent && planEvent.type === "plan_created") {
        expect(planEvent.tasks).toHaveLength(1);
      }
    });

    it("handles no tasks created", async () => {
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("The objective is unclear, no tasks needed."),
      );

      const tasks = await orchestrator.plan("Unclear objective");

      expect(tasks).toHaveLength(0);
    });
  });

  // ── approvePlan / rejectPlan ──────────────────────────────────────────

  describe("approvePlan", () => {
    it("transitions planned tasks to approved", async () => {
      // Create tasks via plan
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Approve me",
                description: "Task to approve",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test objective");
      expect(tasks).toHaveLength(1);

      await orchestrator.approvePlan();

      const board = orchestrator.getTaskBoard();
      const updatedTask = board.getTask(tasks[0].id);
      expect(updatedTask!.status).toBe("approved");
    });

    it("emits plan_approved event", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "T", description: "D" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Test");

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      await orchestrator.approvePlan();

      expect(events.some((e) => e.type === "plan_approved")).toBe(true);
    });
  });

  describe("rejectPlan", () => {
    it("transitions pending tasks to rejected", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Reject me",
                description: "Will be rejected",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");

      await orchestrator.rejectPlan("Not a good plan");

      const board = orchestrator.getTaskBoard();
      const updatedTask = board.getTask(tasks[0].id);
      expect(updatedTask!.status).toBe("rejected");
      expect(updatedTask!.result).toBe("Not a good plan");
    });

    it("emits plan_rejected event with reason", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "T", description: "D" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Test");

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      await orchestrator.rejectPlan("Bad plan");

      const rejectEvent = events.find((e) => e.type === "plan_rejected");
      expect(rejectEvent).toBeDefined();
      if (rejectEvent && rejectEvent.type === "plan_rejected") {
        expect(rejectEvent.reason).toBe("Bad plan");
      }
    });
  });

  // ── execute() ─────────────────────────────────────────────────────────

  describe("execute", () => {
    it("runs approved ready tasks and returns synthesis", async () => {
      // Step 1: Plan creates tasks
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Build feature",
                description: "Build the main feature",
              },
            },
          ]),
        )
        // Step 2: Manager confirms decomposition done
        .mockResolvedValueOnce(makeTextResponse("Tasks created."));

      const tasks = await orchestrator.plan("Build feature");
      await orchestrator.approvePlan();

      // Step 3: Manager assigns tasks (no tool calls)
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Tasks assigned."))
        // Step 4: Agent runs task
        .mockResolvedValueOnce(makeTextResponse("Feature has been built successfully."))
        // Step 5: Manager synthesizes results
        .mockResolvedValueOnce(makeTextResponse("All tasks completed. The feature is ready."));

      const summary = await orchestrator.execute();

      expect(summary).toContain("All tasks completed. The feature is ready.");
      expect(summary).toContain("Token usage per task:");
    });

    it("emits task_started and execution_complete events", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Task 1", description: "Do something" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Test");
      await orchestrator.approvePlan();

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      // Assign + run + synthesize
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockResolvedValueOnce(makeTextResponse("Task result."))
        .mockResolvedValueOnce(makeTextResponse("Summary."));

      await orchestrator.execute();

      expect(events.some((e) => e.type === "task_started")).toBe(true);
      expect(events.some((e) => e.type === "execution_complete")).toBe(true);
    });

    it("handles task execution failure with orchestrator-level retry", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Fail task", description: "Will fail" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Test");
      await orchestrator.approvePlan();

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      // Assign succeeds, task execution fails twice (original + orchestrator retry), then synthesize
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockRejectedValueOnce(new Error("Agent failed"))
        .mockRejectedValueOnce(new Error("Agent failed again"))
        .mockResolvedValueOnce(makeTextResponse("Partial results."));

      const summary = await orchestrator.execute();

      expect(events.some((e) => e.type === "task_failed")).toBe(true);
      const failEvent = events.find((e) => e.type === "task_failed");
      if (failEvent && failEvent.type === "task_failed") {
        expect(failEvent.error).toContain("Agent failed");
      }
      expect(summary).toContain("Partial results.");
    });

    it("succeeds on orchestrator-level retry after initial failure", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Retry task", description: "Will succeed on retry" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Test");
      await orchestrator.approvePlan();

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      // Assign succeeds, first attempt fails, retry succeeds, then synthesize
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockRejectedValueOnce(new Error("Session not found"))
        .mockResolvedValueOnce(makeTextResponse("Task completed on retry."))
        .mockResolvedValueOnce(makeTextResponse("Summary."));

      const summary = await orchestrator.execute();

      expect(events.some((e) => e.type === "task_completed")).toBe(true);
      expect(events.some((e) => e.type === "task_failed")).toBe(false);
      expect(summary).toContain("Summary.");
    });

    it("cascade-rejects dependent tasks when a task fails", async () => {
      // Plan with one task, then manually add a dependent task
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Parent task", description: "This will fail" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done planning."));

      const planTasks = await orchestrator.plan("Test");
      await orchestrator.approvePlan();

      // Create a child task that depends on the parent
      const board = orchestrator.getTaskBoard();
      const parentId = planTasks[0].id;
      const childTask = board.createTask({
        title: "Child task",
        description: "Depends on parent",
        createdBy: "leader-1",
        status: "approved",
        assignee: "dev-2",
        dependencies: [parentId],
      });

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      // Assign succeeds, parent execution fails twice (original + retry), then synthesize
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockRejectedValueOnce(new Error("Parent agent broke"))
        .mockRejectedValueOnce(new Error("Parent agent still broken"))
        .mockResolvedValueOnce(makeTextResponse("Cascade summary."));

      const summary = await orchestrator.execute();

      // Parent should be rejected
      expect(board.getTask(parentId)?.status).toBe("rejected");
      // Child should be cascade-rejected
      expect(board.getTask(childTask.id)?.status).toBe("rejected");
      expect(board.getTask(childTask.id)?.result).toContain("Blocked by failed dependency");
      expect(summary).toContain("Cascade summary.");
    });

    it("emits task_retry events on transient errors", async () => {
      vi.useFakeTimers();

      // Plan and approve
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            { name: "create_task", input: { title: "Retry task", description: "Tests retry" } },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done planning."));

      await orchestrator.plan("Retry test");
      await orchestrator.approvePlan();

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e: OrchestratorEvent) => events.push(e));

      // Assign succeeds, first attempt fails with transient error, second succeeds, then synthesize
      const rateLimitErr = Object.assign(new Error("rate limit exceeded"), { status: 429 });
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockRejectedValueOnce(rateLimitErr)
        .mockResolvedValueOnce(makeTextResponse("Success on retry!"))
        .mockResolvedValueOnce(makeTextResponse("Summary."));

      // Execute with timer advancement to handle retry delays
      const executePromise = orchestrator.execute();
      // Advance past the retry delay
      await vi.advanceTimersByTimeAsync(5000);
      const summary = await executePromise;

      vi.useRealTimers();

      expect(summary).toContain("Summary.");

      const retryEvents = events.filter((e) => e.type === "task_retry");
      expect(retryEvents.length).toBe(1);
      if (retryEvents[0].type === "task_retry") {
        expect(retryEvents[0].attempt).toBe(1);
        expect(retryEvents[0].maxRetries).toBe(3);
        expect(retryEvents[0].delayMs).toBeGreaterThan(0);
        expect(retryEvents[0].error).toContain("Rate limit");
      }
    });
  });

  // ── chatWithAgent / chatWithManager ────────────────────────────────────

  describe("chatWithAgent", () => {
    it("chats with a team member agent", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("I am the frontend developer."));

      const response = await orchestrator.chatWithAgent("dev-1", "Who are you?");

      expect(response).toBe("I am the frontend developer.");
    });

    it("throws for non-existent agent", async () => {
      await expect(orchestrator.chatWithAgent("nonexistent", "Hello")).rejects.toThrow(
        'Agent "nonexistent" not found',
      );
    });

    it("reuses sessions for the same agent", async () => {
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("First response"))
        .mockResolvedValueOnce(makeTextResponse("Second response"));

      await orchestrator.chatWithAgent("dev-1", "Hello");
      await orchestrator.chatWithAgent("dev-1", "Again");

      // Both calls should use the same session - verify second call has conversation history
      const secondCallArgs = mockCreate.mock.calls[1][0];
      expect(secondCallArgs.messages.length).toBeGreaterThan(1);
    });
  });

  describe("chatWithManager", () => {
    it("chats with the team manager", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("The team is on track."));

      const response = await orchestrator.chatWithManager("How is the team?");

      expect(response).toBe("The team is on track.");
    });
  });

  // ── streamChatWithAgent / streamChatWithManager ───────────────────────

  // Helper: create async iterable from raw Anthropic-style events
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

  /** Build raw Anthropic stream events that yield given text chunks. */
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

  /** Collect all events from an async generator into an array. */
  async function collectEvents(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
    const result: StreamEvent[] = [];
    for await (const event of gen) {
      result.push(event);
    }
    return result;
  }

  /** Extract only text content from collected stream events. */
  function extractText(events: StreamEvent[]): string {
    return events
      .filter((e): e is StreamEvent & { type: "text_delta" } => e.type === "text_delta")
      .map((e) => e.text)
      .join("");
  }

  describe("streamChatWithAgent", () => {
    it("yields text events from a streaming response", async () => {
      mockStream.mockReturnValueOnce(makeRawStreamEvents("Hello ", "world!"));

      const events = await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hi"));

      const text = extractText(events);
      expect(text).toContain("Hello ");
      expect(text).toContain("world!");
    });

    it("throws for non-existent agent", async () => {
      const gen = orchestrator.streamChatWithAgent("nonexistent", "Hello");
      await expect(gen.next()).rejects.toThrow('Agent "nonexistent" not found');
    });

    it("reuses sessions for the same agent", async () => {
      mockStream
        .mockReturnValueOnce(makeRawStreamEvents("First"))
        .mockReturnValueOnce(makeRawStreamEvents("Second"));

      await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hello"));
      await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Again"));

      // Second call should have conversation history (more messages)
      const secondCallArgs = mockStream.mock.calls[1][0];
      expect(secondCallArgs.messages.length).toBeGreaterThan(1);
    });

    it("strips <tool_call> XML from text_delta events", async () => {
      mockStream.mockReturnValueOnce(
        makeRawStreamEvents("Here is my answer.", "<tool_call>secret</tool_call>", " Done."),
      );

      const events = await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hi"));
      const text = extractText(events);

      expect(text).toContain("Here is my answer.");
      expect(text).toContain("Done.");
      expect(text).not.toContain("<tool_call>");
      expect(text).not.toContain("secret");
    });

    it("strips <tool_result> XML from text_delta events", async () => {
      mockStream.mockReturnValueOnce(
        makeRawStreamEvents("Answer: ", "<tool_result>internal data</tool_result>", " end."),
      );

      const events = await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hi"));
      const text = extractText(events);

      expect(text).toContain("Answer:");
      expect(text).toContain("end.");
      expect(text).not.toContain("<tool_result>");
      expect(text).not.toContain("internal data");
    });

    it("handles <tool_call> XML split across text_delta chunks", async () => {
      mockStream.mockReturnValueOnce(
        makeRawStreamEvents("Hello <tool_c", "all>hidden</tool_call> world"),
      );

      const events = await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hi"));
      const text = extractText(events);

      expect(text).toContain("Hello");
      expect(text).toContain("world");
      expect(text).not.toContain("<tool_call>");
      expect(text).not.toContain("hidden");
    });

    it("passes through non-text events unchanged", async () => {
      mockStream.mockReturnValueOnce(makeRawStreamEvents("Response text"));

      const events = await collectEvents(orchestrator.streamChatWithAgent("dev-1", "Hi"));

      expect(events.some((e) => e.type === "message_start")).toBe(true);
      expect(events.some((e) => e.type === "message_stop")).toBe(true);
    });
  });

  describe("streamChatWithManager", () => {
    it("yields text events from a streaming response", async () => {
      mockStream.mockReturnValueOnce(makeRawStreamEvents("Team status: all good."));

      const events = await collectEvents(orchestrator.streamChatWithManager("How is the team?"));
      const text = extractText(events);

      expect(text).toContain("Team status: all good.");
    });

    it("strips <tool_call> XML from text_delta events", async () => {
      mockStream.mockReturnValueOnce(
        makeRawStreamEvents("Status: good.", "<tool_call>check_status</tool_call>", " Done."),
      );

      const events = await collectEvents(orchestrator.streamChatWithManager("Status?"));
      const text = extractText(events);

      expect(text).toContain("Status: good.");
      expect(text).toContain("Done.");
      expect(text).not.toContain("<tool_call>");
      expect(text).not.toContain("check_status");
    });
  });

  // ── Session resume across CLI invocations ─────────────────────────────

  describe("session resume in chat", () => {
    function makeResumeSessionStore(agentId: string, sessionId: string) {
      return {
        save: vi.fn(),
        get: vi.fn(),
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
                  { role: "user", content: "Previous message" },
                  { role: "assistant", content: "Previous response" },
                ],
                status: "active" as const,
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

    it("creates a fresh chat session even when persisted task session exists", async () => {
      const store = makeResumeSessionStore("dev-1", "persisted-session-abc");
      const resumeOrch = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });

      mockCreate.mockResolvedValueOnce(makeTextResponse("Continued conversation"));

      // Chat should work without throwing, using a fresh session
      const response = await resumeOrch.chatWithAgent("dev-1", "Continue our chat");
      expect(response).toBe("Continued conversation");

      // Chat uses a fresh session — should NOT carry persisted task history
      const callArgs = mockCreate.mock.calls.at(-1)?.[0];
      expect(callArgs.messages.length).toBe(1);
    });

    it("creates a fresh streaming chat session even when persisted task session exists", async () => {
      const store = makeResumeSessionStore("dev-1", "persisted-session-xyz");
      const resumeOrch = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        sessionStore: store as never,
      });

      mockStream.mockReturnValueOnce(makeRawStreamEvents("Continued!"));

      // Streaming chat should work without throwing, using a fresh session
      const events = await collectEvents(resumeOrch.streamChatWithAgent("dev-1", "Continue"));
      const text = extractText(events);
      expect(text).toContain("Continued!");
    });
  });

  // ── Manager chat guidance ─────────────────────────────────────────────

  describe("chatWithManager guidance", () => {
    it("includes conversation guidance in manager chat messages", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("Sure, happy to chat!"));

      await orchestrator.chatWithManager("How are you?");

      const callArgs = mockCreate.mock.calls.at(-1)?.[0];
      const userMessage = callArgs.messages.find(
        (m: { role: string }) => m.role === "user",
      )?.content;
      expect(userMessage).toContain("How are you?");
      expect(userMessage).toMatch(/respond.*natural|convers/i);
    });

    it("includes conversation guidance in streaming manager chat", async () => {
      mockStream.mockReturnValueOnce(makeRawStreamEvents("Chatting naturally!"));

      await collectEvents(orchestrator.streamChatWithManager("Tell me about the team"));

      const callArgs = mockStream.mock.calls.at(-1)?.[0];
      const userMessage = callArgs.messages.find(
        (m: { role: string }) => m.role === "user",
      )?.content;
      expect(userMessage).toContain("Tell me about the team");
      expect(userMessage).toMatch(/respond.*natural|convers/i);
    });
  });

  // ── Event subscription ────────────────────────────────────────────────

  describe("subscribe/unsubscribe", () => {
    it("subscribes and receives events", async () => {
      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      mockCreate.mockResolvedValueOnce(makeTextResponse("No tasks."));

      await orchestrator.plan("Test");

      expect(events.some((e) => e.type === "plan_created")).toBe(true);
    });

    it("unsubscribes and stops receiving events", async () => {
      const events: OrchestratorEvent[] = [];
      const unsub = orchestrator.subscribe((e) => events.push(e));

      mockCreate.mockResolvedValueOnce(makeTextResponse("No tasks."));
      await orchestrator.plan("Test 1");

      unsub();

      mockCreate.mockResolvedValueOnce(makeTextResponse("No tasks."));
      await orchestrator.plan("Test 2");

      // Should only have 1 plan_created event
      const planEvents = events.filter((e) => e.type === "plan_created");
      expect(planEvents).toHaveLength(1);
    });

    it("supports multiple listeners", async () => {
      const events1: OrchestratorEvent[] = [];
      const events2: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events1.push(e));
      orchestrator.subscribe((e) => events2.push(e));

      mockCreate.mockResolvedValueOnce(makeTextResponse("No tasks."));
      await orchestrator.plan("Test");

      expect(events1).toHaveLength(events2.length);
    });

    it("does not affect other listeners when one unsubscribes", async () => {
      const events1: OrchestratorEvent[] = [];
      const events2: OrchestratorEvent[] = [];
      const unsub1 = orchestrator.subscribe((e) => events1.push(e));
      orchestrator.subscribe((e) => events2.push(e));

      mockCreate.mockResolvedValueOnce(makeTextResponse("No tasks."));
      await orchestrator.plan("Test 1");

      unsub1();

      mockCreate.mockResolvedValueOnce(makeTextResponse("No tasks."));
      await orchestrator.plan("Test 2");

      expect(events1.filter((e) => e.type === "plan_created")).toHaveLength(1);
      expect(events2.filter((e) => e.type === "plan_created")).toHaveLength(2);
    });
  });

  // -- Constructor overloading -----------------------------------------------

  describe("constructor overloading", () => {
    it("works with old (team, apiKey) signature", () => {
      const orch = new Orchestrator(makeTeamConfig(), "test-key");
      expect(orch.getTaskBoard()).toBeDefined();
      expect(orch.getMessageBus()).toBeDefined();
    });

    it("works with new options-based signature", () => {
      const orch = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
      });
      expect(orch.getTaskBoard()).toBeDefined();
      expect(orch.getMessageBus()).toBeDefined();
    });

    it("options-based constructor accepts optional taskStore", () => {
      mkdirSync(TMP_ROOT, { recursive: true });
      const tmpDir = mkdtempSync(join(TMP_ROOT, "orch-ctor-test-"));
      try {
        const store = new TaskStore(tmpDir);
        const orch = new Orchestrator({
          team: makeTeamConfig(),
          apiKey: "test-key",
          taskStore: store,
        });
        expect(orch.getTaskBoard()).toBeDefined();
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  // -- approveTask -----------------------------------------------------------

  describe("approveTask", () => {
    it("approves a single task from pending status (pending -> planned -> approved)", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Approve me", description: "Single approval" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      expect(tasks).toHaveLength(1);
      expect(tasks[0].status).toBe("pending");

      const approved = orchestrator.approveTask(tasks[0].id);
      expect(approved.status).toBe("approved");
    });

    it("approves a task from planned status (planned -> approved)", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Plan then approve", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      // Manually transition to planned
      orchestrator.getTaskBoard().submitPlan(tasks[0].id, "A plan");

      const approved = orchestrator.approveTask(tasks[0].id);
      expect(approved.status).toBe("approved");
    });

    it("throws on non-existent task", () => {
      expect(() => orchestrator.approveTask("nonexistent-id")).toThrow(
        'Task "nonexistent-id" not found',
      );
    });

    it("throws on already approved task", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Already done", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      orchestrator.approveTask(tasks[0].id);

      expect(() => orchestrator.approveTask(tasks[0].id)).toThrow(/Invalid transition/);
    });

    it("throws on completed task", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Completed", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      // Force to completed state
      const board = orchestrator.getTaskBoard();
      board.submitPlan(tasks[0].id, "plan");
      board.approve(tasks[0].id);
      board.transition(tasks[0].id, "in_progress");
      board.complete(tasks[0].id, "done");

      expect(() => orchestrator.approveTask(tasks[0].id)).toThrow(/Invalid transition/);
    });

    it("emits task_approved event", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Event test", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      orchestrator.approveTask(tasks[0].id);

      const approvedEvent = events.find((e) => e.type === "task_approved");
      expect(approvedEvent).toBeDefined();
      if (approvedEvent && approvedEvent.type === "task_approved") {
        expect(approvedEvent.taskId).toBe(tasks[0].id);
      }
    });
  });

  // -- rejectTask ------------------------------------------------------------

  describe("rejectTask", () => {
    it("rejects a single task with a reason", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Reject me", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      const rejected = orchestrator.rejectTask(tasks[0].id, "Not needed");

      expect(rejected.status).toBe("rejected");
      expect(rejected.result).toBe("Not needed");
    });

    it("throws on non-existent task", () => {
      expect(() => orchestrator.rejectTask("ghost", "no reason")).toThrow('Task "ghost" not found');
    });

    it("emits task_rejected event", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Reject event", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      orchestrator.rejectTask(tasks[0].id, "Bad approach");

      const rejectedEvent = events.find((e) => e.type === "task_rejected");
      expect(rejectedEvent).toBeDefined();
      if (rejectedEvent && rejectedEvent.type === "task_rejected") {
        expect(rejectedEvent.taskId).toBe(tasks[0].id);
        expect(rejectedEvent.reason).toBe("Bad approach");
      }
    });
  });

  // -- getTeam ---------------------------------------------------------------

  describe("getTeam", () => {
    it("returns the team config", () => {
      const team = orchestrator.getTeam();
      expect(team).toBeDefined();
      expect(team.id).toBe("team-1");
      expect(team.name).toBe("Test Team");
      expect(team.manager.id).toBe("leader-1");
      expect(team.members).toHaveLength(2);
    });
  });

  // -- listAllTasks ----------------------------------------------------------

  describe("listAllTasks", () => {
    it("returns all tasks from the board", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Task A", description: "First" },
            },
            {
              name: "create_task",
              input: { title: "Task B", description: "Second" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Test");

      const allTasks = orchestrator.listAllTasks();
      expect(allTasks).toHaveLength(2);
      expect(allTasks.map((t) => t.title).sort()).toEqual(["Task A", "Task B"]);
    });

    it("returns empty array when no tasks exist", () => {
      expect(orchestrator.listAllTasks()).toEqual([]);
    });
  });

  // -- TaskStore persistence -------------------------------------------------

  describe("TaskStore persistence", () => {
    let tmpDir: string;
    let store: TaskStore;
    let orchWithStore: Orchestrator;

    beforeEach(() => {
      mkdirSync(TMP_ROOT, { recursive: true });
      tmpDir = mkdtempSync(join(TMP_ROOT, "orch-persist-test-"));
      store = new TaskStore(tmpDir);
      orchWithStore = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        taskStore: store,
      });
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("persists tasks created via plan()", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Persist me", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchWithStore.plan("Test");
      expect(tasks).toHaveLength(1);

      // Verify task was persisted to store
      const stored = store.get(tasks[0].id);
      expect(stored).not.toBeNull();
      expect(stored!.title).toBe("Persist me");
    });

    it("persists tasks approved via approvePlan()", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Approve persist", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchWithStore.plan("Test");
      await orchWithStore.approvePlan();

      const stored = store.get(tasks[0].id);
      expect(stored).not.toBeNull();
      expect(stored!.status).toBe("approved");
    });

    it("persists tasks rejected via rejectPlan()", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Reject persist", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchWithStore.plan("Test");
      await orchWithStore.rejectPlan("Bad plan");

      const stored = store.get(tasks[0].id);
      expect(stored).not.toBeNull();
      expect(stored!.status).toBe("rejected");
      expect(stored!.result).toBe("Bad plan");
    });

    it("persists tasks approved via approveTask()", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Single approve persist", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchWithStore.plan("Test");
      orchWithStore.approveTask(tasks[0].id);

      const stored = store.get(tasks[0].id);
      expect(stored).not.toBeNull();
      expect(stored!.status).toBe("approved");
    });

    it("constructor loads existing tasks from store", async () => {
      // Create tasks in the first orchestrator
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Persistent Task", description: "Survives restart" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchWithStore.plan("Test");
      const taskId = tasks[0].id;

      // Create a NEW orchestrator with the same store
      vi.clearAllMocks();
      const orchWithStore2 = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        taskStore: store,
      });

      // The new orchestrator should have the task loaded
      const allTasks = orchWithStore2.listAllTasks();
      expect(allTasks).toHaveLength(1);
      expect(allTasks[0].id).toBe(taskId);
      expect(allTasks[0].title).toBe("Persistent Task");
    });
  });

  // -- Event types for task_approved and task_rejected -----------------------

  describe("event types", () => {
    it("task_approved event fires with correct taskId", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Event task", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      orchestrator.approveTask(tasks[0].id);

      const evt = events.find((e) => e.type === "task_approved");
      expect(evt).toBeDefined();
      expect(evt!.type).toBe("task_approved");
      if (evt && evt.type === "task_approved") {
        expect(evt.taskId).toBe(tasks[0].id);
      }
    });

    it("task_rejected event fires with correct taskId and reason", async () => {
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Reject event task", description: "Test" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Test");
      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      orchestrator.rejectTask(tasks[0].id, "No good");

      const evt = events.find((e) => e.type === "task_rejected");
      expect(evt).toBeDefined();
      if (evt && evt.type === "task_rejected") {
        expect(evt.taskId).toBe(tasks[0].id);
        expect(evt.reason).toBe("No good");
      }
    });
  });
});
