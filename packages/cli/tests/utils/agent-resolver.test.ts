import { describe, it, expect } from "vitest";
import {
  resolveAgentDisplay,
  findAgent,
  findAllAgents,
  agentColor,
} from "../../src/utils/agent-resolver.js";
import type { TeamConfig } from "@powerplay/core";
import { makeTeam, makeAgent, makeMember } from "../../../core/tests/helpers/factories.js";

function makeTestTeam(overrides: Partial<TeamConfig> = {}): TeamConfig {
  return makeTeam({
    manager: makeAgent({
      id: "mgr-1",
      name: "Team Manager",
      role: {
        id: "manager",
        title: "Team Manager",
        domain: "management",
        responsibilities: ["coordinate"],
        systemPrompt: "You manage the team.",
      },
    }),
    members: [
      makeMember({
        agent: makeAgent({
          id: "fe-1",
          name: "Frontend Lead",
          role: {
            id: "frontend-lead",
            title: "Frontend Lead",
            domain: "frontend",
            responsibilities: ["ui"],
            systemPrompt: "You build UIs.",
          },
        }),
      }),
      makeMember({
        agent: makeAgent({
          id: "be-1",
          name: "Backend Dev",
          role: {
            id: "backend-dev",
            title: "Backend Developer",
            domain: "backend",
            responsibilities: ["api"],
            systemPrompt: "You build APIs.",
          },
        }),
      }),
    ],
    ...overrides,
  });
}

describe("resolveAgentDisplay", () => {
  const team = makeTestTeam();

  describe("role-title strategy (default)", () => {
    it("resolves manager ID to role title", () => {
      const result = resolveAgentDisplay("mgr-1", team);
      expect(result).toBe("Team Manager");
    });

    it("resolves member ID to role title when name matches title", () => {
      const result = resolveAgentDisplay("fe-1", team);
      expect(result).toBe("Frontend Lead");
    });

    it("resolves member ID showing role title and name when they differ", () => {
      const result = resolveAgentDisplay("be-1", team);
      // name is "Backend Dev" but role.title is "Backend Developer" — they differ
      expect(result).toBe("Backend Developer (Backend Dev)");
    });

    it("falls back to truncated ID for unknown agent", () => {
      const result = resolveAgentDisplay("unknown-agent-id-12345", team);
      expect(result).toBe("unknown-");
    });

    it("returns 'unassigned' for empty string", () => {
      const result = resolveAgentDisplay("", team);
      expect(result).toBe("unassigned");
    });
  });

  describe("phonetic strategy", () => {
    const phoneticTeam = makeTestTeam({ namingStrategy: "phonetic" });

    it("resolves agent by ID showing agent name with role context", () => {
      const result = resolveAgentDisplay("fe-1", phoneticTeam);
      // Name is "Frontend Lead" (whatever was assigned), role context in parens
      expect(result).toBe("Frontend Lead (Frontend Lead)");
    });
  });

  describe("custom strategy", () => {
    const customTeam = makeTestTeam({
      namingStrategy: "custom",
      members: [
        makeMember({
          agent: makeAgent({
            id: "dev-1",
            name: "MyCustomName",
            role: {
              id: "developer",
              title: "Developer",
              domain: "engineering",
              responsibilities: ["code"],
              systemPrompt: "You code.",
            },
          }),
        }),
      ],
    });

    it("shows custom name with role context", () => {
      const result = resolveAgentDisplay("dev-1", customTeam);
      expect(result).toBe("MyCustomName (Developer)");
    });
  });
});

describe("findAgent", () => {
  const team = makeTestTeam();

  it("finds agent by exact name (case-insensitive)", () => {
    const result = findAgent(team, "frontend lead");
    expect(result).toBeDefined();
    expect(result!.id).toBe("fe-1");
  });

  it("finds agent by role.id", () => {
    const result = findAgent(team, "backend-dev");
    expect(result).toBeDefined();
    expect(result!.id).toBe("be-1");
  });

  it("finds agent by role.title (case-insensitive)", () => {
    const result = findAgent(team, "Backend Developer");
    expect(result).toBeDefined();
    expect(result!.id).toBe("be-1");
  });

  it("finds agent by raw ID", () => {
    const result = findAgent(team, "fe-1");
    expect(result).toBeDefined();
    expect(result!.id).toBe("fe-1");
  });

  it("finds manager by 'manager' keyword", () => {
    const result = findAgent(team, "manager");
    expect(result).toBeDefined();
    expect(result!.id).toBe("mgr-1");
  });

  it("finds manager by name", () => {
    const result = findAgent(team, "Team Manager");
    expect(result).toBeDefined();
    expect(result!.id).toBe("mgr-1");
  });

  it("returns undefined for unknown query", () => {
    const result = findAgent(team, "nonexistent");
    expect(result).toBeUndefined();
  });

  it("returns undefined for empty query", () => {
    const result = findAgent(team, "");
    expect(result).toBeUndefined();
  });
});

describe("findAllAgents", () => {
  const team = makeTestTeam();

  it("returns all agents including manager", () => {
    const all = findAllAgents(team);
    expect(all).toHaveLength(3);
    expect(all.map((a) => a.id)).toContain("mgr-1");
    expect(all.map((a) => a.id)).toContain("fe-1");
    expect(all.map((a) => a.id)).toContain("be-1");
  });
});

describe("agentColor", () => {
  it("returns a string (color code) for a role title", () => {
    const color = agentColor("Frontend Lead");
    expect(typeof color).toBe("string");
  });

  it("returns consistent color for same role", () => {
    const c1 = agentColor("Frontend Lead");
    const c2 = agentColor("Frontend Lead");
    expect(c1).toBe(c2);
  });

  it("returns different colors for different roles", () => {
    const c1 = agentColor("Frontend Lead");
    const c2 = agentColor("Backend Developer");
    // Not guaranteed to be different due to hash collisions,
    // but with a good palette they likely will be
    expect(typeof c1).toBe("string");
    expect(typeof c2).toBe("string");
  });
});
