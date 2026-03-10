import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  BuiltinToolExecutor,
  FILE_TOOL_DEFINITIONS,
  BUILTIN_TOOL_DEFINITIONS,
} from "../../src/engine/tools/builtin.js";
import { SecurityManager, getDefaultSecurityPolicy } from "../../src/security/index.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), "pp-readonly-test-"));
}

function makeSecurityManager(workingDirectory: string): SecurityManager {
  return new SecurityManager({
    policy: {
      ...getDefaultSecurityPolicy(),
      fileSystemPolicy: {
        ...getDefaultSecurityPolicy().fileSystemPolicy,
        workingDirectory,
      },
    },
  });
}

function makeExecutor(
  workingDirectory: string,
  opts: { readOnly?: boolean } = {},
): BuiltinToolExecutor {
  return new BuiltinToolExecutor({
    workingDirectory,
    securityManager: makeSecurityManager(workingDirectory),
    readOnly: opts.readOnly,
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("BuiltinToolExecutor read-only mode", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Tool Definitions ──────────────────────────────────────────────────

  describe("getToolDefinitions()", () => {
    it("returns all tools when readOnly is false", () => {
      const executor = makeExecutor(tmpDir, { readOnly: false });
      const tools = executor.getToolDefinitions();
      const names = tools.map((t) => t.name);
      expect(names).toContain("read_file");
      expect(names).toContain("write_file");
      expect(names).toContain("delete_file");
      expect(names).toContain("list_directory");
      expect(names).toContain("run_command");
      expect(tools).toHaveLength(BUILTIN_TOOL_DEFINITIONS.length);
    });

    it("returns all tools when readOnly is undefined (backward compat)", () => {
      const executor = makeExecutor(tmpDir);
      const tools = executor.getToolDefinitions();
      expect(tools).toHaveLength(BUILTIN_TOOL_DEFINITIONS.length);
    });

    it("returns only read tools when readOnly is true", () => {
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const tools = executor.getToolDefinitions();
      const names = tools.map((t) => t.name);
      expect(names).toContain("read_file");
      expect(names).toContain("list_directory");
      expect(names).not.toContain("write_file");
      expect(names).not.toContain("delete_file");
      expect(names).not.toContain("run_command");
      expect(tools).toHaveLength(2);
    });

    it("read-only tool definitions match the full definitions for read_file and list_directory", () => {
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const readOnlyTools = executor.getToolDefinitions();
      const readFileTool = readOnlyTools.find((t) => t.name === "read_file");
      const listDirTool = readOnlyTools.find((t) => t.name === "list_directory");
      const fullReadFile = FILE_TOOL_DEFINITIONS.find((t) => t.name === "read_file");
      const fullListDir = FILE_TOOL_DEFINITIONS.find((t) => t.name === "list_directory");
      expect(readFileTool).toEqual(fullReadFile);
      expect(listDirTool).toEqual(fullListDir);
    });
  });

  // ── Read Operations in Read-Only Mode ─────────────────────────────────

  describe("read operations work in read-only mode", () => {
    it("read_file succeeds", async () => {
      writeFileSync(join(tmpDir, "hello.txt"), "Hello world");
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const result = await executor.execute("agent-1", "read_file", { path: "hello.txt" });
      expect(result.success).toBe(true);
      expect(result.output).toContain("Hello world");
    });

    it("list_directory succeeds", async () => {
      writeFileSync(join(tmpDir, "a.txt"), "a");
      mkdirSync(join(tmpDir, "subdir"));
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const result = await executor.execute("agent-1", "list_directory", { path: "." });
      expect(result.success).toBe(true);
      expect(result.output).toContain("a.txt");
      expect(result.output).toContain("subdir");
    });
  });

  // ── Write Operations Blocked in Read-Only Mode ────────────────────────

  describe("write operations blocked in read-only mode", () => {
    it("write_file is rejected with clear error", async () => {
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const result = await executor.execute("agent-1", "write_file", {
        path: "test.txt",
        content: "should not work",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("read-only");
    });

    it("delete_file is rejected with clear error", async () => {
      writeFileSync(join(tmpDir, "existing.txt"), "data");
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const result = await executor.execute("agent-1", "delete_file", { path: "existing.txt" });
      expect(result.success).toBe(false);
      expect(result.error).toContain("read-only");
    });

    it("run_command is rejected with clear error", async () => {
      const executor = makeExecutor(tmpDir, { readOnly: true });
      const result = await executor.execute("agent-1", "run_command", { command: "echo hello" });
      expect(result.success).toBe(false);
      expect(result.error).toContain("read-only");
    });
  });

  // ── Write Operations Work in Full Mode ────────────────────────────────

  describe("write operations work in full mode", () => {
    it("write_file succeeds when readOnly is false", async () => {
      const executor = makeExecutor(tmpDir, { readOnly: false });
      const result = await executor.execute("agent-1", "write_file", {
        path: "test.txt",
        content: "hello",
      });
      expect(result.success).toBe(true);
    });

    it("delete_file succeeds when readOnly is false", async () => {
      writeFileSync(join(tmpDir, "to-delete.txt"), "data");
      const executor = makeExecutor(tmpDir, { readOnly: false });
      const result = await executor.execute("agent-1", "delete_file", { path: "to-delete.txt" });
      expect(result.success).toBe(true);
    });
  });

  // ── isBuiltinTool ─────────────────────────────────────────────────────

  describe("isBuiltinTool", () => {
    it("recognizes all builtin tools regardless of read-only mode", () => {
      const executor = makeExecutor(tmpDir, { readOnly: true });
      expect(executor.isBuiltinTool("read_file")).toBe(true);
      expect(executor.isBuiltinTool("write_file")).toBe(true);
      expect(executor.isBuiltinTool("delete_file")).toBe(true);
      expect(executor.isBuiltinTool("list_directory")).toBe(true);
      expect(executor.isBuiltinTool("run_command")).toBe(true);
      expect(executor.isBuiltinTool("unknown_tool")).toBe(false);
    });
  });
});
