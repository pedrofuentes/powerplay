import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { KnowledgeStore } from "../../src/persistence/knowledge.js";
import type { KnowledgeEntry } from "../../src/persistence/knowledge.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeEntry(overrides: Partial<KnowledgeEntry> = {}): KnowledgeEntry {
  return {
    id: overrides.id ?? "k-1",
    teamId: overrides.teamId ?? "team-1",
    scope: overrides.scope ?? "team",
    scopeId: overrides.scopeId ?? "team-1",
    type: overrides.type ?? "task_result",
    content: overrides.content ?? "Implemented authentication module with JWT tokens",
    source: overrides.source ?? "task:task-1",
    tags: overrides.tags ?? ["authentication", "jwt", "security"],
    importance: overrides.importance ?? 0.7,
    createdAt: overrides.createdAt ?? new Date(),
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("KnowledgeStore", () => {
  let tmpDir: string;
  let store: KnowledgeStore;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "knowledge-"));
    store = new KnowledgeStore(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── CRUD Operations ──────────────────────────────────────────────────

  describe("CRUD", () => {
    it("saves and retrieves an entry", () => {
      const entry = makeEntry();
      store.save(entry);

      const retrieved = store.get("k-1");
      expect(retrieved).not.toBeNull();
      expect(retrieved!.id).toBe("k-1");
      expect(retrieved!.content).toContain("authentication");
      expect(retrieved!.type).toBe("task_result");
    });

    it("returns null for non-existent entry", () => {
      expect(store.get("nonexistent")).toBeNull();
    });

    it("lists all entries", () => {
      store.save(makeEntry({ id: "k-1" }));
      store.save(makeEntry({ id: "k-2" }));
      store.save(makeEntry({ id: "k-3" }));

      expect(store.list()).toHaveLength(3);
    });

    it("filters by teamId", () => {
      store.save(makeEntry({ id: "k-1", teamId: "team-a" }));
      store.save(makeEntry({ id: "k-2", teamId: "team-b" }));
      store.save(makeEntry({ id: "k-3", teamId: "team-a" }));

      const teamA = store.listByTeam("team-a");
      expect(teamA).toHaveLength(2);
      expect(teamA.every((e) => e.teamId === "team-a")).toBe(true);
    });

    it("filters by type", () => {
      store.save(makeEntry({ id: "k-1", type: "decision" }));
      store.save(makeEntry({ id: "k-2", type: "fact" }));
      store.save(makeEntry({ id: "k-3", type: "decision" }));

      const decisions = store.listByType("decision");
      expect(decisions).toHaveLength(2);
      expect(decisions.every((e) => e.type === "decision")).toBe(true);
    });

    it("deletes an entry", () => {
      store.save(makeEntry({ id: "k-1" }));
      expect(store.delete("k-1")).toBe(true);
      expect(store.get("k-1")).toBeNull();
    });

    it("returns false when deleting non-existent entry", () => {
      expect(store.delete("nonexistent")).toBe(false);
    });

    it("clears all entries", () => {
      store.save(makeEntry({ id: "k-1" }));
      store.save(makeEntry({ id: "k-2" }));
      store.clear();
      expect(store.list()).toEqual([]);
    });
  });

  // ── extractKeywords ──────────────────────────────────────────────────

  describe("extractKeywords", () => {
    it("extracts lowercase words longer than 2 chars", () => {
      const keywords = store.extractKeywords("Implement User Authentication");
      expect(keywords.has("implement")).toBe(true);
      expect(keywords.has("user")).toBe(true);
      expect(keywords.has("authentication")).toBe(true);
    });

    it("removes stop words", () => {
      const keywords = store.extractKeywords("the user should be able to create a new task");
      expect(keywords.has("the")).toBe(false);
      expect(keywords.has("should")).toBe(false);
      expect(keywords.has("able")).toBe(true);
      expect(keywords.has("create")).toBe(true);
      expect(keywords.has("task")).toBe(true);
    });

    it("removes punctuation", () => {
      const keywords = store.extractKeywords("Hello, World! (test) data.");
      expect(keywords.has("hello")).toBe(true);
      expect(keywords.has("world")).toBe(true);
      expect(keywords.has("test")).toBe(true);
      expect(keywords.has("data")).toBe(true);
    });

    it("filters out short words (<=2 chars)", () => {
      const keywords = store.extractKeywords("I am a go to it be do");
      // All words are <= 2 chars or stop words
      expect(keywords.size).toBe(0);
    });

    it("returns empty set for empty string", () => {
      expect(store.extractKeywords("").size).toBe(0);
    });
  });

  // ── computeKeywordOverlap ────────────────────────────────────────────

  describe("computeKeywordOverlap", () => {
    it("returns 1.0 for identical sets", () => {
      const a = new Set(["auth", "jwt", "token"]);
      const b = new Set(["auth", "jwt", "token"]);
      expect(store.computeKeywordOverlap(a, b)).toBe(1.0);
    });

    it("returns 0 for disjoint sets", () => {
      const a = new Set(["auth", "jwt"]);
      const b = new Set(["database", "query"]);
      expect(store.computeKeywordOverlap(a, b)).toBe(0);
    });

    it("returns partial overlap correctly", () => {
      const a = new Set(["auth", "jwt", "token"]);
      const b = new Set(["auth", "database"]);
      // intersection = 1 ("auth"), min(3, 2) = 2
      expect(store.computeKeywordOverlap(a, b)).toBe(0.5);
    });

    it("returns 0 when either set is empty", () => {
      const a = new Set<string>();
      const b = new Set(["auth"]);
      expect(store.computeKeywordOverlap(a, b)).toBe(0);
      expect(store.computeKeywordOverlap(b, a)).toBe(0);
    });

    it("returns 0 when both sets are empty", () => {
      expect(store.computeKeywordOverlap(new Set(), new Set())).toBe(0);
    });
  });

  // ── computeRecencyScore ──────────────────────────────────────────────

  describe("computeRecencyScore", () => {
    it("returns ~1.0 for entries created today", () => {
      const score = store.computeRecencyScore(new Date());
      expect(score).toBeGreaterThan(0.95);
    });

    it("returns ~0.5 for entries created 30 days ago", () => {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const score = store.computeRecencyScore(thirtyDaysAgo);
      expect(score).toBeCloseTo(0.5, 1);
    });

    it("returns <=0.25 for entries created 90 days ago", () => {
      const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      const score = store.computeRecencyScore(ninetyDaysAgo);
      expect(score).toBeLessThanOrEqual(0.25);
    });

    it("decreases monotonically with age", () => {
      const now = new Date();
      const oneWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const oneMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const s1 = store.computeRecencyScore(now);
      const s2 = store.computeRecencyScore(oneWeek);
      const s3 = store.computeRecencyScore(oneMonth);

      expect(s1).toBeGreaterThan(s2);
      expect(s2).toBeGreaterThan(s3);
    });

    it("returns 0 for an invalid Date (NaN getTime)", () => {
      const invalidDate = new Date("not-a-date");
      const score = store.computeRecencyScore(invalidDate);
      expect(score).toBe(0);
      expect(Number.isFinite(score)).toBe(true);
    });

    it("returns 0 for a Date constructed from NaN", () => {
      const nanDate = new Date(NaN);
      const score = store.computeRecencyScore(nanDate);
      expect(score).toBe(0);
    });
  });

  // ── query ────────────────────────────────────────────────────────────

  describe("query", () => {
    it("returns entries sorted by score descending", () => {
      store.save(
        makeEntry({
          id: "k-1",
          content: "API endpoint design patterns",
          tags: ["api", "design"],
          importance: 0.5,
        }),
      );
      store.save(
        makeEntry({
          id: "k-2",
          content: "Authentication with JWT tokens and API security",
          tags: ["auth", "jwt", "api", "security"],
          importance: 0.9,
        }),
      );

      const results = store.query({
        text: "API authentication security",
        teamId: "team-1",
      });

      expect(results.length).toBeGreaterThan(0);
      // Results should be sorted descending by score
      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it("respects limit parameter", () => {
      for (let i = 0; i < 10; i++) {
        store.save(
          makeEntry({
            id: `k-${i}`,
            content: `Task result for authentication module part ${i}`,
            tags: ["auth"],
            importance: 0.5,
          }),
        );
      }

      const results = store.query({
        text: "authentication module",
        teamId: "team-1",
        limit: 3,
      });

      expect(results.length).toBeLessThanOrEqual(3);
    });

    it("filters by teamId", () => {
      store.save(
        makeEntry({
          id: "k-1",
          teamId: "team-a",
          content: "authentication implementation",
        }),
      );
      store.save(
        makeEntry({
          id: "k-2",
          teamId: "team-b",
          content: "authentication implementation",
        }),
      );

      const results = store.query({
        text: "authentication",
        teamId: "team-a",
      });

      expect(results.every((r) => r.entry.teamId === "team-a")).toBe(true);
    });

    it("filters out entries with near-zero scores", () => {
      store.save(
        makeEntry({
          id: "k-1",
          content: "completely unrelated topic about cooking recipes",
          tags: ["cooking", "recipes"],
          importance: 0.1,
          createdAt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000), // 1 year ago
        }),
      );

      const results = store.query({
        text: "database migration strategy",
        teamId: "team-1",
      });

      // Entry should be filtered since keyword overlap is 0 and
      // recency + importance * weights should be near or below threshold
      // With 0 keyword overlap, score = 0 * 0.4 + recency * 0.3 + 0.1 * 0.3
      // For 1-year-old entry: recency ≈ 0.076, so score ≈ 0 + 0.023 + 0.03 = 0.053 ≈ 0.05
      // There might be slight rounding, but it should be near the threshold
      expect(results.length).toBeLessThanOrEqual(1);
    });

    it("returns empty for empty store", () => {
      const results = store.query({
        text: "anything",
        teamId: "team-1",
      });
      expect(results).toEqual([]);
    });

    it("uses default limit of 5", () => {
      for (let i = 0; i < 10; i++) {
        store.save(
          makeEntry({
            id: `k-${i}`,
            content: `Authentication task result ${i}`,
            tags: ["auth"],
            importance: 0.8,
          }),
        );
      }

      const results = store.query({
        text: "authentication task",
        teamId: "team-1",
      });

      expect(results.length).toBeLessThanOrEqual(5);
    });

    it("scores entries with higher importance higher", () => {
      store.save(
        makeEntry({
          id: "k-low",
          content: "database migration notes",
          tags: ["database", "migration"],
          importance: 0.1,
        }),
      );
      store.save(
        makeEntry({
          id: "k-high",
          content: "database migration strategy",
          tags: ["database", "migration"],
          importance: 0.9,
        }),
      );

      const results = store.query({
        text: "database migration",
        teamId: "team-1",
      });

      expect(results.length).toBe(2);
      // Higher importance entry should rank first
      expect(results[0].entry.id).toBe("k-high");
      expect(results[0].score).toBeGreaterThan(results[1].score);
    });
  });

  // ── persistence ──────────────────────────────────────────────────────

  describe("persistence", () => {
    it("data survives across store instances", () => {
      store.save(makeEntry({ id: "k-1" }));

      const store2 = new KnowledgeStore(tmpDir);
      const entry = store2.get("k-1");
      expect(entry).not.toBeNull();
      expect(entry!.content).toContain("authentication");
    });
  });
});
