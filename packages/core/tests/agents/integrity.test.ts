import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  hashFile,
  computeHashes,
  checkIntegrity,
  saveHashes,
  loadHashes,
} from "../../src/agents/templates/integrity.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "integrity-test-"));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

function writeTempFile(name: string, content: string): string {
  const filePath = join(tempDir, name);
  writeFileSync(filePath, content, "utf-8");
  return filePath;
}

// ── hashFile ────────────────────────────────────────────────────────────────

describe("hashFile", () => {
  it("produces consistent SHA-256 for same content", () => {
    const file1 = writeTempFile("a.txt", "hello world");
    const file2 = writeTempFile("b.txt", "hello world");
    const hash1 = hashFile(file1);
    const hash2 = hashFile(file2);

    expect(hash1).toBe(hash2);
    // SHA-256 hex is always 64 characters
    expect(hash1).toHaveLength(64);
    expect(hash1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces different hash for different content", () => {
    const file1 = writeTempFile("a.txt", "hello world");
    const file2 = writeTempFile("b.txt", "goodbye world");

    expect(hashFile(file1)).not.toBe(hashFile(file2));
  });

  it("throws for non-existent file", () => {
    expect(() => hashFile(join(tempDir, "nonexistent.txt"))).toThrow();
  });

  it("handles empty file content", () => {
    const file = writeTempFile("empty.txt", "");
    const hash = hashFile(file);
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is sensitive to whitespace changes", () => {
    const file1 = writeTempFile("a.txt", "hello world");
    const file2 = writeTempFile("b.txt", "hello  world");

    expect(hashFile(file1)).not.toBe(hashFile(file2));
  });
});

// ── computeHashes ───────────────────────────────────────────────────────────

describe("computeHashes", () => {
  it("creates hash map for multiple files", () => {
    const f1 = writeTempFile("one.yaml", "name: one");
    const f2 = writeTempFile("two.yaml", "name: two");
    const f3 = writeTempFile("three.yaml", "name: three");

    const hashes = computeHashes([f1, f2, f3]);

    expect(Object.keys(hashes)).toHaveLength(3);
    expect(hashes[f1]).toMatch(/^[0-9a-f]{64}$/);
    expect(hashes[f2]).toMatch(/^[0-9a-f]{64}$/);
    expect(hashes[f3]).toMatch(/^[0-9a-f]{64}$/);
    // Different content → different hashes
    expect(hashes[f1]).not.toBe(hashes[f2]);
  });

  it("returns empty map for empty file list", () => {
    const hashes = computeHashes([]);
    expect(hashes).toEqual({});
  });

  it("hash values match hashFile output", () => {
    const f = writeTempFile("check.yaml", "content: test");
    const hashes = computeHashes([f]);

    expect(hashes[f]).toBe(hashFile(f));
  });
});

// ── checkIntegrity ──────────────────────────────────────────────────────────

describe("checkIntegrity", () => {
  it("returns valid when no changes", () => {
    const f1 = writeTempFile("a.yaml", "original content a");
    const f2 = writeTempFile("b.yaml", "original content b");
    const storedHashes = computeHashes([f1, f2]);

    const result = checkIntegrity([f1, f2], storedHashes);

    expect(result.valid).toBe(true);
    expect(result.modified).toEqual([]);
    expect(result.missing).toEqual([]);
    expect(result.newFiles).toEqual([]);
  });

  it("detects modified files", () => {
    const f1 = writeTempFile("a.yaml", "original");
    const storedHashes = computeHashes([f1]);

    // Modify the file after hashing
    writeFileSync(f1, "tampered content", "utf-8");

    const result = checkIntegrity([f1], storedHashes);

    expect(result.valid).toBe(false);
    expect(result.modified).toContain(f1);
  });

  it("detects missing files", () => {
    const f1 = writeTempFile("a.yaml", "content a");
    const f2 = writeTempFile("b.yaml", "content b");
    const storedHashes = computeHashes([f1, f2]);

    // Only pass f1 as current — f2 is "missing"
    const result = checkIntegrity([f1], storedHashes);

    expect(result.valid).toBe(false);
    expect(result.missing).toContain(f2);
  });

  it("detects new files", () => {
    const f1 = writeTempFile("a.yaml", "content a");
    const storedHashes = computeHashes([f1]);

    const f2 = writeTempFile("b.yaml", "content b");

    const result = checkIntegrity([f1, f2], storedHashes);

    // New files don't invalidate — only modified/missing do
    expect(result.valid).toBe(true);
    expect(result.newFiles).toContain(f2);
  });

  it("detects multiple issues simultaneously", () => {
    const f1 = writeTempFile("a.yaml", "content a");
    const f2 = writeTempFile("b.yaml", "content b");
    const f3 = writeTempFile("c.yaml", "content c");
    const storedHashes = computeHashes([f1, f2, f3]);

    // Modify f1, remove f3, add f4
    writeFileSync(f1, "tampered", "utf-8");
    const f4 = writeTempFile("d.yaml", "new file");

    const result = checkIntegrity([f1, f2, f4], storedHashes);

    expect(result.valid).toBe(false);
    expect(result.modified).toContain(f1);
    expect(result.missing).toContain(f3);
    expect(result.newFiles).toContain(f4);
  });

  it("handles empty stored hashes with current files as all new", () => {
    const f1 = writeTempFile("a.yaml", "content");

    const result = checkIntegrity([f1], {});

    expect(result.valid).toBe(true);
    expect(result.newFiles).toContain(f1);
    expect(result.modified).toEqual([]);
    expect(result.missing).toEqual([]);
  });

  it("handles empty current files with stored hashes as all missing", () => {
    const f1 = writeTempFile("a.yaml", "content");
    const storedHashes = computeHashes([f1]);

    const result = checkIntegrity([], storedHashes);

    expect(result.valid).toBe(false);
    expect(result.missing).toContain(f1);
  });
});

// ── saveHashes / loadHashes round-trip ──────────────────────────────────────

describe("saveHashes / loadHashes", () => {
  it("round-trip works", () => {
    const f1 = writeTempFile("a.yaml", "content a");
    const f2 = writeTempFile("b.yaml", "content b");
    const hashes = computeHashes([f1, f2]);

    const hashFile = join(tempDir, "hashes.json");
    saveHashes(hashes, hashFile);
    const loaded = loadHashes(hashFile);

    expect(loaded).toEqual(hashes);
  });

  it("loadHashes returns null for non-existent file", () => {
    const result = loadHashes(join(tempDir, "nonexistent.json"));
    expect(result).toBeNull();
  });

  it("saveHashes creates valid JSON", () => {
    const f = writeTempFile("x.yaml", "test");
    const hashes = computeHashes([f]);

    const outputPath = join(tempDir, "hashes.json");
    saveHashes(hashes, outputPath);

    // Verify it's valid JSON by parsing manually
    const raw = require("node:fs").readFileSync(outputPath, "utf-8");
    expect(() => JSON.parse(raw)).not.toThrow();
  });

  it("preserves all entries through save/load", () => {
    const files = Array.from({ length: 10 }, (_, i) =>
      writeTempFile(`file${i}.yaml`, `content-${i}`),
    );
    const hashes = computeHashes(files);

    const outputPath = join(tempDir, "hashes.json");
    saveHashes(hashes, outputPath);
    const loaded = loadHashes(outputPath);

    expect(loaded).not.toBeNull();
    expect(Object.keys(loaded!)).toHaveLength(10);
    for (const f of files) {
      expect(loaded![f]).toBe(hashes[f]);
    }
  });
});
