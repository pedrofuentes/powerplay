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

describe("Unblock notifications", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("completing a task sends unblock notification to dependent task assignees", async () => {
    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();

    // Task A for dev-1, Task B for dev-2 depends on A
    const taskA = board.createTask({
      title: "Design API",
      description: "Design",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");

    const taskB = board.createTask({
      title: "Build Frontend",
      description: "Build",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    mockCreate.mockResolvedValue(makeTextResponse("API design complete"));

    await orchestrator.runTask(taskA.id);

    // Complete the task manually (simulating what execute() does)
    board.complete(taskA.id, "API design complete");

    // Send unblock notifications
    orchestrator.sendUnblockNotifications(taskA.id);

    // dev-2 should have received an unblock notification
    const messages = bus.getMessagesFor("dev-2");
    const unblockMsg = messages.find((m) => m.type === "unblock");
    expect(unblockMsg).toBeDefined();
    expect(unblockMsg!.content).toContain("Design API");
    expect(unblockMsg!.content).toContain("Build Frontend");
  });

  it("notification includes completed task title and result summary", async () => {
    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();

    const taskA = board.createTask({
      title: "Database Schema",
      description: "Design DB schema",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");

    const taskB = board.createTask({
      title: "Build ORM Layer",
      description: "Build ORM",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    board.complete(taskA.id, "Created users, posts, comments tables");
    orchestrator.sendUnblockNotifications(taskA.id);

    const messages = bus.getMessagesFor("dev-2");
    const unblockMsg = messages.find((m) => m.type === "unblock");
    expect(unblockMsg).toBeDefined();
    expect(unblockMsg!.content).toContain("Database Schema");
    expect(unblockMsg!.content).toContain("Created users, posts, comments tables");
  });

  it("multiple agents waiting on same task all get notified", async () => {
    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();

    const taskA = board.createTask({
      title: "API Design",
      description: "Design API",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");

    // Both dev-2 and dev-3 depend on task A
    const taskB = board.createTask({
      title: "Build Frontend",
      description: "Build UI",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    const taskC = board.createTask({
      title: "Write E2E Tests",
      description: "Write tests",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskC.id, "dev-3");
    board.transition(taskC.id, "planned");
    board.transition(taskC.id, "approved");

    board.complete(taskA.id, "API designed");
    orchestrator.sendUnblockNotifications(taskA.id);

    // Both dev-2 and dev-3 should get notifications
    const dev2Msgs = bus.getMessagesFor("dev-2").filter((m) => m.type === "unblock");
    const dev3Msgs = bus.getMessagesFor("dev-3").filter((m) => m.type === "unblock");
    expect(dev2Msgs).toHaveLength(1);
    expect(dev3Msgs).toHaveLength(1);
  });

  it("no notification if no dependents exist", () => {
    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();

    const taskA = board.createTask({
      title: "Standalone Task",
      description: "No deps",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");
    board.complete(taskA.id, "Done");

    orchestrator.sendUnblockNotifications(taskA.id);

    // No unblock messages should exist
    expect(bus.messageCount).toBe(0);
  });

  it("self-dependency completion does not send self-notification", () => {
    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();

    const taskA = board.createTask({
      title: "Phase 1",
      description: "Phase 1",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");

    // dev-1 also has a dependent task
    const taskB = board.createTask({
      title: "Phase 2",
      description: "Phase 2",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-1"); // Same agent

    board.complete(taskA.id, "Phase 1 done");
    orchestrator.sendUnblockNotifications(taskA.id);

    // dev-1 should NOT receive an unblock notification from their own task
    const dev1Msgs = bus.getMessagesFor("dev-1").filter((m) => m.type === "unblock");
    expect(dev1Msgs).toHaveLength(0);
  });

  it("notifications use MessageBus and are visible in check_messages", () => {
    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();

    const taskA = board.createTask({
      title: "Core Module",
      description: "Build core",
      createdBy: "leader-1",
      dependencies: [],
    });
    board.assignTask(taskA.id, "dev-1");
    board.transition(taskA.id, "planned");
    board.transition(taskA.id, "approved");
    board.transition(taskA.id, "in_progress");

    const taskB = board.createTask({
      title: "Extension Module",
      description: "Build extension",
      createdBy: "leader-1",
      dependencies: [taskA.id],
    });
    board.assignTask(taskB.id, "dev-2");
    board.transition(taskB.id, "planned");
    board.transition(taskB.id, "approved");

    board.complete(taskA.id, "Core built");
    orchestrator.sendUnblockNotifications(taskA.id);

    // Notification should be in MessageBus history
    const allMsgs = bus.getMessagesFor("dev-2");
    expect(allMsgs.some((m) => m.type === "unblock")).toBe(true);
  });
});
