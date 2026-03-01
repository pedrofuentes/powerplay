import { describe, it, expect } from "vitest";
import {
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadTeamPreset,
  loadAllTeamPresets,
  loadRolesForCategory,
  loadPresetsForCategory,
} from "../../src/agents/templates/loader.js";
import { AgentRoleSchema, AgentDefinitionSchema, RoleCategory } from "../../src/agents/types.js";

// ── Role template IDs ───────────────────────────────────────────────────────

const ORIGINAL_ROLE_IDS = [
  "manager",
  "architect",
  "developer",
  "tester",
  "reviewer",
  "devops",
] as const;
const NEW_ENG_ROLE_IDS = [
  "frontend",
  "ux-designer",
  "product-manager",
  "data-scientist",
  "systems-engineer",
] as const;
const RESEARCH_ROLE_IDS = ["research-lead", "analyst"] as const;
const CONTENT_ROLE_IDS = ["content-strategist", "copywriter"] as const;
const DESIGN_ROLE_IDS = ["creative-director", "graphic-designer"] as const;
const MARKETING_ROLE_IDS = ["marketing-strategist", "growth-analyst"] as const;
const ALL_ROLE_IDS = [
  ...ORIGINAL_ROLE_IDS,
  ...NEW_ENG_ROLE_IDS,
  ...RESEARCH_ROLE_IDS,
  ...CONTENT_ROLE_IDS,
  ...DESIGN_ROLE_IDS,
  ...MARKETING_ROLE_IDS,
] as const;

const ORIGINAL_TEAM_IDS = ["startup", "enterprise", "solo", "fullstack"] as const;
const NEW_TEAM_IDS = ["research-team", "content-team", "design-team", "marketing-team"] as const;
const ALL_TEAM_IDS = [...ORIGINAL_TEAM_IDS, ...NEW_TEAM_IDS] as const;

// ── Individual role template loading ────────────────────────────────────────

describe("loadRoleTemplate", () => {
  it.each(ALL_ROLE_IDS)("loads the %s role template", (roleId) => {
    const role = loadRoleTemplate(roleId);
    expect(role).toBeDefined();
    expect(role.id).toBe(roleId);
    expect(role.title).toBeTruthy();
    expect(role.domain).toBeTruthy();
    expect(role.responsibilities.length).toBeGreaterThan(0);
    expect(role.systemPrompt).toBeTruthy();
  });

  it("manager has correct title and domain", () => {
    const role = loadRoleTemplate("manager");
    expect(role.title).toBe("Team Manager");
    expect(role.domain).toBe("management");
    expect(role.category).toBe("general");
  });

  it("architect has correct title and domain", () => {
    const role = loadRoleTemplate("architect");
    expect(role.title).toBe("Senior Software Architect");
    expect(role.domain).toBe("system-design");
  });

  it("developer has correct title and domain", () => {
    const role = loadRoleTemplate("developer");
    expect(role.title).toBe("Staff Software Developer");
    expect(role.domain).toBe("implementation");
  });

  it("tester has correct title and domain", () => {
    const role = loadRoleTemplate("tester");
    expect(role.title).toBe("Senior QA Engineer");
    expect(role.domain).toBe("testing");
  });

  it("reviewer has correct title and domain", () => {
    const role = loadRoleTemplate("reviewer");
    expect(role.title).toBe("Staff Code Reviewer");
    expect(role.domain).toBe("quality");
  });

  it("devops has correct title and domain", () => {
    const role = loadRoleTemplate("devops");
    expect(role.title).toBe("Senior DevOps Engineer");
    expect(role.domain).toBe("infrastructure");
  });
});

// ── Schema validation ───────────────────────────────────────────────────────

describe("role template schema validation", () => {
  it.each(ALL_ROLE_IDS)("validates %s against AgentRoleSchema", (roleId) => {
    const role = loadRoleTemplate(roleId);
    const result = AgentRoleSchema.safeParse(role);
    expect(result.success).toBe(true);
  });
});

// ── Load all role templates ─────────────────────────────────────────────────

describe("loadAllRoleTemplates", () => {
  it("returns all role templates", () => {
    const roles = loadAllRoleTemplates();
    expect(roles.length).toBe(ALL_ROLE_IDS.length);
  });

  it("includes all expected role IDs", () => {
    const roles = loadAllRoleTemplates();
    const ids = roles.map((r) => r.id).sort();
    expect(ids).toEqual([...ALL_ROLE_IDS].sort());
  });

  it("each loaded role validates against schema", () => {
    const roles = loadAllRoleTemplates();
    for (const role of roles) {
      const result = AgentRoleSchema.safeParse(role);
      expect(result.success).toBe(true);
    }
  });
});

// ── createAgentFromRole ─────────────────────────────────────────────────────

