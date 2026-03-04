import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock stores ─────────────────────────────────────────────────────────────

const mockTaskStore = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(() => null),
};

vi.mock("@powerplay/core", () => ({
  TaskStore: vi.fn(() => mockTaskStore),
}));

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, Record<string, unknown>> = {};

const mockTeamStore = {
  findByName: vi.fn((name: string) => mockTeams[name] ?? null),
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig })),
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

vi.mock("../../src/utils/output.js", () => {
  const tableFn = vi.fn();
  return {
    header: vi.fn((msg: string) => captured.header.push(msg)),
    success: vi.fn((msg: string) => captured.success.push(msg)),
    error: vi.fn((msg: string) => captured.error.push(msg)),
    warn: vi.fn((msg: string) => captured.warn.push(msg)),
    info: vi.fn((msg: string) => captured.info.push(msg)),
    dim: vi.fn((msg: string) => captured.dim.push(msg)),
    table: tableFn,
    taskStatus: vi.fn((status: string) => status),
  };
});

// ── Import after mocks ─────────────────────────────────────────────────────

import { createHistoryCommand } from "../../src/commands/history.js";
import { table as mockTable } from "../../src/utils/output.js";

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

function setupTeam(): void {
  mockConfig["defaultTeam"] = "alpha";
  mockTeams["alpha"] = sampleTeam;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("history command", () => {
  beforeEach(() => {
    clearCaptured();
    vi.mocked(mockTable).mockClear();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows completed tasks sorted by date descending", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "t-1",
        title: "Old task",
        status: "completed",
        assignee: "dev-1",
        teamId: "team-1",
        updatedAt: new Date("2025-06-01"),
      },
      {
        id: "t-2",
        title: "New task",
        status: "completed",
        assignee: "dev-2",
        teamId: "team-1",
        updatedAt: new Date("2025-06-10"),
      },
      {
        id: "t-3",
        title: "In progress task",
        status: "in_progress",
        assignee: "dev-1",
        teamId: "team-1",
        updatedAt: new Date("2025-06-05"),
      },
      {
        id: "t-4",
        title: "Rejected task",
        status: "rejected",
        assignee: "dev-3",
        teamId: "team-1",
        updatedAt: new Date("2025-06-08"),
      },
    ]);

    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-1");
    expect(mockTable).toHaveBeenCalledTimes(1);

    // Check rows are filtered (only completed/rejected) and sorted by updatedAt desc
    const rows = mockTable.mock.calls[0][1] as string[][];
    expect(rows).toHaveLength(3); // t-2, t-4, t-1 (no t-3 in_progress)
    expect(rows[0][0]).toBe("New task"); // most recent first
    expect(rows[1][0]).toBe("Rejected task");
    expect(rows[2][0]).toBe("Old task");
  });

  it("respects --limit flag", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "t-1",
        title: "Task 1",
        status: "completed",
        assignee: "dev-1",
        teamId: "team-1",
        updatedAt: new Date("2025-06-01"),
      },
      {
        id: "t-2",
        title: "Task 2",
        status: "completed",
        assignee: "dev-2",
        teamId: "team-1",
        updatedAt: new Date("2025-06-10"),
      },
      {
        id: "t-3",
        title: "Task 3",
        status: "completed",
        assignee: "dev-3",
        teamId: "team-1",
        updatedAt: new Date("2025-06-05"),
      },
    ]);

    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test", "--limit", "2"]);

    const rows = mockTable.mock.calls[0][1] as string[][];
    expect(rows).toHaveLength(2);
  });

  it("shows message when no history", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([]);

    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTable).not.toHaveBeenCalled();
    expect(captured.info.some((m) => m.toLowerCase().includes("no"))).toBe(true);
  });

  it("shows message when tasks exist but none are completed/rejected", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "t-1",
        title: "Task 1",
        status: "in_progress",
        assignee: "dev-1",
        teamId: "team-1",
        updatedAt: new Date("2025-06-01"),
      },
    ]);

    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTable).not.toHaveBeenCalled();
    expect(captured.info.some((m) => m.toLowerCase().includes("no"))).toBe(true);
  });

  it("warns when no active team", async () => {
    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("accepts --team flag to override active team", async () => {
    const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
    mockTeams["beta"] = otherTeam;
    mockTaskStore.listByTeam.mockReturnValue([]);

    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test", "--team", "beta"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-2");
  });

  it("shows error when --team specifies unknown team", async () => {
    const cmd = createHistoryCommand();
    await cmd.parseAsync(["node", "test", "--team", "nonexistent"]);

    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });
});
