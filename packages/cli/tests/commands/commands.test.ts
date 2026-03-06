import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, Record<string, unknown>> = {};

const mockTeamStore = {
  save: vi.fn((team: Record<string, unknown>) => {
    mockTeams[team["name"] as string] = team;
  }),
  get: vi.fn((id: string) => {
    return Object.values(mockTeams).find((t) => t["id"] === id) ?? null;
  }),
  list: vi.fn(() => Object.values(mockTeams)),
  findByName: vi.fn((name: string) => mockTeams[name] ?? null),
  delete: vi.fn((id: string) => {
    const entry = Object.entries(mockTeams).find(([, t]) => t["id"] === id);
    if (entry) {
      delete mockTeams[entry[0]];
      return true;
    }
    return false;
  }),
  exists: vi.fn((id: string) => Object.values(mockTeams).some((t) => t["id"] === id)),
  clear: vi.fn(() => {
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
  }),
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig, teamSource: "global" })),
  hasProjectConfig: vi.fn(() => false),
  loadProjectConfig: vi.fn(() => null),
  saveProjectConfig: vi.fn(),
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfig, cfg);
  }),
  getTeamStore: vi.fn(() => mockTeamStore),
  getApiKey: vi.fn(() => "test-api-key"),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "test-api-key" })),
  isDirectoryTrusted: vi.fn(() => true),
  getDirectoryTrustInfo: vi.fn(() => ({ trusted: true, mode: "full", reason: "trusted-dir" })),
  trustDirectory: vi.fn(() => true),
  wouldTrustHomeDirectory: vi.fn(() => false),
}));

// ── Mock output utilities (capture calls without printing) ──────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  warn: [],
  info: [],
  dim: [],
};

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: vi.fn(async () => ""),
}));

vi.mock("../../src/utils/jobs.js", () => ({
  delegateToWorker: vi.fn(),
  JobStore: vi.fn(() => ({
    list: vi.fn(() => []),
    detectStaleJobs: vi.fn(() => 0),
  })),
  isProcessAlive: vi.fn(() => false),
}));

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

// ── Mock @powerplay/core ───────────────────────────────────────────────

