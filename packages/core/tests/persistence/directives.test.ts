import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DirectiveStore } from "../../src/persistence/directives.js";
import type { Directive } from "../../src/persistence/directives.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeDirective(overrides: Partial<Directive> = {}): Directive {
  return {
    id: overrides.id ?? "dir-1",
    teamId: overrides.teamId ?? "team-1",
    content: overrides.content ?? "Always write tests",
    createdAt: overrides.createdAt ?? "2025-06-15T10:00:00.000Z",
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("DirectiveStore", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "directivestore-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── save / get round-trip ─────────────────────────────────────────────────

  it("should save and retrieve a directive by id", () => {
    const store = new DirectiveStore(tmpDir);
    const directive = makeDirective({ id: "d1", content: "Prioritize security" });

    store.save(directive);
    const loaded = store.get("d1");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("d1");
    expect(loaded!.teamId).toBe("team-1");
    expect(loaded!.content).toBe("Prioritize security");
    expect(loaded!.createdAt).toBe("2025-06-15T10:00:00.000Z");
  });

  it("should return null for non-existent directive", () => {
    const store = new DirectiveStore(tmpDir);
    expect(store.get("ghost")).toBeNull();
  });

  // ── list ──────────────────────────────────────────────────────────────────

  it("should list all directives", () => {
    const store = new DirectiveStore(tmpDir);
    store.save(makeDirective({ id: "d1" }));
    store.save(makeDirective({ id: "d2" }));
    store.save(makeDirective({ id: "d3" }));

    expect(store.list()).toHaveLength(3);
  });

  it("should return empty list when no directives exist", () => {
    const store = new DirectiveStore(tmpDir);
    expect(store.list()).toEqual([]);
  });

  // ── listByTeam ────────────────────────────────────────────────────────────

  it("should filter directives by teamId", () => {
    const store = new DirectiveStore(tmpDir);
    store.save(makeDirective({ id: "d1", teamId: "team-a" }));
    store.save(makeDirective({ id: "d2", teamId: "team-b" }));
    store.save(makeDirective({ id: "d3", teamId: "team-a" }));
    store.save(makeDirective({ id: "d4", teamId: "team-c" }));

    const teamA = store.listByTeam("team-a");
    expect(teamA).toHaveLength(2);
    expect(teamA.map((d) => d.id).sort()).toEqual(["d1", "d3"]);
  });

  it("should return empty array when no directives match teamId", () => {
    const store = new DirectiveStore(tmpDir);
    store.save(makeDirective({ id: "d1", teamId: "team-x" }));

    expect(store.listByTeam("team-z")).toEqual([]);
  });

  // ── delete ────────────────────────────────────────────────────────────────

  it("should delete a directive", () => {
    const store = new DirectiveStore(tmpDir);
    store.save(makeDirective({ id: "del-me" }));

    expect(store.delete("del-me")).toBe(true);
    expect(store.get("del-me")).toBeNull();
  });

  it("should return false when deleting a non-existent directive", () => {
    const store = new DirectiveStore(tmpDir);
    expect(store.delete("ghost")).toBe(false);
  });

  // ── clear ─────────────────────────────────────────────────────────────────

  it("should clear all directives", () => {
    const store = new DirectiveStore(tmpDir);
    store.save(makeDirective({ id: "d1" }));
    store.save(makeDirective({ id: "d2" }));

    store.clear();
    expect(store.list()).toEqual([]);
  });

  // ── overwrite ─────────────────────────────────────────────────────────────

  it("should overwrite a directive when saved with the same id", () => {
    const store = new DirectiveStore(tmpDir);
    store.save(makeDirective({ id: "d1", content: "Original" }));
    store.save(makeDirective({ id: "d1", content: "Updated" }));

    const loaded = store.get("d1");
    expect(loaded!.content).toBe("Updated");
  });
});
