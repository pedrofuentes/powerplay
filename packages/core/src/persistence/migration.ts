/**
 * Data migration system for JSON store versioning.
 *
 * Each migration function transforms data from one version to the next.
 * Migrations are applied automatically when data is loaded.
 *
 * @public
 */

import { MigrationError } from "../errors.js";

/**
 * A migration function that transforms data from version N to N+1.
 *
 * @public
 */
export type MigrationFn = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * Registry of migrations keyed by source version (1→2, 2→3, etc.).
 *
 * @public
 */
export interface MigrationRegistry {
  /** The current/latest version number. */
  currentVersion: number;
  /** Map of version → migration function (version 1 migrates from v1 to v2). */
  migrations: Map<number, MigrationFn>;
}

/**
 * Create a migration registry.
 *
 * @public
 */
export function createMigrationRegistry(): MigrationRegistry {
  return { currentVersion: 1, migrations: new Map() };
}

/**
 * Register a migration from one version to the next.
 *
 * @public
 */
export function registerMigration(
  registry: MigrationRegistry,
  fromVersion: number,
  migration: MigrationFn,
): void {
  registry.migrations.set(fromVersion, migration);
  // Update currentVersion to be one above the highest registered migration
  if (fromVersion + 1 > registry.currentVersion) {
    registry.currentVersion = fromVersion + 1;
  }
}

/**
 * Apply all necessary migrations to bring data from its version to the current version.
 *
 * @public
 */
export function migrateData(
  data: Record<string, unknown>,
  registry: MigrationRegistry,
): Record<string, unknown> {
  const dataVersion = typeof data.__version === "number" ? data.__version : 1;

  if (dataVersion > registry.currentVersion) {
    throw new MigrationError(
      dataVersion,
      registry.currentVersion,
      `Data version ${dataVersion} is newer than current version ${registry.currentVersion}. Cannot downgrade.`,
    );
  }

  let current = { ...data };
  let version = dataVersion;

  while (version < registry.currentVersion) {
    const migration = registry.migrations.get(version);
    if (!migration) {
      throw new MigrationError(
        version,
        version + 1,
        `No migration registered for version ${version} → ${version + 1}`,
      );
    }
    try {
      current = migration(current);
      version++;
      current.__version = version;
    } catch (err) {
      if (err instanceof MigrationError) throw err;
      throw new MigrationError(
        version,
        version + 1,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return current;
}

/**
 * Check if data needs migration.
 *
 * @public
 */
export function needsMigration(
  data: Record<string, unknown>,
  registry: MigrationRegistry,
): boolean {
  const dataVersion = typeof data.__version === "number" ? data.__version : 1;
  return dataVersion < registry.currentVersion;
}

/**
 * Stamp the current version onto data.
 *
 * @public
 */
export function stampVersion<T extends Record<string, unknown>>(
  data: T,
  version: number,
): T & { __version: number } {
  return { ...data, __version: version };
}
