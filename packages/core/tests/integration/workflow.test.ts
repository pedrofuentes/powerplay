import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { OrchestratorEvent } from "../../src/engine/orchestrator.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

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
import { TaskStore } from "../../src/persistence/tasks.js";
import { TeamStore } from "../../src/persistence/teams.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeManagerDef(): AgentDefinition {
  return {
    id: "leader-1",
    name: "Engineering Manager",
    role: {
      id: "leader",
      title: "Engineering Manager",
      domain: "management",
      responsibilities: ["coordinate team", "decompose objectives"],
      systemPrompt: "You are an engineering manager.",
    },
    skills: [
      { name: "delegation", level: "principal", description: "Task delegation" },
      { name: "task-decomposition", level: "principal", description: "Breaking work down" },
    ],
    personality: "Strategic and organized",
    tools: ["create_task", "assign_task", "check_status"],
    model: "claude-sonnet",
  };
}

function makeMemberDef(id: string, name: string, domain: string): AgentDefinition {
  return {
    id,
    name,
    role: {
      id: `role-${id}`,
      title: name,
      domain,
      responsibilities: ["write code", "review code"],
      systemPrompt: `You are ${name}, a skilled ${domain} developer.`,
    },
    skills: [
      { name: "typescript", level: "senior", description: "TypeScript expertise" },
      { name: domain, level: "senior", description: `${domain} expertise` },
    ],
    personality: "Collaborative and detail-oriented",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
  };
}

