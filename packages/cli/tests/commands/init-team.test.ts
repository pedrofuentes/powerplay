import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};

const mockTeamStore = {
  save: vi.fn(),
  list: vi.fn(() => []),
  findByName: vi.fn(),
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
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockBuild = vi.fn(() => ({ id: "team-1", name: "test-team" }));
const mockBuilder = {
  setName: vi.fn().mockReturnThis(),
  setDescription: vi.fn().mockReturnThis(),
  setManager: vi.fn().mockReturnThis(),
  setNamingStrategy: vi.fn().mockReturnThis(),
  addMember: vi.fn().mockReturnThis(),
  build: mockBuild,
};

vi.mock("@powerplay/core", () => ({
  TeamBuilder: vi.fn(() => mockBuilder),
  loadTeamPreset: vi.fn(() => ({
    name: "startup",
    description: "A team",
    roles: [{ role: "manager", count: 1 }],
  })),
  loadRoleTemplate: vi.fn((id: string) => ({
    id,
    title: id,
    domain: "test",
    category: "engineering",
  })),
  loadAllRoleTemplates: vi.fn(() => [
    { id: "manager", title: "Manager", domain: "leadership", category: "general" },
    { id: "developer", title: "Developer", domain: "implementation", category: "engineering" },
    { id: "qa", title: "QA", domain: "testing", category: "engineering" },
  ]),
  createAgentFromRole: vi.fn((role: Record<string, unknown>) => ({
    id: `agent-${role["id"]}`,
    name: role["title"],
    role,
  })),
  generateAgentName: vi.fn(
    (_strategy: string, _index: number, roleTitle?: string) => roleTitle ?? "Agent",
  ),
  loadPresetsForCategory: vi.fn(() => [
    { id: "startup", name: "Startup", description: "A startup team" },
    { id: "enterprise", name: "Enterprise", description: "An enterprise team" },
  ]),
  loadRolesForCategory: vi.fn(() => [
    { id: "developer", title: "Developer", domain: "implementation", category: "engineering" },
    { id: "designer", title: "Designer", domain: "design", category: "design" },
  ]),
}));

// ── Import after mocks ──────────────────────────────────────────────────────

import { setupTeam } from "../../src/commands/init/team.js";
import {
  loadPresetsForCategory,
  loadAllRoleTemplates,
  loadRolesForCategory,
} from "@powerplay/core";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

function clearMockConfig(): void {
  for (const key of Object.keys(mockConfig)) delete mockConfig[key];
}

const createMockRl = (answers: string[]) => {
  let idx = 0;
  return {
    question: vi.fn(async () => answers[idx++] ?? ""),
    close: vi.fn(),
  };
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("setupTeam", () => {
  beforeEach(() => {
    clearCaptured();
    clearMockConfig();
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});

    // Restore default mock implementations
    vi.mocked(loadPresetsForCategory).mockReturnValue([
      { id: "startup", name: "Startup", description: "A startup team" },
      { id: "enterprise", name: "Enterprise", description: "An enterprise team" },
    ] as never);
    vi.mocked(loadRolesForCategory).mockReturnValue([
      { id: "developer", title: "Developer", domain: "implementation", category: "engineering" },
      { id: "designer", title: "Designer", domain: "design", category: "design" },
    ] as never);
    vi.mocked(loadAllRoleTemplates).mockReturnValue([
      { id: "manager", title: "Manager", domain: "leadership", category: "general" },
      { id: "developer", title: "Developer", domain: "implementation", category: "engineering" },
      { id: "qa", title: "QA", domain: "testing", category: "engineering" },
    ] as never);
    mockBuild.mockReturnValue({ id: "team-1", name: "test-team" });
  });

  // ── Engineering domain → preset selection → recommended preset ──────────

  it("creates team from recommended preset for engineering domain", async () => {
    // Answers: domain=1 (Engineering), preset=default, name=alpha, naming=default
    const rl = createMockRl(["1", "", "alpha", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "alpha", category: "engineering" });
    expect(captured.success.some((s) => s.includes("alpha"))).toBe(true);
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Research domain → preset selection → custom option ──────────────────

  it("creates category team when custom preset option is selected", async () => {
    // Answers: domain=2 (Research), preset=3 (Custom, beyond presets length),
    // name=research-team, naming=default, role selection=1,2
    const rl = createMockRl(["2", "3", "research-team", "", "1,2"]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "research-team", category: "research" });
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Custom domain → shows all roles grouped by category ─────────────────

  it("creates custom team with roles grouped by category", async () => {
    // Answers: domain=6 (Custom), name=custom-team, naming=default, role selection=1,2
    const rl = createMockRl(["6", "custom-team", "", "1,2"]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "custom-team", category: "custom" });
    expect(captured.info.some((s) => s.includes("grouped by category"))).toBe(true);
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Small team size → recommends solo preset ────────────────────────────

  it("recommends first preset by default", async () => {
    vi.mocked(loadPresetsForCategory).mockReturnValue([
      { id: "solo", name: "Solo", description: "Solo dev" },
      { id: "startup", name: "Startup", description: "A startup team" },
    ] as never);

    // Answers: domain=1, preset=default (first recommended), name=solo-team, naming=default
    const rl = createMockRl(["1", "", "solo-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "solo-team", category: "engineering" });
    // First preset should be marked as recommended
    expect(captured.dim.some((s) => s.includes("recommended"))).toBe(true);
  });

  // ── Large team size → recommends enterprise preset ──────────────────────

  it("selects second preset when explicitly chosen", async () => {
    // Answers: domain=1, preset=2 (Enterprise), name=big-team, naming=default
    const rl = createMockRl(["1", "2", "big-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "big-team", category: "engineering" });
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Category team with no roles available ───────────────────────────────

  it("shows warning when no roles available for category", async () => {
    vi.mocked(loadRolesForCategory).mockImplementation(() => {
      throw new Error("No roles");
    });

    // Answers: domain=2 (Research), preset=3 (Custom), name=empty-team, naming=default
    const rl = createMockRl(["2", "3", "empty-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "empty-team", category: "research" });
    expect(captured.warn.some((w) => w.includes("No role templates"))).toBe(true);
  });

  // ── Category team with no valid selection ───────────────────────────────

  it("shows error when no valid roles selected in category team", async () => {
    // Answers: domain=2, preset=3 (Custom), name=bad-team, naming=default, role selection=99 (invalid)
    const rl = createMockRl(["2", "3", "bad-team", "", "99"]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "bad-team", category: "research" });
    expect(captured.error.some((e) => e.includes("No valid roles"))).toBe(true);
  });

  // ── Custom team with no templates ───────────────────────────────────────

  it("shows warning about minimal team when no templates available", async () => {
    vi.mocked(loadAllRoleTemplates).mockReturnValue([] as never);

    // Answers: domain=6 (Custom), name=minimal-team, naming=default
    const rl = createMockRl(["6", "minimal-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "minimal-team", category: "custom" });
    expect(
      captured.warn.some((w) => w.includes("No role templates") || w.includes("minimal team")),
    ).toBe(true);
  });

  // ── Team name defaults to "my-team" when empty ──────────────────────────

  it("defaults team name to my-team when empty", async () => {
    // Answers: domain=1, preset=default, name="" (empty), naming=default
    const rl = createMockRl(["1", "", "", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "my-team", category: "engineering" });
  });

  // ── Error during setup → returns undefined ──────────────────────────────

  it("returns undefined on error during setup", async () => {
    const rl = createMockRl([]);
    // Mock question to throw
    rl.question.mockRejectedValueOnce(new Error("readline closed"));

    const result = await setupTeam(rl as never);

    expect(result).toBeUndefined();
    expect(captured.error.some((e) => e.includes("Team setup failed"))).toBe(true);
  });

  // ── loadPresetsForCategory throws → falls through to custom ─────────────

  it("falls through to category team when loadPresetsForCategory throws", async () => {
    vi.mocked(loadPresetsForCategory).mockImplementation(() => {
      throw new Error("No presets");
    });

    // Answers: domain=1 (Engineering), name=fallback-team, naming=default, role selection=1,2
    const rl = createMockRl(["1", "fallback-team", "", "1,2"]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "fallback-team", category: "engineering" });
    // Should have gone to createCategoryTeam since no presets but category != "custom"
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Domain defaults to Engineering when invalid input ───────────────────

  it("defaults to Engineering domain for invalid domain input", async () => {
    // Answers: domain=99 (invalid, defaults to Engineering), preset=default, name=default-team, naming=default
    const rl = createMockRl(["99", "", "default-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "default-team", category: "engineering" });
    expect(captured.success.some((s) => s.includes("default-team"))).toBe(true);
  });

  // ── Preset with explicit selection ──────────────────────────────────────

  it("uses explicitly selected preset", async () => {
    // Answers: domain=1, preset=2 (Enterprise), name=ent-team, naming=default
    const rl = createMockRl(["1", "2", "ent-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "ent-team", category: "engineering" });
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Domain by label name ────────────────────────────────────────────────

  it("accepts domain label name input", async () => {
    // Answers: domain=engineering (by label), preset=default, name=label-team, naming=default
    const rl = createMockRl(["engineering", "", "label-team", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toEqual({ teamName: "label-team", category: "engineering" });
  });
});
