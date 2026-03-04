import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock stores ─────────────────────────────────────────────────────────────

const mockTaskStore = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(() => null),
  findByPrefix: vi.fn(() => null),
  save: vi.fn(),
  clearByTeam: vi.fn(),
  clear: vi.fn(),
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

// ── Import after mocks ─────────────────────────────────────────────────────

import { createStopCommand } from "../../src/commands/stop.js";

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

describe("stop command", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("stops a specific in_progress task by setting status to approved", async () => {
    setupTeam();
    const task = {
      id: "t-1",
      title: "Build API",
      status: "in_progress",
      assignee: "dev-1",
      teamId: "team-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockTaskStore.get.mockReturnValue(task);

    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test", "t-1"]);

    expect(mockTaskStore.get).toHaveBeenCalledWith("t-1");
    expect(mockTaskStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t-1", status: "approved" }),
    );
    expect(captured.success.length).toBeGreaterThan(0);
  });

  it("stops all in_progress tasks for active team when no taskId", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      { id: "t-1", title: "Task 1", status: "in_progress", teamId: "team-1" },
      { id: "t-2", title: "Task 2", status: "completed", teamId: "team-1" },
      { id: "t-3", title: "Task 3", status: "in_progress", teamId: "team-1" },
    ]);

    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-1");
    expect(mockTaskStore.save).toHaveBeenCalledTimes(2);
    expect(mockTaskStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t-1", status: "approved" }),
    );
    expect(mockTaskStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t-3", status: "approved" }),
    );
    expect(captured.success.length).toBeGreaterThan(0);
  });

  it("shows error if specific task not found", async () => {
    setupTeam();
    mockTaskStore.get.mockReturnValue(null);

    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test", "nonexistent"]);

    expect(captured.error.some((e) => e.toLowerCase().includes("not found"))).toBe(true);
  });

  it("does not modify task if status is not in_progress", async () => {
    setupTeam();
    const task = {
      id: "t-1",
      title: "Build API",
      status: "completed",
      assignee: "dev-1",
      teamId: "team-1",
    };
    mockTaskStore.get.mockReturnValue(task);

    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test", "t-1"]);

    expect(mockTaskStore.save).not.toHaveBeenCalled();
    expect(captured.warn.length + captured.info.length).toBeGreaterThan(0);
  });

  it("warns when no active team", async () => {
    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.warn.some((w) => w.includes("No team configured"))).toBe(true);
  });

  it("shows info when no in_progress tasks to stop", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      { id: "t-1", title: "Task 1", status: "completed", teamId: "team-1" },
    ]);

    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTaskStore.save).not.toHaveBeenCalled();
    expect(
      captured.info.some(
        (m) => m.toLowerCase().includes("no") && m.toLowerCase().includes("progress"),
      ),
    ).toBe(true);
  });

  it("accepts --team flag to override active team", async () => {
    const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
    mockTeams["beta"] = otherTeam;
    mockTaskStore.listByTeam.mockReturnValue([]);

    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test", "--team", "beta"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-2");
  });

  it("shows error when --team specifies unknown team", async () => {
    const cmd = createStopCommand();
    await cmd.parseAsync(["node", "test", "--team", "nonexistent"]);

    expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
  });
});
