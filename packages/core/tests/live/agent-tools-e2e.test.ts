import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BuiltinToolExecutor,
  BUILTIN_TOOL_DEFINITIONS,
} from "../../src/engine/tools/builtin.js";
import { SecurityManager } from "../../src/security/manager.js";
import { getDefaultSecurityPolicy } from "../../src/security/types.js";

/**
 * Agent-driven E2E tests.
 *
 * These simulate a real agent requesting tool calls (file ops and terminal
 * commands) that flow through the security layer and produce real side effects.
 * No mock provider needed — we call BuiltinToolExecutor directly, which is the
 * same code path the orchestrator would use when processing tool_use responses.
 */
describe("Agent-driven tool execution E2E", () => {
  let sandbox: string;
  let executor: BuiltinToolExecutor;
  let security: SecurityManager;

  beforeEach(() => {
    sandbox = mkdtempSync(join(tmpdir(), "powerplay-agent-e2e-"));

    const policy = getDefaultSecurityPolicy();
    policy.fileSystemPolicy.workingDirectory = sandbox;
    policy.commandPolicy.mode = "permissive";

    security = new SecurityManager({ policy });
    executor = new BuiltinToolExecutor({
      workingDirectory: sandbox,
      securityManager: security,
    });
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  // ── Tool definitions ────────────────────────────────────────────────────

  it("exposes file and terminal tool definitions", () => {
    const tools = executor.getToolDefinitions();
    const names = tools.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).toContain("write_file");
    expect(names).toContain("delete_file");
    expect(names).toContain("list_directory");
    expect(names).toContain("run_command");
    expect(tools.length).toBe(BUILTIN_TOOL_DEFINITIONS.length);
  });

  it("identifies builtin tools correctly", () => {
    expect(executor.isBuiltinTool("read_file")).toBe(true);
    expect(executor.isBuiltinTool("write_file")).toBe(true);
    expect(executor.isBuiltinTool("run_command")).toBe(true);
    expect(executor.isBuiltinTool("unknown_tool")).toBe(false);
  });

  // ── Agent creates a file, reads it, then deletes it ─────────────────────

  describe("agent file lifecycle (create → read → delete)", () => {
    const agentId = "developer-agent";

    it("agent writes a file to the sandbox", async () => {
      const result = await executor.execute(agentId, "write_file", {
        path: "hello.txt",
        content: "Hello from the agent!",
      });

      expect(result.success).toBe(true);
      expect(result.output).toContain("21 bytes");

      // Verify the file actually exists on disk
      const filePath = join(sandbox, "hello.txt");
      expect(existsSync(filePath)).toBe(true);
      expect(readFileSync(filePath, "utf-8")).toBe("Hello from the agent!");
    });

    it("agent reads the file back", async () => {
      writeFileSync(join(sandbox, "hello.txt"), "Hello from the agent!");

      const result = await executor.execute(agentId, "read_file", {
        path: "hello.txt",
      });

      expect(result.success).toBe(true);
      expect(result.output).toBe("Hello from the agent!");
    });

    it("agent deletes the file", async () => {
      writeFileSync(join(sandbox, "hello.txt"), "Hello from the agent!");

      const result = await executor.execute(agentId, "delete_file", {
        path: "hello.txt",
      });

      expect(result.success).toBe(true);
      expect(result.output).toContain("Deleted");
      expect(existsSync(join(sandbox, "hello.txt"))).toBe(false);
    });

    it("full lifecycle in sequence", async () => {
      // Step 1: Agent creates a file
      const writeResult = await executor.execute(agentId, "write_file", {
        path: "project/README.md",
        content: "# My Project\n\nCreated by agent.",
      });
      expect(writeResult.success).toBe(true);

      // Step 2: Agent lists the directory
      const listResult = await executor.execute(agentId, "list_directory", {
        path: "project",
      });
      expect(listResult.success).toBe(true);
      expect(listResult.output).toContain("README.md");

      // Step 3: Agent reads it back
      const readResult = await executor.execute(agentId, "read_file", {
        path: "project/README.md",
      });
      expect(readResult.success).toBe(true);
      expect(readResult.output).toContain("# My Project");

      // Step 4: Agent deletes it
      const deleteResult = await executor.execute(agentId, "delete_file", {
        path: "project/README.md",
      });
      expect(deleteResult.success).toBe(true);
      expect(existsSync(join(sandbox, "project/README.md"))).toBe(false);
    });
  });

  // ── Agent runs terminal commands ────────────────────────────────────────

  describe("agent terminal execution", () => {
    const agentId = "developer-agent";

    it("agent runs echo command", async () => {
      const result = await executor.execute(agentId, "run_command", {
        command: "echo agent-says-hello",
      });

      expect(result.success).toBe(true);
      expect(result.output).toContain("agent-says-hello");
    });

    it("agent runs node to evaluate an expression", async () => {
      const result = await executor.execute(agentId, "run_command", {
        command: 'node -e "console.log(2 + 2)"',
      });

      expect(result.success).toBe(true);
      expect(result.output.trim()).toBe("4");
    });

    it("agent runs a command that writes a file then reads it", async () => {
      // Agent uses terminal to create a file
      const writeResult = await executor.execute(agentId, "run_command", {
        command: 'node -e "require(\'fs\').writeFileSync(\'from-terminal.txt\', \'terminal wrote this\')"',
      });
      expect(writeResult.success).toBe(true);

      // Agent reads the file via the file tool
      const readResult = await executor.execute(agentId, "read_file", {
        path: "from-terminal.txt",
      });
      expect(readResult.success).toBe(true);
      expect(readResult.output).toBe("terminal wrote this");
    });

    it("agent handles command failure gracefully", async () => {
      const result = await executor.execute(agentId, "run_command", {
        command: 'node -e "process.exit(1)"',
      });

      expect(result.success).toBe(false);
    });
  });

  // ── Security blocks dangerous operations ────────────────────────────────

  describe("security enforcement", () => {
    const agentId = "developer-agent";

    it("blocks reading .env files", async () => {
      writeFileSync(join(sandbox, ".env"), "SECRET=leaked");

      const result = await executor.execute(agentId, "read_file", {
        path: ".env",
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/blocked/i);
    });

    it("blocks path traversal attempts", async () => {
      const result = await executor.execute(agentId, "read_file", {
        path: "../../etc/passwd",
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("blocks dangerous terminal commands", async () => {
      const result = await executor.execute(agentId, "run_command", {
        command: "rm -rf /",
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/blocked/i);
    });

    it("blocks sudo commands", async () => {
      const result = await executor.execute(agentId, "run_command", {
        command: "sudo cat /etc/shadow",
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/blocked/i);
    });
  });

  // ── Edge cases ──────────────────────────────────────────────────────────

  describe("edge cases", () => {
    const agentId = "developer-agent";

    it("handles missing parameters gracefully", async () => {
      const result = await executor.execute(agentId, "read_file", {});
      expect(result.success).toBe(false);
      expect(result.error).toContain("path");
    });

    it("handles reading non-existent file", async () => {
      const result = await executor.execute(agentId, "read_file", {
        path: "does-not-exist.txt",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("not found");
    });

    it("handles deleting non-existent file", async () => {
      const result = await executor.execute(agentId, "delete_file", {
        path: "ghost.txt",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("not found");
    });

    it("handles unknown tool name", async () => {
      const result = await executor.execute(agentId, "unknown_tool", {});
      expect(result.success).toBe(false);
      expect(result.error).toContain("Unknown tool");
    });

    it("creates nested directories automatically on write", async () => {
      const result = await executor.execute(agentId, "write_file", {
        path: "deep/nested/dir/file.txt",
        content: "deep content",
      });
      expect(result.success).toBe(true);
      expect(existsSync(join(sandbox, "deep/nested/dir/file.txt"))).toBe(true);
    });
  });
});
