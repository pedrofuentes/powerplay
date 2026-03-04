import { describe, it, expect, beforeEach } from "vitest";
import { TeamManager } from "../../src/team/manager.js";
import { DuplicateTeamNameError } from "../../src/errors.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { CreateTeamInput, MemberStatus } from "../../src/team/types.js";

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

/** Helper: builds a valid CreateTeamInput. */
function makeTeamInput(overrides: Partial<CreateTeamInput> = {}): CreateTeamInput {
  return {
    name: "Test Team",
    description: "A test team",
    manager: makeAgent({ id: "leader-1", name: "Leader" }),
    members: [
      {
        agent: makeAgent({ id: "dev-1", name: "Dev 1" }),
        status: "idle" as MemberStatus,
      },
    ],
    ...overrides,
  };
}

describe("TeamManager", () => {
  let manager: TeamManager;

  beforeEach(() => {
    manager = new TeamManager();
  });

  // ── CRUD lifecycle ────────────────────────────────────────────────

  describe("CRUD lifecycle", () => {
    it("creates a team and retrieves it by id", () => {
      const team = manager.createTeam(makeTeamInput());
      expect(team.id).toBeDefined();
      expect(team.name).toBe("Test Team");
      expect(team.createdAt).toBeInstanceOf(Date);
      expect(team.updatedAt).toBeInstanceOf(Date);

      const retrieved = manager.getTeam(team.id);
      expect(retrieved).toEqual(team);
    });

    it("lists all teams", () => {
      manager.createTeam(makeTeamInput({ name: "Team A" }));
      manager.createTeam(makeTeamInput({ name: "Team B" }));

      const teams = manager.listTeams();
      expect(teams).toHaveLength(2);
      expect(teams.map((t) => t.name).sort()).toEqual(["Team A", "Team B"]);
    });

    it("updates a team", () => {
      const team = manager.createTeam(makeTeamInput());
      const updated = manager.updateTeam(team.id, {
        name: "Updated Team",
        description: "Updated description",
      });

      expect(updated.name).toBe("Updated Team");
      expect(updated.description).toBe("Updated description");
      expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(team.updatedAt.getTime());
      expect(updated.createdAt).toEqual(team.createdAt);
    });

    it("deletes a team via disband", () => {
      const team = manager.createTeam(makeTeamInput());
      expect(manager.size).toBe(1);

      const result = manager.disbandTeam(team.id);
      expect(result).toBe(true);
      expect(manager.size).toBe(0);
      expect(manager.getTeam(team.id)).toBeUndefined();
    });

    it("reports correct size", () => {
      expect(manager.size).toBe(0);
      const t1 = manager.createTeam(makeTeamInput({ name: "T1" }));
      expect(manager.size).toBe(1);
      manager.createTeam(makeTeamInput({ name: "T2" }));
      expect(manager.size).toBe(2);
      manager.disbandTeam(t1.id);
      expect(manager.size).toBe(1);
    });

    it("clears all teams", () => {
      manager.createTeam(makeTeamInput({ name: "T1" }));
      manager.createTeam(makeTeamInput({ name: "T2" }));
      expect(manager.size).toBe(2);

      manager.clear();
      expect(manager.size).toBe(0);
      expect(manager.listTeams()).toEqual([]);
    });
  });

  // ── Add/remove members ────────────────────────────────────────────

  describe("add/remove members", () => {
    it("adds a member to an existing team", () => {
      const team = manager.createTeam(makeTeamInput());
      const newAgent = makeAgent({ id: "dev-2", name: "Dev 2" });

      const updated = manager.addMember(team.id, newAgent);
      expect(updated.members).toHaveLength(2);
      expect(updated.members[1].agent.id).toBe("dev-2");
      expect(updated.members[1].status).toBe("idle");
    });

    it("removes a member from a team", () => {
      const team = manager.createTeam(makeTeamInput());
      expect(team.members).toHaveLength(1);

      const updated = manager.removeMember(team.id, "dev-1");
      expect(updated.members).toHaveLength(0);
    });

    it("throws when adding a duplicate member", () => {
      const team = manager.createTeam(makeTeamInput());
      const dupAgent = makeAgent({ id: "dev-1", name: "Dup Dev" });

      expect(() => manager.addMember(team.id, dupAgent)).toThrow(
        'Member with agent id "dev-1" already exists',
      );
    });

    it("throws when adding a member whose id matches the manager", () => {
      const team = manager.createTeam(makeTeamInput());
      const dupLeader = makeAgent({ id: "leader-1", name: "Dup Leader" });

      expect(() => manager.addMember(team.id, dupLeader)).toThrow(
        'Agent "leader-1" is already the team manager',
      );
    });

    it("throws when removing a non-existent member", () => {
      const team = manager.createTeam(makeTeamInput());

      expect(() => manager.removeMember(team.id, "nonexistent")).toThrow(
        'Member with agent id "nonexistent" not found',
      );
    });
  });

  // ── Set member status and task ────────────────────────────────────

  describe("set member status and task", () => {
    it("sets the status of a member", () => {
      const team = manager.createTeam(makeTeamInput());

      const updated = manager.setMemberStatus(team.id, "dev-1", "busy");
      expect(updated.members[0].status).toBe("busy");
    });

    it("cycles through all member statuses", () => {
      const team = manager.createTeam(makeTeamInput());
      const statuses: MemberStatus[] = ["active", "idle", "busy", "offline"];

      for (const status of statuses) {
        const updated = manager.setMemberStatus(team.id, "dev-1", status);
        expect(updated.members[0].status).toBe(status);
      }
    });

    it("sets a task on a member", () => {
      const team = manager.createTeam(makeTeamInput());

      const updated = manager.setMemberTask(team.id, "dev-1", "task-42");
      expect(updated.members[0].currentTask).toBe("task-42");
    });

    it("clears the task from a member", () => {
      const team = manager.createTeam(makeTeamInput());
      manager.setMemberTask(team.id, "dev-1", "task-42");

      const updated = manager.setMemberTask(team.id, "dev-1", undefined);
      expect(updated.members[0].currentTask).toBeUndefined();
    });

    it("throws when setting status of non-existent member", () => {
      const team = manager.createTeam(makeTeamInput());

      expect(() => manager.setMemberStatus(team.id, "ghost", "active")).toThrow(
        'Member with agent id "ghost" not found',
      );
    });

    it("throws when setting task on non-existent member", () => {
      const team = manager.createTeam(makeTeamInput());

      expect(() => manager.setMemberTask(team.id, "ghost", "task-1")).toThrow(
        'Member with agent id "ghost" not found',
      );
    });
  });

  // ── Find by name ──────────────────────────────────────────────────

  describe("findTeamByName", () => {
    it("finds a team by its exact name", () => {
      manager.createTeam(makeTeamInput({ name: "Alpha" }));
      manager.createTeam(makeTeamInput({ name: "Beta" }));

      const found = manager.findTeamByName("Beta");
      expect(found).toBeDefined();
      expect(found!.name).toBe("Beta");
    });

    it("returns undefined when name does not match", () => {
      manager.createTeam(makeTeamInput({ name: "Alpha" }));
      expect(manager.findTeamByName("Gamma")).toBeUndefined();
    });

    it("finds a team by name case-insensitively", () => {
      manager.createTeam(makeTeamInput({ name: "My Team" }));

      expect(manager.findTeamByName("my team")).toBeDefined();
      expect(manager.findTeamByName("MY TEAM")).toBeDefined();
      expect(manager.findTeamByName("My Team")).toBeDefined();
      expect(manager.findTeamByName("mY tEaM")).toBeDefined();
    });
  });

  // ── Disband team ──────────────────────────────────────────────────

  describe("disbandTeam", () => {
    it("removes the team from the manager", () => {
      const team = manager.createTeam(makeTeamInput());
      expect(manager.disbandTeam(team.id)).toBe(true);
      expect(manager.getTeam(team.id)).toBeUndefined();
      expect(manager.size).toBe(0);
    });

    it("throws when disbanding a non-existent team", () => {
      expect(() => manager.disbandTeam("nonexistent")).toThrow('Team "nonexistent" not found');
    });
  });

  // ── Error cases ───────────────────────────────────────────────────

  describe("error cases", () => {
    it("getTeamOrThrow throws for missing team", () => {
      expect(() => manager.getTeamOrThrow("missing")).toThrow('Team "missing" not found');
    });

    it("getTeam returns undefined for missing team", () => {
      expect(manager.getTeam("missing")).toBeUndefined();
    });

    it("updateTeam throws for missing team", () => {
      expect(() => manager.updateTeam("missing", { name: "New" })).toThrow(
        'Team "missing" not found',
      );
    });

    it("addMember throws for missing team", () => {
      expect(() => manager.addMember("missing", makeAgent({ id: "a-1" }))).toThrow(
        'Team "missing" not found',
      );
    });

    it("removeMember throws for missing team", () => {
      expect(() => manager.removeMember("missing", "a-1")).toThrow('Team "missing" not found');
    });

    it("setMemberStatus throws for missing team", () => {
      expect(() => manager.setMemberStatus("missing", "a-1", "active")).toThrow(
        'Team "missing" not found',
      );
    });

    it("setMemberTask throws for missing team", () => {
      expect(() => manager.setMemberTask("missing", "a-1", "task-1")).toThrow(
        'Team "missing" not found',
      );
    });
  });

  // ── Edge cases ────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("updates only the team name, preserving other fields", () => {
      const team = manager.createTeam(makeTeamInput());
      const updated = manager.updateTeam(team.id, { name: "Renamed Team" });

      expect(updated.name).toBe("Renamed Team");
      expect(updated.description).toBe(team.description);
      expect(updated.manager).toEqual(team.manager);
      expect(updated.members).toEqual(team.members);
    });

    it("updates only the description, preserving other fields", () => {
      const team = manager.createTeam(makeTeamInput());
      const updated = manager.updateTeam(team.id, { description: "New desc" });

      expect(updated.description).toBe("New desc");
      expect(updated.name).toBe(team.name);
      expect(updated.manager).toEqual(team.manager);
    });

    it("allows multiple teams with different names", () => {
      manager.createTeam(makeTeamInput({ name: "Team A" }));
      manager.createTeam(makeTeamInput({ name: "Team B" }));
      manager.createTeam(makeTeamInput({ name: "Team C" }));

      expect(manager.size).toBe(3);
      expect(
        manager
          .listTeams()
          .map((t) => t.name)
          .sort(),
      ).toEqual(["Team A", "Team B", "Team C"]);
    });

    it("preserves team id and createdAt across updates", () => {
      const team = manager.createTeam(makeTeamInput());
      const updated = manager.updateTeam(team.id, { name: "Changed" });

      expect(updated.id).toBe(team.id);
      expect(updated.createdAt).toEqual(team.createdAt);
    });
  });

  // ── Name uniqueness ──────────────────────────────────────────────

  describe("name uniqueness", () => {
    it("throws DuplicateTeamNameError when creating team with existing name", () => {
      manager.createTeam(makeTeamInput({ name: "Alpha" }));

      expect(() => manager.createTeam(makeTeamInput({ name: "Alpha" }))).toThrow(
        DuplicateTeamNameError,
      );
    });

    it("throws DuplicateTeamNameError when creating team with same name different case", () => {
      manager.createTeam(makeTeamInput({ name: "My Team" }));

      expect(() => manager.createTeam(makeTeamInput({ name: "my team" }))).toThrow(
        DuplicateTeamNameError,
      );
      expect(() => manager.createTeam(makeTeamInput({ name: "MY TEAM" }))).toThrow(
        DuplicateTeamNameError,
      );
    });

    it("throws DuplicateTeamNameError when renaming to an existing name (case-insensitive)", () => {
      manager.createTeam(makeTeamInput({ name: "Alpha" }));
      const beta = manager.createTeam(makeTeamInput({ name: "Beta" }));

      expect(() => manager.updateTeam(beta.id, { name: "alpha" })).toThrow(DuplicateTeamNameError);
    });

    it("allows renaming a team to a different casing of its own name", () => {
      const team = manager.createTeam(makeTeamInput({ name: "My Team" }));

      const updated = manager.updateTeam(team.id, { name: "MY TEAM" });
      expect(updated.name).toBe("MY TEAM");
    });

    it("includes attempted name in DuplicateTeamNameError", () => {
      manager.createTeam(makeTeamInput({ name: "Alpha" }));

      try {
        manager.createTeam(makeTeamInput({ name: "alpha" }));
        expect.fail("should have thrown");
      } catch (e) {
        expect(e).toBeInstanceOf(DuplicateTeamNameError);
        expect((e as DuplicateTeamNameError).attemptedName).toBe("alpha");
      }
    });
  });

  // ── Name trimming ──────────────────────────────────────────────

  describe("name trimming", () => {
    it("trims whitespace from team name on create", () => {
      const team = manager.createTeam(makeTeamInput({ name: "  Hello World  " }));
      expect(team.name).toBe("Hello World");
    });

    it("trims whitespace from team name on update", () => {
      const team = manager.createTeam(makeTeamInput({ name: "Alpha" }));
      const updated = manager.updateTeam(team.id, { name: "  Renamed  " });
      expect(updated.name).toBe("Renamed");
    });
  });
});
