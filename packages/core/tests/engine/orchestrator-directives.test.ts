import { describe, it, expect, beforeEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { DirectiveStore } from "../../src/persistence/directives.js";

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

function makeMockDirectiveStore(
  directives: Array<{ id: string; teamId: string; content: string; createdAt: string }>,
): DirectiveStore {
  return {
    save: vi.fn(),
    get: vi.fn(),
    list: vi.fn(() => directives),
    listByTeam: vi.fn((teamId: string) => directives.filter((d) => d.teamId === teamId)),
    delete: vi.fn(),
    clear: vi.fn(),
  } as unknown as DirectiveStore;
}

function prepareTask(
  orchestrator: Orchestrator,
  agentId: string,
  title: string,
  status: "in_progress" | "approved" | "pending" | "planned" | "review" = "in_progress",
) {
  const board = orchestrator.getTaskBoard();
  board.createTask({
    title,
    description: `Work on ${title}`,
    createdBy: "leader-1",
    dependencies: [],
  });
  const task = board.listTasks().find((t) => t.title === title)!;
  board.assignTask(task.id, agentId);

  const transitions: Record<string, string[]> = {
    pending: [],
    planned: ["planned"],
    approved: ["planned", "approved"],
    in_progress: ["planned", "approved", "in_progress"],
    review: ["planned", "approved", "in_progress", "review"],
  };

  for (const s of transitions[status]) {
    board.transition(task.id, s as "planned" | "approved" | "in_progress" | "review");
  }

  return task;
}

function makeStreamMock(text: string) {
  return (params: { system: string; messages: Array<{ content: string }> }) => {
    const events = [
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
      { type: "content_block_stop", index: 0 },
      { type: "message_stop" },
    ];
    let idx = 0;
    return {
      [Symbol.asyncIterator]() {
        return {
          async next() {
            if (idx < events.length) {
              return { value: events[idx++], done: false };
            }
            return { value: undefined, done: true };
          },
        };
      },
      async finalMessage() {
        return makeTextResponse(text);
      },
    };
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Orchestrator directive injection via system prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── System prompt injection ──────────────────────────────────────────────

  describe("system prompt", () => {
    it("includes directives in system prompt for agent interactions", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Always write tests first",
          createdAt: "2025-01-01T00:00:00Z",
        },
        {
          id: "d2",
          teamId: "team-1",
          content: "Use TypeScript strict mode",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello!");
      });

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      expect(capturedSystem).toContain("Team Directives (always follow these)");
      expect(capturedSystem).toContain("Always write tests first");
      expect(capturedSystem).toContain("Use TypeScript strict mode");
    });

    it("does not include directives in system prompt when store is empty", async () => {
      const directiveStore = makeMockDirectiveStore([]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello!");
      });

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      expect(capturedSystem).not.toContain("Team Directives");
    });

    it("does not include directives when directiveStore is not provided", async () => {
      const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello!");
      });

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      expect(capturedSystem).not.toContain("Team Directives");
    });

    it("only includes directives for the correct team", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Relevant directive",
          createdAt: "2025-01-01T00:00:00Z",
        },
        {
          id: "d2",
          teamId: "other-team",
          content: "Irrelevant directive",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello!");
      });

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      expect(capturedSystem).toContain("Relevant directive");
      expect(capturedSystem).not.toContain("Irrelevant directive");
    });

    it("includes directives in system prompt on EVERY API call, not just first", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Always write tests first",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      const capturedSystems: string[] = [];
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystems.push(params.system);
        return makeTextResponse("OK");
      });

      await orchestrator.chatWithAgent("dev-1", "First message");
      await orchestrator.chatWithAgent("dev-1", "Second message");
      await orchestrator.chatWithAgent("dev-1", "Third message");

      expect(capturedSystems).toHaveLength(3);
      for (const sys of capturedSystems) {
        expect(sys).toContain("Team Directives");
        expect(sys).toContain("Always write tests first");
      }
    });

    it("does not include directives in user message (only in system prompt)", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Always write tests first",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedUserMessage = "";
      mockCreate.mockImplementation(
        async (params: { system: string; messages: Array<{ content: string }> }) => {
          capturedUserMessage = params.messages[params.messages.length - 1].content;
          return makeTextResponse("OK");
        },
      );

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      // Directives should NOT be in the user message — they belong in the system prompt
      expect(capturedUserMessage).not.toContain("Team Directives");
    });
  });

  // ── runTask / streamRunTask ────────────────────────────────────────────

  describe("runTask", () => {
    it("includes directives in system prompt during task execution", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Always write tests first",
          createdAt: "2025-01-01T00:00:00Z",
        },
        {
          id: "d2",
          teamId: "team-1",
          content: "Use TypeScript strict mode",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      const task = prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Task completed.");
      });

      await orchestrator.runTask(task.id);

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Always write tests first");
      expect(capturedSystem).toContain("Use TypeScript strict mode");
    });

    it("does not include directive section when no directives exist", async () => {
      const directiveStore = makeMockDirectiveStore([]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      const task = prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Task completed.");
      });

      await orchestrator.runTask(task.id);

      expect(capturedSystem).not.toContain("Team Directives");
    });

    it("does not include directive section when directiveStore is not provided", async () => {
      const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");

      const task = prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Task completed.");
      });

      await orchestrator.runTask(task.id);

      expect(capturedSystem).not.toContain("Team Directives");
    });

    it("only includes directives for the correct team", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Relevant directive",
          createdAt: "2025-01-01T00:00:00Z",
        },
        {
          id: "d2",
          teamId: "other-team",
          content: "Irrelevant directive",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      const task = prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Task completed.");
      });

      await orchestrator.runTask(task.id);

      expect(capturedSystem).toContain("Relevant directive");
      expect(capturedSystem).not.toContain("Irrelevant directive");
    });
  });

  describe("streamRunTask", () => {
    it("includes directives in system prompt during streaming task execution", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Follow TDD workflow",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      const task = prepareTask(orchestrator, "dev-1", "Build login page", "in_progress");

      let capturedSystem = "";
      mockStream.mockImplementation(
        (params: { system: string; messages: Array<{ content: string }> }) => {
          capturedSystem = params.system;
          return makeStreamMock("Done.")(params);
        },
      );

      const stream = orchestrator.streamRunTask(task.id);
      for await (const _event of stream) {
        // consume
      }

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Follow TDD workflow");
    });
  });

  // ── chatWithAgent / streamChatWithAgent ────────────────────────────────

  describe("chatWithAgent", () => {
    it("includes directives in system prompt on new session", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Always write tests first",
          createdAt: "2025-01-01T00:00:00Z",
        },
        {
          id: "d2",
          teamId: "team-1",
          content: "Use TypeScript strict mode",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello!");
      });

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Always write tests first");
      expect(capturedSystem).toContain("Use TypeScript strict mode");
    });

    it("does not include directives when directiveStore has no directives for team", async () => {
      const directiveStore = makeMockDirectiveStore([]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello!");
      });

      await orchestrator.chatWithAgent("dev-1", "Hi there");

      expect(capturedSystem).not.toContain("Team Directives");
    });

    it("directives persist in system prompt on subsequent messages (same session)", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Always write tests first",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      const capturedSystems: string[] = [];
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystems.push(params.system);
        return makeTextResponse("OK");
      });

      await orchestrator.chatWithAgent("dev-1", "First message");
      await orchestrator.chatWithAgent("dev-1", "Second message");

      // Directives should be in system prompt on BOTH calls
      expect(capturedSystems[0]).toContain("Team Directives");
      expect(capturedSystems[1]).toContain("Team Directives");
    });
  });

  describe("streamChatWithAgent", () => {
    it("includes directives in system prompt during streaming chat", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Use functional components",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockStream.mockImplementation(
        (params: { system: string; messages: Array<{ content: string }> }) => {
          capturedSystem = params.system;
          return makeStreamMock("Hi!")(params);
        },
      );

      const stream = orchestrator.streamChatWithAgent("dev-1", "Hello");
      for await (const _event of stream) {
        // consume
      }

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Use functional components");
    });
  });

  // ── runReviewTask (via executeApprovedTasks) ──────────────────────────

  describe("runReviewTask", () => {
    it("includes directives in system prompt during review", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Enforce code review standards",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const teamConfig = makeTeamConfig();
      (teamConfig as TeamConfig & { reviewEnabled?: boolean }).reviewEnabled = true;

      const orchestrator = new Orchestrator({
        team: teamConfig,
        apiKey: "test-key",
        directiveStore,
      });

      const task = prepareTask(orchestrator, "dev-1", "Build API endpoint", "in_progress");

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Work completed successfully.");
      });

      await orchestrator.runTask(task.id);

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Enforce code review standards");
    });
  });

  // ── plan (directives now in system prompt for manager) ────────────────

  describe("plan", () => {
    it("includes directives in manager system prompt during planning", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Prioritize security",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("I'll create tasks for the auth system.");
      });

      await orchestrator.plan("Build an auth system");

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Prioritize security");
    });

    it("objective is not modified by directives (directives are in system prompt only)", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Prioritize security",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedUserMessage = "";
      mockCreate.mockImplementation(
        async (params: { system: string; messages: Array<{ content: string }> }) => {
          capturedUserMessage = params.messages[params.messages.length - 1].content;
          return makeTextResponse("I'll create tasks.");
        },
      );

      await orchestrator.plan("Build an auth system");

      // The objective should not have directives prepended — they're in system prompt
      expect(capturedUserMessage).not.toContain("Team Directives");
      expect(capturedUserMessage).toContain("Build an auth system");
    });
  });

  // ── chatWithManager ──────────────────────────────────────────────────────

  describe("chatWithManager", () => {
    it("includes directives in manager system prompt during chat", async () => {
      const directiveStore = makeMockDirectiveStore([
        {
          id: "d1",
          teamId: "team-1",
          content: "Prioritize security",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ]);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        directiveStore,
      });

      let capturedSystem = "";
      mockCreate.mockImplementation(async (params: { system: string }) => {
        capturedSystem = params.system;
        return makeTextResponse("Hello, I'm the manager.");
      });

      await orchestrator.chatWithManager("Hi manager");

      expect(capturedSystem).toContain("Team Directives");
      expect(capturedSystem).toContain("Prioritize security");
    });
  });
});
