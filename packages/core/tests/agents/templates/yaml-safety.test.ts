import { describe, it, expect } from "vitest";
import YAML from "yaml";
import {
  loadRoleTemplate,
  loadAllRoleTemplates,
  loadAllTeamPresets,
  SAFE_YAML_OPTIONS,
} from "../../../src/agents/templates/loader.js";
import { AgentRoleSchema } from "../../../src/agents/types.js";

// ── YAML safety tests ──────────────────────────────────────────────────────

describe("YAML safe parsing", () => {
  describe("SAFE_YAML_OPTIONS", () => {
    it("exports maxAliasCount set to 100", () => {
      expect(SAFE_YAML_OPTIONS).toBeDefined();
      expect(SAFE_YAML_OPTIONS.maxAliasCount).toBe(100);
    });
  });

  describe("alias bomb protection", () => {
    it("throws on YAML with excessive aliases (billion laughs style)", () => {
      // Build a YAML bomb: each level references the previous 10 times
      const lines = ["a: &a x"];
      for (let i = 1; i <= 9; i++) {
        const prev = i === 1 ? "a" : `b${i - 1}`;
        const refs = Array(10).fill(`*${prev}`).join(", ");
        lines.push(`b${i}: &b${i} [${refs}]`);
      }
      const bomb = lines.join("\n");

      expect(() => YAML.parse(bomb, SAFE_YAML_OPTIONS)).toThrow(/alias count/i);
    });

    it("allows YAML with moderate alias usage", () => {
      const yaml = `
shared: &shared claude-sonnet

agent1:
  model: *shared

agent2:
  model: *shared
`;
      const result = YAML.parse(yaml, SAFE_YAML_OPTIONS) as Record<string, unknown>;
      expect((result.agent1 as Record<string, unknown>).model).toBe("claude-sonnet");
      expect((result.agent2 as Record<string, unknown>).model).toBe("claude-sonnet");
    });
  });

  describe("normal templates load correctly", () => {
    it("loads the developer role template", () => {
      const role = loadRoleTemplate("developer");
      expect(role.id).toBe("developer");
      expect(role.title).toBeDefined();
      expect(role.domain).toBeDefined();
      expect(role.responsibilities.length).toBeGreaterThan(0);
    });

    it("loads all role templates without error", () => {
      const roles = loadAllRoleTemplates();
      expect(roles.length).toBeGreaterThanOrEqual(6);
      for (const role of roles) {
        expect(role.id).toBeDefined();
        expect(role.systemPrompt).toBeDefined();
      }
    });

    it("loads a team preset", () => {
      const presets = loadAllTeamPresets();
      expect(presets.length).toBeGreaterThan(0);
      for (const preset of presets) {
        expect(preset.name).toBeDefined();
        expect(preset.roles.length).toBeGreaterThan(0);
      }
    });
  });

  describe("Zod schema rejection", () => {
    it("rejects role YAML missing required fields", () => {
      const malformed = { id: "test" }; // missing title, domain, etc.
      expect(() => AgentRoleSchema.parse(malformed)).toThrow();
    });

    it("rejects role YAML with wrong field types", () => {
      const badTypes = {
        id: 123,
        title: true,
        domain: null,
        responsibilities: "not-an-array",
        systemPrompt: 42,
      };
      expect(() => AgentRoleSchema.parse(badTypes)).toThrow();
    });
  });
});
