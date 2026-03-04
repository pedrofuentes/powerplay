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

import { createAgentsCommand } from "../../src/commands/agents.js";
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
  members: [
    {
      agent: {
        id: "dev-1",
        name: "Developer",
        role: { id: "dev", title: "Staff Developer", domain: "implementation" },
      },
      status: "idle",
    },
    {
      agent: {
        id: "qa-1",
        name: "QA Engineer",
        role: { id: "qa", title: "QA Engineer", domain: "testing" },
      },
      status: "idle",
    },
  ],
  createdAt: "2025-06-01T00:00:00.000Z",
  updatedAt: "2025-06-01T00:00:00.000Z",
};

function setupTeam(): void {
  mockConfig["defaultTeam"] = "alpha";
  mockTeams["alpha"] = sampleTeam;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("agents stats command", () => {
  beforeEach(() => {
    clearCaptured();
    vi.mocked(mockTable).mockClear();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows agent stats with task counts", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      { id: "t-1", status: "completed", assignee: "dev-1", teamId: "team-1" },
      { id: "t-2", status: "completed", assignee: "dev-1", teamId: "team-1" },
      { id: "t-3", status: "rejected", assignee: "dev-1", teamId: "team-1" },
      { id: "t-4", status: "completed", assignee: "qa-1", teamId: "team-1" },
      { id: "t-5", status: "in_progress", assignee: "m-1", teamId: "team-1" },
    ]);

    const cmd = createAgentsCommand();
    await cmd.parseAsync(["node", "test", "stats"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-1");
    expect(mockTable).toHaveBeenCalledTimes(1);

    const rows = mockTable.mock.calls[0][1] as string[][];
    // Manager + 2 members = 3 rows
    expect(rows).toHaveLength(3);

    // Find dev-1 row
    const devRow = rows.find((r) => r[0] === "Developer");
    expect(devRow).toBeDefined();
    expect(devRow![2]).toBe("2"); // completed count
    expect(devRow![3]).toBe("1"); // rejected count

    // Find qa-1 row
    const qaRow = rows.find((r) => r[0] === "QA Engineer");
    expect(qaRow).toBeDefined();
    expect(qaRow![2]).toBe("1"); // completed count
    expect(qaRow![3]).toBe("0"); // rejected count
  });

  it("handles no tasks", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([]);

    const cmd = createAgentsCommand();
    await cmd.parseAsync(["node", "test", "stats"]);

    expect(mockTable).toHaveBeenCalledTimes(1);
    const rows = mockTable.mock.calls[0][1] as string[][];
    // Still shows all agents, just with 0 counts
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row[2]).toBe("0"); // completed
      expect(row[3]).toBe("0"); // rejected
    }
  });

  it("warns when no active team", async () => {
    const cmd = createAgentsCommand();
    await cmd.parseAsync(["node", "test", "stats"]);

    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("accepts --team flag to override active team", async () => {
    const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
    mockTeams["beta"] = otherTeam;
    mockTaskStore.listByTeam.mockReturnValue([]);

    const cmd = createAgentsCommand();
    await cmd.parseAsync(["node", "test", "stats", "--team", "beta"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-2");
  });

  it("shows error when --team specifies unknown team", async () => {
    const cmd = createAgentsCommand();
    await cmd.parseAsync(["node", "test", "stats", "--team", "nonexistent"]);

    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });
});
