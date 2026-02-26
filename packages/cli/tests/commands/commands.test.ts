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
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfig, cfg);
  }),
  getTeamStore: vi.fn(() => mockTeamStore),
  getApiKey: vi.fn(() => "test-api-key"),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "test-api-key" })),
  isDirectoryTrusted: vi.fn(() => true),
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
};

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => mockTaskStoreInstance),
  SessionStore: vi.fn(() => ({})),
  KnowledgeStore: vi.fn(() => ({})),
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: [
      { id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Best balance of speed and intelligence (default)" },
      { id: "claude-opus", apiId: "claude-opus-4-6", description: "Highest intelligence, best for complex reasoning" },
      { id: "claude-haiku", apiId: "claude-haiku-4-5-20251001", description: "Fastest and most cost-effective" },
    ],
  })),
  SUPPORTED_MODELS: [
    { id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Best balance of speed and intelligence (default)" },
    { id: "claude-opus", apiId: "claude-opus-4-6", description: "Highest intelligence, best for complex reasoning" },
    { id: "claude-haiku", apiId: "claude-haiku-4-5-20251001", description: "Fastest and most cost-effective" },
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
}));

// ── Import commands after mocks ─────────────────────────────────────────────

import { createTeamCommand } from "../../src/commands/team.js";
import { createPlanCommand } from "../../src/commands/plan.js";
import { createApproveCommand, createRejectCommand } from "../../src/commands/approve.js";
import { createStatusCommand } from "../../src/commands/status.js";
import { createRunCommand } from "../../src/commands/run.js";
import { loadConfig, loadEffectiveConfig, getTeamStore, resolveProviderConfig } from "../../src/utils/config.js";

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
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "missing-team", teamSource: "global" });

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("calls orchestrator.streamPlan with objective (streaming default)", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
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
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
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
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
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
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createApproveCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("No active team"))).toBe(true);
    });

    it("approves all tasks when no taskId", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.approvePlan.mockResolvedValue(undefined);

      const cmd = createApproveCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.approvePlan).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("approved"))).toBe(true);
    });

    it("approves specific task by ID", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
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
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

      const cmd = createRejectCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.rejectPlan).toHaveBeenCalledWith("Rejected by user");
    });

    it("rejects specific task with reason", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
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
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("No active team"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "missing" });

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("displays status when team exists", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.list.mockReturnValue([]);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.header.some((h) => h.includes("alpha"))).toBe(true);
    });

    it("displays task status when tasks exist", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      mockTeams["alpha"] = sampleTeam;
      mockTaskStoreInstance.list.mockReturnValue([
        { id: "t1", title: "Build API", status: "completed", assignee: "dev-1", priority: "high" },
        { id: "t2", title: "Write tests", status: "in_progress", assignee: "dev-1", priority: "medium" },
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
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "missing", teamSource: "global" });

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("executes all approved tasks", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.execute).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("complete"))).toBe(true);
    });

    it("streams specific task by ID (default)", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
      mockTeams["alpha"] = sampleTeam;

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "task-456"]);

      expect(mockOrchestrator.streamRunTask).toHaveBeenCalledWith("task-456");
    });

    it("runs specific task by ID with --no-stream", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.runTask.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "--no-stream", "task-456"]);

      expect(mockOrchestrator.runTask).toHaveBeenCalledWith("task-456");
    });

    it("subscribes to events for live progress", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
      mockTeams["alpha"] = sampleTeam;
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.subscribe).toHaveBeenCalled();
    });

    it("shows error when no API key", async () => {
      vi.mocked(loadEffectiveConfig).mockReturnValueOnce({ defaultTeam: "alpha", teamSource: "global" });
      mockTeams["alpha"] = sampleTeam;
      vi.mocked(resolveProviderConfig).mockImplementationOnce(() => {
        throw new Error("No API key");
      });

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("API key"))).toBe(true);
    });
  });
});
