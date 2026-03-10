import { describe, it, expect, beforeEach, vi } from "vitest";
import { TaskBoard } from "../../src/tasks/board.js";
import { MessageBus } from "../../src/messages/bus.js";
import { ManagerAgent } from "../../src/engine/manager.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { ExecutionContext, AgentRunResult } from "../../src/engine/types.js";
import type { AgentExecutor } from "../../src/engine/executor.js";

// ── Test Helpers ─────────────────────────────────────────────────────────

function makeLeaderDef(): AgentDefinition {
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

// ── Tests ────────────────────────────────────────────────────────────────

describe("ManagerAgent — prompt injection boundary wrapping", () => {
  let taskBoard: TaskBoard;
  let messageBus: MessageBus;
  let context: ExecutionContext;
  let mockExecutor: AgentExecutor;
  let mgr: ManagerAgent;

  beforeEach(() => {
    vi.clearAllMocks();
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

  describe("decompose", () => {
    it("wraps the objective with TASK_DESCRIPTION boundary markers", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await mgr.decompose("Build a web application");

      const prompt = mockRun.mock.calls[0][1] as string;
      expect(prompt).toContain("[BOUNDARY:TASK_DESCRIPTION:user-objective]");
      expect(prompt).toContain("[/BOUNDARY:TASK_DESCRIPTION:user-objective]");
      expect(prompt).toContain("Build a web application");
    });

    it("places boundary markers around the objective text", async () => {
      const mockRun = vi.fn() as ReturnType<typeof vi.fn>;
      mockRun.mockResolvedValueOnce(makeRunResult({ toolCalls: [] }));
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const objective = "Implement user authentication with JWT";
      await mgr.decompose(objective);

      const prompt = mockRun.mock.calls[0][1] as string;
      // The objective should be inside the boundary
      const startMarker = "[BOUNDARY:TASK_DESCRIPTION:user-objective]";
      const endMarker = "[/BOUNDARY:TASK_DESCRIPTION:user-objective]";

      const startIdx = prompt.indexOf(startMarker);
      const endIdx = prompt.indexOf(endMarker);
      const objectiveIdx = prompt.indexOf(objective);

      expect(startIdx).toBeGreaterThan(-1);
      expect(endIdx).toBeGreaterThan(-1);
      expect(objectiveIdx).toBeGreaterThan(startIdx);
      expect(objectiveIdx).toBeLessThan(endIdx);
    });
  });
});
