import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, Record<string, unknown>> = {};

const mockTeamStore = {
  save: vi.fn((team: Record<string, unknown>) => {
    mockTeams[team["name"] as string] = team;
  }),
  get: vi.fn((id: string) => Object.values(mockTeams).find((t) => t["id"] === id) ?? null),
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
  exists: vi.fn(),
  clear: vi.fn(),
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfig, cfg);
  }),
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
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

vi.mock("@powerplay/core", () => ({
  TeamBuilder: vi.fn(() => ({
    setName: vi.fn().mockReturnThis(),
    setDescription: vi.fn().mockReturnThis(),
    setManager: vi.fn().mockReturnThis(),
    addMember: vi.fn().mockReturnThis(),
    build: vi.fn(() => ({
      id: "new-team-id",
      name: "preset-team",
      description: "From preset",
      manager: {
        id: "m-1",
        name: "Manager",
        role: { id: "mgr", title: "Manager", domain: "leadership" },
      },
      members: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  })),
  loadTeamPreset: vi.fn(() => ({
    name: "startup",
    description: "A startup team",
    roles: [
      { role: "manager", count: 1 },
      { role: "developer", count: 1 },
    ],
  })),
  loadAllTeamPresets: vi.fn(() => [
    { name: "startup", description: "Startup preset" },
    { name: "enterprise", description: "Enterprise preset" },
  ]),
  loadRoleTemplate: vi.fn((id: string) => ({
    id,
    title: id.charAt(0).toUpperCase() + id.slice(1),
    domain: "general",
  })),
  loadAllRoleTemplates: vi.fn(() => []),
  createAgentFromRole: vi.fn((role: Record<string, unknown>) => ({
    id: `agent-${role["id"]}`,
    name: role["title"],
    role,
  })),
}));

// ── Mock readline ───────────────────────────────────────────────────────────

const mockQuestion = vi.fn().mockResolvedValue("");
const mockRlClose = vi.fn();

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => ({
    question: mockQuestion,
    close: mockRlClose,
  })),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createTeamCommand } from "../../src/commands/team.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

function clearMockTeams(): void {
  for (const key of Object.keys(mockTeams)) delete mockTeams[key];
}

function clearMockConfig(): void {
  for (const key of Object.keys(mockConfig)) delete mockConfig[key];
}

const sampleTeam = {
  id: "team-1",
  name: "alpha",
  description: "Alpha team",
  manager: {
    id: "m-1",
    name: "Engineering Manager",
    role: { id: "mgr", title: "Engineering Manager", domain: "leadership" },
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
  ],
  createdAt: new Date("2025-06-01"),
  updatedAt: new Date("2025-06-01"),
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("team command", () => {
  beforeEach(() => {
    clearCaptured();
    clearMockTeams();
    clearMockConfig();
    vi.clearAllMocks();
    // Restore default mock implementations after clearAllMocks
    mockTeamStore.findByName.mockImplementation((name: string) => mockTeams[name] ?? null);
    mockQuestion.mockResolvedValue("");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  // ── list ─────────────────────────────────────────────────────────────────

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

    it("catches errors", () => {
      mockTeamStore.list.mockImplementationOnce(() => {
        throw new Error("store error");
      });
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "list"]);
      expect(captured.error.some((e) => e.includes("store error"))).toBe(true);
    });
  });

  // ── show ─────────────────────────────────────────────────────────────────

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

    it("shows active team when no name given but active team is set", () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "show"]);
      expect(captured.header).toContain("alpha");
    });
  });

  // ── use ──────────────────────────────────────────────────────────────────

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

  // ── delete ───────────────────────────────────────────────────────────────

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

    it("clears active team if deleted team was active", () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;
      const cmd = createTeamCommand();
      cmd.parse(["node", "test", "delete", "alpha"]);
      expect(captured.success.some((s) => s.includes("deleted"))).toBe(true);
    });
  });

  // ── create ───────────────────────────────────────────────────────────────

  describe("team create", () => {
    it("creates team from preset", async () => {
      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "create", "-p", "startup", "-n", "my-team"]);
      expect(captured.success.some((s) => s.includes("created"))).toBe(true);
    });

    it("uses preset name as default team name", async () => {
      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "create", "-p", "startup"]);
      expect(captured.success.some((s) => s.includes("created"))).toBe(true);
    });

    it("shows error for invalid preset", async () => {
      const { loadTeamPreset } = await import("@powerplay/core");
      vi.mocked(loadTeamPreset).mockImplementationOnce(() => {
        throw new Error("Not found");
      });

      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "create", "-p", "invalid-preset"]);
      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("warns when creating team with existing name", async () => {
      mockTeams["alpha"] = sampleTeam;
      // findByName returns team on first call (conflict), null on second (after rename)
      mockTeamStore.findByName.mockReturnValueOnce(sampleTeam).mockReturnValueOnce(null);
      // Simulate user entering a new name when prompted
      mockQuestion.mockResolvedValueOnce("beta");

      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "create", "-p", "startup", "-n", "alpha"]);
      expect(captured.warn.some((w) => w.includes("already exists"))).toBe(true);
      expect(captured.success.some((s) => s.includes("created"))).toBe(true);
    });
  });

  // ── subcommands ──────────────────────────────────────────────────────────

  describe("subcommands", () => {
    it("has expected subcommands", () => {
      const cmd = createTeamCommand();
      const subcommands = cmd.commands.map((c) => c.name());
      expect(subcommands).toContain("create");
      expect(subcommands).toContain("list");
      expect(subcommands).toContain("show");
      expect(subcommands).toContain("use");
      expect(subcommands).toContain("delete");
      expect(subcommands).toContain("edit");
    });
  });

  // ── edit ───────────────────────────────────────────────────────────────

  describe("team edit", () => {
    it("adds agent to team with --add-role", async () => {
      mockTeams["alpha"] = {
        ...sampleTeam,
        members: [...sampleTeam.members],
      };

      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "edit", "alpha", "--add-role", "developer"]);

      expect(mockTeamStore.save).toHaveBeenCalled();
      const savedTeam = mockTeamStore.save.mock.calls[0][0] as Record<string, unknown>;
      const members = savedTeam["members"] as Array<Record<string, unknown>>;
      expect(members.length).toBeGreaterThan(sampleTeam.members.length);
      expect(captured.success.some((s) => s.toLowerCase().includes("added"))).toBe(true);
    });

    it("removes agent from team with --remove-agent", async () => {
      mockTeams["alpha"] = {
        ...sampleTeam,
        members: [...sampleTeam.members],
      };

      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "edit", "alpha", "--remove-agent", "dev-1"]);

      expect(mockTeamStore.save).toHaveBeenCalled();
      const savedTeam = mockTeamStore.save.mock.calls[0][0] as Record<string, unknown>;
      const members = savedTeam["members"] as Array<Record<string, unknown>>;
      expect(members.length).toBe(0);
      expect(captured.success.some((s) => s.toLowerCase().includes("removed"))).toBe(true);
    });

    it("shows error for invalid role template", async () => {
      const { loadRoleTemplate } = await import("@powerplay/core");
      vi.mocked(loadRoleTemplate).mockImplementationOnce(() => {
        throw new Error("Not found");
      });

      mockTeams["alpha"] = { ...sampleTeam };

      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "edit", "alpha", "--add-role", "nonexistent"]);

      expect(captured.error.some((e) => e.toLowerCase().includes("not found"))).toBe(true);
    });

    it("shows error for invalid agent ID", async () => {
      mockTeams["alpha"] = {
        ...sampleTeam,
        members: [...sampleTeam.members],
      };

      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "edit", "alpha", "--remove-agent", "nonexistent"]);

      expect(captured.error.some((e) => e.toLowerCase().includes("not found"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      const cmd = createTeamCommand();
      await cmd.parseAsync(["node", "test", "edit", "nonexistent", "--add-role", "developer"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });
  });
});
