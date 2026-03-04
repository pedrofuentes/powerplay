import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { TeamStore } from "../../src/persistence/teams.js";
import { DuplicateTeamNameError } from "../../src/errors.js";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeAgent(overrides: Partial<AgentDefinition> = {}): AgentDefinition {
  return {
    id: overrides.id ?? "agent-1",
    name: overrides.name ?? "Test Agent",
    role: {
      id: "role-1",
      title: "Developer",
      domain: "backend",
      responsibilities: ["write code"],
      systemPrompt: "You are a developer.",
    },
    skills: [{ name: "TypeScript", level: "senior", description: "TS dev" }],
    personality: "Helpful and precise",
    tools: ["read", "write"],
    model: "claude-sonnet",
    ...overrides,
  };
}

function makeTeam(overrides: Partial<TeamConfig> = {}): TeamConfig {
  return {
    id: overrides.id ?? "team-1",
    name: overrides.name ?? "Test Team",
    description: overrides.description ?? "A test team",
    manager: overrides.manager ?? makeAgent({ id: "manager-1", name: "Manager" }),
    members: overrides.members ?? [
      {
        agent: makeAgent({ id: "member-1", name: "Member 1" }),
        status: "idle",
      },
    ],
    createdAt: overrides.createdAt ?? new Date("2025-06-01T10:00:00.000Z"),
    updatedAt: overrides.updatedAt ?? new Date("2025-06-01T12:00:00.000Z"),
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("TeamStore", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "teamstore-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── save / get round-trip ─────────────────────────────────────────────────

  it("should save and get a team with full TeamConfig including Dates", () => {
    const store = new TeamStore(tmpDir);
    const team = makeTeam({ id: "team-1", name: "Alpha" });

    store.save(team);
    const loaded = store.get("team-1")!;

    expect(loaded).not.toBeNull();
    expect(loaded.id).toBe("team-1");
    expect(loaded.name).toBe("Alpha");
    expect(loaded.description).toBe(team.description);
    expect(loaded.manager.id).toBe(team.manager.id);
    expect(loaded.manager.name).toBe(team.manager.name);
    expect(loaded.members).toHaveLength(1);
    expect(loaded.members[0]!.agent.id).toBe("member-1");
    expect(loaded.members[0]!.status).toBe("idle");
    expect(loaded.createdAt).toBeInstanceOf(Date);
    expect(loaded.updatedAt).toBeInstanceOf(Date);
    expect(loaded.createdAt.toISOString()).toBe("2025-06-01T10:00:00.000Z");
    expect(loaded.updatedAt.toISOString()).toBe("2025-06-01T12:00:00.000Z");
  });

  // ── findByName ────────────────────────────────────────────────────────────

  it("should find a team by name", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Alpha" }));
    store.save(makeTeam({ id: "t2", name: "Bravo" }));
    store.save(makeTeam({ id: "t3", name: "Charlie" }));

    const found = store.findByName("Bravo");
    expect(found).not.toBeNull();
    expect(found!.id).toBe("t2");
  });

  it("should find a team by name case-insensitively", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Alpha Team" }));

    expect(store.findByName("alpha team")).not.toBeNull();
    expect(store.findByName("ALPHA TEAM")).not.toBeNull();
    expect(store.findByName("Alpha Team")).not.toBeNull();
    expect(store.findByName("aLpHa TeAm")).not.toBeNull();
  });

  it("should return null when name is not found", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Alpha" }));

    expect(store.findByName("NonExistent")).toBeNull();
  });

  // ── list ──────────────────────────────────────────────────────────────────

  it("should list all teams", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Team One" }));
    store.save(makeTeam({ id: "t2", name: "Team Two" }));

    const all = store.list();
    expect(all).toHaveLength(2);

    const ids = all.map((t) => t.id).sort();
    expect(ids).toEqual(["t1", "t2"]);
  });

  it("should return empty list when no teams exist", () => {
    const store = new TeamStore(tmpDir);
    expect(store.list()).toEqual([]);
  });

  // ── delete ────────────────────────────────────────────────────────────────

  it("should delete a team", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "del-me" }));

    expect(store.delete("del-me")).toBe(true);
    expect(store.get("del-me")).toBeNull();
  });

  it("should return false when deleting a non-existent team", () => {
    const store = new TeamStore(tmpDir);
    expect(store.delete("ghost")).toBe(false);
  });

  // ── exists ────────────────────────────────────────────────────────────────

  it("should report existence correctly", () => {
    const store = new TeamStore(tmpDir);
    expect(store.exists("t1")).toBe(false);

    store.save(makeTeam({ id: "t1" }));
    expect(store.exists("t1")).toBe(true);
  });

  // ── clear ─────────────────────────────────────────────────────────────────

  it("should clear all teams", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Team One" }));
    store.save(makeTeam({ id: "t2", name: "Team Two" }));

    store.clear();
    expect(store.list()).toEqual([]);
  });

  // ── Date fields preserved ─────────────────────────────────────────────────

  it("should preserve Date fields through save/get", () => {
    const store = new TeamStore(tmpDir);
    const created = new Date("2025-03-10T08:00:00.000Z");
    const updated = new Date("2025-03-10T09:00:00.000Z");
    const team = makeTeam({
      id: "dates",
      createdAt: created,
      updatedAt: updated,
    });

    store.save(team);
    const loaded = store.get("dates")!;

    expect(loaded.createdAt).toBeInstanceOf(Date);
    expect(loaded.updatedAt).toBeInstanceOf(Date);
    expect(loaded.createdAt.toISOString()).toBe("2025-03-10T08:00:00.000Z");
    expect(loaded.updatedAt.toISOString()).toBe("2025-03-10T09:00:00.000Z");
  });

  // ── complex nested structure preserved ────────────────────────────────────

  it("should preserve deeply nested agent definitions", () => {
    const store = new TeamStore(tmpDir);
    const mgr = makeAgent({
      id: "lead",
      name: "Lead Agent",
      skills: [
        {
          name: "Architecture",
          level: "principal",
          description: "System design",
        },
        { name: "TypeScript", level: "staff", description: "TS expert" },
      ],
      tools: ["read", "write", "bash", "search"],
    });
    const team = makeTeam({
      id: "complex",
      manager: mgr,
      members: [
        {
          agent: makeAgent({ id: "m1" }),
          status: "active",
          currentTask: "task-1",
        },
        { agent: makeAgent({ id: "m2" }), status: "busy" },
      ],
    });

    store.save(team);
    const loaded = store.get("complex")!;

    expect(loaded.manager.skills).toHaveLength(2);
    expect(loaded.manager.tools).toEqual(["read", "write", "bash", "search"]);
    expect(loaded.members).toHaveLength(2);
    expect(loaded.members[0]!.status).toBe("active");
    expect(loaded.members[0]!.currentTask).toBe("task-1");
    expect(loaded.members[1]!.status).toBe("busy");
  });

  // ── integration: overwrite ────────────────────────────────────────────────

  it("should overwrite a team when saved with the same id", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "upd", name: "Original" }));
    store.save(makeTeam({ id: "upd", name: "Updated" }));

    const loaded = store.get("upd")!;
    expect(loaded.name).toBe("Updated");
  });

  // ── name uniqueness on save ───────────────────────────────────────────────

  it("should throw DuplicateTeamNameError when saving a new team with a conflicting name", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Alpha" }));

    expect(() => store.save(makeTeam({ id: "t2", name: "Alpha" }))).toThrow(DuplicateTeamNameError);
  });

  it("should throw DuplicateTeamNameError for case-insensitive name collision on save", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "My Team" }));

    expect(() => store.save(makeTeam({ id: "t2", name: "my team" }))).toThrow(
      DuplicateTeamNameError,
    );
    expect(() => store.save(makeTeam({ id: "t3", name: "MY TEAM" }))).toThrow(
      DuplicateTeamNameError,
    );
  });

  it("should allow saving the same team id with a different name", () => {
    const store = new TeamStore(tmpDir);
    store.save(makeTeam({ id: "t1", name: "Original" }));
    store.save(makeTeam({ id: "t1", name: "Renamed" }));

    const loaded = store.get("t1")!;
    expect(loaded.name).toBe("Renamed");
  });
});
