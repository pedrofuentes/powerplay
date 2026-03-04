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

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Per-agent execution guard", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips task in batch when same agent is already executing another task", async () => {
    orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      maxConcurrentTasks: 5, // Allow parallel execution
    });

    const board = orchestrator.getTaskBoard();

    // Create two tasks both assigned to dev-1
    board.createTask({
      title: "Task A",
      description: "First task",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.createTask({
      title: "Task B",
      description: "Second task",
      createdBy: "leader-1",
      dependencies: [],
    });

    const tasks = board.listTasks();
    const taskA = tasks.find((t) => t.title === "Task A")!;
    const taskB = tasks.find((t) => t.title === "Task B")!;

    // Both assigned to same agent
    board.assignTask(taskA.id, "dev-1");
    board.assignTask(taskB.id, "dev-1");

    // Approve both
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    // Track concurrent execution per agent
    let dev1ConcurrentCount = 0;
    let maxDev1Concurrent = 0;

    mockCreate.mockImplementation(async () => {
      dev1ConcurrentCount++;
      maxDev1Concurrent = Math.max(maxDev1Concurrent, dev1ConcurrentCount);
      // Simulate some async work so concurrency is observable
      await new Promise((r) => setTimeout(r, 20));
      dev1ConcurrentCount--;
      return makeTextResponse("Done");
    });

    await orchestrator.execute();

    // Both tasks should eventually complete
    const completedTasks = board.listTasks({ status: "completed" });
    expect(completedTasks).toHaveLength(2);

    // But dev-1 should never have been running two tasks simultaneously
    expect(maxDev1Concurrent).toBe(1);
  });

  it("allows different agents to run tasks concurrently in same batch", async () => {
    orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      maxConcurrentTasks: 5,
    });

    const board = orchestrator.getTaskBoard();

    board.createTask({
      title: "Frontend Work",
      description: "Frontend task",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.createTask({
      title: "Backend Work",
      description: "Backend task",
      createdBy: "leader-1",
      dependencies: [],
    });

    const tasks = board.listTasks();
    const frontendTask = tasks.find((t) => t.title === "Frontend Work")!;
    const backendTask = tasks.find((t) => t.title === "Backend Work")!;

    // Assign to different agents
    board.assignTask(frontendTask.id, "dev-1");
    board.assignTask(backendTask.id, "dev-2");

    board.transition(frontendTask.id, "planned");
    board.transition(frontendTask.id, "approved");
    board.transition(backendTask.id, "planned");
    board.transition(backendTask.id, "approved");

    const startedTasks: string[] = [];
    const completedTasksOrder: string[] = [];

    mockCreate.mockImplementation(async () => {
      return makeTextResponse("Done");
    });

    orchestrator.subscribe((event) => {
      if (event.type === "task_started") {
        startedTasks.push(event.taskId);
      }
      if (event.type === "task_completed") {
        completedTasksOrder.push(event.taskId);
      }
    });

    await orchestrator.execute();

    // Both tasks should complete
    const completedTasks = board.listTasks({ status: "completed" });
    expect(completedTasks).toHaveLength(2);
    expect(startedTasks).toHaveLength(2);
  });

  it("deferred task runs in next batch after agent becomes free", async () => {
    orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      maxConcurrentTasks: 5,
    });

    const board = orchestrator.getTaskBoard();

    // Create 3 tasks, 2 assigned to dev-1, 1 to dev-2
    board.createTask({
      title: "T1",
      description: "task 1",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.createTask({
      title: "T2",
      description: "task 2",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.createTask({
      title: "T3",
      description: "task 3",
      createdBy: "leader-1",
      dependencies: [],
    });

    const allTasks = board.listTasks();
    const t1 = allTasks.find((t) => t.title === "T1")!;
    const t2 = allTasks.find((t) => t.title === "T2")!;
    const t3 = allTasks.find((t) => t.title === "T3")!;

    board.assignTask(t1.id, "dev-1");
    board.assignTask(t2.id, "dev-1"); // Same agent as T1
    board.assignTask(t3.id, "dev-2"); // Different agent

    for (const t of [t1, t2, t3]) {
      board.transition(t.id, "planned");
      board.transition(t.id, "approved");
    }

    mockCreate.mockImplementation(async () => {
      return makeTextResponse("Done");
    });

    await orchestrator.execute();

    // All 3 should eventually complete
    const completed = board.listTasks({ status: "completed" });
    expect(completed).toHaveLength(3);
  });
});
