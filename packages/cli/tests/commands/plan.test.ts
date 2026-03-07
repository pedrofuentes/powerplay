import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, Record<string, unknown>> = {};

const mockTeamStore = {
  save: vi.fn(),
  get: vi.fn(),
  list: vi.fn(() => Object.values(mockTeams)),
  findByName: vi.fn((name: string) => mockTeams[name] ?? null),
  delete: vi.fn(),
  exists: vi.fn(),
  clear: vi.fn(),
};

vi.mock("../../src/utils/config.js", () => ({
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig, teamSource: "global" })),
  getTeamStore: vi.fn(() => mockTeamStore),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "test-key" })),
  hasProjectConfig: vi.fn(() => false),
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
  taskStatus: vi.fn((status: string) => status),
}));

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: vi.fn(async () => ""),
}));

vi.mock("../../src/utils/trust.js", () => ({
  checkDirectoryTrust: vi.fn().mockResolvedValue({ trusted: true, mode: "full" }),
  addSessionTrust: vi.fn(),
  clearSessionTrust: vi.fn(),
}));

vi.mock("../../src/utils/jobs.js", () => ({
  delegateToWorker: vi.fn(),
  JobStore: vi.fn(() => ({
    list: vi.fn(() => []),
    detectStaleJobs: vi.fn(() => 0),
  })),
  isProcessAlive: vi.fn(() => false),
}));

// ── Mock readline ───────────────────────────────────────────────────────────

const mockRl = {
  question: vi.fn(),
  close: vi.fn(),
  [Symbol.asyncIterator]: vi.fn(),
};

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => mockRl),
}));

// ── Mock child_process ──────────────────────────────────────────────────────

vi.mock("node:child_process", () => ({
  spawnSync: vi.fn(() => ({ status: 0 })),
}));

// ── Mock fs for editor temp file ────────────────────────────────────────────

const mockFsExtra: Record<string, ReturnType<typeof vi.fn>> = {
  writeFileSync: vi.fn(),
  readFileSync: vi.fn(() => ""),
  unlinkSync: vi.fn(),
  existsSync: vi.fn(() => false),
  mkdirSync: vi.fn(),
};

vi.mock("node:fs", () => ({
  writeFileSync: (...args: unknown[]) => mockFsExtra.writeFileSync(...args),
  readFileSync: (...args: unknown[]) => mockFsExtra.readFileSync(...args),
  unlinkSync: (...args: unknown[]) => mockFsExtra.unlinkSync(...args),
  existsSync: (...args: unknown[]) => mockFsExtra.existsSync(...args),
  mkdirSync: (...args: unknown[]) => mockFsExtra.mkdirSync(...args),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockOrchestrator = {
  plan: vi.fn(),
  streamPlan: vi.fn(async function* () {}),
  listAllTasks: vi.fn(() => []),
};

const mockTaskStore = {
  list: vi.fn(() => []),
  clearByTeam: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => mockTaskStore),
  SessionStore: vi.fn(() => ({})),
  KnowledgeStore: vi.fn(() => ({})),
  QuestionStore: vi.fn(() => ({})),
  DirectiveStore: vi.fn(() => ({
    listByTeam: vi.fn(() => []),
  })),
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: [],
  })),
  SecurityManager: vi.fn().mockImplementation(() => ({})),
  getDefaultSecurityPolicy: vi.fn().mockReturnValue({
    fileSystemPolicy: { workingDirectory: process.cwd() },
    commandPolicy: {},
    toolPolicy: {},
  }),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createPlanCommand } from "../../src/commands/plan.js";
import { loadEffectiveConfig, resolveProviderConfig } from "../../src/utils/config.js";
import { spawnSync } from "node:child_process";
import { table } from "../../src/utils/output.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

