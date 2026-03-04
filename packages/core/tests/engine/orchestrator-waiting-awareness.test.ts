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
      { agent: makeMemberDef("dev-3", "Tester"), status: "idle" },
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

describe("Waiting awareness injection", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("agent sees who is waiting on their current task", async () => {
    const board = orchestrator.getTaskBoard();

    // Create task A for dev-1 and task B for dev-2, B depends on A
    const taskA = board.createTask({
      title: "Design API schema",
      description: "Design the API",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");

    const taskB = board.createTask({
      title: "Build UI components",
      description: "Build the UI",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    // Start task A
    board.transition(taskA.id, "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(taskA.id);

    // dev-1 should see that dev-2 is waiting on them
    expect(capturedPrompt).toContain("dev-2");
    expect(capturedPrompt).toContain("Backend Dev");
    expect(capturedPrompt).toContain("Build UI components");
    expect(capturedPrompt).toContain("waiting");
  });

  it("multiple waiters are listed", async () => {
    const board = orchestrator.getTaskBoard();

    const taskA = board.createTask({
      title: "Design API schema",
      description: "Design the API",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");

    // Both dev-2 and dev-3 depend on task A
    const taskB = board.createTask({
      title: "Build UI",
      description: "Build the UI",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    const taskC = board.createTask({
      title: "Write tests",
      description: "Write tests",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskC.id, "dev-3");
    board.transition(taskC.id, "planned");
    board.transition(taskC.id, "approved");

    board.transition(taskA.id, "in_progress");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(taskA.id);

    // Both waiters should be listed
    expect(capturedPrompt).toContain("Backend Dev");
    expect(capturedPrompt).toContain("Tester");
    expect(capturedPrompt).toContain("Build UI");
    expect(capturedPrompt).toContain("Write tests");
  });

  it("no waiting info when no one depends on the task", async () => {
    const board = orchestrator.getTaskBoard();

    const task = board.createTask({
      title: "Independent task",
      description: "No deps",
      createdBy: "leader-1",
      dependencies: [],
    });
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

    expect(capturedPrompt).not.toContain("waiting");
    expect(capturedPrompt).not.toContain("⚠️");
  });

  it("blocked agent sees what they are waiting for when their task has pending dependencies", async () => {
    const board = orchestrator.getTaskBoard();

    // Create task A for dev-1 (in progress) and task B for dev-2 (depends on A)
    const taskA = board.createTask({
      title: "Database migration",
      description: "Run migration",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");

    const taskB = board.createTask({
      title: "Build API routes",
      description: "Build routes",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    // Complete task A so we can start task B
    board.complete(taskA.id, "Migration done");

    // Now task B can go in progress
    board.transition(taskB.id, "in_progress");

    // Create task C that depends on a NEW incomplete task D
    const taskD = board.createTask({
      title: "Setup infrastructure",
      description: "Setup infra",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskD.id, "dev-1");
    board.transition(taskD.id, "planned");
    board.transition(taskD.id, "approved");
    board.transition(taskD.id, "in_progress");

    const taskC = board.createTask({
      title: "Deploy service",
      description: "Deploy",
      createdBy: "leader-1",
      dependencies: [taskD.id],
    });
    board.assignTask(taskC.id, "dev-2");
    board.transition(taskC.id, "planned");
    board.transition(taskC.id, "approved");
    // taskC can't go in_progress (dep not done), but we run taskD to check waiting info

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(taskD.id);

    // dev-1 running taskD should see that dev-2's "Deploy service" is waiting on them
    expect(capturedPrompt).toContain("Deploy service");
    expect(capturedPrompt).toContain("dev-2");
  });
});
