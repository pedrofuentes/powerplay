import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// Track chmodSync calls made by the store module
const chmodSyncCalls: Array<{ path: string; mode: number }> = [];

vi.mock("node:fs", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("node:fs");
  return {
    ...original,
    chmodSync: vi.fn((path: string, mode: number) => {
      chmodSyncCalls.push({ path: String(path), mode });
    }),
  };
});

// Track async chmod calls
const chmodAsyncCalls: Array<{ path: string; mode: number }> = [];

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("node:fs/promises");
  return {
    ...original,
    chmod: vi.fn(async (path: string, mode: number) => {
      chmodAsyncCalls.push({ path: String(path), mode });
    }),
  };
});

// Import AFTER mocking
const { JsonStore } = await import("../../src/persistence/store.js");

interface TestEntity {
  id: string;
  name: string;
  value: number;
  createdAt: Date;
  updatedAt: Date;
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

describe("JsonStore - file permissions (P5-A)", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "store-perms-"));
    chmodSyncCalls.length = 0;
    chmodAsyncCalls.length = 0;
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("should call chmodSync(0o600) after save() on non-Windows platforms", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    store.save(makeEntity({ id: "chmod-test" }));

    if (process.platform !== "win32") {
      const call = chmodSyncCalls.find((c) => c.path.includes("chmod-test"));
      expect(call).toBeDefined();
      expect(call!.mode).toBe(0o600);
    } else {
      // On Windows, the code guard prevents chmod from being called
      const loaded = store.get("chmod-test");
      expect(loaded).not.toBeNull();
      expect(loaded!.id).toBe("chmod-test");
    }
  });

  it("should call chmod(0o600) after saveAsync() on non-Windows platforms", async () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    await store.saveAsync(makeEntity({ id: "async-chmod-test" }));

    if (process.platform !== "win32") {
      const call = chmodAsyncCalls.find((c) => c.path.includes("async-chmod-test"));
      expect(call).toBeDefined();
      expect(call!.mode).toBe(0o600);
    } else {
      store.invalidateCache();
      const loaded = await store.getAsync("async-chmod-test");
      expect(loaded).not.toBeNull();
      expect(loaded!.id).toBe("async-chmod-test");
    }
  });

  it("should save data correctly with chmod in the pipeline", () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "data-integrity", name: "secure-data", value: 99 });

    store.save(entity);
    const loaded = store.get("data-integrity")!;

    expect(loaded.id).toBe("data-integrity");
    expect(loaded.name).toBe("secure-data");
    expect(loaded.value).toBe(99);
    expect(loaded.createdAt).toBeInstanceOf(Date);
  });

  it("should save data correctly with async chmod in the pipeline", async () => {
    const store = new JsonStore<TestEntity>("items", tmpDir);
    const entity = makeEntity({ id: "async-data-integrity", name: "async-secure", value: 77 });

    await store.saveAsync(entity);
    store.invalidateCache();
    const loaded = await store.getAsync("async-data-integrity");

    expect(loaded).not.toBeNull();
    expect(loaded!.name).toBe("async-secure");
    expect(loaded!.value).toBe(77);
  });
});