const mockOrchestrator = {
  plan: vi.fn(),
  streamPlan: vi.fn(async function* () {}),
  approvePlan: vi.fn(),
  rejectPlan: vi.fn(),
  approveTask: vi.fn(),
  rejectTask: vi.fn(),
  execute: vi.fn(),
  runTask: vi.fn(),
  streamRunTask: vi.fn(async function* () {}),
  streamChatWithManager: vi.fn(async function* () {}),
  streamChatWithAgent: vi.fn(async function* () {}),
  subscribe: vi.fn(),
  listAllTasks: vi.fn(() => []),
  getAgentStatuses: vi.fn(() => new Map()),
  resetExecutingTasks: vi.fn(() => []),
};

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => mockTaskStoreInstance),
  SessionStore: vi.fn(() => ({})),
  KnowledgeStore: vi.fn(() => ({})),
  QuestionStore: vi.fn(() => ({ listPending: vi.fn(() => []), list: vi.fn(() => []) })),
  DirectiveStore: vi.fn(() => ({
    listByTeam: vi.fn(() => []),
  })),
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: [
      {
        id: "claude-sonnet",
        apiId: "claude-sonnet-4-6",
        description: "Best balance of speed and intelligence (default)",
      },
      {
        id: "claude-opus",
        apiId: "claude-opus-4-6",
        description: "Highest intelligence, best for complex reasoning",
      },
      {
        id: "claude-haiku",
        apiId: "claude-haiku-4-5-20251001",
        description: "Fastest and most cost-effective",
      },
    ],
  })),
  SUPPORTED_MODELS: [
    {
      id: "claude-sonnet",
      apiId: "claude-sonnet-4-6",
      description: "Best balance of speed and intelligence (default)",
    },
    {
      id: "claude-opus",
      apiId: "claude-opus-4-6",
      description: "Highest intelligence, best for complex reasoning",
    },
    {
      id: "claude-haiku",
      apiId: "claude-haiku-4-5-20251001",
      description: "Fastest and most cost-effective",
    },
  ],
  TeamBuilder: vi.fn(() => ({
    setName: vi.fn().mockReturnThis(),
    setDescription: vi.fn().mockReturnThis(),
    setManager: vi.fn().mockReturnThis(),
    addMember: vi.fn().mockReturnThis(),
    build: vi.fn(() => ({
      id: "team-1",
      name: "test-team",
      description: "A test team",
      manager: { id: "manager-1", name: "Manager" },
      members: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  })),
  loadTeamPreset: vi.fn(),
  loadAllTeamPresets: vi.fn(() => []),
  loadRoleTemplate: vi.fn(),
  loadAllRoleTemplates: vi.fn(() => []),
  createAgentFromRole: vi.fn(),
  SecurityManager: vi.fn(() => ({
    checkToolCall: vi.fn(async () => ({ allowed: true, reason: "Test" })),
    getPolicy: vi.fn(),
  })),
  getDefaultSecurityPolicy: vi.fn(() => ({
    commandPolicy: {
      mode: "interactive",
      allowlist: [],
      denylist: [],
      requireApproval: [],
      permanentlyApproved: [],
    },
    fileSystemPolicy: {
      workingDirectory: process.cwd(),
      allowParentAccess: false,
      blockedPaths: [],
      readonlyPaths: [],
      permanentlyApprovedPaths: [],
    },
    toolPolicy: {
      allowExternalPlugins: false,
      trustedSources: [],
    },
    auditLog: {
      enabled: false,
      logPath: "",
      logCommands: true,
      logFileOps: true,
      logToolCalls: true,
      logPermissionRequests: true,
    },
  })),
  TokenTracker: vi.fn(() => ({})),
  detectProjectRoot: vi.fn(() => null),
  resolveModelPricing: vi.fn(() => ({ inputPer1M: 3.0, outputPer1M: 15.0 })),
  estimateExecutionCost: vi.fn(() => ({
    tasks: [],
    total: { inputCost: 0, outputCost: 0, totalCost: 0 },
    totalTokens: 0,
    confidence: "low",
    historicalTaskCount: 0,
  })),
}));

vi.mock("node:fs", () => ({
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
}));

// ── Import commands after mocks ─────────────────────────────────────────────

import { createTeamCommand } from "../../src/commands/team.js";
import { createPlanCommand } from "../../src/commands/plan.js";
import { createApproveCommand, createRejectCommand } from "../../src/commands/approve.js";
import { createStatusCommand } from "../../src/commands/status.js";
import { createRunCommand } from "../../src/commands/run.js";
import {
  loadConfig,
  loadEffectiveConfig,
  getTeamStore,
  resolveProviderConfig,
  isDirectoryTrusted,
  trustDirectory,
  loadProjectConfig,
  saveProjectConfig,
  hasProjectConfig,
} from "../../src/utils/config.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

function clearMockTeams(): void {
  for (const key of Object.keys(mockTeams)) {
    delete mockTeams[key];
  }
}

function clearMockConfig(): void {
  for (const key of Object.keys(mockConfig)) {
    delete mockConfig[key];
  }
}

