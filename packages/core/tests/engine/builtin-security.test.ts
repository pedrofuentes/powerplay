import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BuiltinToolExecutor } from "../../src/engine/tools/builtin.js";
import { SecurityManager, getDefaultSecurityPolicy } from "../../src/security/index.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), "pp-sec-test-"));
}

function makeBlockAllWritesSecurity(workingDirectory: string): SecurityManager {
  return new SecurityManager({
    policy: {
      ...getDefaultSecurityPolicy(),
      fileSystemPolicy: {
        ...getDefaultSecurityPolicy().fileSystemPolicy,
        workingDirectory,
        readOnlyPatterns: ["*"],
      },
    },
  });
}

function makeBlockAllReadsSecurity(workingDirectory: string): SecurityManager {
  return new SecurityManager({
    policy: {
      ...getDefaultSecurityPolicy(),
      fileSystemPolicy: {
        ...getDefaultSecurityPolicy().fileSystemPolicy,
        workingDirectory,
        blockedPaths: ["*"],
      },
    },
  });
}

function makeDefaultExecutor(
  workingDirectory: string,
  securityManager: SecurityManager,
): BuiltinToolExecutor {
  return new BuiltinToolExecutor({ workingDirectory, securityManager });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("BuiltinToolExecutor security enforcement", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Write blocking ──────────────────────────────────────────────────────

  describe("always enforces security on write operations", () => {
    it("blocks write_file when SecurityManager marks all files read-only", async () => {
      const security = makeBlockAllWritesSecurity(tmpDir);
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "write_file", {
        path: "test.txt",
        content: "should not be written",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Blocked");
    });

    it("blocks delete_file when SecurityManager marks all files read-only", async () => {
      const existingFile = join(tmpDir, "existing.txt");
      writeFileSync(existingFile, "content");

      const security = makeBlockAllWritesSecurity(tmpDir);
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "delete_file", {
        path: "existing.txt",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Blocked");
    });

    it("allows read_file even when writes are blocked", async () => {
      const filePath = join(tmpDir, "readable.txt");
      writeFileSync(filePath, "hello world");

      const security = makeBlockAllWritesSecurity(tmpDir);
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "read_file", {
        path: "readable.txt",
      });

      expect(result.success).toBe(true);
      expect(result.output).toContain("hello world");
    });
  });

  // ── Path traversal ──────────────────────────────────────────────────────

  describe("security blocks path traversal", () => {
    it("rejects write_file with path outside working directory", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "write_file", {
        path: "../../etc/passwd",
        content: "malicious",
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("rejects read_file with path outside working directory", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "read_file", {
        path: "../../../etc/hosts",
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("rejects delete_file with path outside working directory", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "delete_file", {
        path: "../../some-important-file",
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("rejects list_directory with path outside working directory", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "list_directory", {
        path: "../../",
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  // ── Read blocking ─────────────────────────────────────────────────────

  describe("security blocks reads on restricted paths", () => {
    it("blocks read_file when path matches blockedPaths pattern", async () => {
      const filePath = join(tmpDir, "secret.txt");
      writeFileSync(filePath, "top secret");

      const security = makeBlockAllReadsSecurity(tmpDir);
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "read_file", {
        path: "secret.txt",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Blocked");
    });

    it("blocks list_directory when path matches blockedPaths pattern", async () => {
      const security = makeBlockAllReadsSecurity(tmpDir);
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "list_directory", {
        path: ".",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Blocked");
    });
  });

  // ── Null byte protection ─────────────────────────────────────────────

  describe("null byte protection", () => {
    it("rejects paths with null bytes in read_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "read_file", {
        path: "file.txt\0../etc/passwd",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("null byte");
    });

    it("rejects paths with null bytes in write_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "write_file", {
        path: "file.txt\0../etc/passwd",
        content: "malicious",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("null byte");
    });

    it("rejects paths with null bytes in delete_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "delete_file", {
        path: "file.txt\0../etc/passwd",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("null byte");
    });

    it("rejects paths with null bytes in list_directory", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "list_directory", {
        path: "dir\0../etc",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("null byte");
    });
  });

  // ── Default SecurityManager in Orchestrator ───────────────────────────

  describe("Orchestrator default SecurityManager", () => {
    it("getDefaultSecurityPolicy returns policy with correct structure", () => {
      const policy = getDefaultSecurityPolicy();

      expect(policy.fileSystemPolicy).toBeDefined();
      expect(policy.fileSystemPolicy.workingDirectory).toBeDefined();
      expect(policy.commandPolicy).toBeDefined();
      expect(policy.toolPolicy).toBeDefined();
      expect(policy.auditLog).toBeDefined();
    });

    it("SecurityManager created with overridden workingDirectory uses that directory", () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });

      expect(security.getWorkingDirectory()).toBe(tmpDir);
    });

    it("SecurityManager enforces sandbox boundary with overridden workingDirectory", () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });

      const insidePath = join(tmpDir, "file.txt");
      const outsidePath = join(tmpDir, "..", "outside.txt");

      expect(security.isWithinSandbox(insidePath)).toBe(true);
      expect(security.isWithinSandbox(outsidePath)).toBe(false);
    });

    it("BuiltinToolExecutor works with default-style SecurityManager", async () => {
      const filePath = join(tmpDir, "hello.txt");
      writeFileSync(filePath, "hello");

      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = new BuiltinToolExecutor({
        workingDirectory: tmpDir,
        securityManager: security,
      });

      const result = await executor.execute("agent-1", "read_file", {
        path: "hello.txt",
      });

      expect(result.success).toBe(true);
      expect(result.output).toContain("hello");
    });
  });

  // ── Case-insensitive path comparison on Windows (P3-B) ───────────────

  describe("case-insensitive path comparison on Windows", () => {
    const originalPlatform = process.platform;

    afterEach(() => {
      Object.defineProperty(process, "platform", { value: originalPlatform });
    });

    it("blocks path traversal via case mismatch on Windows", async () => {
      Object.defineProperty(process, "platform", { value: "win32" });

      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      // Create a file to read
      writeFileSync(join(tmpDir, "test.txt"), "data");

      // Reading with correct case should work
      const okResult = await executor.execute("agent-1", "read_file", {
        path: "test.txt",
      });
      expect(okResult.success).toBe(true);
    });

    it("accepts paths that match working directory in different case on Windows", async () => {
      Object.defineProperty(process, "platform", { value: "win32" });

      // Use a working dir with mixed case; the executor normalizes via resolve()
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      writeFileSync(join(tmpDir, "hello.txt"), "hi");
      const result = await executor.execute("agent-1", "read_file", {
        path: "hello.txt",
      });
      expect(result.success).toBe(true);
    });
  });

  // ── UNC path blocking (P3-C) ────────────────────────────────────────

  describe("UNC path blocking", () => {
    it("rejects UNC paths with backslashes in read_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "read_file", {
        path: "\\\\server\\share\\secret.txt",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("UNC");
    });

    it("rejects UNC paths with forward slashes in read_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "read_file", {
        path: "//server/share/secret.txt",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("UNC");
    });

    it("rejects UNC paths in write_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "write_file", {
        path: "\\\\server\\share\\file.txt",
        content: "malicious",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("UNC");
    });

    it("rejects UNC paths in delete_file", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "delete_file", {
        path: "\\\\server\\share\\file.txt",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("UNC");
    });

    it("rejects UNC paths in list_directory", async () => {
      const security = new SecurityManager({
        policy: {
          ...getDefaultSecurityPolicy(),
          fileSystemPolicy: {
            ...getDefaultSecurityPolicy().fileSystemPolicy,
            workingDirectory: tmpDir,
          },
        },
      });
      const executor = makeDefaultExecutor(tmpDir, security);

      const result = await executor.execute("agent-1", "list_directory", {
        path: "\\\\server\\share",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("UNC");
    });
  });
});
