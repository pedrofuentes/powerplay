import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Task, TaskStatus } from "@powerplay/core";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {
  defaultModel: "claude-sonnet",
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig })),
  loadProjectConfig: vi.fn(() => null),
  hasProjectConfig: vi.fn(() => false),
  saveProjectConfig: vi.fn(),
  isDirectoryTrusted: vi.fn(() => true),
  getDirectoryTrustInfo: vi.fn(() => ({ trusted: true, mode: "full", reason: "trusted-dir" })),
  trustDirectory: vi.fn(),
  wouldTrustHomeDirectory: vi.fn(() => false),
}));

vi.mock("../../src/utils/resolve.js", () => ({
  resolveActiveTeam: vi.fn(() => ({
    id: "team-1",
    name: "Test Team",
    manager: { id: "mgr", name: "Manager" },
    members: [],
  })),
  resolveProviderOrWarn: vi.fn(() => ({
    provider: "anthropic",
    apiKey: "test-key",
  })),
}));

// ── Mock output utilities ───────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  warn: [],
  info: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
  table: vi.fn(),
  agentStatus: vi.fn((name: string) => name),
  taskStatus: vi.fn((status: string) => status),
  progressBar: vi.fn(() => "████░░ 50%"),
}));

// ── Mock chalk ──────────────────────────────────────────────────────────────

vi.mock("chalk", () => {
  const identity = (s: string) => s;
  const handler: ProxyHandler<typeof identity> = {
    get: () => new Proxy(identity, handler),
    apply: (_target, _thisArg, args) => args[0],
  };
  return { default: new Proxy(identity, handler) };
});

// ── Mock @powerplay/core ────────────────────────────────────────────────────

function makeTestTask(overrides: Partial<Task> = {}): Task {
  const now = new Date();
  return {
    id: "task-1",
    title: "Test Task",
    description: "A test task",
    status: "approved" as TaskStatus,
    createdBy: "user-1",
    dependencies: [],
    subtasks: [],
    teamId: "team-1",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
  listByStatus: vi.fn(() => []),
  listByAssignee: vi.fn(() => []),
  findByPrefix: vi.fn(),
  delete: vi.fn(),
  clearByTeam: vi.fn(),
  clear: vi.fn(),
};

const mockOrchestrator = {
  getAgentStatuses: vi.fn(() => new Map()),
  subscribe: vi.fn(),
  execute: vi.fn().mockResolvedValue("done"),
  runTask: vi.fn().mockResolvedValue({ response: "done" }),
  streamRunTask: vi.fn(),
  resetExecutingTasks: vi.fn(() => []),
};

vi.mock("@powerplay/core", async () => {
  const actual = await vi.importActual<typeof import("@powerplay/core")>("@powerplay/core");
  return {
    ...actual,
    Orchestrator: vi.fn(() => mockOrchestrator),
    TaskStore: vi.fn(() => mockTaskStoreInstance),
    SessionStore: vi.fn(() => ({})),
    KnowledgeStore: vi.fn(() => ({})),
    createProvider: vi.fn(() => ({})),
    TokenTracker: vi.fn((budget?: number) => ({
      totalTokens: 0,
      record: vi.fn(),
      setBudget: vi.fn(),
    })),
    SecurityManager: vi.fn(() => ({})),
    getDefaultSecurityPolicy: vi.fn(() => ({
      fileSystemPolicy: {},
      commandPolicy: {},
    })),
    detectProjectRoot: vi.fn(() => "/test"),
  };
});

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: vi.fn(),
}));

vi.mock("../../src/utils/jobs.js", () => ({
  delegateToWorker: vi.fn(),
  JobStore: vi.fn(() => ({
    list: vi.fn(() => []),
    detectStaleJobs: vi.fn(),
  })),
  isProcessAlive: vi.fn(() => false),
}));

// ── Import under test (after mocks) ────────────────────────────────────────