const sampleTeam = {
  id: "team-1",
  name: "alpha",
  description: "Alpha team",
  manager: {
    id: "manager-1",
    name: "Engineering Manager",
    role: { id: "manager", title: "Engineering Manager", domain: "leadership" },
  },
  members: [
    {
      agent: {
        id: "dev-1",
        name: "Developer",
        role: { id: "developer", title: "Staff Developer", domain: "implementation" },
      },
      status: "idle",
    },
  ],
  createdAt: "2025-06-01T00:00:00.000Z",
  updatedAt: "2025-06-01T00:00:00.000Z",
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("CLI commands", () => {
  beforeEach(() => {
    clearCaptured();
    clearMockTeams();
    clearMockConfig();
    vi.clearAllMocks();
    // Suppress console.log/console.error in tests
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  // ── team list ──────────────────────────────────────────────────────────

  describe("team list", () => {
    it("warns when no teams exist", () => {
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "list"]);

      expect(captured.warn).toContain("No teams found. Run: powerplay team create");
    });

    it("displays teams when they exist", () => {
      mockTeams["alpha"] = sampleTeam;
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "list"]);

      expect(captured.header).toContain("Teams");
    });
  });

  // ── team show ──────────────────────────────────────────────────────────

  describe("team show", () => {
    it("shows team details when team exists", () => {
      mockTeams["alpha"] = sampleTeam;

      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "show", "alpha"]);

      expect(captured.header).toContain("alpha");
    });

    it("shows error when team does not exist", () => {
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "show", "nonexistent"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("warns when no team specified and no active team", () => {
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "show"]);

      expect(captured.warn.some((w) => w.includes("No team specified"))).toBe(true);
    });
  });

  // ── team use ───────────────────────────────────────────────────────────

  describe("team use", () => {
    it("sets active team when team exists", () => {
      mockTeams["alpha"] = sampleTeam;

      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "use", "alpha"]);

      expect(captured.success.some((s) => s.includes("alpha"))).toBe(true);
    });

    it("shows error when team does not exist", () => {
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "use", "nonexistent"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });
  });

  // ── team delete ────────────────────────────────────────────────────────

  describe("team delete", () => {
    it("deletes existing team", () => {
      mockTeams["alpha"] = sampleTeam;

      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "delete", "alpha"]);

      expect(captured.success.some((s) => s.includes("deleted"))).toBe(true);
    });

    it("shows error when team does not exist", () => {
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "delete", "nonexistent"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });
  });

  // ── plan ───────────────────────────────────────────────────────────────

  describe("plan", () => {
    it("shows warning when no active team", async () => {
      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "missing-team",
        teamSource: "global",
      });

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("calls orchestrator.streamPlan with objective (streaming default)", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.listAllTasks.mockReturnValue([
        {
          id: "task-1",
          title: "Design schema",
          status: "planned",
          assignee: "dev-1",
          priority: "high",
        },
      ]);

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith("Build auth");
      expect(captured.header.some((h) => h.includes("Task Plan"))).toBe(true);
    });

    it("calls orchestrator.plan with --no-stream", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.plan.mockResolvedValue([]);
      mockOrchestrator.listAllTasks.mockReturnValue([
        {
          id: "task-1",
          title: "Design schema",
          status: "planned",
          assignee: "dev-1",
          priority: "high",
        },
      ]);

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "--no-stream", "Build auth"]);

      expect(mockOrchestrator.plan).toHaveBeenCalledWith("Build auth");
    });

    it("warns when plan returns empty tasks", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.listAllTasks.mockReturnValue([]);

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.warn.some((w) => w.includes("empty plan"))).toBe(true);
    });

    it("shows error when no API key", async () => {
      vi.mocked(resolveProviderConfig).mockImplementationOnce(() => {
        throw new Error("No API key");
      });

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.error.some((e) => e.includes("API key"))).toBe(true);
    });
  });

  // ── approve ────────────────────────────────────────────────────────────

  describe("approve", () => {
    it("warns when no active team", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ teamSource: "global" });

      const cmd = createApproveCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
    });

    it("approves all tasks when no taskId", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.approvePlan.mockResolvedValue(undefined);

      const cmd = createApproveCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.approvePlan).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("approved"))).toBe(true);
    });

    it("approves specific task by ID", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;

      const cmd = createApproveCommand();
      await cmd.parseAsync(["node", "test", "task-123"]);

      expect(mockOrchestrator.approveTask).toHaveBeenCalledWith("task-123");
      expect(captured.success.some((s) => s.includes("task-123"))).toBe(true);
    });
  });

  // ── reject ─────────────────────────────────────────────────────────────

  describe("reject", () => {
    it("rejects all tasks with default reason", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

      const cmd = createRejectCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.rejectPlan).toHaveBeenCalledWith("Rejected by user");
    });

    it("rejects specific task with reason", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;

      const cmd = createRejectCommand();
      await cmd.parseAsync(["node", "test", "task-123", "-r", "Not needed"]);

      expect(mockOrchestrator.rejectTask).toHaveBeenCalledWith("task-123", "Not needed");
    });

    // Note: approve/reject commands don't require API key since they're just state changes
  });

  // ── status ─────────────────────────────────────────────────────────────

  describe("status", () => {
    it("warns when no active team", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ teamSource: "global" });

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "missing",
        teamSource: "global",
      });

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("displays status when team exists", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.header.some((h) => h.includes("alpha"))).toBe(true);
    });

    it("displays task status when tasks exist", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        { id: "t1", title: "Build API", status: "completed", assignee: "dev-1", priority: "high" },
        {
          id: "t2",
          title: "Write tests",
          status: "in_progress",
          assignee: "dev-1",
          priority: "medium",
        },
      ]);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("Total: 2"))).toBe(true);
    });
  });

  // ── run ────────────────────────────────────────────────────────────────

  describe("run", () => {
    it("warns when no active team", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ teamSource: "global" });

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "missing",
        teamSource: "global",
      });

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("executes all approved tasks with --foreground", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      expect(mockOrchestrator.execute).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("complete"))).toBe(true);
    });

    it("streams specific task by ID (default) with --foreground", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "task-456"]);

      expect(mockOrchestrator.streamRunTask).toHaveBeenCalledWith("task-456");
    });

    it("runs specific task by ID with --no-stream --foreground", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.runTask.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--no-stream", "task-456"]);

      expect(mockOrchestrator.runTask).toHaveBeenCalledWith("task-456");
    });

    it("subscribes to events for live progress with --foreground", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      expect(mockOrchestrator.subscribe).toHaveBeenCalled();
    });

    it("shows error when no API key", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      vi.mocked(resolveProviderConfig).mockImplementationOnce(() => {
        throw new Error("No API key");
      });

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("API key"))).toBe(true);
    });
  });

  // ── run - dry run ───────────────────────────────────────────────────────

  describe("run command - dry run", () => {
    it("shows approved tasks in dry-run mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        { id: "t-1", title: "Task One", status: "approved", assignee: "dev-1" },
        { id: "t-2", title: "Task Two", status: "pending" },
      ]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run"]);

      expect(captured.info.some((i) => i.includes("DRY RUN"))).toBe(true);
      expect(captured.info.some((i) => i.includes("Approved tasks ready to execute: 1"))).toBe(
        true,
      );
      expect(captured.info.some((i) => i.includes("Task One"))).toBe(true);
      expect(captured.warn.some((w) => w.includes("1 tasks still pending approval"))).toBe(true);
      expect(captured.success.some((s) => s.includes("Dry run complete"))).toBe(true);
      // Should NOT call orchestrator.execute in dry-run
      expect(mockOrchestrator.execute).not.toHaveBeenCalled();
    });

    it("shows specific task in dry-run mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        {
          id: "t-1",
          title: "Task One",
          status: "approved",
          assignee: "dev-1",
          description: "Build the API",
        },
      ]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run", "t-1"]);

      expect(captured.info.some((i) => i.includes("Would execute"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("Assignee: Staff Developer (Developer)"))).toBe(
        true,
      );
      expect(captured.dim.some((d) => d.includes("Description: Build the API"))).toBe(true);
    });

    it("shows error for unknown task in dry-run mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run", "unknown-id"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("shows budget in dry-run mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        { id: "t-1", title: "Task One", status: "approved" },
      ]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run", "--budget", "5000"]);

      expect(captured.dim.some((d) => d.includes("Token budget:"))).toBe(true);
      expect(captured.success.some((s) => s.includes("Dry run complete"))).toBe(true);
    });

    it("shows no pending warning when all tasks approved", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        { id: "t-1", title: "Task One", status: "approved", assignee: "dev-1" },
        { id: "t-2", title: "Task Two", status: "approved", assignee: "dev-1" },
      ]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run"]);

      expect(captured.info.some((i) => i.includes("Approved tasks ready to execute: 2"))).toBe(
        true,
      );
      expect(captured.warn.some((w) => w.includes("pending approval"))).toBe(false);
    });

    it("shows task dependencies in dry-run mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        {
          id: "t-1",
          title: "Setup project",
          status: "approved",
          assignee: "architect-1",
          dependencies: [],
        },
        {
          id: "t-2",
          title: "Build API",
          status: "approved",
          assignee: "dev-1",
          dependencies: ["t-1"],
        },
      ]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run"]);

      expect(captured.dim.some((d) => d.includes("Depends on:"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("t-1"))).toBe(true);
    });

    it("shows dependencies for specific task in dry-run mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        {
          id: "t-1",
          title: "Setup project",
          status: "approved",
          assignee: "architect-1",
          dependencies: [],
        },
        {
          id: "t-2",
          title: "Build API",
          status: "approved",
          assignee: "dev-1",
          description: "Create endpoints",
          dependencies: ["t-1"],
        },
      ]);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run", "t-2"]);

      expect(captured.dim.some((d) => d.includes("Depends on:"))).toBe(true);
    });
  });

  // ── run - project budget ──────────────────────────────────────────────

  describe("run command - project budget", () => {
    it("shows project budget info when tokenBudget is in project config", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "project",
      });
      vi.mocked(loadProjectConfig).mockReturnValueOnce({
        team: "alpha",
        tokenBudget: 500000,
        tokenUsage: 100000,
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--no-stream", "--yes"]);

      expect(captured.dim.some((d) => d.includes("Project budget:"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("100,000") && d.includes("500,000"))).toBe(true);
    });

    it("uses min of run budget and project remaining", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "project",
      });
      // Project has 50K remaining (200K budget, 150K used)
      vi.mocked(loadProjectConfig).mockReturnValueOnce({
        team: "alpha",
        tokenBudget: 200000,
        tokenUsage: 150000,
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      // Run budget is 100K but project only has 50K remaining
      await cmd.parseAsync([
        "node",
        "test",
        "--foreground",
        "--no-stream",
        "--yes",
        "--budget",
        "100000",
      ]);

      // Should show 50K budget (the tighter constraint)
      expect(captured.dim.some((d) => d.includes("50,000") && d.includes("tokens"))).toBe(true);
    });

    it("saves token usage to project config after run", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "project",
        tokenBudget: 500000,
      });
      vi.mocked(hasProjectConfig).mockReturnValueOnce(true);
      vi.mocked(loadProjectConfig)
        .mockReturnValueOnce({ team: "alpha", tokenBudget: 500000, tokenUsage: 0 })
        .mockReturnValueOnce({ team: "alpha", tokenBudget: 500000, tokenUsage: 0 });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--no-stream", "--yes"]);

      expect(saveProjectConfig).toHaveBeenCalled();
    });
  });

  // ── run - trust handling ──────────────────────────────────────────────

  describe("run command - trust handling", () => {
    it("calls trustDirectory with --trust-always when not yet trusted", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValueOnce(false);
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--trust-always"]);

      expect(trustDirectory).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("Permanently trusted"))).toBe(true);
    });

    it("skips trustDirectory with --trust-always when already trusted", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--trust-always"]);

      // isDirectoryTrusted returns true by default, so trustDirectory should not be called
      expect(trustDirectory).not.toHaveBeenCalled();
    });

    it("proceeds with --trust flag", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--trust", "--foreground", "--yes"]);

      expect(mockOrchestrator.execute).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("complete"))).toBe(true);
    });
  });

  // ── run - budget ──────────────────────────────────────────────────────

  describe("run command - budget", () => {
    it("creates token tracker when --budget is specified", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const { TokenTracker } = await import("@powerplay/core");
      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes", "--budget", "10000"]);

      expect(TokenTracker).toHaveBeenCalledWith(10000);
      expect(captured.dim.some((d) => d.includes("Token budget for this run:"))).toBe(true);
    });
  });

  // ── run - dev mode ────────────────────────────────────────────────────

  describe("run command - dev mode", () => {
    it("uses sandbox directory in dev mode", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
        devMode: true,
        sandboxPath: "./test-sandbox",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      expect(captured.dim.some((d) => d.includes("Dev mode: file operations sandboxed"))).toBe(
        true,
      );
      expect(mockOrchestrator.execute).toHaveBeenCalled();
    });

    it("creates sandbox directory if it does not exist", async () => {
      const { existsSync, mkdirSync } = await import("node:fs");
      vi.mocked(existsSync).mockReturnValueOnce(false);
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
        devMode: true,
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      expect(mkdirSync).toHaveBeenCalled();
    });

    it("skips trust check in dev mode", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
        devMode: true,
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      // Should proceed despite directory not being trusted (dev mode skips trust check)
      expect(mockOrchestrator.execute).toHaveBeenCalled();
    });
  });

  // ── run - project config source ───────────────────────────────────────

  describe("run command - project config", () => {
    it("shows project config message when teamSource is project", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "project",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      expect(captured.dim.some((d) => d.includes(".powerplay.json"))).toBe(true);
    });
  });

  // ── run - background default ─────────────────────────────────────────

  describe("run command - background default", () => {
    it("delegates to worker by default (no --foreground)", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;

      const { delegateToWorker } = await import("../../src/utils/jobs.js");
      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(delegateToWorker).toHaveBeenCalledWith("run", {
        taskId: undefined,
        teamName: "alpha",
        trustMode: "full",
      });
    });

    it("runs in foreground with --foreground flag", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const { delegateToWorker } = await import("../../src/utils/jobs.js");
      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--foreground", "--yes"]);

      expect(delegateToWorker).not.toHaveBeenCalled();
      expect(mockOrchestrator.execute).toHaveBeenCalled();
    });

    it("dry-run stays foreground", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const { delegateToWorker } = await import("../../src/utils/jobs.js");
      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--dry-run"]);

      expect(delegateToWorker).not.toHaveBeenCalled();
      expect(captured.info.some((i) => i.includes("DRY RUN"))).toBe(true);
    });
  });

  // ── status - displayStatus details ────────────────────────────────────

  describe("status command - displayStatus details", () => {
    it("displays agent table with computed statuses", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.getAgentStatuses.mockReturnValue(
        new Map([
          ["manager-1", { status: "active", waitingOn: null, currentTask: null }],
          ["dev-1", { status: "busy", waitingOn: null, currentTask: "Working on task-1" }],
        ]),
      );
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const { table } = await import("../../src/utils/output.js");
      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.header.some((h) => h.includes("Agents"))).toBe(true);
      expect(table).toHaveBeenCalled();
    });

    it("displays task table with status counts", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([
        { id: "t1", title: "Build API", status: "completed", assignee: "dev-1", priority: "high" },
        {
          id: "t2",
          title: "Write tests",
          status: "in_progress",
          assignee: "dev-1",
          priority: "medium",
        },
        { id: "t3", title: "Deploy", status: "pending", priority: "low" },
      ]);

      const { table } = await import("../../src/utils/output.js");
      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("Total: 3"))).toBe(true);
      expect(captured.info.some((i) => i.includes("Completed: 1"))).toBe(true);
      expect(table).toHaveBeenCalled();
    });

    it("shows no tasks message when task list is empty", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.dim.some((d) => d.includes("No active tasks"))).toBe(true);
    });

    it("displays agent with waiting-on-agent status", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.getAgentStatuses.mockReturnValue(
        new Map([
          ["manager-1", { status: "active", waitingOn: null, currentTask: null }],
          ["dev-1", { status: "waiting-on-agent", waitingOn: "manager-1", currentTask: null }],
        ]),
      );
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const { table } = await import("../../src/utils/output.js");
      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      // Agent table should be rendered with waiting status
      expect(table).toHaveBeenCalled();
      expect(captured.header.some((h) => h.includes("Agents"))).toBe(true);
    });

    it("displays member count including manager", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.listByTeam.mockReturnValue([]);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      // sampleTeam has 1 member + 1 manager = 2 agents
      expect(captured.info.some((i) => i.includes("Agents: 2"))).toBe(true);
    });
  });
});
