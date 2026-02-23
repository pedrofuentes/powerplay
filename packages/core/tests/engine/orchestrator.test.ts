import { describe, it, expect, beforeEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { AgentRunResult } from "../../src/engine/types.js";
import type { OrchestratorEvent } from "../../src/engine/orchestrator.js";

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

function makeLeaderDef(): AgentDefinition {
  return {
    id: "leader-1",
    name: "Team Leader",
    role: {
      id: "role-leader",
      title: "Team Leader",
      domain: "management",
      responsibilities: ["coordinate team", "decompose objectives"],
      systemPrompt: "You are a team leader.",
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
    leader: makeLeaderDef(),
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
    vi.clearAllMocks();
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
  });

  // ── plan() ────────────────────────────────────────────────────────────

  describe("plan", () => {
    it("calls leader.decompose and returns tasks", async () => {
      // Leader creates tasks via tool calls, then confirms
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
        .mockResolvedValueOnce(
          makeTextResponse("I have created 2 tasks for the objective."),
        );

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
        // Step 2: Leader confirms decomposition done
        .mockResolvedValueOnce(makeTextResponse("Tasks created."));

      const tasks = await orchestrator.plan("Build feature");
      await orchestrator.approvePlan();

      // Step 3: Leader assigns tasks (no tool calls)
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Tasks assigned."))
        // Step 4: Agent runs task
        .mockResolvedValueOnce(
          makeTextResponse("Feature has been built successfully."),
        )
        // Step 5: Leader synthesizes results
        .mockResolvedValueOnce(
          makeTextResponse("All tasks completed. The feature is ready."),
        );

      const summary = await orchestrator.execute();

      expect(summary).toBe("All tasks completed. The feature is ready.");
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
      expect(events.some((e) => e.type === "execution_complete")).toBe(
        true,
      );
    });

    it("handles task execution failure", async () => {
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

      // Assign succeeds, then task execution fails, then synthesize
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockRejectedValueOnce(new Error("Agent failed"))
        .mockResolvedValueOnce(makeTextResponse("Partial results."));

      const summary = await orchestrator.execute();

      expect(events.some((e) => e.type === "task_failed")).toBe(true);
      const failEvent = events.find((e) => e.type === "task_failed");
      if (failEvent && failEvent.type === "task_failed") {
        expect(failEvent.error).toBe("Agent failed");
      }
      expect(summary).toBe("Partial results.");
    });
  });

  // ── chatWithAgent / chatWithLeader ────────────────────────────────────

  describe("chatWithAgent", () => {
    it("chats with a team member agent", async () => {
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("I am the frontend developer."),
      );

      const response = await orchestrator.chatWithAgent(
        "dev-1",
        "Who are you?",
      );

      expect(response).toBe("I am the frontend developer.");
    });

    it("throws for non-existent agent", async () => {
      await expect(
        orchestrator.chatWithAgent("nonexistent", "Hello"),
      ).rejects.toThrow('Agent "nonexistent" not found in team');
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

  describe("chatWithLeader", () => {
    it("chats with the team leader", async () => {
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("The team is on track."),
      );

      const response = await orchestrator.chatWithLeader(
        "How is the team?",
      );

      expect(response).toBe("The team is on track.");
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
});
