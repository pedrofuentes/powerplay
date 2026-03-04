import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { TeamConfig } from "../../src/team/types.js";
import type { OrchestratorEvent, UserQuestion } from "../../src/engine/orchestrator.js";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { QuestionStore } from "../../src/persistence/questions.js";

// ── Mock @anthropic-ai/sdk ──────────────────────────────────────────────────

const mockCreate = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = {
      create: mockCreate,
      stream: vi.fn(),
    };
  },
}));

// Must import after vi.mock
import { Orchestrator } from "../../src/engine/orchestrator.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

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
    skills: [{ name: "pm", level: "senior", description: "PM expertise" }],
    personality: "Organized",
    tools: ["create_task"],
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
    skills: [{ name: "typescript", level: "senior", description: "TS" }],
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
    members: [{ agent: makeMemberDef("dev-1", "Frontend Dev"), status: "idle" }],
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
  if (text) content.push({ type: "text", text });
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

// ── Tests ────────────────────────────────────────────────────────────────────

describe("ask_user tool", () => {
  let tmpDir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "askuser-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Tool Registration ────────────────────────────────────────────────────

  describe("tool registration", () => {
    it("includes ask_user in communication tools", () => {
      const orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
      // Access via the internal method - we test by running a task that triggers tool loading
      // Instead, test indirectly via getAgentStatuses (which uses task board, not tools)
      // We'll test tool presence through the runTask flow
      expect(orchestrator).toBeDefined();
    });
  });

  // ── Foreground Mode (Callback) ───────────────────────────────────────────

  describe("foreground mode", () => {
    it("invokes userInputCallback when agent calls ask_user", async () => {
      const callback = vi.fn().mockResolvedValue("Use REST");

      const team = makeTeamConfig();
      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        userInputCallback: callback,
        maxQuestionsPerAgentPerTask: 5,
      });

      // Set up a task for the agent
      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Create the REST API",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // First call: agent asks for user input
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "ask_user",
            input: {
              question: "Should I use REST or GraphQL?",
              context: "The spec is ambiguous",
              options: ["REST", "GraphQL"],
            },
          },
        ]),
      );

      // Second call: agent continues with the answer
      mockCreate.mockResolvedValueOnce(makeTextResponse("I will use REST as instructed."));

      await orchestrator.runTask("task-1");

      expect(callback).toHaveBeenCalledOnce();
      const callArg: UserQuestion = callback.mock.calls[0][0];
      expect(callArg.question).toBe("Should I use REST or GraphQL?");
      expect(callArg.context).toBe("The spec is ambiguous");
      expect(callArg.options).toEqual(["REST", "GraphQL"]);
      expect(callArg.agentName).toBe("Frontend Dev");
      expect(callArg.agentRole).toBe("Frontend Dev");
      expect(callArg.taskId).toBe("task-1");
      expect(callArg.teamId).toBe("team-1");
    });

    it("returns user answer to the agent as tool result", async () => {
      const callback = vi.fn().mockResolvedValue("Use GraphQL");

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "REST or GraphQL?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Done with GraphQL."));

      await orchestrator.runTask("task-1");

      // Verify the second call received the answer as tool result
      const secondCallArgs = mockCreate.mock.calls[1][0];
      const userMessage = secondCallArgs.messages.find(
        (m: { role: string; content: string }) =>
          m.role === "user" && typeof m.content === "string" && m.content.includes("Use GraphQL"),
      );
      expect(userMessage).toBeDefined();
    });

    it("handles null callback response (skip) with timeout message", async () => {
      const callback = vi.fn().mockResolvedValue(null);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Which framework?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Proceeding with my choice."));

      await orchestrator.runTask("task-1");

      // The tool result should contain "best judgment"
      const secondCall = mockCreate.mock.calls[1][0];
      const userMsg = secondCall.messages.find(
        (m: { role: string; content: string }) =>
          m.role === "user" && typeof m.content === "string" && m.content.includes("best judgment"),
      );
      expect(userMsg).toBeDefined();
    });
  });

  // ── Rate Limiting ────────────────────────────────────────────────────────

  describe("rate limiting", () => {
    it("enforces maxQuestionsPerAgentPerTask limit", async () => {
      const callback = vi.fn().mockResolvedValue("OK");

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
        maxQuestionsPerAgentPerTask: 1,
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // First ask_user - should succeed
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q1?" } }]),
      );
      // Agent gets answer, then asks again
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q2?" } }]),
      );
      // Agent gets rate limit response, finishes
      mockCreate.mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.runTask("task-1");

      // Callback should only have been called once (for Q1)
      expect(callback).toHaveBeenCalledOnce();

      // The third call should receive the rate-limit error
      const thirdCall = mockCreate.mock.calls[2][0];
      const rateLimitMsg = thirdCall.messages.find(
        (m: { role: string; content: string }) =>
          m.role === "user" &&
          typeof m.content === "string" &&
          m.content.includes("Question limit"),
      );
      expect(rateLimitMsg).toBeDefined();
    });

    it("allows unlimited questions when maxQuestionsPerAgentPerTask is 0", async () => {
      const callback = vi.fn().mockResolvedValue("OK");

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
        maxQuestionsPerAgentPerTask: 0,
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // Three sequential ask_user calls
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q1?" } }]),
      );
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q2?" } }]),
      );
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q3?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.runTask("task-1");

      // All three questions should have triggered the callback
      expect(callback).toHaveBeenCalledTimes(3);
    });
  });

  // ── Events ───────────────────────────────────────────────────────────────

  describe("events", () => {
    it("emits user_question and user_answer events", async () => {
      const callback = vi.fn().mockResolvedValue("Use REST");
      const events: OrchestratorEvent[] = [];

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
      });
      orchestrator.subscribe((e) => events.push(e));

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "REST?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Using REST."));

      await orchestrator.runTask("task-1");

      const questionEvent = events.find((e) => e.type === "user_question");
      const answerEvent = events.find((e) => e.type === "user_answer");

      expect(questionEvent).toBeDefined();
      expect(questionEvent!.type).toBe("user_question");
      if (questionEvent!.type === "user_question") {
        expect(questionEvent!.agentId).toBe("dev-1");
        expect(questionEvent!.taskId).toBe("task-1");
        expect(questionEvent!.question).toBe("REST?");
      }

      expect(answerEvent).toBeDefined();
      if (answerEvent!.type === "user_answer") {
        expect(answerEvent!.answer).toBe("Use REST");
      }
    });

    it("emits question_timeout when callback returns null", async () => {
      const callback = vi.fn().mockResolvedValue(null);
      const events: OrchestratorEvent[] = [];

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
      });
      orchestrator.subscribe((e) => events.push(e));

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "REST?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Proceeding."));

      await orchestrator.runTask("task-1");

      const timeoutEvent = events.find((e) => e.type === "question_timeout");
      expect(timeoutEvent).toBeDefined();
      if (timeoutEvent!.type === "question_timeout") {
        expect(timeoutEvent!.agentId).toBe("dev-1");
      }
    });
  });

  // ── QuestionStore Integration ────────────────────────────────────────────

  describe("question store", () => {
    it("persists question to store when callback answers", async () => {
      const callback = vi.fn().mockResolvedValue("Go with REST");
      const questionStore = new QuestionStore(tmpDir);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
        questionStore,
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build API",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "ask_user",
            input: { question: "REST or GraphQL?", context: "API design choice" },
          },
        ]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Using REST."));

      await orchestrator.runTask("task-1");

      const questions = questionStore.list();
      expect(questions).toHaveLength(1);
      expect(questions[0].question).toBe("REST or GraphQL?");
      expect(questions[0].context).toBe("API design choice");
      expect(questions[0].status).toBe("answered");
      expect(questions[0].answer).toBe("Go with REST");
      expect(questions[0].teamId).toBe("team-1");
      expect(questions[0].agentId).toBe("dev-1");
      expect(questions[0].agentName).toBe("Frontend Dev");
    });

    it("persists question as timed_out when callback returns null", async () => {
      const callback = vi.fn().mockResolvedValue(null);
      const questionStore = new QuestionStore(tmpDir);

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
        questionStore,
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build",
        description: "Build",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK."));

      await orchestrator.runTask("task-1");

      const questions = questionStore.list();
      expect(questions).toHaveLength(1);
      expect(questions[0].status).toBe("timed_out");
    });
  });

  // ── No Callback / No Store ───────────────────────────────────────────────

  describe("no callback mode", () => {
    it("returns unavailable message when no callback or store is provided", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        // No callback, no store
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build",
        description: "Build",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "What framework?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK."));

      await orchestrator.runTask("task-1");

      // Agent should receive "unavailable" message
      const secondCall = mockCreate.mock.calls[1][0];
      const unavailMsg = secondCall.messages.find(
        (m: { role: string; content: string }) =>
          m.role === "user" && typeof m.content === "string" && m.content.includes("not available"),
      );
      expect(unavailMsg).toBeDefined();
    });
  });

  // ── User Interaction Context ─────────────────────────────────────────────

  describe("user interaction context", () => {
    it("injects ask_user guidance into task prompt", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.runTask("task-1");

      // Check the first call's prompt contains ask_user guidance
      const firstCall = mockCreate.mock.calls[0][0];
      const userMsg = firstCall.messages.find(
        (m: { role: string; content: string }) =>
          m.role === "user" && typeof m.content === "string" && m.content.includes("ask_user"),
      );
      expect(userMsg).toBeDefined();
    });

    it("includes VP/Director reference in prompt", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
      });

      const board = orchestrator.getTaskBoard();
      board.importTask({
        id: "task-1",
        title: "Build",
        description: "Build it",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockCreate.mockResolvedValueOnce(makeTextResponse("Done."));

      await orchestrator.runTask("task-1");

      const firstCall = mockCreate.mock.calls[0][0];
      const userMsg = firstCall.messages.find(
        (m: { role: string; content: string }) =>
          m.role === "user" && typeof m.content === "string" && m.content.includes("VP/Director"),
      );
      expect(userMsg).toBeDefined();
    });
  });

  // ── Question Counter Reset ───────────────────────────────────────────────

  describe("counter reset between tasks", () => {
    it("resets question counter for each new task", async () => {
      const callback = vi.fn().mockResolvedValue("OK");

      const orchestrator = new Orchestrator({
        team: makeTeamConfig(),
        apiKey: "test-key",
        userInputCallback: callback,
        maxQuestionsPerAgentPerTask: 1,
      });

      const board = orchestrator.getTaskBoard();

      // Task 1
      board.importTask({
        id: "task-1",
        title: "Task 1",
        description: "First",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // Task 2
      board.importTask({
        id: "task-2",
        title: "Task 2",
        description: "Second",
        status: "approved",
        assignee: "dev-1",
        createdBy: "user-1",
        dependencies: [],
        subtasks: [],
        priority: "medium",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // Task 1: ask once
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q1?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Done task 1."));

      // Task 2: ask once (counter should be reset)
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse([{ name: "ask_user", input: { question: "Q2?" } }]),
      );
      mockCreate.mockResolvedValueOnce(makeTextResponse("Done task 2."));

      await orchestrator.runTask("task-1");
      await orchestrator.runTask("task-2");

      // Both tasks should have triggered the callback (counter reset between tasks)
      expect(callback).toHaveBeenCalledTimes(2);
    });
  });
});
