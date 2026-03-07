import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { JsonStore } from "../../src/persistence/store.js";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

interface TestEntity {
  id: string;
  name?: string;
  value?: number;
}

describe("JsonStore validator option", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = join(
      tmpdir(),
      `store-validator-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tempDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  describe("backward compatibility (no validator)", () => {
    it("should save and get entities without a validator", () => {
      const store = new JsonStore<TestEntity>("compat", tempDir);
      store.save({ id: "e1", name: "hello" });
      store.invalidateCache();
      const result = store.get("e1");
      expect(result).toEqual({ id: "e1", name: "hello" });
    });

    it("should list entities without a validator", () => {
      const store = new JsonStore<TestEntity>("compat-list", tempDir);
      store.save({ id: "e1", name: "a" });
      store.save({ id: "e2", name: "b" });
      store.invalidateCache();
      const results = store.list();
      expect(results).toHaveLength(2);
      expect(results.map((r) => r.id).sort()).toEqual(["e1", "e2"]);
    });

    it("should work with async methods without a validator", async () => {
      const store = new JsonStore<TestEntity>("compat-async", tempDir);
      await store.saveAsync({ id: "a1", name: "async" });
      store.invalidateCache();
      const result = await store.getAsync("a1");
      expect(result).toEqual({ id: "a1", name: "async" });
    });
  });

  describe("validator called on read operations", () => {
    it("should call validator on get()", () => {
      const validator = vi.fn((data: unknown) => data as TestEntity);
      const store = new JsonStore<TestEntity>("val-get", tempDir, { validator });
      store.save({ id: "t1", name: "hello" });
      store.invalidateCache();
      const result = store.get("t1");
      expect(validator).toHaveBeenCalled();
      expect(result?.name).toBe("hello");
    });

    it("should call validator on get() with forceRefresh", () => {
      const validator = vi.fn((data: unknown) => data as TestEntity);
      const store = new JsonStore<TestEntity>("val-refresh", tempDir, { validator });
      store.save({ id: "t1", name: "hello" });
      // First get populates cache via list or get
      store.invalidateCache();
      store.get("t1");
      validator.mockClear();
      // forceRefresh should re-read from disk and call validator again
      const result = store.get("t1", { forceRefresh: true });
      expect(validator).toHaveBeenCalled();
      expect(result?.name).toBe("hello");
    });

    it("should call validator on list()", () => {
      const validator = vi.fn((data: unknown) => data as TestEntity);
      const store = new JsonStore<TestEntity>("val-list", tempDir, { validator });
      store.save({ id: "t1", name: "a" });
      store.save({ id: "t2", name: "b" });
      store.invalidateCache();
      const results = store.list();
      expect(validator).toHaveBeenCalledTimes(2);
      expect(results).toHaveLength(2);
    });

    it("should call validator on getAsync()", async () => {
      const validator = vi.fn((data: unknown) => data as TestEntity);
      const store = new JsonStore<TestEntity>("val-get-async", tempDir, { validator });
      await store.saveAsync({ id: "t1", name: "async-val" });
      store.invalidateCache();
      const result = await store.getAsync("t1");
      expect(validator).toHaveBeenCalled();
      expect(result?.name).toBe("async-val");
    });

    it("should call validator on listAsync()", async () => {
      const validator = vi.fn((data: unknown) => data as TestEntity);
      const store = new JsonStore<TestEntity>("val-list-async", tempDir, { validator });
      await store.saveAsync({ id: "t1", name: "a" });
      await store.saveAsync({ id: "t2", name: "b" });
      store.invalidateCache();
      const results = await store.listAsync();
      expect(validator).toHaveBeenCalledTimes(2);
      expect(results).toHaveLength(2);
    });
  });

  describe("validator that throws causes entry to be skipped", () => {
    it("should skip corrupt entries in list() when validator throws", () => {
      const validator = vi.fn((data: unknown) => {
        const obj = data as TestEntity;
        if (obj.name === "bad") throw new Error("validation failed");
        return obj;
      });
      const store = new JsonStore<TestEntity>("val-skip", tempDir, { validator });
      store.save({ id: "good1", name: "ok" });
      store.save({ id: "bad1", name: "bad" });
      store.save({ id: "good2", name: "fine" });
      store.invalidateCache();
      const results = store.list();
      expect(results).toHaveLength(2);
      expect(results.map((r) => r.id).sort()).toEqual(["good1", "good2"]);
    });

    it("should skip corrupt entries in listAsync() when validator throws", async () => {
      const validator = vi.fn((data: unknown) => {
        const obj = data as TestEntity;
        if (obj.name === "bad") throw new Error("validation failed");
        return obj;
      });
      const store = new JsonStore<TestEntity>("val-skip-async", tempDir, { validator });
      await store.saveAsync({ id: "good1", name: "ok" });
      await store.saveAsync({ id: "bad1", name: "bad" });
      store.invalidateCache();
      const results = await store.listAsync();
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe("good1");
    });

    it("should return null from get() when validator throws", () => {
      const validator = vi.fn((_data: unknown) => {
        throw new Error("always fails");
      });
      const store = new JsonStore<TestEntity>("val-get-fail", tempDir, { validator });
      // Write directly to disk bypassing validator (save doesn't go through parseEntity)
      const collectionDir = join(tempDir, "val-get-fail");
      mkdirSync(collectionDir, { recursive: true });
      writeFileSync(join(collectionDir, "t1.json"), JSON.stringify({ id: "t1", name: "test" }));
      const result = store.get("t1");
      expect(result).toBeNull();
    });

    it("should return null from getAsync() when validator throws", async () => {
      const validator = vi.fn((_data: unknown) => {
        throw new Error("always fails");
      });
      const store = new JsonStore<TestEntity>("val-getasync-fail", tempDir, { validator });
      const collectionDir = join(tempDir, "val-getasync-fail");
      mkdirSync(collectionDir, { recursive: true });
      writeFileSync(join(collectionDir, "t1.json"), JSON.stringify({ id: "t1", name: "test" }));
      const result = await store.getAsync("t1");
      expect(result).toBeNull();
    });
  });

  describe("validator can transform data", () => {
    it("should apply default fields via validator on get()", () => {
      const validator = vi.fn((data: unknown) => {
        const obj = data as TestEntity;
        return { ...obj, name: obj.name ?? "default-name", value: obj.value ?? 42 };
      });
      const store = new JsonStore<TestEntity>("val-transform", tempDir, { validator });
      // Write an entity missing optional fields
      const collectionDir = join(tempDir, "val-transform");
      mkdirSync(collectionDir, { recursive: true });
      writeFileSync(join(collectionDir, "t1.json"), JSON.stringify({ id: "t1" }));
      const result = store.get("t1");
      expect(result).not.toBeNull();
      expect(result!.name).toBe("default-name");
      expect(result!.value).toBe(42);
    });

    it("should apply defaults via validator on list()", () => {
      const validator = vi.fn((data: unknown) => {
        const obj = data as TestEntity;
        return { ...obj, name: obj.name ?? "default-name" };
      });
      const store = new JsonStore<TestEntity>("val-transform-list", tempDir, { validator });
      // Write entities with and without the name field
      const collectionDir = join(tempDir, "val-transform-list");
      mkdirSync(collectionDir, { recursive: true });
      writeFileSync(join(collectionDir, "t1.json"), JSON.stringify({ id: "t1", name: "explicit" }));
      writeFileSync(join(collectionDir, "t2.json"), JSON.stringify({ id: "t2" }));
      const results = store.list();
      const t1 = results.find((r) => r.id === "t1");
      const t2 = results.find((r) => r.id === "t2");
      expect(t1?.name).toBe("explicit");
      expect(t2?.name).toBe("default-name");
    });

    it("should preserve existing values when validator adds defaults", () => {
      const validator = vi.fn((data: unknown) => {
        const obj = data as TestEntity;
        return { ...obj, name: obj.name ?? "fallback" };
      });
      const store = new JsonStore<TestEntity>("val-preserve", tempDir, { validator });
      store.save({ id: "t1", name: "original" });
      store.invalidateCache();
      const result = store.get("t1");
      expect(result?.name).toBe("original");
    });

    it("should transform data via validator on getAsync()", async () => {
      const validator = vi.fn((data: unknown) => {
        const obj = data as TestEntity;
        return { ...obj, value: obj.value ?? 99 };
      });
      const store = new JsonStore<TestEntity>("val-transform-async", tempDir, { validator });
      const collectionDir = join(tempDir, "val-transform-async");
      mkdirSync(collectionDir, { recursive: true });
      writeFileSync(join(collectionDir, "t1.json"), JSON.stringify({ id: "t1", name: "x" }));
      const result = await store.getAsync("t1");
      expect(result).not.toBeNull();
      expect(result!.value).toBe(99);
      expect(result!.name).toBe("x");
    });
  });
});
