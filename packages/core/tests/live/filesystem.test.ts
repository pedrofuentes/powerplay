import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FileSystemValidator } from "../../src/security/filesystem-validator.js";
import type { FileSystemPolicy } from "../../src/security/types.js";
import { getDefaultSecurityPolicy } from "../../src/security/types.js";

describe("FileSystemValidator — live file operations", () => {
  let sandboxDir: string;
  let validator: FileSystemValidator;
  let policy: FileSystemPolicy;

  beforeEach(() => {
    sandboxDir = mkdtempSync(join(tmpdir(), "powerplay-live-"));
    policy = {
      ...getDefaultSecurityPolicy().fileSystemPolicy,
      workingDirectory: sandboxDir,
    };
    validator = new FileSystemValidator(policy);
  });

  afterEach(() => {
    rmSync(sandboxDir, { recursive: true, force: true });
  });

  // ── 1. Valid file operations in sandbox ──────────────────────────────────

  describe("valid file operations in sandbox", () => {
    it("allows writing, reading, and deleting a file inside the sandbox", () => {
      const filePath = join(sandboxDir, "hello.txt");

      // Validator allows the path
      const writeResult = validator.validate(filePath, "write");
      expect(writeResult.allowed).toBe(true);

      // Actually write the file
      writeFileSync(filePath, "hello world");
      expect(existsSync(filePath)).toBe(true);

      // Validator allows read
      const readResult = validator.validate(filePath, "read");
      expect(readResult.allowed).toBe(true);

      // Read back and verify content
      const content = readFileSync(filePath, "utf-8");
      expect(content).toBe("hello world");

      // Validator allows delete
      const deleteResult = validator.validate(filePath, "delete");
      expect(deleteResult.allowed).toBe(true);

      // Actually delete
      unlinkSync(filePath);
      expect(existsSync(filePath)).toBe(false);
    });
  });

  // ── 2. Blocked path detection (.env) ────────────────────────────────────

  describe("blocked path detection", () => {
    it("blocks operations on .env files inside the sandbox", () => {
      const envPath = join(sandboxDir, ".env");
      writeFileSync(envPath, "SECRET=abc123");

      const result = validator.validate(envPath, "read");
      expect(result.allowed).toBe(false);
      expect(result.reason).toMatch(/blocked/i);
    });

    it("blocks operations on .env.local files", () => {
      const envPath = join(sandboxDir, ".env.local");
      writeFileSync(envPath, "SECRET=abc123");

      const result = validator.validate(envPath, "read");
      expect(result.allowed).toBe(false);
    });
  });

  // ── 3. Path traversal prevention ────────────────────────────────────────

  describe("path traversal prevention", () => {
    it("blocks ../../etc/passwd style traversal", () => {
      const traversalPath = join(sandboxDir, "..", "..", "etc", "passwd");
      const result = validator.validate(traversalPath, "read");
      expect(result.allowed).toBe(false);
    });

    it("blocks ../ relative escapes", () => {
      const result = validator.validate(
        join(sandboxDir, "..", "outside-file.txt"),
        "read",
      );
      expect(result.allowed).toBe(false);
    });

    it("detects path traversal via hasPathTraversal", () => {
      expect(validator.hasPathTraversal("../../etc/passwd")).toBe(true);
    });
  });

  // ── 4. Directory listing ────────────────────────────────────────────────

  describe("directory listing", () => {
    it("allows listing the sandbox directory", () => {
      writeFileSync(join(sandboxDir, "a.txt"), "a");
      writeFileSync(join(sandboxDir, "b.txt"), "b");
      writeFileSync(join(sandboxDir, "c.txt"), "c");

      const result = validator.validate(sandboxDir, "list");
      expect(result.allowed).toBe(true);
    });
  });

  // ── 5. File size limits ─────────────────────────────────────────────────

  describe("file size limits", () => {
    it("reports violation when file exceeds configured max size", () => {
      validator.updatePolicy({ maxFileSize: 1024 });

      // Create a file that exceeds the limit
      const bigContent = "x".repeat(2048);
      const bigPath = join(sandboxDir, "big.bin");
      writeFileSync(bigPath, bigContent);

      const sizeResult = validator.validateFileSize(bigContent.length);
      expect(sizeResult.allowed).toBe(false);
      expect(sizeResult.reason).toMatch(/exceeds/i);
    });

    it("allows files within the configured max size", () => {
      validator.updatePolicy({ maxFileSize: 1024 });

      const smallContent = "x".repeat(512);
      const sizeResult = validator.validateFileSize(smallContent.length);
      expect(sizeResult.allowed).toBe(true);
    });
  });

  // ── 6. Read-only patterns ───────────────────────────────────────────────

  describe("read-only patterns", () => {
    it("blocks writes to *.lock files when pattern is added", () => {
      validator.addReadOnlyPattern("*.lock");

      const lockPath = join(sandboxDir, "test.lock");
      writeFileSync(lockPath, "lock-content");

      const writeResult = validator.validate(lockPath, "write");
      expect(writeResult.allowed).toBe(false);
      expect(writeResult.reason).toMatch(/read-only/i);
    });

    it("allows reads from *.lock files", () => {
      validator.addReadOnlyPattern("*.lock");

      const lockPath = join(sandboxDir, "test.lock");
      writeFileSync(lockPath, "lock-content");

      const readResult = validator.validate(lockPath, "read");
      expect(readResult.allowed).toBe(true);

      // Verify we can actually read the content
      const content = readFileSync(lockPath, "utf-8");
      expect(content).toBe("lock-content");
    });
  });

  // ── 7. Nested directory operations ──────────────────────────────────────

  describe("nested directory operations", () => {
    it("allows operations within nested directories inside sandbox", () => {
      const nestedDir = join(sandboxDir, "level1", "level2", "level3");
      mkdirSync(nestedDir, { recursive: true });

      const nestedFile = join(nestedDir, "deep-file.txt");
      writeFileSync(nestedFile, "deep content");

      const result = validator.validate(nestedFile, "read");
      expect(result.allowed).toBe(true);

      const content = readFileSync(nestedFile, "utf-8");
      expect(content).toBe("deep content");
    });

    it("blocks operations in nested dirs outside the sandbox", () => {
      const outsidePath = resolve(sandboxDir, "..", "other-project", "file.txt");
      const result = validator.validate(outsidePath, "write");
      expect(result.allowed).toBe(false);
    });
  });
});
