import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, Record<string, unknown>> = {};

const mockTeamStore = {
  save: vi.fn(),
  get: vi.fn((id: string) => Object.values(mockTeams).find((t) => t["id"] === id) ?? null),
  list: vi.fn(() => Object.values(mockTeams)),
  findByName: vi.fn((name: string) => mockTeams[name] ?? null),
  delete: vi.fn(),
  exists: vi.fn(),
  clear: vi.fn(),
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig })),
  hasProjectConfig: vi.fn(() => false),
  saveConfig: vi.fn(),
  getTeamStore: vi.fn(() => mockTeamStore),
  resolveProviderConfig: vi.fn(() => ({ provider: "anthropic", apiKey: "test-key" })),
}));

// ── Mock output utilities ───────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  success: [],
  error: [],
  warn: [],
  info: [],
};

vi.mock("../../src/utils/output.js", () => ({
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  header: vi.fn(),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn(),
  taskStatus: vi.fn(() => "pending"),
  table: vi.fn(),
}));

// ── Mock stream renderer ────────────────────────────────────────────────────

const mockRenderStream = vi.fn(async () => "");

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: (...args: unknown[]) => mockRenderStream(...args),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockOrchestrator = {
  approvePlan: vi.fn(),
  rejectPlan: vi.fn(),
  approveTask: vi.fn(),
  rejectTask: vi.fn(),
  streamPlan: vi.fn(),
  listAllTasks: vi.fn(() => []),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => ({ list: vi.fn(() => []) })),
  SessionStore: vi.fn(() => ({})),
  KnowledgeStore: vi.fn(() => ({})),
  createProvider: vi.fn(() => ({})),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createApproveCommand, createRejectCommand } from "../../src/commands/approve.js";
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
  members: [],
  createdAt: "2025-06-01T00:00:00.000Z",
  updatedAt: "2025-06-01T00:00:00.000Z",
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("approve command", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("warns when no active team", async () => {
    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test"]);
    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("shows error when team not found", async () => {
    mockConfig["defaultTeam"] = "missing";
    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test"]);
    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });

  it("approves all tasks when no taskId provided", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.approvePlan.mockResolvedValue(undefined);

    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockOrchestrator.approvePlan).toHaveBeenCalled();
    expect(captured.success.some((s) => s.includes("approved"))).toBe(true);
  });

  it("shows next-step hint after approving all tasks", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.approvePlan.mockResolvedValue(undefined);

    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.info.some((m) => m.includes("powerplay run"))).toBe(true);
    expect(captured.info.some((m) => m.includes("--budget"))).toBe(true);
  });

  it("approves specific task by ID", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;

    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test", "task-42"]);

    expect(mockOrchestrator.approveTask).toHaveBeenCalledWith("task-42");
    expect(captured.success.some((s) => s.includes("task-42"))).toBe(true);
  });

  it("shows next-step hint after approving specific task", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;

    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test", "task-42"]);

    expect(captured.info.some((m) => m.includes("powerplay run"))).toBe(true);
    expect(captured.info.some((m) => m.includes("--budget"))).toBe(true);
  });

  it("catches and reports errors", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.approvePlan.mockRejectedValue(new Error("boom"));

    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.error.some((e) => e.includes("boom"))).toBe(true);
  });
});

