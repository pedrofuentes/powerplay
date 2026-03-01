import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  existsSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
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

export class JsonStore<T extends { id: string }> {
  private dir: string;

  constructor(collection: string, basePath?: string) {
    this.dir = join(basePath ?? getDefaultDataDir(), collection);
    mkdirSync(this.dir, { recursive: true });
  }

  save(entity: T): void {
    mkdirSync(this.dir, { recursive: true });
    const filePath = join(this.dir, `${this.sanitizeId(entity.id)}.json`);
    const tmpPath = filePath + ".tmp";
    writeFileSync(tmpPath, JSON.stringify(entity, dateReplacer, 2), "utf-8");
    renameSync(tmpPath, filePath);
  }

  get(id: string): T | null {
    const filePath = join(this.dir, `${this.sanitizeId(id)}.json`);
    if (!existsSync(filePath)) return null;
    try {
      const content = readFileSync(filePath, "utf-8");
      return JSON.parse(content, dateReviver) as T;
    } catch (err) {
      logger.warn("Failed to read store entry", { id, error: String(err) });
      return null;
    }
  }

  list(): T[] {
    if (!existsSync(this.dir)) return [];
    const files = readdirSync(this.dir).filter((f) => f.endsWith(".json"));
    const results: T[] = [];
    for (const file of files) {
      try {
        const content = readFileSync(join(this.dir, file), "utf-8");
        results.push(JSON.parse(content, dateReviver) as T);
      } catch (err) {
        logger.warn("Skipping corrupt store file", { file, error: String(err) });
      }
    }
    return results;
  }

  delete(id: string): boolean {
    const filePath = join(this.dir, `${this.sanitizeId(id)}.json`);
    if (!existsSync(filePath)) return false;
    unlinkSync(filePath);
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
