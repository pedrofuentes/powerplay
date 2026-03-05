import { describe, it, expect } from "vitest";
import { TeamBuilder } from "../../src/team/builder.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { MemberStatus } from "../../src/team/types.js";

/** Helper: builds a valid AgentDefinition for testing. */
function makeAgent(overrides: Partial<AgentDefinition> & { id: string }): AgentDefinition {
  return {
    name: "test-agent",
    role: {
      id: "role-dev",
      title: "Developer",
      domain: "engineering",
      responsibilities: ["write code"],
      systemPrompt: "You are a developer agent.",
    },
    skills: [{ name: "typescript", level: "senior", description: "TS expertise" }],
    personality: "Helpful",
    tools: ["read_file"],
    model: "claude-sonnet" as const,
    ...overrides,
  };
}

describe("TeamBuilder", () => {
  // ── Fluent builder ──────────────────────────────────────────────────

  describe("fluent builder", () => {
    it("builds a team with name, description, leader, and members", () => {
      const leader = makeAgent({ id: "leader-1", name: "Leader" });
      const dev = makeAgent({ id: "dev-1", name: "Developer" });

      const team = new TeamBuilder()
        .setName("Alpha Team")
        .setDescription("The alpha team")
        .setManager(leader)
        .addMember(dev)
        .build();

      expect(team.id).toBeDefined();
      expect(team.id.length).toBeGreaterThan(0);
      expect(team.name).toBe("Alpha Team");
      expect(team.description).toBe("The alpha team");
      expect(team.manager.id).toBe("leader-1");
      expect(team.members).toHaveLength(1);
      expect(team.members[0].agent.id).toBe("dev-1");
      expect(team.members[0].status).toBe("idle");
      expect(team.createdAt).toBeInstanceOf(Date);
      expect(team.updatedAt).toBeInstanceOf(Date);
    });

    it("returns this from each setter for chaining", () => {
      const builder = new TeamBuilder();
      const leader = makeAgent({ id: "leader-1" });

      expect(builder.setName("name")).toBe(builder);
      expect(builder.setDescription("desc")).toBe(builder);
      expect(builder.setManager(leader)).toBe(builder);
      expect(builder.addMember(makeAgent({ id: "m-1" }))).toBe(builder);
      expect(builder.setNamingStrategy("phonetic")).toBe(builder);
    });

    it("defaults namingStrategy to role-title", () => {
      const leader = makeAgent({ id: "leader-1", name: "Leader" });
      const team = new TeamBuilder().setName("Team").setDescription("").setManager(leader).build();

      expect(team.namingStrategy).toBe("role-title");
    });

    it("sets custom namingStrategy", () => {
      const leader = makeAgent({ id: "leader-1", name: "Leader" });
      const team = new TeamBuilder()
        .setName("Team")
        .setDescription("")
        .setManager(leader)
        .setNamingStrategy("celestial")
        .build();

      expect(team.namingStrategy).toBe("celestial");
    });

    it("allows setting a custom member status", () => {
      const leader = makeAgent({ id: "leader-1" });
      const dev = makeAgent({ id: "dev-1" });

      const team = new TeamBuilder()
        .setName("Team")
        .setDescription("")
        .setManager(leader)
        .addMember(dev, "active" as MemberStatus)
        .build();

      expect(team.members[0].status).toBe("active");
    });
  });

  // ── Build without manager ────────────────────────────────────────────

  describe("build without manager", () => {
    it("throws when building without a manager", () => {
      const builder = new TeamBuilder().setName("No Manager Team").setDescription("desc");

      expect(() => builder.build()).toThrow("Team must have a manager");
    });
  });

  // ── Build without name ──────────────────────────────────────────────

  describe("build without name", () => {
    it("throws when building without a name", () => {
      const leader = makeAgent({ id: "leader-1" });
      const builder = new TeamBuilder().setDescription("desc").setManager(leader);

      expect(() => builder.build()).toThrow("Team must have a name");
    });
  });

  // ── Remove member ──────────────────────────────────────────────────

  describe("removeMember", () => {
    it("removes an existing member by agent id", () => {
      const leader = makeAgent({ id: "leader-1" });
      const m1 = makeAgent({ id: "m-1" });
      const m2 = makeAgent({ id: "m-2" });

      const team = new TeamBuilder()
        .setName("Team")
        .setDescription("")
        .setManager(leader)
        .addMember(m1)
        .addMember(m2)
        .removeMember("m-1")
        .build();

      expect(team.members).toHaveLength(1);
      expect(team.members[0].agent.id).toBe("m-2");
    });

    it("throws when removing a non-existent member", () => {
      const builder = new TeamBuilder();
      expect(() => builder.removeMember("nonexistent")).toThrow(
        'Member with agent id "nonexistent" not found',
      );
    });
  });

  // ── fromAgents static method ───────────────────────────────────────

  describe("fromAgents", () => {
    it("creates a team from a manager and an array of agents", () => {
      const leader = makeAgent({ id: "leader-1", name: "Leader" });
      const devs = [
        makeAgent({ id: "dev-1", name: "Dev 1" }),
        makeAgent({ id: "dev-2", name: "Dev 2" }),
      ];

      const team = TeamBuilder.fromAgents("Quick Team", "Built quickly", leader, devs);

      expect(team.name).toBe("Quick Team");
      expect(team.description).toBe("Built quickly");
      expect(team.manager.id).toBe("leader-1");
      expect(team.members).toHaveLength(2);
      expect(team.members[0].agent.id).toBe("dev-1");
      expect(team.members[1].agent.id).toBe("dev-2");
    });

    it("creates a team with no members via fromAgents", () => {
      const leader = makeAgent({ id: "leader-1" });

      const team = TeamBuilder.fromAgents("Solo Team", "Solo manager", leader, []);

      expect(team.members).toHaveLength(0);
      expect(team.manager.id).toBe("leader-1");
    });
  });

  // ── Duplicate member IDs ──────────────────────────────────────────

  describe("duplicate member IDs", () => {
    it("throws when adding a member with a duplicate agent id", () => {
      const leader = makeAgent({ id: "leader-1" });
      const agent = makeAgent({ id: "dup-1" });

      const builder = new TeamBuilder()
        .setName("Team")
        .setDescription("")
        .setManager(leader)
        .addMember(agent);

      expect(() => builder.addMember(makeAgent({ id: "dup-1" }))).toThrow(
        'Member with agent id "dup-1" already exists in the team',
      );
    });

    it("throws when adding a member whose id matches the manager", () => {
      const leader = makeAgent({ id: "leader-1" });

      const builder = new TeamBuilder().setName("Team").setDescription("").setManager(leader);

      expect(() => builder.addMember(makeAgent({ id: "leader-1" }))).toThrow(
        'Agent "leader-1" is already the team manager',
      );
    });

    it("throws when fromAgents receives duplicate member ids", () => {
      const leader = makeAgent({ id: "leader-1" });
      const dupes = [makeAgent({ id: "d-1" }), makeAgent({ id: "d-1" })];

      expect(() => TeamBuilder.fromAgents("Team", "desc", leader, dupes)).toThrow(
        'Member with agent id "d-1" already exists in the team',
      );
    });
  });

  // ── Empty team (leader only) ──────────────────────────────────────

  describe("empty team (manager only)", () => {
    it("successfully builds a team with a manager and no members", () => {
      const leader = makeAgent({ id: "leader-1", name: "Solo Manager" });

      const team = new TeamBuilder()
        .setName("Solo Team")
        .setDescription("Just the manager")
        .setManager(leader)
        .build();

      expect(team.manager.id).toBe("leader-1");
      expect(team.members).toHaveLength(0);
      expect(team.name).toBe("Solo Team");
    });
  });

  // ── Whitespace-only name validation ──────────────────────────────────

  describe("whitespace-only names", () => {
    it("throws when building with a whitespace-only name", () => {
      const leader = makeAgent({ id: "leader-1" });
      const builder = new TeamBuilder().setName("   ").setDescription("desc").setManager(leader);

      expect(() => builder.build()).toThrow();
    });

    it("throws when building with a tab-only name", () => {
      const leader = makeAgent({ id: "leader-1" });
      const builder = new TeamBuilder().setName("\t\n").setDescription("desc").setManager(leader);

      expect(() => builder.build()).toThrow();
    });

    it("throws when fromAgents receives a whitespace-only name", () => {
      const leader = makeAgent({ id: "leader-1" });
      expect(() => TeamBuilder.fromAgents("   ", "desc", leader, [])).toThrow();
    });
  });

  // ── Name auto-trimming ──────────────────────────────────────────────

  describe("name auto-trimming", () => {
    it("trims leading and trailing whitespace from team name", () => {
      const leader = makeAgent({ id: "leader-1" });
      const team = new TeamBuilder()
        .setName("  Alpha Team  ")
        .setDescription("desc")
        .setManager(leader)
        .build();

      expect(team.name).toBe("Alpha Team");
    });

    it("trims name when using fromAgents", () => {
      const leader = makeAgent({ id: "leader-1" });
      const team = TeamBuilder.fromAgents("  Quick Team  ", "desc", leader, []);

      expect(team.name).toBe("Quick Team");
    });
  });
});
