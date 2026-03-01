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
    // Answers: domain=1 (Engineering), project=web-app, stack=React, size=medium, preset=default, name=alpha
    const rl = createMockRl(["1", "web-app", "React", "medium", "", "alpha"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("alpha");
    expect(captured.success.some((s) => s.includes("alpha"))).toBe(true);
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Research domain → preset selection → custom option ──────────────────

  it("creates category team when custom preset option is selected", async () => {
    // Answers: domain=2 (Research), project=analysis, stack=Python, size=medium,
    // preset=3 (Custom, beyond presets length), name=research-team, role selection=1,2
    const rl = createMockRl(["2", "analysis", "Python", "medium", "3", "research-team", "1,2"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("research-team");
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Custom domain → shows all roles grouped by category ─────────────────

  it("creates custom team with roles grouped by category", async () => {
    // Answers: domain=6 (Custom), project=misc, stack=none, size=small,
    // name=custom-team, role selection=1,2
    const rl = createMockRl(["6", "misc", "none", "small", "custom-team", "1,2"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("custom-team");
    expect(captured.info.some((s) => s.includes("grouped by category"))).toBe(true);
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Small team size → recommends solo preset ────────────────────────────

  it("recommends solo preset for small team size", async () => {
    vi.mocked(loadPresetsForCategory).mockReturnValue([
      { id: "solo", name: "Solo", description: "Solo dev" },
      { id: "startup", name: "Startup", description: "A startup team" },
    ] as never);

    // Answers: domain=1, project=app, stack=node, size=small, preset=default (solo recommended), name=solo-team
    const rl = createMockRl(["1", "app", "node", "small", "", "solo-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("solo-team");
    // Solo should be marked as recommended
    expect(captured.dim.some((s) => s.includes("recommended"))).toBe(true);
  });

  // ── Large team size → recommends enterprise preset ──────────────────────

  it("recommends enterprise preset for large team size", async () => {
    // Answers: domain=1, project=platform, stack=Java, size=large, preset=default, name=big-team
    const rl = createMockRl(["1", "platform", "Java", "large", "", "big-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("big-team");
    expect(captured.dim.some((s) => s.includes("Enterprise") && s.includes("recommended"))).toBe(
      true,
    );
  });

  // ── Category team with no roles available ───────────────────────────────

  it("shows warning when no roles available for category", async () => {
    vi.mocked(loadRolesForCategory).mockImplementation(() => {
      throw new Error("No roles");
    });

    // Answers: domain=2 (Research), project=analysis, stack=Python, size=medium,
    // preset=3 (Custom), name=empty-team
    const rl = createMockRl(["2", "analysis", "Python", "medium", "3", "empty-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("empty-team");
    expect(captured.warn.some((w) => w.includes("No role templates"))).toBe(true);
  });

  // ── Category team with no valid selection ───────────────────────────────

  it("shows error when no valid roles selected in category team", async () => {
    // Answers: domain=2, project=analysis, stack=Python, size=medium,
    // preset=3 (Custom), name=bad-team, role selection=99 (invalid)
    const rl = createMockRl(["2", "analysis", "Python", "medium", "3", "bad-team", "99"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("bad-team");
    expect(captured.error.some((e) => e.includes("No valid roles"))).toBe(true);
  });

  // ── Custom team with no templates ───────────────────────────────────────

  it("shows warning about minimal team when no templates available", async () => {
    vi.mocked(loadAllRoleTemplates).mockReturnValue([] as never);

    // Answers: domain=6 (Custom), project=misc, stack=none, size=small, name=minimal-team
    const rl = createMockRl(["6", "misc", "none", "small", "minimal-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("minimal-team");
    expect(
      captured.warn.some((w) => w.includes("No role templates") || w.includes("minimal team")),
    ).toBe(true);
  });

  // ── Team name defaults to "my-team" when empty ──────────────────────────

  it("defaults team name to my-team when empty", async () => {
    // Answers: domain=1, project=app, stack=node, size=medium, preset=default, name="" (empty)
    const rl = createMockRl(["1", "app", "node", "medium", "", ""]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("my-team");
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

    // Answers: domain=1 (Engineering), project=api, stack=express, size=medium,
    // name=fallback-team, role selection=1,2
    const rl = createMockRl(["1", "api", "express", "medium", "fallback-team", "1,2"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("fallback-team");
    // Should have gone to createCategoryTeam since no presets but category != "custom"
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Domain defaults to Engineering when invalid input ───────────────────

  it("defaults to Engineering domain for invalid domain input", async () => {
    // Answers: domain=99 (invalid, defaults to Engineering), project=app, stack=node,
    // size=medium, preset=default, name=default-team
    const rl = createMockRl(["99", "app", "node", "medium", "", "default-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("default-team");
    expect(captured.success.some((s) => s.includes("default-team"))).toBe(true);
  });

  // ── Preset with explicit selection ──────────────────────────────────────

  it("uses explicitly selected preset", async () => {
    // Answers: domain=1, project=app, stack=node, size=medium, preset=2 (Enterprise), name=ent-team
    const rl = createMockRl(["1", "app", "node", "medium", "2", "ent-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("ent-team");
    expect(mockTeamStore.save).toHaveBeenCalled();
  });

  // ── Domain by label name ────────────────────────────────────────────────

  it("accepts domain label name input", async () => {
    // Answers: domain=engineering (by label), project=app, stack=node,
    // size=medium, preset=default, name=label-team
    const rl = createMockRl(["engineering", "app", "node", "medium", "", "label-team"]);
    const result = await setupTeam(rl as never);

    expect(result).toBe("label-team");
  });
});