function makeTeam(): TeamConfig {
  const now = new Date();
  return {
    id: "team-alpha",
    name: "Alpha Team",
    description: "Integration test team",
    manager: makeManagerDef(),
    members: [
      { agent: makeMemberDef("dev-fe", "Frontend Developer", "frontend"), status: "idle" },
      { agent: makeMemberDef("dev-be", "Backend Developer", "backend"), status: "idle" },
      { agent: makeMemberDef("tester", "QA Tester", "testing"), status: "idle" },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function makeTextResponse(text: string) {
  return {
    id: "msg-" + Math.random().toString(36).slice(2, 10),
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
    id: "msg-" + Math.random().toString(36).slice(2, 10),
    content,
    stop_reason: "tool_use",
    usage: { input_tokens: 150, output_tokens: 75 },
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("E2E Workflow Integration", () => {
  let tmpDir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "e2e-workflow-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Full plan → approve → execute → synthesize workflow ───────────
  describe("full plan → approve → execute → synthesize workflow", () => {
    it("completes the entire workflow successfully", async () => {
      const taskStore = new TaskStore(tmpDir);
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      // Step 1: Plan — manager decomposes into 3 tasks
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Design API schema",
                description: "Design the REST API schema for user management",
                priority: "high",
              },
            },
            {
              name: "create_task",
              input: {
                title: "Implement backend endpoints",
                description: "Build the Express API endpoints",
                priority: "high",
              },
            },
            {
              name: "create_task",
              input: {
                title: "Write integration tests",
                description: "Write tests for all endpoints",
                priority: "medium",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("I have decomposed the objective into 3 tasks."));

      const tasks = await orchestrator.plan("Build user management API");
      expect(tasks).toHaveLength(3);
      expect(events.some((e) => e.type === "plan_created")).toBe(true);

      // Verify tasks are persisted
      expect(taskStore.list()).toHaveLength(3);

      // Step 2: Approve the plan
      await orchestrator.approvePlan();
      expect(events.some((e) => e.type === "plan_approved")).toBe(true);

      // Verify approval persisted
      const storedTasks = taskStore.list();
      expect(storedTasks.every((t) => t.status === "approved")).toBe(true);

      // Step 3: Execute — manager assigns, agents execute
      mockCreate
        // Manager assigns tasks
        .mockResolvedValueOnce(makeTextResponse("Tasks have been assigned."))
        // Agent 1 executes task 1
        .mockResolvedValueOnce(makeTextResponse("API schema designed: Users, Sessions, Roles."))
        // Agent 2 executes task 2
        .mockResolvedValueOnce(
          makeTextResponse("Endpoints implemented: GET/POST/PUT/DELETE /users."),
        )
        // Agent 3 executes task 3
        .mockResolvedValueOnce(makeTextResponse("15 integration tests written, all passing."))
        // Manager synthesizes
        .mockResolvedValueOnce(
          makeTextResponse(
            "User management API is complete with schema design, implementation, and tests.",
          ),
        );

      const summary = await orchestrator.execute();
      expect(summary).toContain("complete");

      // Verify events
      const startedEvents = events.filter((e) => e.type === "task_started");
      const completedEvents = events.filter((e) => e.type === "task_completed");
      expect(startedEvents).toHaveLength(3);
      expect(completedEvents).toHaveLength(3);
      expect(events.some((e) => e.type === "execution_complete")).toBe(true);

      // Verify all tasks completed in store
      const finalTasks = taskStore.list();
      expect(finalTasks.every((t) => t.status === "completed")).toBe(true);
    });
  });

  // ── Plan → reject → verify tasks rejected ────────────────────────
  describe("plan → reject workflow", () => {
    it("rejects all planned tasks", async () => {
      const taskStore = new TaskStore(tmpDir);
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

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

      await orchestrator.plan("Build something");
      await orchestrator.rejectPlan("Not aligned with current priorities");

      const tasks = taskStore.list();
      expect(tasks).toHaveLength(2);
      expect(tasks.every((t) => t.status === "rejected")).toBe(true);
      expect(tasks.every((t) => t.result === "Not aligned with current priorities")).toBe(true);
    });
  });

  // ── Plan → approve single task → run single task ─────────────────
  describe("individual task approval and execution", () => {
    it("approves and runs a single task while others remain pending", async () => {
      const taskStore = new TaskStore(tmpDir);
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Urgent task", description: "Do this first" },
            },
            {
              name: "create_task",
              input: { title: "Later task", description: "Do this later" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Two-phase work");

      // Approve only the first task
      orchestrator.approveTask(tasks[0].id);

      const board = orchestrator.getTaskBoard();
      expect(board.getTask(tasks[0].id)!.status).toBe("approved");
      expect(board.getTask(tasks[1].id)!.status).toBe("pending");

      // Execute — should only run the approved task
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockResolvedValueOnce(makeTextResponse("Urgent task completed."))
        .mockResolvedValueOnce(makeTextResponse("One task finished."));

      await orchestrator.execute();

      expect(board.getTask(tasks[0].id)!.status).toBe("completed");
      expect(board.getTask(tasks[1].id)!.status).toBe("pending");

      // Verify persistence
      const stored = taskStore.get(tasks[0].id);
      expect(stored!.status).toBe("completed");
    });
  });

  // ── Task store round-trip ────────────────────────────────────────
  describe("state persistence across orchestrator instances", () => {
    it("survives orchestrator restart", async () => {
      const taskStore = new TaskStore(tmpDir);

      // First orchestrator instance — plan and approve
      const orch1 = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: {
                title: "Persistent Task",
                description: "Should survive recreation",
                priority: "critical",
              },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orch1.plan("Persistence test");
      orch1.approveTask(tasks[0].id);

      // Verify task is approved and stored
      expect(taskStore.get(tasks[0].id)!.status).toBe("approved");

      // Second orchestrator instance — should pick up persisted state
      vi.clearAllMocks();
      const orch2 = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      const loadedTasks = orch2.listAllTasks();
      expect(loadedTasks).toHaveLength(1);
      expect(loadedTasks[0].title).toBe("Persistent Task");
      expect(loadedTasks[0].status).toBe("approved");
      expect(loadedTasks[0].priority).toBe("critical");
    });

    it("persists team and tasks independently", async () => {
      const teamStore = new TeamStore(tmpDir);
      const taskStore = new TaskStore(tmpDir);

      // Save team
      const team = makeTeam();
      teamStore.save(team);

      // Create orchestrator with persistence
      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        taskStore,
      });

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Team task", description: "Linked to team" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Build feature");

      // Verify both team and tasks are independently stored
      const storedTeam = teamStore.get(team.id);
      expect(storedTeam).not.toBeNull();
      expect(storedTeam!.name).toBe("Alpha Team");

      const storedTasks = taskStore.list();
      expect(storedTasks).toHaveLength(1);
      expect(storedTasks[0].title).toBe("Team task");
    });
  });

  // ── Mixed approval: some approved, some rejected ──────────────────
  describe("mixed task approval", () => {
    it("approves some tasks and rejects others", async () => {
      const taskStore = new TaskStore(tmpDir);
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Good task", description: "Approve this" },
            },
            {
              name: "create_task",
              input: { title: "Bad task", description: "Reject this" },
            },
            {
              name: "create_task",
              input: { title: "OK task", description: "Also approve" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      const tasks = await orchestrator.plan("Mixed review");

      // Approve first and third, reject second
      orchestrator.approveTask(tasks[0].id);
      orchestrator.rejectTask(tasks[1].id, "Not in scope");
      orchestrator.approveTask(tasks[2].id);

      const board = orchestrator.getTaskBoard();
      expect(board.getTask(tasks[0].id)!.status).toBe("approved");
      expect(board.getTask(tasks[1].id)!.status).toBe("rejected");
      expect(board.getTask(tasks[2].id)!.status).toBe("approved");

      // Only approved tasks should run
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        .mockResolvedValueOnce(makeTextResponse("Good task done."))
        .mockResolvedValueOnce(makeTextResponse("OK task done."))
        .mockResolvedValueOnce(makeTextResponse("Two tasks completed."));

      await orchestrator.execute();

      expect(board.getTask(tasks[0].id)!.status).toBe("completed");
      expect(board.getTask(tasks[1].id)!.status).toBe("rejected");
      expect(board.getTask(tasks[2].id)!.status).toBe("completed");
    });
  });

  // ── Task execution with failure ───────────────────────────────────
  describe("task execution with failures", () => {
    it("handles partial failure: some tasks complete, some fail", async () => {
      const taskStore = new TaskStore(tmpDir);
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Success task", description: "Will succeed" },
            },
            {
              name: "create_task",
              input: { title: "Fail task", description: "Will fail" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.plan("Failure test");
      await orchestrator.approvePlan();

      const events: OrchestratorEvent[] = [];
      orchestrator.subscribe((e) => events.push(e));

      mockCreate
        // Assign tasks
        .mockResolvedValueOnce(makeTextResponse("Assigned."))
        // First task succeeds
        .mockResolvedValueOnce(makeTextResponse("Success!"))
        // Second task fails (non-transient error)
        .mockRejectedValueOnce(new Error("Invalid input: missing required field"))
        // Orchestrator-level retry of second task also fails
        .mockRejectedValueOnce(new Error("Invalid input: missing required field"))
        // Synthesize
        .mockResolvedValueOnce(makeTextResponse("Partial completion."));

      const summary = await orchestrator.execute();
      expect(summary).toContain("Partial completion.");

      // Verify events
      expect(events.filter((e) => e.type === "task_completed")).toHaveLength(1);
      expect(events.filter((e) => e.type === "task_failed")).toHaveLength(1);

      // Verify persistence
      const allTasks = taskStore.list();
      const completed = allTasks.filter((t) => t.status === "completed");
      const rejected = allTasks.filter((t) => t.status === "rejected");
      expect(completed).toHaveLength(1);
      expect(rejected).toHaveLength(1);
    });
  });

  // ── Chat integration ──────────────────────────────────────────────
  describe("chat integration", () => {
    it("supports chatting with manager and agents in the same workflow", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
      });

      // Chat with manager
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("The team is ready to start working on the API."),
      );
      const leaderReply = await orchestrator.chatWithManager("What's the team status?");
      expect(leaderReply).toContain("team is ready");

      // Chat with a team member
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("I specialize in React and TypeScript frontend work."),
      );
      const devReply = await orchestrator.chatWithAgent("dev-fe", "What do you do?");
      expect(devReply).toContain("frontend");

      // Plan some work
      mockCreate
        .mockResolvedValueOnce(
          makeToolUseResponse([
            {
              name: "create_task",
              input: { title: "Build UI", description: "Frontend work" },
            },
          ]),
        )
        .mockResolvedValueOnce(makeTextResponse("Planned."));

      const tasks = await orchestrator.plan("Build the UI");
      expect(tasks).toHaveLength(1);

      // Continue chatting with manager about the plan
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("The UI task is ready for review. It involves building React components."),
      );
      const planDiscussion = await orchestrator.chatWithManager("Tell me about the plan");
      expect(planDiscussion).toContain("UI task");
    });
  });

  // ── Edge case: empty plan ─────────────────────────────────────────
  describe("edge cases", () => {
    it("handles empty plan gracefully", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
      });

      mockCreate.mockResolvedValueOnce(
        makeTextResponse("The objective is too vague to decompose."),
      );

      const tasks = await orchestrator.plan("Something vague");
      expect(tasks).toHaveLength(0);

      // Approve on empty plan should be safe
      await orchestrator.approvePlan();

      // Execute on empty should not crash
      mockCreate.mockResolvedValueOnce(makeTextResponse("Nothing to execute."));
      const summary = await orchestrator.execute();
      expect(summary).toBe("Nothing to execute.");
    });

    it("handles plan with many tasks efficiently", async () => {
      const taskStore = new TaskStore(tmpDir);
      const orchestrator = new Orchestrator({
        team: makeTeam(),
        apiKey: "test-key",
        taskStore,
      });

      // Create 10 tasks at once
      const taskCalls = Array.from({ length: 10 }, (_, i) => ({
        name: "create_task",
        input: { title: `Task ${i + 1}`, description: `Task number ${i + 1}` },
      }));

      mockCreate
        .mockResolvedValueOnce(makeToolUseResponse(taskCalls))
        .mockResolvedValueOnce(makeTextResponse("10 tasks created."));

      const tasks = await orchestrator.plan("Large project");
      expect(tasks).toHaveLength(10);

      // All 10 should be persisted
      expect(taskStore.list()).toHaveLength(10);

      // Approve all
      await orchestrator.approvePlan();
      expect(taskStore.list().every((t) => t.status === "approved")).toBe(true);
    });
  });
});