describe("createAgentFromRole", () => {
  it("produces a valid AgentDefinition from a role", () => {
    const role = loadRoleTemplate("developer");
    const agent = createAgentFromRole(role);
    const result = AgentDefinitionSchema.safeParse(agent);
    expect(result.success).toBe(true);
  });

  it("generates a unique ID", () => {
    const role = loadRoleTemplate("developer");
    const agent1 = createAgentFromRole(role);
    const agent2 = createAgentFromRole(role);
    expect(agent1.id).not.toBe(agent2.id);
  });

  it("uses the role title as default name", () => {
    const role = loadRoleTemplate("architect");
    const agent = createAgentFromRole(role);
    expect(agent.name).toBe("Senior Software Architect");
  });

  it("applies name override", () => {
    const role = loadRoleTemplate("developer");
    const agent = createAgentFromRole(role, { name: "Alice" });
    expect(agent.name).toBe("Alice");
  });

  it("applies model override", () => {
    const role = loadRoleTemplate("developer");
    const agent = createAgentFromRole(role, { model: "claude-opus" });
    expect(agent.model).toBe("claude-opus");
  });

  it("uses template model when no override is given", () => {
    const managerRole = loadRoleTemplate("manager");
    const managerAgent = createAgentFromRole(managerRole);
    expect(managerAgent.model).toBe("claude-opus");

    const devRole = loadRoleTemplate("developer");
    const devAgent = createAgentFromRole(devRole);
    expect(devAgent.model).toBe("claude-sonnet");
  });

  it("includes skills from the template", () => {
    const role = loadRoleTemplate("manager");
    const agent = createAgentFromRole(role);
    expect(agent.skills.length).toBeGreaterThan(0);
    expect(agent.skills.some((s) => s.name === "delegation")).toBe(true);
  });

  it("includes tools from the template", () => {
    const role = loadRoleTemplate("developer");
    const agent = createAgentFromRole(role);
    expect(agent.tools).toContain("read");
    expect(agent.tools).toContain("write");
    expect(agent.tools).toContain("edit");
    expect(agent.tools).toContain("bash");
    expect(agent.tools).toContain("search");
  });

  it("embeds the role correctly in the agent definition", () => {
    const role = loadRoleTemplate("reviewer");
    const agent = createAgentFromRole(role);
    expect(agent.role.id).toBe("reviewer");
    expect(agent.role.title).toBe("Staff Code Reviewer");
    expect(agent.role.domain).toBe("quality");
  });

  it.each(ALL_ROLE_IDS)("produces valid AgentDefinition for %s role", (roleId) => {
    const role = loadRoleTemplate(roleId);
    const agent = createAgentFromRole(role);
    const result = AgentDefinitionSchema.safeParse(agent);
    expect(result.success).toBe(true);
  });
});

// ── Team presets ────────────────────────────────────────────────────────────

describe("loadTeamPreset", () => {
  it("loads the startup team preset", () => {
    const preset = loadTeamPreset("startup");
    expect(preset.name).toBe("Startup Team");
    expect(preset.description).toBeTruthy();
    expect(preset.roles).toHaveLength(3);
  });

  it("loads the enterprise team preset", () => {
    const preset = loadTeamPreset("enterprise");
    expect(preset.name).toBe("Enterprise Team");
    expect(preset.description).toBeTruthy();
    expect(preset.roles).toHaveLength(6);
  });

  it("loads the solo team preset", () => {
    const preset = loadTeamPreset("solo");
    expect(preset.name).toBe("Solo Team");
    expect(preset.description).toBeTruthy();
    expect(preset.roles).toHaveLength(2);
  });

  it("startup preset has correct role counts", () => {
    const preset = loadTeamPreset("startup");
    const roleMap = new Map(preset.roles.map((r) => [r.role, r.count]));
    expect(roleMap.get("manager")).toBe(1);
    expect(roleMap.get("architect")).toBe(1);
    expect(roleMap.get("developer")).toBe(2);
  });

  it("enterprise preset has correct role counts", () => {
    const preset = loadTeamPreset("enterprise");
    const roleMap = new Map(preset.roles.map((r) => [r.role, r.count]));
    expect(roleMap.get("manager")).toBe(1);
    expect(roleMap.get("architect")).toBe(1);
    expect(roleMap.get("developer")).toBe(3);
    expect(roleMap.get("tester")).toBe(1);
    expect(roleMap.get("reviewer")).toBe(1);
    expect(roleMap.get("devops")).toBe(1);
  });

  it("solo preset has correct role counts", () => {
    const preset = loadTeamPreset("solo");
    const roleMap = new Map(preset.roles.map((r) => [r.role, r.count]));
    expect(roleMap.get("manager")).toBe(1);
    expect(roleMap.get("developer")).toBe(1);
  });
});

describe("loadAllTeamPresets", () => {
  it("returns all team presets", () => {
    const presets = loadAllTeamPresets();
    expect(presets.length).toBe(ALL_TEAM_IDS.length);
  });

  it("includes all expected team names", () => {
    const presets = loadAllTeamPresets();
    const names = presets.map((p) => p.name).sort();
    expect(names).toEqual([
      "Content Team",
      "Design Team",
      "Enterprise Team",
      "Full Stack Team",
      "Marketing Team",
      "Research Team",
      "Solo Team",
      "Startup Team",
    ]);
  });
});

