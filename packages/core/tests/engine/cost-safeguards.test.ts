import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { TaskBoard } from "../../src/tasks/board.js";
import { MessageBus } from "../../src/messages/bus.js";
import { ManagerAgent } from "../../src/engine/manager.js";
import { TokenTracker } from "../../src/engine/token-tracker.js";
import { BuiltinToolExecutor } from "../../src/engine/tools/builtin.js";
import { SecurityManager, getDefaultSecurityPolicy } from "../../src/security/index.js";
import { IterationLimitError, BudgetExceededError, CircuitOpenError } from "../../src/errors.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { ExecutionContext, AgentRunResult, StreamEvent } from "../../src/engine/types.js";
import type { AgentExecutor } from "../../src/engine/executor.js";
import { tmpdir } from "os";
import { mkdtempSync, rmSync } from "fs";
import { join } from "path";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeSecurityManager(workingDirectory: string): SecurityManager {
  const policy = getDefaultSecurityPolicy();
  return new SecurityManager({
    policy: {
      ...policy,
      fileSystemPolicy: {
        ...policy.fileSystemPolicy,
        workingDirectory,
      },
    },
  });
}

function makeLeaderDef(): AgentDefinition {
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
    skills: [{ name: "pm", level: "senior", description: "PM" }],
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
    skills: [{ name: "ts", level: "senior", description: "TypeScript" }],
    personality: "Helpful",
    tools: [],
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

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Cost Safeguards", () => {
  let taskBoard: TaskBoard;
  let messageBus: MessageBus;
  let context: ExecutionContext;
  let mockExecutor: AgentExecutor;

  beforeEach(() => {
    taskBoard = new TaskBoard();
    messageBus = new MessageBus();
    context = {
      taskBoard,
      messageBus,
      teamId: "team-1",
      members: [makeMemberDef("dev-1", "Frontend Dev")],
    };
    mockExecutor = createMockExecutor();
  });

  // ── Bounded Manager Loops ─────────────────────────────────────────────

  describe("bounded manager loops", () => {
    it("decompose throws IterationLimitError when loop exceeds maxIterations", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 2,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0,
      });

      // Mock: always return tool calls so the loop never ends naturally
      const mockRun = vi.fn().mockResolvedValue(
        makeRunResult({
          toolCalls: [
            {
              id: "tc-1",
              name: "create_task",
              input: { title: "Task", description: "Do something" },
            },
          ],
        }),
      );
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(mgr.decompose("Build something")).rejects.toThrow(IterationLimitError);
    });

    it("assignTasks throws IterationLimitError when loop exceeds maxIterations", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 2,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0,
      });

      const task = taskBoard.createTask({
        title: "Test",
        description: "test",
        createdBy: "leader-1",
      });

      const mockRun = vi.fn().mockResolvedValue(
        makeRunResult({
          toolCalls: [
            { id: "tc-1", name: "assign_task", input: { taskId: task.id, agentId: "dev-1" } },
          ],
        }),
      );
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(mgr.assignTasks([task])).rejects.toThrow(IterationLimitError);
    });

    it("chat throws IterationLimitError when tool-call loop exceeds maxIterations", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 2,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0,
      });

      const mockRun = vi.fn().mockResolvedValue(
        makeRunResult({
          toolCalls: [{ id: "tc-1", name: "check_status", input: {} }],
        }),
      );
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(mgr.chat("Hello")).rejects.toThrow(IterationLimitError);
    });

    it("allows unlimited iterations when maxIterations is 0", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 0,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0,
      });

      let callCount = 0;
      const mockRun = vi.fn().mockImplementation(() => {
        callCount++;
        // Return tool calls for the first 25 iterations, then stop
        if (callCount <= 25) {
          return Promise.resolve(
            makeRunResult({
              toolCalls: [{ id: `tc-${callCount}`, name: "check_status", input: {} }],
            }),
          );
        }
        return Promise.resolve(makeRunResult());
      });
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      // Should not throw — 25 iterations > default limit of 20, but unlimited
      const result = await mgr.chat("Hello");
      expect(result).toBe("Done");
      expect(callCount).toBe(26); // 25 tool-call rounds + 1 final
    });
  });

  // ── Max Tasks Per Plan ────────────────────────────────────────────────

  describe("max tasks per plan", () => {
    it("refuses to create tasks beyond maxTasksPerPlan", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 0,
        maxTasksPerPlan: 2,
        maxMessagesPerAgentPerTask: 0,
      });

      let callCount = 0;
      const mockRun = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount <= 4) {
          return Promise.resolve(
            makeRunResult({
              toolCalls: [
                {
                  id: `tc-${callCount}`,
                  name: "create_task",
                  input: { title: `Task ${callCount}`, description: "desc" },
                },
              ],
            }),
          );
        }
        return Promise.resolve(makeRunResult());
      });
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const tasks = await mgr.decompose("Build an app");
      // Only 2 tasks should have been created (limit = 2)
      expect(tasks.length).toBe(2);
    });
  });

  // ── Message Rate Limiting ─────────────────────────────────────────────

  describe("message rate limiting", () => {
    it("refuses send_message beyond maxMessagesPerAgentPerTask", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 0,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 2,
      });

      // Send 3 messages — 3rd should be refused
      const r1 = await mgr.handleToolCall("send_message", { to: "dev-1", content: "msg1" });
      const r2 = await mgr.handleToolCall("send_message", { to: "dev-1", content: "msg2" });
      const r3 = await mgr.handleToolCall("send_message", { to: "dev-1", content: "msg3" });

      expect(JSON.parse(r1).success).toBe(true);
      expect(JSON.parse(r2).success).toBe(true);
      expect(JSON.parse(r3).success).toBe(false);
      expect(JSON.parse(r3).error).toContain("Message limit");
    });
  });

  // ── Budget Re-check in Loops ──────────────────────────────────────────

  describe("budget re-check in loops", () => {
    it("throws BudgetExceededError mid-loop when budget is exhausted", async () => {
      const tracker = new TokenTracker(200);
      // Pre-fill to just under budget
      tracker.record({ inputTokens: 90, outputTokens: 90, timestamp: new Date() });

      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 10,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0,
        tokenTracker: tracker,
      });

      // First call succeeds, second would push over budget
      let callCount = 0;
      const mockRun = vi.fn().mockImplementation(() => {
        callCount++;
        // Simulate tokens being recorded by the executor
        if (callCount === 2) {
          tracker.record({ inputTokens: 50, outputTokens: 50, timestamp: new Date() });
        }
        return Promise.resolve(
          makeRunResult({
            toolCalls:
              callCount < 5 ? [{ id: `tc-${callCount}`, name: "check_status", input: {} }] : [],
          }),
        );
      });
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      await expect(mgr.chat("Hello")).rejects.toThrow(BudgetExceededError);
    });
  });

  // ── Project Disk Budget ───────────────────────────────────────────────

  describe("project disk budget", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(join(tmpdir(), "pp-test-"));
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("refuses writes that would exceed maxDiskUsageMB", async () => {
      const executor = new BuiltinToolExecutor({
        workingDirectory: tmpDir,
        securityManager: makeSecurityManager(tmpDir),
        maxDiskUsageMB: 0.001, // ~1KB
      });

      // Write a small file (should succeed)
      const r1 = await executor.execute("agent-1", "write_file", {
        path: "small.txt",
        content: "hello",
      });
      expect(r1.success).toBe(true);

      // Write a large file (should fail — exceeds 1KB budget)
      const largeContent = "x".repeat(2000);
      const r2 = await executor.execute("agent-1", "write_file", {
        path: "large.txt",
        content: largeContent,
      });
      expect(r2.success).toBe(false);
      expect(r2.error).toContain("Disk budget exceeded");
    });
  });

  // ── Earlier Compression Threshold ─────────────────────────────────────

  describe("earlier compression threshold", () => {
    it("MemoryManager defaults to 0.5 compression threshold", async () => {
      const { MemoryManager } = await import("../../src/engine/memory.js");
      const mm = new MemoryManager();
      // Create a history that fills ~55% of context window (should trigger compression with 0.5, not with 0.7)
      const history = Array.from({ length: 100 }, (_, i) => ({
        role: "user" as const,
        content: "x".repeat(1000),
      }));
      const systemPrompt = "You are helpful.";
      // With 200K context window and 0.5 threshold = 100K tokens trigger
      // 100 messages × ~250 tokens each = ~25K tokens — not enough
      // Need a mock provider
      const mockProvider = {
        name: "test",
        models: [{ id: "test", apiId: "test", name: "Test", contextWindow: 200_000 }],
        chat: vi.fn(),
        stream: vi.fn(),
      };

      // 55% of 200K = 110K tokens. With 0.5 threshold, shouldCompress triggers at 100K
      const bigHistory = Array.from({ length: 500 }, (_, i) => ({
        role: "user" as const,
        content: "x".repeat(800),
      }));
      // 500 msgs × ~200 tokens each = ~100K tokens + system prompt overhead
      const shouldTrigger = mm.shouldCompress(
        bigHistory,
        systemPrompt,
        "test",
        mockProvider as never,
      );
      expect(shouldTrigger).toBe(true);
    });
  });

  // ── Session Resume Trimming ───────────────────────────────────────────

  describe("session resume trimming", () => {
    it("AgentExecutor trims resumed session history to maxSessionResumeTokens", async () => {
      // Dynamically import to avoid SDK mock issues
      const { AgentExecutor: RealExecutor } = await import("../../src/engine/executor.js");

      const mockProvider = {
        name: "test",
        models: [
          {
            id: "claude-sonnet",
            apiId: "claude-sonnet-4-6",
            name: "Sonnet",
            contextWindow: 200_000,
          },
        ],
        chat: vi.fn(),
        stream: vi.fn(),
      };

      // Create a persisted session with large history
      const bigHistory = Array.from({ length: 200 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: "x".repeat(400), // ~100 tokens each
      }));

      const mockSessionStore = {
        listByAgent: vi.fn().mockReturnValue([
          {
            id: "sess-1",
            agentId: "leader-1",
            teamId: "team-1",
            messages: bigHistory,
            status: "paused",
            totalTokensEstimate: 20_000,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
        save: vi.fn(),
      };

      const executor = new RealExecutor({
        provider: mockProvider as never,
        sessionStore: mockSessionStore as never,
        teamId: "team-1",
        maxSessionResumeTokens: 5_000, // Only allow 5K tokens
      });

      const session = executor.createSession(makeLeaderDef());

      // History should be trimmed to fit within 5K tokens
      expect(session.history.length).toBeLessThan(200);
      expect(session.history.length).toBeGreaterThan(0);
    });

    it("does not trim when maxSessionResumeTokens is 0 (unlimited)", async () => {
      const { AgentExecutor: RealExecutor } = await import("../../src/engine/executor.js");

      const mockProvider = {
        name: "test",
        models: [
          {
            id: "claude-sonnet",
            apiId: "claude-sonnet-4-6",
            name: "Sonnet",
            contextWindow: 200_000,
          },
        ],
        chat: vi.fn(),
        stream: vi.fn(),
      };

      const bigHistory = Array.from({ length: 200 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: "x".repeat(400),
      }));

      const mockSessionStore = {
        listByAgent: vi.fn().mockReturnValue([
          {
            id: "sess-1",
            agentId: "leader-1",
            teamId: "team-1",
            messages: bigHistory,
            status: "paused",
            totalTokensEstimate: 20_000,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
        save: vi.fn(),
      };

      const executor = new RealExecutor({
        provider: mockProvider as never,
        sessionStore: mockSessionStore as never,
        teamId: "team-1",
        maxSessionResumeTokens: 0, // Unlimited
      });

      const session = executor.createSession(makeLeaderDef());
      expect(session.history.length).toBe(200);
    });
  });

  // ── Re-plan Compression ───────────────────────────────────────────────

  describe("re-plan compression", () => {
    it("manager.prepareForReplan calls forceCompressSession", async () => {
      const mockForceCompress = vi.fn().mockResolvedValue(undefined);
      (mockExecutor as unknown as Record<string, unknown>).forceCompressSession = mockForceCompress;
      (mockExecutor as unknown as Record<string, unknown>).getSession = vi.fn().mockReturnValue({
        id: "session-1",
        history: [
          { role: "user", content: "first plan" },
          { role: "assistant", content: "ok" },
          { role: "user", content: "second plan" },
        ],
      });

      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 20,
        maxTasksPerPlan: 25,
        maxMessagesPerAgentPerTask: 10,
      });

      // First, create a session by decomposing
      const mockRun = vi.fn().mockResolvedValue(makeRunResult());
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;
      await mgr.decompose("First objective");

      // Now call prepareForReplan
      await mgr.prepareForReplan();

      // forceCompressSession should have been called
      expect(mockForceCompress).toHaveBeenCalledWith(
        "session-1",
        expect.objectContaining({ id: "leader-1" }),
      );
    });
  });

  // ── Streaming Budget Check ────────────────────────────────────────────

  describe("streaming budget enforcement", () => {
    it("executor.stream() emits error when over budget", async () => {
      const { AgentExecutor: RealExecutor } = await import("../../src/engine/executor.js");
      const { TokenTracker } = await import("../../src/engine/token-tracker.js");

      const tracker = new TokenTracker(100);
      // Record exactly at budget (isOverBudget returns true when totalTokens >= budget)
      tracker.record({ inputTokens: 50, outputTokens: 50, timestamp: new Date() });

      const mockProvider = {
        name: "test",
        models: [
          {
            id: "claude-sonnet",
            apiId: "claude-sonnet-4-6",
            name: "Sonnet",
            contextWindow: 200_000,
          },
        ],
        chat: vi.fn(),
        stream: vi.fn(),
      };

      const executor = new RealExecutor({
        provider: mockProvider as never,
        tokenTracker: tracker,
      });

      const session = executor.createSession(makeLeaderDef());
      const events: Array<{ type: string; error?: string }> = [];

      for await (const event of executor.stream(session.id, "Hello")) {
        events.push(event as { type: string; error?: string });
      }

      // Should have emitted an error event, not called the provider
      expect(events.some((e) => e.type === "error" && e.error?.includes("budget"))).toBe(true);
      expect(mockProvider.stream).not.toHaveBeenCalled();
    });

    it("executor.stream() records estimated token usage after streaming", async () => {
      const { AgentExecutor: RealExecutor } = await import("../../src/engine/executor.js");
      const { TokenTracker } = await import("../../src/engine/token-tracker.js");

      const tracker = new TokenTracker(1_000_000);

      // Mock a provider that streams text
      const mockProvider = {
        name: "test",
        models: [
          {
            id: "claude-sonnet",
            apiId: "claude-sonnet-4-6",
            name: "Sonnet",
            contextWindow: 200_000,
          },
        ],
        chat: vi.fn(),
        stream: vi.fn().mockReturnValue(
          (async function* () {
            yield { type: "text_delta", text: "Hello " };
            yield { type: "text_delta", text: "world!" };
            yield { type: "message_stop" };
          })(),
        ),
      };

      const executor = new RealExecutor({
        provider: mockProvider as never,
        tokenTracker: tracker,
      });

      const session = executor.createSession(makeLeaderDef());
      const events = [];
      for await (const event of executor.stream(session.id, "Hi")) {
        events.push(event);
      }

      // Token tracker should have recorded usage
      expect(tracker.totalTokens).toBeGreaterThan(0);
    });
  });

  // ── Synthesize Budget Check ───────────────────────────────────────────

  describe("synthesize budget check", () => {
    it("synthesize throws BudgetExceededError when over budget", async () => {
      const { TokenTracker } = await import("../../src/engine/token-tracker.js");
      const tracker = new TokenTracker(100);
      // Record exactly at budget (isOverBudget returns true when totalTokens >= budget)
      tracker.record({ inputTokens: 50, outputTokens: 50, timestamp: new Date() });

      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 20,
        maxTasksPerPlan: 25,
        maxMessagesPerAgentPerTask: 10,
        tokenTracker: tracker,
      });

      await expect(mgr.synthesize([])).rejects.toThrow(BudgetExceededError);
    });
  });

  // ── Compression Budget Check ──────────────────────────────────────────

  describe("compression budget check", () => {
    it("compress skips API call when over budget", async () => {
      const { MemoryManager } = await import("../../src/engine/memory.js");
      const mm = new MemoryManager({ compressionThreshold: 0.01 }); // very low threshold

      const history = Array.from({ length: 20 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: "x".repeat(200),
      }));

      const mockProvider = {
        name: "test",
        models: [{ id: "test", apiId: "test", name: "Test", contextWindow: 200_000 }],
        chat: vi
          .fn()
          .mockResolvedValue({ text: "summary", usage: { inputTokens: 100, outputTokens: 50 } }),
        stream: vi.fn(),
      };

      // Over-budget tracker
      const mockTracker = {
        isOverBudget: vi.fn().mockReturnValue(true),
        record: vi.fn(),
        getBudget: vi.fn().mockReturnValue(100),
        totalTokens: 200,
      };

      const result = await mm.compress(
        history,
        "system",
        "test",
        mockProvider as never,
        4096,
        mockTracker,
      );

      // Should NOT have called provider.chat (budget exceeded)
      expect(mockProvider.chat).not.toHaveBeenCalled();
      expect(result.compressed).toBe(false);
    });

    it("compress records token usage when under budget", async () => {
      const { MemoryManager } = await import("../../src/engine/memory.js");
      const mm = new MemoryManager({ compressionThreshold: 0.01 });

      const history = Array.from({ length: 20 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: "x".repeat(200),
      }));

      const mockProvider = {
        name: "test",
        models: [{ id: "test", apiId: "test", name: "Test", contextWindow: 200_000 }],
        chat: vi
          .fn()
          .mockResolvedValue({ text: "summary", usage: { inputTokens: 100, outputTokens: 50 } }),
        stream: vi.fn(),
      };

      const mockTracker = {
        isOverBudget: vi.fn().mockReturnValue(false),
        record: vi.fn(),
        getBudget: vi.fn().mockReturnValue(100_000),
        totalTokens: 200,
      };

      const result = await mm.compress(
        history,
        "system",
        "test",
        mockProvider as never,
        4096,
        mockTracker,
      );

      // Should have called provider.chat and recorded usage
      expect(mockProvider.chat).toHaveBeenCalled();
      expect(mockTracker.record).toHaveBeenCalledWith(
        expect.objectContaining({ inputTokens: 100, outputTokens: 50 }),
      );
      expect(result.compressed).toBe(true);
    });

    it("compress works without tokenTracker (graceful fallback)", async () => {
      const { MemoryManager } = await import("../../src/engine/memory.js");
      const mm = new MemoryManager({ compressionThreshold: 0.01 });

      const history = Array.from({ length: 20 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: "x".repeat(200),
      }));

      const mockProvider = {
        name: "test",
        models: [{ id: "test", apiId: "test", name: "Test", contextWindow: 200_000 }],
        chat: vi
          .fn()
          .mockResolvedValue({ text: "summary", usage: { inputTokens: 100, outputTokens: 50 } }),
        stream: vi.fn(),
      };

      // No tokenTracker passed — should still compress without error
      const result = await mm.compress(history, "system", "test", mockProvider as never, 4096);

      expect(mockProvider.chat).toHaveBeenCalled();
      expect(result.compressed).toBe(true);
    });

    it("compress returns false when history is too short", async () => {
      const { MemoryManager } = await import("../../src/engine/memory.js");
      const mm = new MemoryManager({ keepRecentMessages: 10 });

      const shortHistory = Array.from({ length: 5 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: "hello",
      }));

      const mockProvider = {
        name: "test",
        models: [{ id: "test", apiId: "test", name: "Test", contextWindow: 200_000 }],
        chat: vi.fn(),
        stream: vi.fn(),
      };

      const result = await mm.compress(shortHistory, "system", "test", mockProvider as never, 4096);

      expect(result.compressed).toBe(false);
      expect(mockProvider.chat).not.toHaveBeenCalled();
    });
  });

  // ── Unlimited (0) Variants ────────────────────────────────────────────

  describe("unlimited (0) variants", () => {
    it("maxTasksPerPlan = 0 allows unlimited task creation", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 0,
        maxTasksPerPlan: 0, // unlimited
        maxMessagesPerAgentPerTask: 0,
      });

      let callCount = 0;
      const mockRun = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount <= 30) {
          return Promise.resolve(
            makeRunResult({
              toolCalls: [
                {
                  id: `tc-${callCount}`,
                  name: "create_task",
                  input: { title: `Task ${callCount}`, description: "desc" },
                },
              ],
            }),
          );
        }
        return Promise.resolve(makeRunResult());
      });
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      const tasks = await mgr.decompose("Big project");
      // All 30 tasks should be created (no limit)
      expect(tasks.length).toBe(30);
    });

    it("maxMessagesPerAgentPerTask = 0 allows unlimited messages", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 0,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0, // unlimited
      });

      // Send 20 messages — all should succeed
      for (let i = 0; i < 20; i++) {
        const result = await mgr.handleToolCall("send_message", {
          to: "dev-1",
          content: `msg${i}`,
        });
        expect(JSON.parse(result).success).toBe(true);
      }
    });

    it("maxDiskUsageMB = 0 allows unlimited disk writes", async () => {
      const tmpDir = mkdtempSync(join(tmpdir(), "pp-test-"));
      try {
        const executor = new BuiltinToolExecutor({
          workingDirectory: tmpDir,
          securityManager: makeSecurityManager(tmpDir),
          maxDiskUsageMB: 0, // unlimited
        });

        const largeContent = "x".repeat(5000);
        const r1 = await executor.execute("agent-1", "write_file", {
          path: "big1.txt",
          content: largeContent,
        });
        const r2 = await executor.execute("agent-1", "write_file", {
          path: "big2.txt",
          content: largeContent,
        });
        expect(r1.success).toBe(true);
        expect(r2.success).toBe(true);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  // ── Disk Budget Cumulative Tracking ───────────────────────────────────

  describe("disk budget cumulative tracking", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(join(tmpdir(), "pp-test-"));
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("tracks cumulative bytes across multiple writes", async () => {
      const executor = new BuiltinToolExecutor({
        workingDirectory: tmpDir,
        securityManager: makeSecurityManager(tmpDir),
        maxDiskUsageMB: 0.001, // ~1KB
      });

      // Write 3 small files — each 400 bytes, total ~1200 bytes > 1KB
      const content = "x".repeat(400);
      const r1 = await executor.execute("agent-1", "write_file", { path: "a.txt", content });
      const r2 = await executor.execute("agent-1", "write_file", { path: "b.txt", content });
      const r3 = await executor.execute("agent-1", "write_file", { path: "c.txt", content });

      expect(r1.success).toBe(true);
      expect(r2.success).toBe(true);
      // Third write should fail (cumulative exceeds ~1KB)
      expect(r3.success).toBe(false);
      expect(r3.error).toContain("Disk budget exceeded");
    });
  });

  // ── Circuit Breaker ───────────────────────────────────────────────────

  describe("circuit breaker", () => {
    it("opens after consecutive failures reach threshold", async () => {
      // Access private methods via the orchestrator instance
      // We'll test the circuit breaker by simulating the flow
      const { Orchestrator } = await import("../../src/engine/orchestrator.js");

      const team = {
        id: "team-1",
        name: "Test",
        description: "test",
        manager: makeLeaderDef(),
        members: [{ agent: makeMemberDef("dev-1", "Dev"), status: "idle" as const }],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const orch = new Orchestrator({
        team,
        circuitBreakerThreshold: 3,
      });

      // Access the circuit breaker instance for unit testing
      const orchAny = orch as unknown as {
        circuitBreaker: {
          recordFailure(p: string): void;
          check(p: string): void;
          reset(p: string): void;
        };
      };

      // Record 2 failures (below threshold)
      orchAny.circuitBreaker.recordFailure("default");
      orchAny.circuitBreaker.recordFailure("default");
      expect(() => orchAny.circuitBreaker.check("default")).not.toThrow();

      // 3rd failure should open the circuit
      orchAny.circuitBreaker.recordFailure("default");
      expect(() => orchAny.circuitBreaker.check("default")).toThrow(CircuitOpenError);
    });

    it("resets on success", async () => {
      const { Orchestrator } = await import("../../src/engine/orchestrator.js");

      const team = {
        id: "team-1",
        name: "Test",
        description: "test",
        manager: makeLeaderDef(),
        members: [{ agent: makeMemberDef("dev-1", "Dev"), status: "idle" as const }],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const orch = new Orchestrator({ team, circuitBreakerThreshold: 2 });
      const orchAny = orch as unknown as {
        circuitBreaker: {
          recordFailure(p: string): void;
          check(p: string): void;
          reset(p: string): void;
        };
      };

      // Record 1 failure, then reset
      orchAny.circuitBreaker.recordFailure("default");
      orchAny.circuitBreaker.reset("default");

      // Should not throw even after recording another failure (counter reset)
      orchAny.circuitBreaker.recordFailure("default");
      expect(() => orchAny.circuitBreaker.check("default")).not.toThrow();
    });

    it("disabled when circuitBreakerThreshold = 0", async () => {
      const { Orchestrator } = await import("../../src/engine/orchestrator.js");

      const team = {
        id: "team-1",
        name: "Test",
        description: "test",
        manager: makeLeaderDef(),
        members: [{ agent: makeMemberDef("dev-1", "Dev"), status: "idle" as const }],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const orch = new Orchestrator({ team, circuitBreakerThreshold: 0 });
      const orchAny = orch as unknown as {
        circuitBreaker: { recordFailure(p: string): void; check(p: string): void };
      };

      // Record many failures — should never throw
      for (let i = 0; i < 50; i++) {
        orchAny.circuitBreaker.recordFailure("default");
      }
      expect(() => orchAny.circuitBreaker.check("default")).not.toThrow();
    });
  });

  // ── Unlimited Warnings ────────────────────────────────────────────────

  describe("unlimited cap warnings", () => {
    it("warns for each cap set to 0", async () => {
      const { logger } = await import("../../src/logger.js");
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

      try {
        const { Orchestrator } = await import("../../src/engine/orchestrator.js");

        const team = {
          id: "team-1",
          name: "Test",
          description: "test",
          manager: makeLeaderDef(),
          members: [{ agent: makeMemberDef("dev-1", "Dev"), status: "idle" as const }],
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        new Orchestrator({
          team,
          maxManagerIterations: 0,
          maxTasksPerPlan: 0,
          maxDiskUsageMB: 0,
          // Leave others at defaults (non-zero)
        });

        // Should have warned about exactly the 3 caps set to 0
        const warningCalls = warnSpy.mock.calls.filter(
          (call) => typeof call[0] === "string" && call[0].includes("is set to unlimited"),
        );
        expect(warningCalls.length).toBe(3);
        expect(warningCalls.some((c) => c[0].includes("maxManagerIterations"))).toBe(true);
        expect(warningCalls.some((c) => c[0].includes("maxTasksPerPlan"))).toBe(true);
        expect(warningCalls.some((c) => c[0].includes("maxDiskUsageMB"))).toBe(true);
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("does not warn when all caps have non-zero defaults", async () => {
      const { logger } = await import("../../src/logger.js");
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

      try {
        const { Orchestrator } = await import("../../src/engine/orchestrator.js");

        const team = {
          id: "team-1",
          name: "Test",
          description: "test",
          manager: makeLeaderDef(),
          members: [{ agent: makeMemberDef("dev-1", "Dev"), status: "idle" as const }],
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        // All defaults (non-zero)
        new Orchestrator({ team });

        const warningCalls = warnSpy.mock.calls.filter(
          (call) => typeof call[0] === "string" && call[0].includes("is set to unlimited"),
        );
        expect(warningCalls.length).toBe(0);
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  // ── streamDecompose Iteration Limit ───────────────────────────────────

  describe("streamDecompose bounds", () => {
    it("streamDecompose throws IterationLimitError when loop exceeds maxIterations", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 2,
        maxTasksPerPlan: 0,
        maxMessagesPerAgentPerTask: 0,
      });

      // Mock stream to always return tool calls
      const mockStream = vi.fn().mockImplementation(function () {
        return (async function* (): AsyncGenerator<StreamEvent> {
          yield {
            type: "tool_use",
            id: "tc-1",
            name: "create_task",
            input: { title: "Task", description: "desc" },
          };
          yield { type: "message_stop" };
        })();
      });
      (mockExecutor as unknown as Record<string, unknown>).stream = mockStream;

      const events: StreamEvent[] = [];
      await expect(async () => {
        for await (const event of mgr.streamDecompose("Build it")) {
          events.push(event);
        }
      }).rejects.toThrow(IterationLimitError);
    });
  });

  // ── Task Counter Reset Between Plans ──────────────────────────────────

  describe("task counter reset between plans", () => {
    it("resets task creation counter on each decompose call", async () => {
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 0,
        maxTasksPerPlan: 3,
        maxMessagesPerAgentPerTask: 0,
      });

      let callCount = 0;
      const mockRun = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount <= 3) {
          return Promise.resolve(
            makeRunResult({
              toolCalls: [
                {
                  id: `tc-${callCount}`,
                  name: "create_task",
                  input: { title: `Task ${callCount}`, description: "desc" },
                },
              ],
            }),
          );
        }
        return Promise.resolve(makeRunResult());
      });
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      // First decompose — creates 3 tasks (at limit)
      const tasks1 = await mgr.decompose("Plan A");
      expect(tasks1.length).toBe(3);

      // Reset mock for second call
      callCount = 0;

      // Second decompose — should also create 3 tasks (counter reset)
      const tasks2 = await mgr.decompose("Plan B");
      expect(tasks2.length).toBe(3);
    });
  });

  // ── No TokenTracker Graceful ──────────────────────────────────────────

  describe("graceful behavior without tokenTracker", () => {
    it("manager works without tokenTracker (no budget enforcement)", async () => {
      // No tokenTracker passed
      const mgr = new ManagerAgent(makeLeaderDef(), context, mockExecutor, {
        maxIterations: 5,
        maxTasksPerPlan: 10,
        maxMessagesPerAgentPerTask: 10,
        // tokenTracker: undefined
      });

      const mockRun = vi.fn().mockResolvedValue(makeRunResult());
      (mockExecutor as unknown as Record<string, unknown>).run = mockRun;

      // Should not throw
      const result = await mgr.chat("Hello");
      expect(result).toBe("Done");
    });
  });
});
