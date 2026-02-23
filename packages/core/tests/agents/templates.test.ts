import { describe, it, expect } from "vitest";
import {
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadTeamPreset,
  loadAllTeamPresets,
} from "../../src/agents/templates/loader.js";
import { AgentRoleSchema, AgentDefinitionSchema } from "../../src/agents/types.js";

// ── Role template IDs ───────────────────────────────────────────────────────

const ROLE_IDS = ["leader", "architect", "developer", "tester", "reviewer", "devops"] as const;
const TEAM_IDS = ["startup", "enterprise", "solo"] as const;

// ── Individual role template loading ────────────────────────────────────────

describe("loadRoleTemplate", () => {
  it.each(ROLE_IDS)("loads the %s role template", (roleId) => {
    const role = loadRoleTemplate(roleId);
    expect(role).toBeDefined();
    expect(role.id).toBe(roleId);
    expect(role.title).toBeTruthy();
    expect(role.domain).toBeTruthy();
    expect(role.responsibilities.length).toBeGreaterThan(0);
    expect(role.systemPrompt).toBeTruthy();
  });

  it("leader has correct title and domain", () => {
    const role = loadRoleTemplate("leader");
    expect(role.title).toBe("Engineering Manager");
    expect(role.domain).toBe("leadership");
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
  it.each(ROLE_IDS)("validates %s against AgentRoleSchema", (roleId) => {
    const role = loadRoleTemplate(roleId);
    const result = AgentRoleSchema.safeParse(role);
    expect(result.success).toBe(true);
  });
});

// ── Load all role templates ─────────────────────────────────────────────────

describe("loadAllRoleTemplates", () => {
  it("returns all 6 role templates", () => {
    const roles = loadAllRoleTemplates();
    expect(roles).toHaveLength(6);
  });

  it("includes all expected role IDs", () => {
    const roles = loadAllRoleTemplates();
    const ids = roles.map((r) => r.id).sort();
    expect(ids).toEqual([...ROLE_IDS].sort());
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
    const leaderRole = loadRoleTemplate("leader");
    const leaderAgent = createAgentFromRole(leaderRole);
    expect(leaderAgent.model).toBe("claude-opus");

    const devRole = loadRoleTemplate("developer");
    const devAgent = createAgentFromRole(devRole);
    expect(devAgent.model).toBe("claude-sonnet");
  });

  it("includes skills from the template", () => {
    const role = loadRoleTemplate("leader");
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

  it.each(ROLE_IDS)("produces valid AgentDefinition for %s role", (roleId) => {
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
    expect(roleMap.get("leader")).toBe(1);
    expect(roleMap.get("architect")).toBe(1);
    expect(roleMap.get("developer")).toBe(2);
  });

  it("enterprise preset has correct role counts", () => {
    const preset = loadTeamPreset("enterprise");
    const roleMap = new Map(preset.roles.map((r) => [r.role, r.count]));
    expect(roleMap.get("leader")).toBe(1);
    expect(roleMap.get("architect")).toBe(1);
    expect(roleMap.get("developer")).toBe(3);
    expect(roleMap.get("tester")).toBe(1);
    expect(roleMap.get("reviewer")).toBe(1);
    expect(roleMap.get("devops")).toBe(1);
  });

  it("solo preset has correct role counts", () => {
    const preset = loadTeamPreset("solo");
    const roleMap = new Map(preset.roles.map((r) => [r.role, r.count]));
    expect(roleMap.get("leader")).toBe(1);
    expect(roleMap.get("developer")).toBe(1);
  });
});

describe("loadAllTeamPresets", () => {
  it("returns all 3 team presets", () => {
    const presets = loadAllTeamPresets();
    expect(presets).toHaveLength(3);
  });

  it("includes all expected team names", () => {
    const presets = loadAllTeamPresets();
    const names = presets.map((p) => p.name).sort();
    expect(names).toEqual(["Enterprise Team", "Solo Team", "Startup Team"]);
  });
});

// ── Team presets reference valid roles ──────────────────────────────────────

describe("team presets reference valid roles", () => {
  it.each(TEAM_IDS)("%s preset only references existing role templates", (presetId) => {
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