describe("reject command", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("warns when no active team", async () => {
    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test"]);
    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("rejects all tasks with default reason", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockOrchestrator.rejectPlan).toHaveBeenCalledWith("Rejected by user");
    expect(captured.success.some((s) => s.includes("rejected"))).toBe(true);
  });

  it("shows next-step hint after rejecting all tasks", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.info.some((m) => m.includes("--replan"))).toBe(true);
  });

  it("rejects specific task with custom reason", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "task-99", "-r", "Not needed"]);

    expect(mockOrchestrator.rejectTask).toHaveBeenCalledWith("task-99", "Not needed");
    expect(captured.success.some((s) => s.includes("task-99"))).toBe(true);
  });

  it("shows next-step hint after rejecting specific task", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "task-99", "-r", "Not needed"]);

    expect(captured.info.some((m) => m.includes("powerplay plan"))).toBe(true);
  });

  it("rejects all tasks with custom reason via --reason", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "-r", "Wrong approach"]);

    expect(mockOrchestrator.rejectPlan).toHaveBeenCalledWith("Wrong approach");
  });

  it("shows error when team not found", async () => {
    mockConfig["defaultTeam"] = "ghost";
    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test"]);
    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });

  it("catches and reports errors", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.rejectPlan.mockRejectedValue(new Error("fail"));

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.error.some((e) => e.includes("fail"))).toBe(true);
  });

  it("--replan triggers streamPlan after rejection", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);
    mockOrchestrator.listAllTasks.mockReturnValue([]);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "-r", "Wrong approach", "--replan"]);

    expect(mockOrchestrator.rejectPlan).toHaveBeenCalledWith("Wrong approach");
    expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith(
      expect.stringContaining("Wrong approach"),
    );
    expect(mockRenderStream).toHaveBeenCalled();
  });

  it("--replan displays revised plan with ID column", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);
    mockOrchestrator.listAllTasks.mockReturnValue([
      {
        id: "abcdefghijklmnopqrst",
        title: "Revised Task",
        status: "planned",
        assignee: "dev-1",
        priority: "high",
      },
    ]);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "-r", "Wrong approach", "--replan"]);

    const tableFn = vi.mocked(table);
    expect(tableFn).toHaveBeenCalled();
    const [headers, rows] = tableFn.mock.calls[0];
    expect(headers).toContain("ID");
    const idIdx = (headers as string[]).indexOf("ID");
    expect((rows as string[][])[0][idIdx]).toBe("abcdefgh");
  });

  it("--replan resolves agent ids to human-readable names", async () => {
    const teamWithMembers = {
      ...sampleTeam,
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
    };
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = teamWithMembers;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);
    mockOrchestrator.listAllTasks.mockReturnValue([
      { id: "t-1", title: "Revised Task", status: "planned", assignee: "dev-1", priority: "high" },
    ]);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "-r", "Wrong approach", "--replan"]);

    const tableFn = vi.mocked(table);
    expect(tableFn).toHaveBeenCalled();
    const [headers, rows] = tableFn.mock.calls[0];
    const assigneeIdx = (headers as string[]).indexOf("Assignee");
    // Should resolve "dev-1" to "Developer" (name matches role title)
    expect((rows as string[][])[0][assigneeIdx]).toBe("Developer");
  });

  it("--replan without -r shows error requiring reason", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "--replan"]);

    expect(captured.error.some((e) => /reason/i.test(e))).toBe(true);
    expect(mockOrchestrator.rejectPlan).not.toHaveBeenCalled();
  });

  it("accepts --team flag to override active team", async () => {
    const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
    mockTeams["beta"] = otherTeam;
    mockOrchestrator.rejectPlan.mockResolvedValue(undefined);

    const cmd = createRejectCommand();
    await cmd.parseAsync(["node", "test", "--team", "beta"]);

    expect(mockOrchestrator.rejectPlan).toHaveBeenCalled();
  });
});

describe("approve --team flag", () => {
  beforeEach(() => {
    for (const key of Object.keys(captured)) captured[key] = [];
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
  });

  it("approve accepts --team flag", async () => {
    const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
    mockTeams["beta"] = otherTeam;
    mockOrchestrator.approvePlan.mockResolvedValue(undefined);

    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test", "--team", "beta"]);

    expect(captured.success.some((s) => s.includes("approved"))).toBe(true);
  });

  it("approve shows error when --team specifies unknown team", async () => {
    const cmd = createApproveCommand();
    await cmd.parseAsync(["node", "test", "--team", "nonexistent"]);

    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });
});
