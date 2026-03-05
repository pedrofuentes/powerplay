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
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig })),
  loadProjectConfig: vi.fn(() => null),
  hasProjectConfig: vi.fn(() => false),
  getTeamStore: vi.fn(() => mockTeamStore),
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

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
};

const mockOrchestrator = {
  getAgentStatuses: vi.fn(() => new Map()),
};

const mockQuestionStoreInstance = {
  listPending: vi.fn(() => []),
  list: vi.fn(() => []),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => mockTaskStoreInstance),
  QuestionStore: vi.fn(() => mockQuestionStoreInstance),
  resolveModelPricing: vi.fn(() => null),
  calculateCost: vi.fn(() => ({ totalCost: 0 })),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createStatusCommand } from "../../src/commands/status.js";
import { loadProjectConfig } from "../../src/utils/config.js";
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
  createdAt: new Date("2025-06-01"),
  updatedAt: new Date("2025-06-01"),
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("status command", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("warns when no active team", async () => {
    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);
    // With useProjectConfig: true and no project config, warns about team configuration
    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("shows error when team not found", async () => {
    mockConfig["defaultTeam"] = "missing";
    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);
    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });

  it("displays team header when team exists", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockReturnValue([]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.header.some((h) => h.includes("alpha"))).toBe(true);
  });

  it("displays agent and task sections", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockReturnValue([]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.header).toContain("Agents");
    expect(captured.header).toContain("Tasks");
  });

  it("displays task counts when tasks exist", async () => {
    mockConfig["defaultTeam"] = "alpha";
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

  it("shows no tasks message when none exist", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.listByTeam.mockReturnValue([]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.dim.some((d) => d.includes("No active tasks"))).toBe(true);
  });

  it("accepts --watch flag without crashing (exits after first render)", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockReturnValue([]);

    const cmd = createStatusCommand();
    // Just verify the option is accepted - we don't actually test the watch loop
    const statusCmd = cmd;
    const watchOpt = statusCmd.options.find((o) => o.long === "--watch");
    expect(watchOpt).toBeDefined();
  });

  it("accepts --interval flag", () => {
    const cmd = createStatusCommand();
    const intervalOpt = cmd.options.find((o) => o.long === "--interval");
    expect(intervalOpt).toBeDefined();
  });

  it("catches and reports errors", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockImplementation(() => {
      throw new Error("disk error");
    });
    mockTaskStoreInstance.listByTeam.mockImplementation(() => {
      throw new Error("disk error");
    });

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.error.some((e) => e.includes("disk error"))).toBe(true);
  });

  it("filters tasks by team using listByTeam", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    const teamTasks = [
      { id: "t1", title: "Team task", status: "pending", teamId: "team-1", priority: "high" },
    ];
    mockTaskStoreInstance.listByTeam.mockReturnValue(teamTasks);
    mockTaskStoreInstance.list.mockReturnValue([
      ...teamTasks,
      { id: "t99", title: "Other team task", status: "pending", teamId: "team-other" },
    ]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTaskStoreInstance.listByTeam).toHaveBeenCalledWith("team-1");
  });

  it("does not show tasks from other teams", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.listByTeam.mockReturnValue([
      { id: "t1", title: "My task", status: "completed", priority: "high" },
    ]);
    mockTaskStoreInstance.list.mockReturnValue([
      { id: "t1", title: "My task", status: "completed", teamId: "team-1", priority: "high" },
      {
        id: "t99",
        title: "Foreign task",
        status: "in_progress",
        teamId: "other-team",
        priority: "low",
      },
    ]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    // Should show 1 task (team-scoped), not 2 (global)
    expect(captured.info.some((i) => i.includes("Total: 1"))).toBe(true);
  });

  it("accepts --team flag to override active team", () => {
    const cmd = createStatusCommand();
    const teamOpt = cmd.options.find((o) => o.long === "--team");
    expect(teamOpt).toBeDefined();
    expect(teamOpt!.short).toBe("-t");
  });

  it("uses --team flag to select a different team", async () => {
    const otherTeam = {
      ...sampleTeam,
      id: "team-2",
      name: "beta",
    };
    mockTeams["beta"] = otherTeam;
    mockTaskStoreInstance.listByTeam.mockReturnValue([]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test", "--team", "beta"]);

    expect(captured.header.some((h) => h.includes("beta"))).toBe(true);
    expect(mockTaskStoreInstance.listByTeam).toHaveBeenCalledWith("team-2");
  });

  it("shows error when --team specifies unknown team", async () => {
    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test", "--team", "nonexistent"]);

    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });

  it("includes truncated task ID column in the task table", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.listByTeam.mockReturnValue([
      { id: "abcdefghijklmnopqrst", title: "Build API", status: "pending", priority: "high" },
    ]);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    const tableFn = vi.mocked(table);
    // Find the table call for tasks (has "#" and "ID" columns)
    const taskTableCall = tableFn.mock.calls.find(
      ([headers]) => Array.isArray(headers) && headers.includes("ID") && headers.includes("Task"),
    );
    expect(taskTableCall).toBeDefined();
    const [headers, rows] = taskTableCall!;
    expect(headers).toContain("ID");
    // ID should be truncated to first 8 chars
    const idIdx = (headers as string[]).indexOf("ID");
    expect((rows as string[][])[0][idIdx]).toBe("abcdefgh");
  });

  // ── Budget display ────────────────────────────────────────────────────

  it("shows 'Budget: unlimited' when project config has no tokenBudget", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockReturnValue([]);
    vi.mocked(loadProjectConfig).mockReturnValueOnce({ team: "alpha" });

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.info.some((i) => i.includes("unlimited"))).toBe(true);
  });

  it("shows budget with usage when tokenBudget is set", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockReturnValue([]);
    vi.mocked(loadProjectConfig).mockReturnValueOnce({
      team: "alpha",
      tokenBudget: 5_000_000,
      tokenUsage: 100_000,
    });

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.info.some((i) => i.includes("5,000,000") && i.includes("100,000"))).toBe(true);
    expect(captured.dim.some((d) => d.includes("Remaining"))).toBe(true);
  });

  it("hides budget section when no project config", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockTaskStoreInstance.list.mockReturnValue([]);
    vi.mocked(loadProjectConfig).mockReturnValueOnce(null);

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.header.every((h) => !h.includes("Usage"))).toBe(true);
    expect(captured.info.every((i) => !i.includes("unlimited"))).toBe(true);
  });
});
