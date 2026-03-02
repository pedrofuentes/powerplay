import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock stores ─────────────────────────────────────────────────────────────

const mockTaskStore = {
  listByTeam: vi.fn(() => []),
};

const mockTeamStore = {
  list: vi.fn(() => []),
  findByName: vi.fn(() => null),
};

vi.mock("@powerplay/core", () => ({
  TaskStore: vi.fn(() => mockTaskStore),
}));

// ── Mock config utilities ───────────────────────────────────────────────────

vi.mock("../../src/utils/config.js", () => ({
  loadEffectiveConfig: vi.fn(() => ({ teamSource: "global" })),
  getTeamStore: vi.fn(() => mockTeamStore),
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

let tableArgs: { headers: string[]; rows: string[][] }[] = [];

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
  table: vi.fn((headers: string[], rows: string[][]) => tableArgs.push({ headers, rows })),
  taskStatus: vi.fn((status: string) => status),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createOverviewCommand } from "../../src/commands/overview.js";
import { loadEffectiveConfig } from "../../src/utils/config.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
  tableArgs = [];
}

const makeTeam = (id: string, name: string, memberCount: number) => ({
  id,
  name,
  description: `${name} team`,
  manager: {
    id: "m-1",
    name: "Manager",
    role: { id: "mgr", title: "Manager", domain: "leadership" },
  },
  members: Array.from({ length: memberCount }, (_, i) => ({
    agent: {
      id: `a-${i}`,
      name: `Agent ${i}`,
      role: { id: "dev", title: "Dev", domain: "engineering" },
    },
    status: "idle",
  })),
  createdAt: new Date("2025-06-01T00:00:00.000Z"),
  updatedAt: new Date("2025-06-01T00:00:00.000Z"),
});

// ── Tests ───────────────────────────────────────────────────────────────────

describe("powerplay overview", () => {
  beforeEach(() => {
    clearCaptured();
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows all teams with task counts", async () => {
    const teamAlpha = makeTeam("team-1", "alpha", 2);
    const teamBeta = makeTeam("team-2", "beta", 3);
    mockTeamStore.list.mockReturnValue([teamAlpha, teamBeta]);

    mockTaskStore.listByTeam.mockImplementation((teamId: string) => {
      if (teamId === "team-1") {
        return [
          { id: "t-1", status: "pending" },
          { id: "t-2", status: "in_progress" },
          { id: "t-3", status: "completed" },
        ];
      }
      if (teamId === "team-2") {
        return [
          { id: "t-4", status: "completed" },
          { id: "t-5", status: "completed" },
        ];
      }
      return [];
    });

    const cmd = createOverviewCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTeamStore.list).toHaveBeenCalled();
    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-1");
    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-2");
    expect(tableArgs.length).toBe(1);
    expect(tableArgs[0].rows.length).toBe(2);
  });

  it("marks active team", async () => {
    const teamAlpha = makeTeam("team-1", "alpha", 1);
    const teamBeta = makeTeam("team-2", "beta", 1);
    mockTeamStore.list.mockReturnValue([teamAlpha, teamBeta]);
    mockTaskStore.listByTeam.mockReturnValue([]);

    vi.mocked(loadEffectiveConfig).mockReturnValue({
      defaultTeam: "alpha",
      teamSource: "global",
    });

    const cmd = createOverviewCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(tableArgs.length).toBe(1);
    // The active team row should contain an indicator
    const alphaRow = tableArgs[0].rows.find((r) => r.some((c) => c.includes("alpha")));
    expect(alphaRow).toBeDefined();
    expect(alphaRow!.some((c) => c.includes("✦") || c.includes("*") || c.includes("active"))).toBe(
      true,
    );
  });

  it("handles no teams", async () => {
    mockTeamStore.list.mockReturnValue([]);

    const cmd = createOverviewCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.info.some((m) => m.toLowerCase().includes("no team"))).toBe(true);
  });
});
