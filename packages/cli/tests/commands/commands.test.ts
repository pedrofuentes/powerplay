import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, unknown> = {};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfig, cfg);
  }),
  loadTeamFile: vi.fn((name: string) => mockTeams[name] ?? undefined),
  loadAllTeamFiles: vi.fn(() => Object.values(mockTeams)),
  saveTeamFile: vi.fn((team: Record<string, unknown>) => {
    mockTeams[team["name"] as string] = team;
  }),
  deleteTeamFile: vi.fn((name: string) => {
    if (mockTeams[name]) {
      delete mockTeams[name];
      return true;
    }
    return false;
  }),
  getApiKey: vi.fn(() => "test-api-key"),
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

// ── Mock @copilot-leader/core ───────────────────────────────────────────────

const mockOrchestrator = {
  plan: vi.fn(),
  approvePlan: vi.fn(),
  rejectPlan: vi.fn(),
  approveTask: vi.fn(),
  rejectTask: vi.fn(),
  execute: vi.fn(),
  runTask: vi.fn(),
  subscribe: vi.fn(),
};

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
};

vi.mock("@copilot-leader/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => mockTaskStoreInstance),
  TeamBuilder: vi.fn(() => ({
    setName: vi.fn().mockReturnThis(),
    setDescription: vi.fn().mockReturnThis(),
    setLeader: vi.fn().mockReturnThis(),
    addMember: vi.fn().mockReturnThis(),
    build: vi.fn(() => ({
      id: "team-1",
      name: "test-team",
      description: "A test team",
      leader: { id: "leader-1", name: "Leader" },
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
}));

// ── Import commands after mocks ─────────────────────────────────────────────

import { createTeamCommand } from "../../src/commands/team.js";
import { createPlanCommand } from "../../src/commands/plan.js";
import { createApproveCommand, createRejectCommand } from "../../src/commands/approve.js";
import { createStatusCommand } from "../../src/commands/status.js";
import { createRunCommand } from "../../src/commands/run.js";
import { loadConfig, loadTeamFile, deleteTeamFile, getApiKey } from "../../src/utils/config.js";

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
  leader: {
    id: "leader-1",
    name: "Engineering Manager",
    role: { id: "leader", title: "Engineering Manager", domain: "leadership" },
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

      expect(captured.warn).toContain("No teams found. Run: leader team create");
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

      expect(captured.warn.some((w) => w.includes("No active team"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      mockConfig.defaultTeam = "missing-team";
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "missing-team" });
      vi.mocked(loadTeamFile).mockReturnValue(undefined);

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("calls orchestrator.plan with objective", async () => {
      mockConfig.defaultTeam = "alpha";
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.plan.mockResolvedValue([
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

      expect(mockOrchestrator.plan).toHaveBeenCalledWith("Build auth");
      expect(captured.header.some((h) => h.includes("Task Plan"))).toBe(true);
    });

    it("warns when plan returns empty tasks", async () => {
      mockConfig.defaultTeam = "alpha";
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.plan.mockResolvedValue([]);

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(captured.warn.some((w) => w.includes("empty plan"))).toBe(true);
    });

    it("shows error when no API key", async () => {
      vi.mocked(getApiKey).mockImplementationOnce(() => {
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
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.approvePlan.mockResolvedValue(undefined);

      const cmd = createApproveCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.approvePlan).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("approved"))).toBe(true);
    });

    it("approves specific task by ID", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);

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
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

      const cmd = createRejectCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.rejectPlan).toHaveBeenCalledWith("Rejected by user");
    });

    it("rejects specific task with reason", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);

      const cmd = createRejectCommand();
      await cmd.parseAsync(["node", "test", "task-123", "-r", "Not needed"]);

      expect(mockOrchestrator.rejectTask).toHaveBeenCalledWith("task-123", "Not needed");
    });

    it("shows error when no API key", async () => {
      vi.mocked(getApiKey).mockImplementationOnce(() => {
        throw new Error("No API key");
      });

      const cmd = createRejectCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("API key"))).toBe(true);
    });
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
      vi.mocked(loadTeamFile).mockReturnValue(undefined);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("displays status when team exists", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockTaskStoreInstance.list.mockReturnValue([]);

      const cmd = createStatusCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.header.some((h) => h.includes("alpha"))).toBe(true);
    });

    it("displays task status when tasks exist", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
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
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("No active team"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "missing" });
      vi.mocked(loadTeamFile).mockReturnValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("executes all approved tasks", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.execute).toHaveBeenCalled();
      expect(captured.success.some((s) => s.includes("complete"))).toBe(true);
    });

    it("runs specific task by ID", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.runTask.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test", "task-456"]);

      expect(mockOrchestrator.runTask).toHaveBeenCalledWith("task-456");
    });

    it("subscribes to events for live progress", async () => {
      vi.mocked(loadConfig).mockReturnValue({ defaultTeam: "alpha" });
      vi.mocked(loadTeamFile).mockReturnValue(sampleTeam as any);
      mockOrchestrator.execute.mockResolvedValue(undefined);

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.subscribe).toHaveBeenCalled();
    });

    it("shows error when no API key", async () => {
      vi.mocked(getApiKey).mockImplementationOnce(() => {
        throw new Error("No API key");
      });

      const cmd = createRunCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("API key"))).toBe(true);
    });
  });
});
