import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  existsSync,
  readdirSync,
  unlinkSync,
  chmodSync,
} from "node:fs";
import { readFile, writeFile, rename, mkdir, readdir, chmod } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { logger } from "../logger.js";
import { ValidationError } from "../errors.js";

/**
 * Returns the default data directory lazily to prevent bundler
 * static analysis from resolving homedir() at build time.
 * This fixes EPERM errors on Windows during Next.js builds.
 */
function getDefaultDataDir(): string {
  return join(homedir(), ".powerplay", "data");
}

/**
 * Options for JsonStore construction.
 */
export interface JsonStoreOptions<T> {
  /**
   * Optional validator function called on every deserialized entity.
   * Should return the validated entity (potentially with defaults applied)
   * or throw if validation fails. Corrupt entities are logged and skipped.
   */
  validator?: (data: unknown) => T;
}

/**
 * JSON file-based persistence layer with in-memory caching.
 * Each entity is stored as a separate JSON file, with atomic writes via temp-file rename.
 * @public
 */
export class JsonStore<T extends { id: string }> {
  private dir: string;
  private cache: Map<string, T> | null = null;
  private readonly validator?: (data: unknown) => T;

  constructor(collection: string, basePath?: string, options?: JsonStoreOptions<T>) {
    this.dir = join(basePath ?? getDefaultDataDir(), collection);
    this.validator = options?.validator;
    mkdirSync(this.dir, { recursive: true });
  }

  /** Parse and optionally validate a deserialized entity. */
  private parseEntity(raw: string): T {
    const parsed = JSON.parse(raw, dateReviver);
    if (this.validator) {
      return this.validator(parsed);
    }
    return parsed as T;
  }

  save(entity: T): void {
    mkdirSync(this.dir, { recursive: true });
    const filePath = join(this.dir, `${this.sanitizeId(entity.id)}.json`);
    const tmpPath = filePath + ".tmp";
    writeFileSync(tmpPath, JSON.stringify(entity, dateReplacer, 2), "utf-8");
    renameSync(tmpPath, filePath);
    // Set restrictive permissions on Unix (owner read/write only)
    if (process.platform !== "win32") {
      try {
        chmodSync(filePath, 0o600);
      } catch {
        // Ignore permission errors (e.g., on read-only filesystems)
      }
    }
    // Update cache
    if (this.cache) {
      this.cache.set(entity.id, entity);
    }
  }

  get(id: string, options?: { forceRefresh?: boolean }): T | null {
    // Check cache first (unless force refresh requested)
    if (this.cache && !options?.forceRefresh) {
      return this.cache.get(id) ?? null;
    }

    const filePath = join(this.dir, `${this.sanitizeId(id)}.json`);
    if (!existsSync(filePath)) return null;
    try {
      const content = readFileSync(filePath, "utf-8");
      const entity = this.parseEntity(content);
      // Update cache with fresh data
      if (this.cache) {
        this.cache.set(id, entity);
      }
      return entity;
    } catch (err) {
      logger.warn("Failed to read store entry", { id, error: String(err) });
      return null;
    }
  }

  list(): T[] {
    if (this.cache) return Array.from(this.cache.values());

    this.cache = new Map();
    if (!existsSync(this.dir)) return [];
    const files = readdirSync(this.dir).filter((f) => f.endsWith(".json"));
    for (const file of files) {
      try {
        const content = readFileSync(join(this.dir, file), "utf-8");
        const entity = this.parseEntity(content);
        this.cache.set(entity.id, entity);
      } catch (err) {
        logger.warn("Skipping corrupt store file", { file, error: String(err) });
      }
    }
    return Array.from(this.cache.values());
  }

  delete(id: string): boolean {
    const filePath = join(this.dir, `${this.sanitizeId(id)}.json`);
    if (!existsSync(filePath)) return false;
    unlinkSync(filePath);
    if (this.cache) {
      this.cache.delete(id);
    }
    return true;
  }

  exists(id: string): boolean {
    return existsSync(join(this.dir, `${this.sanitizeId(id)}.json`));
  }

  clear(): void {
    if (!existsSync(this.dir)) return;
    for (const file of readdirSync(this.dir).filter((f) => f.endsWith(".json"))) {
      unlinkSync(join(this.dir, file));
    }
    this.cache = null;
  }

  /** Force cache invalidation — next list()/get() will re-read from disk. */
  invalidateCache(): void {
    this.cache = null;
  }

  /** Async version of save() — uses non-blocking I/O. */
  async saveAsync(entity: T): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const filePath = join(this.dir, `${this.sanitizeId(entity.id)}.json`);
    const tmpPath = filePath + ".tmp";
    await writeFile(tmpPath, JSON.stringify(entity, dateReplacer, 2), "utf-8");
    await rename(tmpPath, filePath);
    // Set restrictive permissions on Unix (owner read/write only)
    if (process.platform !== "win32") {
      try {
        await chmod(filePath, 0o600);
      } catch {
        // Ignore permission errors (e.g., on read-only filesystems)
      }
    }
    if (this.cache) {
      this.cache.set(entity.id, entity);
    }
  }

  /** Async version of get() — uses non-blocking I/O. */
  async getAsync(id: string, options?: { forceRefresh?: boolean }): Promise<T | null> {
    if (this.cache && !options?.forceRefresh) {
      return this.cache.get(id) ?? null;
    }

    const filePath = join(this.dir, `${this.sanitizeId(id)}.json`);
    try {
      const content = await readFile(filePath, "utf-8");
      const entity = this.parseEntity(content);
      if (this.cache) {
        this.cache.set(id, entity);
      }
      return entity;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      logger.warn("Failed to read store entry", { id, error: String(err) });
      return null;
    }
  }

  /** Async version of list() — uses non-blocking I/O. */
  async listAsync(): Promise<T[]> {
    if (this.cache) return Array.from(this.cache.values());

    this.cache = new Map();
    try {
      const files = (await readdir(this.dir)).filter((f) => f.endsWith(".json"));
      for (const file of files) {
        try {
          const content = await readFile(join(this.dir, file), "utf-8");
          const entity = this.parseEntity(content);
          this.cache.set(entity.id, entity);
        } catch (err) {
          logger.warn("Skipping corrupt store file", { file, error: String(err) });
        }
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        logger.warn("Failed to list store directory", { dir: this.dir, error: String(err) });
      }
    }
    return Array.from(this.cache.values());
  }

  get count(): number {
    if (!existsSync(this.dir)) return 0;
    return readdirSync(this.dir).filter((f) => f.endsWith(".json")).length;
  }

  private sanitizeId(id: string): string {
    const sanitized = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (sanitized.length === 0) {
      throw new ValidationError(
        `Invalid id: "${id}" produces an empty filename after sanitization`,
      );
    }
    return sanitized;
  }
}

// Date handling: ISO string format
// NOTE: JSON.stringify calls Date.prototype.toJSON() BEFORE the replacer,
// so the replacer sees an ISO string, not a Date. We access `this[key]`
// to get the original value from the holder object.
function dateReplacer(this: Record<string, unknown>, key: string, value: unknown): unknown {
  const original = this[key];
  if (original instanceof Date) {
    return { __type: "Date", value: original.toISOString() };
  }
  return value;
}

function dateReviver(_key: string, value: unknown): unknown {
  if (
    typeof value === "object" &&
    value !== null &&
    "__type" in value &&
    (value as Record<string, unknown>).__type === "Date"
  ) {
    return new Date((value as Record<string, unknown>).value as string);
  }
  return value;
}