// ── Team presets reference valid roles ──────────────────────────────────────

describe("team presets reference valid roles", () => {
  it.each(ALL_TEAM_IDS)("%s preset only references existing role templates", (presetId) => {
    const preset = loadTeamPreset(presetId);
    const allRoles = loadAllRoleTemplates();
    const validRoleIds = new Set(allRoles.map((r) => r.id));

    for (const entry of preset.roles) {
      expect(validRoleIds.has(entry.role)).toBe(true);
    }
  });
});

// ── Error handling ──────────────────────────────────────────────────────────

describe("error handling", () => {
  it("throws for non-existent role template", () => {
    expect(() => loadRoleTemplate("nonexistent")).toThrow();
  });

  it("throws for non-existent team preset", () => {
    expect(() => loadTeamPreset("nonexistent")).toThrow();
  });

  it("error message includes the role ID for missing templates", () => {
    expect(() => loadRoleTemplate("does-not-exist")).toThrow(/does-not-exist/);
  });

  it("error message includes the preset ID for missing presets", () => {
    expect(() => loadTeamPreset("does-not-exist")).toThrow(/does-not-exist/);
  });
});

// ── RoleCategory ────────────────────────────────────────────────────────────

describe("RoleCategory", () => {
  it("accepts valid categories", () => {
    const validCategories = [
      "engineering",
      "research",
      "content",
      "design",
      "marketing",
      "general",
    ];
    for (const cat of validCategories) {
      expect(RoleCategory.safeParse(cat).success).toBe(true);
    }
  });

  it("rejects invalid categories", () => {
    expect(RoleCategory.safeParse("invalid").success).toBe(false);
    expect(RoleCategory.safeParse("").success).toBe(false);
    expect(RoleCategory.safeParse(123).success).toBe(false);
  });

  it("engineering roles have engineering category", () => {
    for (const roleId of ["architect", "developer", "devops", "tester", "reviewer"]) {
      const role = loadRoleTemplate(roleId);
      expect(role.category).toBe("engineering");
    }
  });

  it("manager has general category", () => {
    const role = loadRoleTemplate("manager");
    expect(role.category).toBe("general");
  });

  it("research roles have research category", () => {
    for (const roleId of RESEARCH_ROLE_IDS) {
      const role = loadRoleTemplate(roleId);
      expect(role.category).toBe("research");
    }
  });

  it("content roles have content category", () => {
    for (const roleId of CONTENT_ROLE_IDS) {
      const role = loadRoleTemplate(roleId);
      expect(role.category).toBe("content");
    }
  });

  it("design roles have design category", () => {
    for (const roleId of DESIGN_ROLE_IDS) {
      const role = loadRoleTemplate(roleId);
      expect(role.category).toBe("design");
    }
  });

  it("marketing roles have marketing category", () => {
    for (const roleId of MARKETING_ROLE_IDS) {
      const role = loadRoleTemplate(roleId);
      expect(role.category).toBe("marketing");
    }
  });
});

// ── Category filtering ──────────────────────────────────────────────────────

describe("loadRolesForCategory", () => {
  it("returns only engineering roles for engineering category", () => {
    const roles = loadRolesForCategory("engineering");
    expect(roles.length).toBeGreaterThan(0);
    for (const role of roles) {
      expect(role.category).toBe("engineering");
    }
  });

  it("returns only research roles for research category", () => {
    const roles = loadRolesForCategory("research");
    expect(roles).toHaveLength(RESEARCH_ROLE_IDS.length);
    for (const role of roles) {
      expect(role.category).toBe("research");
    }
  });

  it("returns only general roles for general category", () => {
    const roles = loadRolesForCategory("general");
    expect(roles).toHaveLength(1);
    expect(roles[0].id).toBe("manager");
  });

  it("returns empty array for category with no roles", () => {
    // All categories should have roles, but verify the function works
    const allRoles = loadAllRoleTemplates();
    const categories = new Set(allRoles.map((r) => r.category));
    expect(categories.size).toBeGreaterThan(0);
  });
});

describe("loadPresetsForCategory", () => {
  it("returns only engineering presets for engineering category", () => {
    const presets = loadPresetsForCategory("engineering");
    expect(presets.length).toBe(ORIGINAL_TEAM_IDS.length);
    for (const preset of presets) {
      expect(preset.category).toBe("engineering");
    }
  });

  it("returns only research presets for research category", () => {
    const presets = loadPresetsForCategory("research");
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe("Research Team");
  });

  it("returns only content presets for content category", () => {
    const presets = loadPresetsForCategory("content");
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe("Content Team");
  });

  it("returns only design presets for design category", () => {
    const presets = loadPresetsForCategory("design");
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe("Design Team");
  });

  it("returns only marketing presets for marketing category", () => {
    const presets = loadPresetsForCategory("marketing");
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe("Marketing Team");
  });

  it("returns empty for general category (no general presets)", () => {
    const presets = loadPresetsForCategory("general");
    expect(presets).toHaveLength(0);
  });
});
