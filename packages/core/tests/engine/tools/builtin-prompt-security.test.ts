import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BuiltinToolExecutor } from "../../../src/engine/tools/builtin.js";
import { SecurityManager, getDefaultSecurityPolicy } from "../../../src/security/index.js";

function makeSecurityManager(workingDirectory: string): SecurityManager {
  const policy = {
    ...getDefaultSecurityPolicy(),
    fileSystemPolicy: {
      ...getDefaultSecurityPolicy().fileSystemPolicy,
      workingDirectory,
    },
    commandPolicy: {
      ...getDefaultSecurityPolicy().commandPolicy,
      mode: "permissive" as const,
    },
  };
  return new SecurityManager({ policy });
}

function makeExecutor(workingDirectory: string): BuiltinToolExecutor {
  return new BuiltinToolExecutor({
    workingDirectory,
    securityManager: makeSecurityManager(workingDirectory),
  });
}

describe("BuiltinToolExecutor — prompt injection boundary wrapping", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "pp-prompt-sec-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── read_file ──────────────────────────────────────────────────────────

  describe("read_file output wrapping", () => {
    it("wraps successful read_file output with FILE_CONTENT boundary markers", async () => {
      writeFileSync(join(tmpDir, "hello.txt"), "Hello world");
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "read_file", { path: "hello.txt" });

      expect(result.success).toBe(true);
      expect(result.output).toContain("[BOUNDARY:FILE_CONTENT:");
      expect(result.output).toContain("[/BOUNDARY:FILE_CONTENT:");
    });

    it("includes the file path in the FILE_CONTENT boundary", async () => {
      writeFileSync(join(tmpDir, "data.json"), '{"key":"value"}');
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "read_file", { path: "data.json" });

      expect(result.success).toBe(true);
      expect(result.output).toContain("[BOUNDARY:FILE_CONTENT:data.json]");
      expect(result.output).toContain("[/BOUNDARY:FILE_CONTENT:data.json]");
    });

    it("preserves file content inside the boundary", async () => {
      const content = "line1\nline2\nline3";
      writeFileSync(join(tmpDir, "multi.txt"), content);
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "read_file", { path: "multi.txt" });

      expect(result.success).toBe(true);
      expect(result.output).toContain(content);
    });

    it("does NOT wrap error results from read_file", async () => {
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "read_file", { path: "nonexistent.txt" });

      expect(result.success).toBe(false);
      expect(result.output).not.toContain("[BOUNDARY:");
      expect(result.error).toBeDefined();
    });
  });

  // ── run_command ────────────────────────────────────────────────────────

  describe("run_command output wrapping", () => {
    it("wraps successful run_command output with TOOL_OUTPUT boundary markers", async () => {
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "run_command", { command: "echo hello" });

      expect(result.success).toBe(true);
      expect(result.output).toContain("[BOUNDARY:TOOL_OUTPUT:run_command]");
      expect(result.output).toContain("[/BOUNDARY:TOOL_OUTPUT:run_command]");
    });

    it("preserves command output inside the boundary", async () => {
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "run_command", { command: "echo hello" });

      expect(result.success).toBe(true);
      expect(result.output).toContain("hello");
    });

    it("does NOT wrap error results from run_command", async () => {
      const executor = makeExecutor(tmpDir);
      const result = await executor.execute("agent-1", "run_command", {
        command: "exit 1",
      });

      expect(result.success).toBe(false);
      expect(result.output).not.toContain("[BOUNDARY:TOOL_OUTPUT:");
    });
  });
});
