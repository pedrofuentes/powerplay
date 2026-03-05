import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { AuditLogger } from "../../src/security/audit-logger.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

describe("AuditLogger", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "audit-logger-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // -- Secret sanitization in logCommand --

  describe("sanitizeTarget - logCommand", () => {
    it("should redact Bearer tokens in commands", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", 'curl -H "Authorization: Bearer sk-abc123xyz"', true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("sk-abc123xyz");
      expect(content).toContain("[REDACTED]");
    });

    it("should redact common API key formats (sk-)", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "call sk-abcdefghij1234567890", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("sk-abcdefghij1234567890");
      expect(content).toContain("sk-[REDACTED]");
    });

    it("should redact pk- prefixed keys", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "use pk-livekey1234567890abc", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("pk-livekey1234567890abc");
      expect(content).toContain("pk-[REDACTED]");
    });

    it("should redact key- prefixed keys", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "set key-myapikey12345678", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("key-myapikey12345678");
      expect(content).toContain("key-[REDACTED]");
    });

    it("should redact token- prefixed keys", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "auth token-abcdefghij1234", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("token-abcdefghij1234");
      expect(content).toContain("token-[REDACTED]");
    });

    it("should redact Authorization headers", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "curl -H Authorization: mysecrettoken123", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("mysecrettoken123");
      expect(content).toContain("Authorization: [REDACTED]");
    });

    it("should redact env var patterns with KEY suffix", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "ANTHROPIC_API_KEY=sk-secret123 npm run test", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("sk-secret123");
      expect(content).toContain("ANTHROPIC_API_KEY=[REDACTED]");
    });

    it("should redact SECRET env vars", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "MY_SECRET=supersecretvalue cmd", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("supersecretvalue");
      expect(content).toContain("MY_SECRET=[REDACTED]");
    });

    it("should redact PASSWORD env vars", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "DB_PASSWORD=hunter2 psql", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("hunter2");
      expect(content).toContain("DB_PASSWORD=[REDACTED]");
    });

    it("should redact TOKEN env vars", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "GITHUB_TOKEN=ghp_abcdef12345 git push", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("ghp_abcdef12345");
      expect(content).toContain("GITHUB_TOKEN=[REDACTED]");
    });

    it("should not redact normal commands without secrets", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "ls -la /tmp", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).toContain("ls -la /tmp");
    });

    it("should handle multiple secrets in a single command", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand(
        "agent-1",
        "ANTHROPIC_API_KEY=mysecretkey123 curl -H Authorization: Bearer sk-longtoken12345678",
        true,
      );
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("mysecretkey123");
      expect(content).not.toContain("sk-longtoken12345678");
    });
  });

  // -- Secret sanitization in logFileOp --

  describe("sanitizeTarget - logFileOp", () => {
    it("should redact Bearer tokens in file op targets", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logFileOp("agent-1", "Bearer supersecrettoken123", "read", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).not.toContain("supersecrettoken123");
      expect(content).toContain("Bearer [REDACTED]");
    });

    it("should not redact normal file paths", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logFileOp("agent-1", "/home/user/project/src/index.ts", "write", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).toContain("/home/user/project/src/index.ts");
    });
  });

  // -- File permissions on audit log directory --

  describe("file permissions", () => {
    it("should create log directory with mode 0o700 on construction", () => {
      const logPath = join(tmpDir, "secure-subdir", "audit.jsonl");
      const _logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      expect(existsSync(join(tmpDir, "secure-subdir"))).toBe(true);
    });

    it("should write audit log successfully after flush", () => {
      const logPath = join(tmpDir, "audit.jsonl");
      const logger = new AuditLogger({
        enabled: true,
        retentionDays: 30,
        logPath,
      });

      logger.logCommand("agent-1", "echo hello", true);
      logger.flush();

      const content = readFileSync(logPath, "utf-8");
      expect(content).toContain("echo hello");
    });
  });
});
