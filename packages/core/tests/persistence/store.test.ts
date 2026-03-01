import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonStore } from "../../src/persistence/store.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

interface TestEntity {
  id: string;
  name: string;
  value: number;
  createdAt: Date;
  updatedAt: Date;
  tags?: string[];
  nested?: { key: string; date: Date };
}

function makeEntity(overrides: Partial<TestEntity> = {}): TestEntity {
  return {
    id: overrides.id ?? "test-1",
    name: overrides.name ?? "test-entity",
    value: overrides.value ?? 42,
    createdAt: overrides.createdAt ?? new Date("2025-06-15T12:00:00.000Z"),
    updatedAt: overrides.updatedAt ?? new Date("2025-06-15T12:30:00.000Z"),
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("JsonStore", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "jsonstore-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── save & get round-trip ─────────────────────────────────────────────────

  it("should save and get an entity by id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "abc-123" });

    store.save(entity);
    const loaded = store.get("abc-123");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("abc-123");
    expect(loaded!.name).toBe(entity.name);
    expect(loaded!.value).toBe(entity.value);
  });

  // ── Date serialization / deserialization ──────────────────────────────────

  it("should preserve Date objects through JSON round-trip", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const now = new Date("2025-06-15T12:00:00.000Z");
    const entity = makeEntity({
      id: "date-test",
      createdAt: now,
      updatedAt: new Date("2025-06-15T18:00:00.000Z"),
    });

    store.save(entity);
    const loaded = store.get("date-test")!;

    expect(loaded.createdAt).toBeInstanceOf(Date);
    expect(loaded.updatedAt).toBeInstanceOf(Date);
    expect(loaded.createdAt.toISOString()).toBe("2025-06-15T12:00:00.000Z");
    expect(loaded.updatedAt.toISOString()).toBe("2025-06-15T18:00:00.000Z");
  });

  it("should preserve nested Date objects", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({
      id: "nested-date",
      nested: { key: "val", date: new Date("2025-01-01T00:00:00.000Z") },
    });

    store.save(entity);
    const loaded = store.get("nested-date")!;

    expect(loaded.nested).toBeDefined();
    expect(loaded.nested!.date).toBeInstanceOf(Date);
    expect(loaded.nested!.date.toISOString()).toBe("2025-01-01T00:00:00.000Z");
  });

  // ── list ──────────────────────────────────────────────────────────────────

  it("should return an empty array when no entities exist", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(store.list()).toEqual([]);
  });

  it("should list multiple entities", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const a = makeEntity({ id: "a", name: "alpha" });
    const b = makeEntity({ id: "b", name: "beta" });
    const c = makeEntity({ id: "c", name: "gamma" });

    store.save(a);
    store.save(b);
    store.save(c);

    const all = store.list();
    expect(all).toHaveLength(3);

    const ids = all.map((e) => e.id).sort();
    expect(ids).toEqual(["a", "b", "c"]);
  });

  // ── delete ────────────────────────────────────────────────────────────────

  it("should delete an existing entity and return true", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    store.save(makeEntity({ id: "to-delete" }));

    expect(store.delete("to-delete")).toBe(true);
    expect(store.get("to-delete")).toBeNull();
  });

  it("should return false when deleting a non-existent entity", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(store.delete("ghost")).toBe(false);
  });

  // ── exists ────────────────────────────────────────────────────────────────

  it("should report whether an entity exists", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);

    expect(store.exists("missing")).toBe(false);

    store.save(makeEntity({ id: "present" }));
    expect(store.exists("present")).toBe(true);
  });

  // ── clear ─────────────────────────────────────────────────────────────────

  it("should remove all entities when cleared", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    store.save(makeEntity({ id: "x" }));
    store.save(makeEntity({ id: "y" }));
    expect(store.count).toBe(2);

    store.clear();
    expect(store.count).toBe(0);
    expect(store.list()).toEqual([]);
  });

  // ── count ─────────────────────────────────────────────────────────────────

  it("should return the correct count", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(store.count).toBe(0);

    store.save(makeEntity({ id: "one" }));
    expect(store.count).toBe(1);

    store.save(makeEntity({ id: "two" }));
    expect(store.count).toBe(2);

    store.delete("one");
    expect(store.count).toBe(1);
  });

  // ── overwrite (same id) ───────────────────────────────────────────────────

  it("should overwrite an entity when saved with the same id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);

    store.save(makeEntity({ id: "dup", name: "original", value: 1 }));
    store.save(makeEntity({ id: "dup", name: "updated", value: 2 }));

    const loaded = store.get("dup")!;
    expect(loaded.name).toBe("updated");
    expect(loaded.value).toBe(2);
    expect(store.count).toBe(1);
  });

  // ── corrupt file resilience ───────────────────────────────────────────────

  it("should return null for a corrupt JSON file on get", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const filePath = join(tmpDir, "items", "corrupt.json");
    writeFileSync(filePath, "NOT VALID JSON {{{", "utf-8");

    expect(store.get("corrupt")).toBeNull();
  });

  it("should skip corrupt JSON files in list", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);

    store.save(makeEntity({ id: "good" }));

    // Drop a corrupt file into the same directory
    const filePath = join(tmpDir, "items", "bad.json");
    writeFileSync(filePath, "<<<corrupt>>>", "utf-8");

    const all = store.list();
    expect(all).toHaveLength(1);
    expect(all[0]!.id).toBe("good");
  });

  // ── sanitizeId: IDs with special chars ────────────────────────────────────

  it("should safely store entities with IDs containing forward slashes", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "path/to/thing" });

    store.save(entity);
    const loaded = store.get("path/to/thing");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("path/to/thing");
  });

  it("should safely store entities with IDs containing backslashes", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "foo\\bar" });

    store.save(entity);
    const loaded = store.get("foo\\bar");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("foo\\bar");
  });

  it("should safely store entities with IDs containing double dots", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "../../etc/passwd" });

    store.save(entity);
    const loaded = store.get("../../etc/passwd");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("../../etc/passwd");
  });

  it("should safely store entities with IDs containing spaces and special chars", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "hello world! @#$%" });

    store.save(entity);
    const loaded = store.get("hello world! @#$%");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("hello world! @#$%");
  });

  // ── edge cases ────────────────────────────────────────────────────────────

  it("should handle empty strings in fields", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "empty-fields", name: "" });

    store.save(entity);
    const loaded = store.get("empty-fields")!;

    expect(loaded.name).toBe("");
  });

  it("should handle large objects", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const bigString = "x".repeat(100_000);
    const entity = makeEntity({ id: "large", name: bigString });

    store.save(entity);
    const loaded = store.get("large")!;

    expect(loaded.name).toBe(bigString);
    expect(loaded.name.length).toBe(100_000);
  });

  it("should handle entities with array fields", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "with-tags", tags: ["a", "b", "c"] });

    store.save(entity);
    const loaded = store.get("with-tags")!;

    expect(loaded.tags).toEqual(["a", "b", "c"]);
  });

  it("should return null for a non-existent id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(store.get("does-not-exist")).toBeNull();
  });

  it("should create the collection directory if it does not exist", () => {
    const nestedDir = join(tmpDir, "deep", "nested");
    expect(existsSync(nestedDir)).toBe(false);

    const store = new JsonStore<TestEntity>("col", join(tmpDir, "deep", "nested"));
    store.save(makeEntity({ id: "auto" }));

    expect(store.get("auto")).not.toBeNull();
  });

  it("should not lose data when saving many entities rapidly", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const count = 50;

    for (let i = 0; i < count; i++) {
      store.save(makeEntity({ id: `item-${i}`, value: i }));
    }

    const all = store.list();
    expect(all).toHaveLength(count);
  });

  it("should throw when saving an entity with empty id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(() => store.save(makeEntity({ id: "" }))).toThrow();
  });

  it("should throw when getting with empty id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(() => store.get("")).toThrow();
  });

  it("should throw when deleting with empty id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(() => store.delete("")).toThrow();
  });

  it("should throw when checking exists with empty id", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    expect(() => store.exists("")).toThrow();
  });

  it("should handle IDs that sanitize to all underscores", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    // All special chars get replaced with underscores — still a valid filename
    store.save(makeEntity({ id: "!@#$%^&*()" }));
    const loaded = store.get("!@#$%^&*()");
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("!@#$%^&*()");
  });

  // ── async methods ───────────────────────────────────────────────────────

  describe("async methods", () => {
    it("saveAsync and getAsync roundtrip", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      const entity = makeEntity({ id: "async-1", name: "async-entity", value: 99 });

      await store.saveAsync(entity);
      store.invalidateCache();
      const loaded = await store.getAsync("async-1");

      expect(loaded).not.toBeNull();
      expect(loaded!.id).toBe("async-1");
      expect(loaded!.name).toBe("async-entity");
      expect(loaded!.value).toBe(99);
      expect(loaded!.createdAt).toBeInstanceOf(Date);
    });

    it("listAsync returns all entities", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      await store.saveAsync(makeEntity({ id: "la-1", name: "alpha" }));
      await store.saveAsync(makeEntity({ id: "la-2", name: "beta" }));
      await store.saveAsync(makeEntity({ id: "la-3", name: "gamma" }));

      store.invalidateCache();
      const all = await store.listAsync();

      expect(all).toHaveLength(3);
      const ids = all.map((e) => e.id).sort();
      expect(ids).toEqual(["la-1", "la-2", "la-3"]);
    });

    it("getAsync returns null for missing entity", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      const result = await store.getAsync("does-not-exist");
      expect(result).toBeNull();
    });

    it("saveAsync updates cache when populated", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      // Populate cache via list
      store.list();
      await store.saveAsync(makeEntity({ id: "cached", name: "cached-entity" }));

      // getAsync should find it from cache without disk read
      const loaded = await store.getAsync("cached");
      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe("cached-entity");
    });

    it("listAsync skips corrupt files", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      await store.saveAsync(makeEntity({ id: "good-async" }));

      writeFileSync(join(tmpDir, "items", "bad.json"), "<<<corrupt>>>", "utf-8");

      store.invalidateCache();
      const all = await store.listAsync();
      expect(all).toHaveLength(1);
      expect(all[0]!.id).toBe("good-async");
    });

    it("getAsync rejects empty id", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      await expect(store.getAsync("")).rejects.toThrow();
    });

    it("saveAsync rejects empty id", async () => {
      const store = new JsonStore<TestEntity>("items", tmpDir);
      await expect(store.saveAsync(makeEntity({ id: "" }))).rejects.toThrow();
    });
  });
});