const sampleTeam = {
  id: "team-1",
  name: "alpha",
  description: "Alpha team",
  manager: {
    id: "m-1",
    name: "Manager",
    role: { id: "mgr", title: "Manager", domain: "leadership" },
  },
  members: [
    {
      agent: {
        id: "dev-1",
        name: "Developer",
        role: { id: "dev", title: "Developer", domain: "code" },
      },
      status: "idle",
    },
  ],
  createdAt: "2025-06-01T00:00:00.000Z",
  updatedAt: "2025-06-01T00:00:00.000Z",
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("plan command", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows warning when no active team", async () => {
    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build auth"]);
    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("shows error when team not found", async () => {
    mockConfig["defaultTeam"] = "missing";
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "missing",
      teamSource: "global",
    });

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build auth"]);

    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });

  it("shows error when no API key", async () => {
    vi.mocked(resolveProviderConfig).mockImplementationOnce(() => {
      throw new Error("No API key");
    });

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build auth"]);

    expect(captured.error.some((e) => e.includes("API key"))).toBe(true);
  });

  it("calls streamPlan by default", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });

    mockOrchestrator.listAllTasks.mockReturnValue([
      { id: "t-1", title: "Design schema", status: "planned", assignee: "dev-1", priority: "high" },
    ]);

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build auth"]);

    expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith("Build auth");
    expect(captured.header.some((h) => h.includes("Task Plan"))).toBe(true);
  });

  it("calls plan with --no-stream flag", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });

    mockOrchestrator.plan.mockResolvedValue([]);
    mockOrchestrator.listAllTasks.mockReturnValue([
      { id: "t-1", title: "Design schema", status: "planned", assignee: "dev-1", priority: "high" },
    ]);

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "--no-stream", "Build auth"]);

    expect(mockOrchestrator.plan).toHaveBeenCalledWith("Build auth");
  });

  it("warns when plan returns empty tasks", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });
    mockOrchestrator.listAllTasks.mockReturnValue([]);

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build auth"]);

    expect(captured.warn.some((w) => w.includes("empty plan"))).toBe(true);
  });

  it("displays planning header with objective", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });
    mockOrchestrator.listAllTasks.mockReturnValue([
      { id: "t-1", title: "Task A", status: "planned", assignee: "dev-1", priority: "medium" },
    ]);

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build API"]);

    expect(captured.header.some((h) => h.includes("Planning: Build API"))).toBe(true);
  });

  it("includes truncated task ID column in plan table", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });
    mockOrchestrator.listAllTasks.mockReturnValue([
      {
        id: "abcdefghijklmnopqrst",
        title: "Task A",
        status: "planned",
        assignee: "dev-1",
        priority: "medium",
      },
    ]);

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build API"]);

    const tableFn = vi.mocked(table);
    expect(tableFn).toHaveBeenCalled();
    const [headers, rows] = tableFn.mock.calls[0];
    expect(headers).toContain("ID");
    // ID should be truncated to first 8 chars
    const idIdx = (headers as string[]).indexOf("ID");
    expect((rows as string[][])[0][idIdx]).toBe("abcdefgh");
  });

  it("resolves agent ids to human-readable names in plan table", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });
    mockOrchestrator.listAllTasks.mockReturnValue([
      { id: "t-1", title: "Task A", status: "planned", assignee: "dev-1", priority: "medium" },
    ]);

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "Build API"]);

    const tableFn = vi.mocked(table);
    expect(tableFn).toHaveBeenCalled();
    const [headers, rows] = tableFn.mock.calls[0];
    const assigneeIdx = (headers as string[]).indexOf("Assignee");
    // Should resolve "dev-1" to "Developer" (name matches role title)
    expect((rows as string[][])[0][assigneeIdx]).toBe("Developer");
  });

  it("catches and reports unexpected errors from non-streaming plan", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    vi.mocked(loadEffectiveConfig).mockReturnValueOnce({
      defaultTeam: "alpha",
      teamSource: "global",
    });
    mockOrchestrator.plan.mockRejectedValue(new Error("Network timeout"));

    const cmd = createPlanCommand();
    await cmd.parseAsync(["node", "test", "--no-stream", "Build auth"]);

    expect(captured.error.some((e) => e.includes("Network timeout"))).toBe(true);
  });

  // ── Interactive input ────────────────────────────────────────────────

  describe("interactive input", () => {
    function setupTeam(): void {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;
      vi.mocked(loadEffectiveConfig).mockReturnValue({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockOrchestrator.listAllTasks.mockReturnValue([
        { id: "t-1", title: "Task A", status: "planned", assignee: "dev-1", priority: "medium" },
      ]);
    }

    it("prompts for input when no objective is provided", async () => {
      setupTeam();

      // Simulate multi-line input: lines followed by empty line
      const lines = ["Build a REST API", "with authentication", ""];
      let lineIdx = 0;
      mockRl[Symbol.asyncIterator].mockReturnValue({
        next: vi.fn(async () => {
          if (lineIdx < lines.length) {
            return { value: lines[lineIdx++], done: false };
          }
          return { value: undefined, done: true };
        }),
      });

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith(
        "Build a REST API\nwith authentication",
      );
    });

    it("shows error when interactive input is empty", async () => {
      setupTeam();

      // Only empty line
      const lines = [""];
      let lineIdx = 0;
      mockRl[Symbol.asyncIterator].mockReturnValue({
        next: vi.fn(async () => {
          if (lineIdx < lines.length) {
            return { value: lines[lineIdx++], done: false };
          }
          return { value: undefined, done: true };
        }),
      });

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.toLowerCase().includes("no objective"))).toBe(true);
      expect(mockOrchestrator.streamPlan).not.toHaveBeenCalled();
    });

    it("closes readline after multi-line input", async () => {
      setupTeam();

      const lines = ["Build something", ""];
      let lineIdx = 0;
      mockRl[Symbol.asyncIterator].mockReturnValue({
        next: vi.fn(async () => {
          if (lineIdx < lines.length) {
            return { value: lines[lineIdx++], done: false };
          }
          return { value: undefined, done: true };
        }),
      });

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockRl.close).toHaveBeenCalled();
    });

    it("opens editor with --editor flag and reads content", async () => {
      setupTeam();

      mockFsExtra.readFileSync.mockReturnValue("Build a full-stack app\nwith database\n");

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "--editor"]);

      expect(vi.mocked(spawnSync)).toHaveBeenCalled();
      expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith(
        "Build a full-stack app\nwith database",
      );
    });

    it("shows error when editor returns empty content", async () => {
      setupTeam();

      mockFsExtra.readFileSync.mockReturnValue("  \n  \n");

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "--editor"]);

      expect(captured.error.some((e) => e.toLowerCase().includes("no objective"))).toBe(true);
      expect(mockOrchestrator.streamPlan).not.toHaveBeenCalled();
    });

    it("inline objective still works unchanged", async () => {
      setupTeam();

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth quickly"]);

      expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith("Build auth quickly");
      // Should NOT prompt
      expect(mockRl[Symbol.asyncIterator]).not.toHaveBeenCalled();
    });
  });

  // ── --fresh flag ──────────────────────────────────────────────────────

  describe("--fresh flag", () => {
    function setupTeam(): void {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;
      vi.mocked(loadEffectiveConfig).mockReturnValue({
        defaultTeam: "alpha",
        teamSource: "global",
      });
      mockOrchestrator.listAllTasks.mockReturnValue([
        { id: "t-1", title: "Task A", status: "planned", assignee: "dev-1", priority: "medium" },
      ]);
    }

    it("clears existing tasks before planning when --fresh is provided", async () => {
      setupTeam();

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "--fresh", "Build auth"]);

      expect(mockTaskStore.clearByTeam).toHaveBeenCalledWith("team-1");
      expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith("Build auth");
    });

    it("does not clear tasks when --fresh is not provided", async () => {
      setupTeam();

      const cmd = createPlanCommand();
      await cmd.parseAsync(["node", "test", "Build auth"]);

      expect(mockTaskStore.clearByTeam).not.toHaveBeenCalled();
      expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith("Build auth");
    });
  });
});
