import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock stores ─────────────────────────────────────────────────────────────

const mockTaskStore = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(() => null),
  findByPrefix: vi.fn(() => null),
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
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig, teamSource: "global" })),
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

// ── Mock readline ───────────────────────────────────────────────────────────

const mockRl = {
  question: vi.fn(),
  close: vi.fn(),
};

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => mockRl),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createTasksCommand } from "../../src/commands/tasks.js";
import { loadEffectiveConfig } from "../../src/utils/config.js";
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

function setupTeam(): void {
  mockConfig["defaultTeam"] = "alpha";
  mockTeams["alpha"] = sampleTeam;
  vi.mocked(loadEffectiveConfig).mockReturnValue({
    defaultTeam: "alpha",
    teamSource: "global",
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("powerplay tasks clear", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("clears tasks for active team when user confirms", async () => {
    setupTeam();
    mockRl.question.mockResolvedValueOnce("yes");

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "clear"]);

    expect(mockTaskStore.clearByTeam).toHaveBeenCalledWith("team-1");
    expect(captured.success.length).toBeGreaterThan(0);
  });

  it("skips prompt with --yes flag", async () => {
    setupTeam();

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "clear", "--yes"]);

    expect(mockRl.question).not.toHaveBeenCalled();
    expect(mockTaskStore.clearByTeam).toHaveBeenCalledWith("team-1");
    expect(captured.success.length).toBeGreaterThan(0);
  });

  it("aborts when user declines confirmation", async () => {
    setupTeam();
    mockRl.question.mockResolvedValueOnce("no");

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "clear"]);

    expect(mockTaskStore.clearByTeam).not.toHaveBeenCalled();
    expect(
      captured.info.some(
        (m) => m.toLowerCase().includes("abort") || m.toLowerCase().includes("cancel"),
      ),
    ).toBe(true);
  });

  it("only clears active team's tasks (uses team id)", async () => {
    setupTeam();

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "clear", "--yes"]);

    // Must be called with team-1, not with any other id
    expect(mockTaskStore.clearByTeam).toHaveBeenCalledTimes(1);
    expect(mockTaskStore.clearByTeam).toHaveBeenCalledWith("team-1");
  });

  it("shows warning when no active team", async () => {
    // No team configured
    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "clear", "--yes"]);

    expect(mockTaskStore.clearByTeam).not.toHaveBeenCalled();
    expect(captured.warn.length + captured.error.length).toBeGreaterThan(0);
  });

  it("closes readline after prompt", async () => {
    setupTeam();
    mockRl.question.mockResolvedValueOnce("yes");

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "clear"]);

    expect(mockRl.close).toHaveBeenCalled();
  });
});

describe("powerplay tasks list", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows tasks for active team", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "t-1",
        title: "Build API",
        status: "planned",
        assignee: "dev-1",
        priority: "high",
      },
      {
        id: "t-2",
        title: "Write tests",
        status: "pending",
        assignee: "dev-2",
        priority: "medium",
      },
    ]);

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "list"]);

    expect(mockTaskStore.listByTeam).toHaveBeenCalledWith("team-1");
    expect(captured.header.some((h) => h.toLowerCase().includes("task"))).toBe(true);
  });

  it("shows message when no tasks exist", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([]);

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "list"]);

    expect(captured.info.some((m) => m.toLowerCase().includes("no task"))).toBe(true);
  });

  it("shows warning when no active team", async () => {
    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "list"]);

    expect(mockTaskStore.listByTeam).not.toHaveBeenCalled();
    expect(captured.warn.length + captured.error.length).toBeGreaterThan(0);
  });

  it("includes truncated task ID column in the table", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "abcdefghijklmnopqrstu",
        title: "Build API",
        status: "pending",
        assignee: "dev-1",
        priority: "high",
      },
    ]);

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "list"]);

    const tableFn = vi.mocked(table);
    expect(tableFn).toHaveBeenCalled();
    const [headers, rows] = tableFn.mock.calls[0];
    expect(headers).toContain("ID");
    // ID should be truncated (first 8 chars)
    expect(rows[0]).toContain("abcdefgh");
  });
});

