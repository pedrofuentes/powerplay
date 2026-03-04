import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock stores ─────────────────────────────────────────────────────────────

const mockDirectives: Record<
  string,
  { id: string; teamId: string; content: string; createdAt: string }
> = {};

const mockDirectiveStore = {
  save: vi.fn((d: { id: string; teamId: string; content: string; createdAt: string }) => {
    mockDirectives[d.id] = d;
  }),
  get: vi.fn((id: string) => mockDirectives[id] ?? null),
  list: vi.fn(() => Object.values(mockDirectives)),
  listByTeam: vi.fn((teamId: string) =>
    Object.values(mockDirectives).filter((d) => d.teamId === teamId),
  ),
  delete: vi.fn((id: string) => {
    if (mockDirectives[id]) {
      delete mockDirectives[id];
      return true;
    }
    return false;
  }),
  clear: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  DirectiveStore: vi.fn(() => mockDirectiveStore),
}));

// ── Mock nanoid ─────────────────────────────────────────────────────────────

vi.mock("nanoid", () => ({
  nanoid: vi.fn(() => "mock-nano-id"),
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
  success: [],
  error: [],
  warn: [],
  info: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
}));

// Must import after mocks
import { createDirectiveCommand } from "../../src/commands/directive.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

const sampleTeam = {
  id: "team-1",
  name: "alpha",
  description: "Alpha team",
  manager: { id: "m-1", name: "Manager", role: { id: "mgr", title: "Manager" } },
  members: [],
  createdAt: new Date("2025-06-01"),
  updatedAt: new Date("2025-06-01"),
};

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("powerplay directive", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    for (const key of Object.keys(mockDirectives)) delete mockDirectives[key];
    vi.clearAllMocks();
  });

  // ── add ─────────────────────────────────────────────────────────────────

  describe("add", () => {
    it("saves directive for active team", async () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "add", "Always write tests"]);

      expect(mockDirectiveStore.save).toHaveBeenCalledOnce();
      const saved = mockDirectiveStore.save.mock.calls[0]![0];
      expect(saved.id).toBe("mock-nano-id");
      expect(saved.teamId).toBe("team-1");
      expect(saved.content).toBe("Always write tests");
      expect(saved.createdAt).toBeDefined();
      expect(captured.success.some((m) => m.includes("Directive added"))).toBe(true);
    });

    it("warns when no active team", async () => {
      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "add", "Some directive"]);

      expect(mockDirectiveStore.save).not.toHaveBeenCalled();
      expect(captured.warn.some((m) => m.includes("No team configured"))).toBe(true);
    });

    it("shows error when team not found", async () => {
      mockConfig["defaultTeam"] = "missing";

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "add", "Some directive"]);

      expect(mockDirectiveStore.save).not.toHaveBeenCalled();
      expect(captured.error.some((m) => m.includes("not found"))).toBe(true);
    });
  });

  // ── list ────────────────────────────────────────────────────────────────

  describe("list", () => {
    it("shows team directives", async () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;
      mockDirectives["d1"] = {
        id: "d1",
        teamId: "team-1",
        content: "Always write tests",
        createdAt: "2025-06-15T10:00:00.000Z",
      };
      mockDirectives["d2"] = {
        id: "d2",
        teamId: "team-1",
        content: "Prioritize security",
        createdAt: "2025-06-15T11:00:00.000Z",
      };

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "list"]);

      expect(mockDirectiveStore.listByTeam).toHaveBeenCalledWith("team-1");
      expect(captured.info.some((m) => m.includes("Always write tests"))).toBe(true);
      expect(captured.info.some((m) => m.includes("Prioritize security"))).toBe(true);
    });

    it("shows message when no directives exist", async () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "list"]);

      expect(captured.info.some((m) => m.includes("No directives"))).toBe(true);
    });

    it("warns when no active team", async () => {
      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "list"]);

      expect(captured.warn.some((m) => m.includes("No team configured"))).toBe(true);
    });
  });

  // ── remove ──────────────────────────────────────────────────────────────

  describe("remove", () => {
    it("deletes directive by id", async () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;
      mockDirectives["d1"] = {
        id: "d1",
        teamId: "team-1",
        content: "Old directive",
        createdAt: "2025-06-15T10:00:00.000Z",
      };

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "remove", "d1"]);

      expect(mockDirectiveStore.delete).toHaveBeenCalledWith("d1");
      expect(captured.success.some((m) => m.includes("removed"))).toBe(true);
    });

    it("shows error when directive not found", async () => {
      mockConfig["defaultTeam"] = "alpha";
      mockTeams["alpha"] = sampleTeam;

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "remove", "ghost"]);

      expect(mockDirectiveStore.delete).toHaveBeenCalledWith("ghost");
      expect(captured.error.some((m) => m.includes("not found") || m.includes("Not found"))).toBe(
        true,
      );
    });

    it("warns when no active team", async () => {
      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "remove", "d1"]);

      expect(captured.warn.some((m) => m.includes("No team configured"))).toBe(true);
    });
  });

  // ── --team flag ─────────────────────────────────────────────────────────

  describe("--team flag", () => {
    it("add accepts --team flag", async () => {
      const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
      mockTeams["beta"] = otherTeam;

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "add", "Test directive", "--team", "beta"]);

      expect(mockDirectiveStore.save).toHaveBeenCalledWith(
        expect.objectContaining({ teamId: "team-2" }),
      );
    });

    it("list accepts --team flag", async () => {
      const otherTeam = { ...sampleTeam, id: "team-2", name: "beta" };
      mockTeams["beta"] = otherTeam;

      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "list", "--team", "beta"]);

      expect(mockDirectiveStore.listByTeam).toHaveBeenCalledWith("team-2");
    });

    it("shows error when --team specifies unknown team", async () => {
      const cmd = createDirectiveCommand();
      await cmd.parseAsync(["node", "test", "add", "Test", "--team", "nonexistent"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });
  });
});
