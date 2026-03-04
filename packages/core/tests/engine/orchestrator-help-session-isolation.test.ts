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
      { agent: makeMemberDef("architect", "Architect", "architecture"), status: "idle" },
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

function prepareTask(orchestrator: Orchestrator, agentId: string, title = "Build UI") {
  const board = orchestrator.getTaskBoard();
  board.createTask({
    title,
    description: `Work on ${title}`,
    createdBy: "leader-1",
    dependencies: [],
  });
  const task = board.listTasks().find((t) => t.title === title)!;
  board.assignTask(task.id, agentId);
  board.transition(task.id, "planned");
  board.transition(task.id, "approved");
  board.transition(task.id, "in_progress");
  return task;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Help request session isolation", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("help request uses a separate session from the agent's main task session", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const executor = orchestrator.getExecutor();

    // Track session creation to verify isolation
    const createdSessions: string[] = [];
    const origCreateSession = executor.createSession.bind(executor);
    vi.spyOn(executor, "createSession").mockImplementation((agent) => {
      const session = origCreateSession(agent);
      createdSessions.push(session.id);
      return session;
    });

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        // dev-1 sends help_request to architect
        return makeToolUseResponse([
          {
            name: "send_message",
            input: {
              to: "architect",
              content: "How should I design the API?",
              type: "help_request",
            },
          },
        ]);
      }
      if (callCount === 2) {
        // Architect responds
        return makeTextResponse("Use REST with versioning.");
      }
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // The architect's help session should be different from any main session
    // At least 2 sessions: one for dev-1's task, one for architect's help
    expect(createdSessions.length).toBeGreaterThanOrEqual(2);

    // The sessions should have different IDs
    const uniqueSessions = new Set(createdSessions);
    expect(uniqueSessions.size).toBe(createdSessions.length);
  });

  it("concurrent help requests to the same agent use separate sessions", async () => {
    // Set up two tasks that will both ask architect for help
    const task1 = prepareTask(orchestrator, "dev-1", "Build Frontend");
    const task2 = prepareTask(orchestrator, "dev-2", "Build Backend");

    const architectSessionIds: string[] = [];
    const executor = orchestrator.getExecutor();
    const origCreateSession = executor.createSession.bind(executor);
    vi.spyOn(executor, "createSession").mockImplementation((agent) => {
      const session = origCreateSession(agent);
      if (agent.id === "architect") {
        architectSessionIds.push(session.id);
      }
      return session;
    });

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      // Both dev-1 and dev-2 ask architect for help
      if (callCount === 1 || callCount === 4) {
        return makeToolUseResponse([
          {
            name: "send_message",
            input: {
              to: "architect",
              content: "Help me please",
              type: "help_request",
            },
          },
        ]);
      }
      if (callCount === 2 || callCount === 5) {
        // Architect responds
        return makeTextResponse("Here's my advice.");
      }
      return makeTextResponse("Done");
    });

    // Run both tasks (they won't actually run concurrently in this test,
    // but each should get its own architect session)
    await orchestrator.runTask(task1.id);
    await orchestrator.runTask(task2.id);

    // Each help request should have created a separate session for architect
    expect(architectSessionIds.length).toBe(2);
    expect(architectSessionIds[0]).not.toBe(architectSessionIds[1]);
  });

  it("help request session is cleaned up after response", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const executor = orchestrator.getExecutor();

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return makeToolUseResponse([
          {
            name: "send_message",
            input: {
              to: "architect",
              content: "Help?",
              type: "help_request",
            },
          },
        ]);
      }
      if (callCount === 2) {
        return makeTextResponse("Here's help.");
      }
      return makeTextResponse("Done");
    });

    const sessionsBefore = executor.listSessions().length;
    await orchestrator.runTask(task.id);

    // Help session should be cleaned up - only the task session should remain
    // (Not the ephemeral help session)
    const sessionsAfter = executor.listSessions();
    // The help session for architect should have been ended
    const architectSessions = sessionsAfter.filter((s) => s.agentId === "architect");
    expect(architectSessions).toHaveLength(0);
  });

  it("help request does not corrupt the agent's main task session history", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const executor = orchestrator.getExecutor();

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return makeToolUseResponse([
          {
            name: "send_message",
            input: {
              to: "dev-2",
              content: "What's the DB status?",
              type: "help_request",
            },
          },
        ]);
      }
      if (callCount === 2) {
        // dev-2 responds to help request
        return makeTextResponse("DB is ready.");
      }
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // dev-1's session should exist and have clean history (no help prompt contamination)
    const sessions = executor.listSessions();
    const dev1Session = sessions.find((s) => s.agentId === "dev-1");
    expect(dev1Session).toBeDefined();

    // dev-1's history should NOT contain the help prompt text meant for dev-2
    const dev1History = dev1Session!.history.map((m) => m.content).join(" ");
    expect(dev1History).not.toContain("is asking for your help");
    expect(dev1History).not.toContain("Please provide a concise, helpful answer");
  });
});