describe("powerplay tasks show", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows task details for a valid ID", async () => {
    mockTaskStore.get.mockReturnValue({
      id: "t-1",
      title: "Build API",
      description: "Build the REST API",
      status: "in_progress",
      priority: "high",
      assignee: "dev-1",
      dependencies: ["t-0"],
      result: "Done building",
      createdAt: new Date("2025-06-01T00:00:00.000Z"),
      updatedAt: new Date("2025-06-02T00:00:00.000Z"),
    });

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "t-1"]);

    expect(mockTaskStore.get).toHaveBeenCalledWith("t-1");
    expect(captured.header.some((h) => h.includes("Build API"))).toBe(true);
    expect(captured.info.some((m) => m.includes("t-1"))).toBe(true);
    expect(captured.info.some((m) => m.includes("in_progress") || m.includes("in progress"))).toBe(
      true,
    );
    expect(captured.info.some((m) => m.includes("high"))).toBe(true);
    expect(captured.info.some((m) => m.includes("dev-1"))).toBe(true);
    expect(captured.info.some((m) => m.includes("Build the REST API"))).toBe(true);
  });

  it("shows error for invalid ID", async () => {
    mockTaskStore.get.mockReturnValue(null);
    mockTaskStore.findByPrefix.mockReturnValue(null);

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "nonexistent"]);

    expect(mockTaskStore.get).toHaveBeenCalledWith("nonexistent");
    expect(captured.error.some((m) => m.toLowerCase().includes("not found"))).toBe(true);
  });

  it("resolves truncated ID via prefix matching", async () => {
    mockTaskStore.get.mockReturnValue(null); // exact match fails
    mockTaskStore.findByPrefix.mockReturnValue({
      id: "abc12345xyz",
      title: "Build API",
      description: "Build the REST API",
      status: "pending",
      priority: "medium",
      assignee: "dev-1",
      dependencies: [],
      createdAt: new Date("2025-06-01T00:00:00.000Z"),
      updatedAt: new Date("2025-06-02T00:00:00.000Z"),
    });

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "abc12345"]);

    expect(mockTaskStore.get).toHaveBeenCalledWith("abc12345");
    expect(mockTaskStore.findByPrefix).toHaveBeenCalledWith("abc12345");
    expect(captured.header.some((h) => h.includes("Build API"))).toBe(true);
  });

  it("shows error for ambiguous prefix", async () => {
    mockTaskStore.get.mockReturnValue(null);
    mockTaskStore.findByPrefix.mockImplementation(() => {
      throw new Error('Ambiguous task ID prefix "abc" matches 2 tasks: abc123, abc456');
    });

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "abc"]);

    expect(captured.error.some((m) => m.toLowerCase().includes("ambiguous"))).toBe(true);
  });

  it("resolves #N numbered reference to task ID", async () => {
    setupTeam();
    // Provide tasks for the index to be built from
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "first-task-id",
        title: "First Task",
        status: "pending",
        priority: "high",
      },
      {
        id: "second-task-id",
        title: "Second Task",
        status: "pending",
        priority: "medium",
      },
    ]);

    mockTaskStore.get.mockImplementation((id: string) => {
      if (id === "second-task-id") {
        return {
          id: "second-task-id",
          title: "Second Task",
          description: "The second task",
          status: "pending",
          priority: "medium",
          assignee: "dev-1",
          dependencies: [],
          createdAt: new Date("2025-06-01T00:00:00.000Z"),
          updatedAt: new Date("2025-06-02T00:00:00.000Z"),
        };
      }
      return null;
    });

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "#2"]);

    expect(mockTaskStore.get).toHaveBeenCalledWith("second-task-id");
    expect(captured.header.some((h) => h.includes("Second Task"))).toBe(true);
  });

  it("resolves bare number reference to task ID", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      {
        id: "only-task-id",
        title: "Only Task",
        status: "pending",
        priority: "high",
      },
    ]);

    mockTaskStore.get.mockImplementation((id: string) => {
      if (id === "only-task-id") {
        return {
          id: "only-task-id",
          title: "Only Task",
          description: "The only task",
          status: "pending",
          priority: "high",
          assignee: null,
          dependencies: [],
          createdAt: new Date("2025-06-01T00:00:00.000Z"),
          updatedAt: new Date("2025-06-01T00:00:00.000Z"),
        };
      }
      return null;
    });

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "1"]);

    expect(mockTaskStore.get).toHaveBeenCalledWith("only-task-id");
    expect(captured.header.some((h) => h.includes("Only Task"))).toBe(true);
  });

  it("shows error for out-of-range numbered reference", async () => {
    setupTeam();
    mockTaskStore.listByTeam.mockReturnValue([
      { id: "t1", title: "Task 1", status: "pending", priority: "high" },
    ]);
    mockTaskStore.get.mockReturnValue(null);
    mockTaskStore.findByPrefix.mockReturnValue(null);

    const cmd = createTasksCommand();
    await cmd.parseAsync(["node", "test", "show", "#99"]);

    expect(captured.error.some((m) => m.toLowerCase().includes("not found"))).toBe(true);
  });
});
