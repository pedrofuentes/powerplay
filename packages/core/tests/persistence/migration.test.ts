import { describe, it, expect } from "vitest";
import {
  createMigrationRegistry,
  registerMigration,
  migrateData,
  needsMigration,
  stampVersion,
} from "../../src/persistence/migration.js";
import { MigrationError } from "../../src/errors.js";

describe("Migration system", () => {
  it("creates a registry with version 1", () => {
    const registry = createMigrationRegistry();
    expect(registry.currentVersion).toBe(1);
    expect(registry.migrations.size).toBe(0);
  });

  it("registers migrations and updates currentVersion", () => {
    const registry = createMigrationRegistry();
    registerMigration(registry, 1, (data) => ({ ...data, newField: true }));
    expect(registry.currentVersion).toBe(2);

    registerMigration(registry, 2, (data) => ({ ...data, v3Field: "hello" }));
    expect(registry.currentVersion).toBe(3);
  });

  it("detects when migration is needed", () => {
    const registry = createMigrationRegistry();
    registerMigration(registry, 1, (data) => data);

    expect(needsMigration({ __version: 1 }, registry)).toBe(true);
    expect(needsMigration({ __version: 2 }, registry)).toBe(false);
    expect(needsMigration({}, registry)).toBe(true); // no version = v1
  });

  it("migrates data through multiple versions", () => {
    const registry = createMigrationRegistry();
    registerMigration(registry, 1, (data) => ({
      ...data,
      name: (data.name as string).toUpperCase(),
    }));
    registerMigration(registry, 2, (data) => ({
      ...data,
      migrated: true,
    }));

    const result = migrateData({ name: "test" }, registry);
    expect(result.name).toBe("TEST");
    expect(result.migrated).toBe(true);
    expect(result.__version).toBe(3);
  });

  it("skips migration when data is current", () => {
    const registry = createMigrationRegistry();
    registerMigration(registry, 1, (data) => ({ ...data, changed: true }));

    const data = { __version: 2, name: "test" };
    const result = migrateData(data, registry);
    expect(result).toEqual(data);
    expect(result.changed).toBeUndefined();
  });

  it("throws MigrationError when migration function is missing", () => {
    const registry = createMigrationRegistry();
    registry.currentVersion = 3; // pretend we need v1→v3 but skip registering v1→v2

    expect(() => migrateData({ __version: 1 }, registry)).toThrow(
      MigrationError,
    );
  });

  it("throws MigrationError when migration function throws", () => {
    const registry = createMigrationRegistry();
    registerMigration(registry, 1, () => {
      throw new Error("boom");
    });

    expect(() => migrateData({}, registry)).toThrow(MigrationError);
  });

  it("stamps version on data", () => {
    const data = { id: "1", name: "test" };
    const stamped = stampVersion(data, 5);
    expect(stamped.__version).toBe(5);
    expect(stamped.id).toBe("1");
    expect(stamped.name).toBe("test");
  });

  it("treats data without __version as version 1", () => {
    const registry = createMigrationRegistry();
    registerMigration(registry, 1, (data) => ({
      ...data,
      upgraded: true,
    }));

    const result = migrateData({ name: "old" }, registry);
    expect(result.upgraded).toBe(true);
    expect(result.__version).toBe(2);
  });
});
