import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

export interface TemplateHashMap {
  [filePath: string]: string; // SHA-256 hash
}

export interface IntegrityCheckResult {
  valid: boolean;
  modified: string[]; // Files with changed hashes
  missing: string[]; // Files in hash map but no longer on disk
  newFiles: string[]; // Files on disk not in hash map
}

/** Compute SHA-256 hash of a file's content. */
export function hashFile(filePath: string): string {
  const content = readFileSync(filePath, "utf-8");
  return createHash("sha256").update(content).digest("hex");
}

/** Compute hashes for all files in a list. */
export function computeHashes(filePaths: string[]): TemplateHashMap {
  const hashes: TemplateHashMap = {};
  for (const fp of filePaths) {
    hashes[fp] = hashFile(fp);
  }
  return hashes;
}

/** Save hash map to a JSON file. */
export function saveHashes(hashMap: TemplateHashMap, outputPath: string): void {
  writeFileSync(outputPath, JSON.stringify(hashMap, null, 2), "utf-8");
}

/** Load hash map from a JSON file. Returns null if the file does not exist. */
export function loadHashes(inputPath: string): TemplateHashMap | null {
  if (!existsSync(inputPath)) return null;
  return JSON.parse(readFileSync(inputPath, "utf-8")) as TemplateHashMap;
}

/** Check integrity of template files against stored hashes. */
export function checkIntegrity(
  currentFiles: string[],
  storedHashes: TemplateHashMap,
): IntegrityCheckResult {
  const modified: string[] = [];
  const missing: string[] = [];
  const newFiles: string[] = [];

  const currentSet = new Set(currentFiles);

  // Check stored files against current disk state
  for (const [fp, storedHash] of Object.entries(storedHashes)) {
    if (!currentSet.has(fp)) {
      missing.push(fp);
    } else {
      const currentHash = hashFile(fp);
      if (currentHash !== storedHash) {
        modified.push(fp);
      }
    }
  }

  // Detect new files not present in stored hashes
  for (const fp of currentFiles) {
    if (!(fp in storedHashes)) {
      newFiles.push(fp);
    }
  }

  return {
    valid: modified.length === 0 && missing.length === 0,
    modified,
    missing,
    newFiles,
  };
}