import { createRunCommand } from "../../src/commands/run.js";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("run command cost estimation", () => {
  beforeEach(() => {
    captured.header = [];
    captured.success = [];
    captured.error = [];
    captured.warn = [];
    captured.info = [];
    captured.dim = [];
    vi.clearAllMocks();
  });

  describe("--dry-run with cost estimation", () => {
    it("shows cost estimate in dry-run when tasks exist", async () => {
      const approvedTask = makeTestTask({ id: "t1", title: "Build feature" });
      mockTaskStoreInstance.listByTeam.mockReturnValue([approvedTask]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "run", "--dry-run", "--foreground"]);

      // Should show task info
      const allOutput = [...captured.info, ...captured.dim].join("\n");
      expect(allOutput).toContain("Build feature");
      // Should show cost estimate
      expect(allOutput).toContain("Cost Estimate");
      expect(allOutput).toContain("tokens");
      expect(allOutput).toContain("$");
    });

    it("shows 'no approved tasks' when none exist", async () => {
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "run", "--dry-run", "--foreground"]);

      const allInfo = captured.info.join("\n");
      expect(allInfo).toContain("Approved tasks ready to execute: 0");
    });

    it("shows historical confidence level", async () => {
      const approved = makeTestTask({ id: "t1", title: "New Task" });
      const completed = makeTestTask({
        id: "h1",
        title: "Old Task",
        status: "completed" as TaskStatus,
        tokenUsage: { inputTokens: 5000, outputTokens: 2500 },
      });
      mockTaskStoreInstance.listByTeam.mockReturnValue([approved, completed]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "run", "--dry-run", "--foreground"]);

      const allDim = captured.dim.join("\n");
      expect(allDim).toContain("Confidence:");
      expect(allDim).toContain("past task");
    });
  });

  describe("--estimate flag", () => {
    it("shows cost estimate and exits without dry-run task list", async () => {
      const approvedTask = makeTestTask({ id: "t1", title: "Build widget" });
      mockTaskStoreInstance.listByTeam.mockReturnValue([approvedTask]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "run", "--estimate", "--foreground"]);

      const allOutput = [...captured.info, ...captured.dim].join("\n");
      // Should show "COST ESTIMATE" header
      expect(captured.info.some((m) => m.includes("COST ESTIMATE"))).toBe(true);
      // Should show cost data
      expect(allOutput).toContain("tokens");
      expect(allOutput).toContain("$");
      // Should NOT show dry-run task list details
      expect(captured.info.every((m) => !m.includes("Would execute:"))).toBe(true);
      // Should show completion message
      expect(captured.success.some((m) => m.includes("Cost estimate complete"))).toBe(true);
    });

    it("shows no approved tasks message when none exist", async () => {
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "run", "--estimate", "--foreground"]);

      expect(captured.info.some((m) => m.includes("No approved tasks to estimate"))).toBe(true);
    });
  });

  describe("--cost-limit flag", () => {
    it("aborts when estimated cost exceeds cost-limit", async () => {
      // Create many tasks to drive cost above limit
      const tasks = Array.from({ length: 50 }, (_, i) =>
        makeTestTask({ id: `t${i}`, title: `Task ${i}` }),
      );
      mockTaskStoreInstance.listByTeam.mockReturnValue(tasks);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "run", "--foreground", "--cost-limit", "0.001"]);

      const allErrors = captured.error.join("\n");
      expect(allErrors).toContain("exceeds --cost-limit");
    });
  });

  describe("--yes flag", () => {
    it("skips cost confirmation prompt with --yes", async () => {
      const approvedTask = makeTestTask({ id: "t1" });
      mockTaskStoreInstance.listByTeam.mockReturnValue([approvedTask]);

      const cmd = createRunCommand();
      // Should not prompt — --yes skips confirmation
      await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

      // Should proceed to execution
      expect(mockOrchestrator.execute).toHaveBeenCalled();
    });
  });
});
