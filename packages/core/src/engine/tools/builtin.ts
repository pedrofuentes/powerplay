import type { ToolDefinition } from "../types.js";
import type { SecurityManager } from "../../security/manager.js";
import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  readdirSync,
  existsSync,
  statSync,
  mkdirSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { z } from "zod";
import { ValidationError } from "../../errors.js";
import { BUILTIN_TOOL_DEFAULTS } from "../../constants.js";
import { wrapFileContent, wrapToolOutput } from "../../security/prompt-security.js";

// ── Environment Sanitization ────────────────────────────────────────────────

/** Sensitive env var patterns to strip before spawning agent commands. */
export const SENSITIVE_ENV_PATTERNS = [
  /^(api[_-]?key|secret|token|password|credential|auth[_-]?token)/i,
  /^(aws_|azure_|gcp_|google_)/i,
  /^(openai|anthropic|copilot|claude)/i,
  /^(npm_config_auth|npm_token)/i,
  /^(github_token|gh_token|gitlab_token)/i,
  /^(powerplay_)/i,
  /^(database_url|redis_url|mongo)/i,
  /^(private[_-]?key|signing[_-]?key|encryption[_-]?key)/i,
];

export function sanitizeEnv(): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    const isSensitive = SENSITIVE_ENV_PATTERNS.some((p) => p.test(key));
    if (!isSensitive) {
      clean[key] = value;
    }
  }
  return clean;
}

// ── Tool Definitions ────────────────────────────────────────────────────────

export const FILE_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "read_file",
    description: "Read the contents of a file",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path to the file" },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to a file (creates or overwrites)",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path to the file" },
        content: { type: "string", description: "Content to write" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "delete_file",
    description: "Delete a file",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path to the file" },
      },
      required: ["path"],
    },
  },
  {
    name: "list_directory",
    description: "List files and directories in a path",
    input_schema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Relative path to the directory (defaults to working directory)",
        },
      },
    },
  },
];

export const TERMINAL_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "run_command",
    description: "Execute a shell command and return its output",
    input_schema: {
      type: "object",
      properties: {
        command: { type: "string", description: "The command to execute" },
        timeout: {
          type: "number",
          description: "Timeout in milliseconds (default: 10000)",
        },
      },
      required: ["command"],
    },
  },
];

export const BUILTIN_TOOL_DEFINITIONS: ToolDefinition[] = [
  ...FILE_TOOL_DEFINITIONS,
  ...TERMINAL_TOOL_DEFINITIONS,
];

/** Tools available in read-only trust mode (no write, delete, or terminal access). */
export const READ_ONLY_TOOL_DEFINITIONS: ToolDefinition[] = FILE_TOOL_DEFINITIONS.filter((t) =>
  ["read_file", "list_directory"].includes(t.name),
);

// ── Input Validation Schemas ────────────────────────────────────────────────

const ReadFileInputSchema = z.object({
  path: z.string({ required_error: "Missing 'path' parameter" }).min(1, "path is required"),
});

const WriteFileInputSchema = z.object({
  path: z.string({ required_error: "Missing 'path' parameter" }).min(1, "path is required"),
  content: z.string({ required_error: "Missing 'content' parameter" }),
});

const DeleteFileInputSchema = z.object({
  path: z.string({ required_error: "Missing 'path' parameter" }).min(1, "path is required"),
});

const ListDirectoryInputSchema = z.object({
  path: z.string().optional().default("."),
});

const RunCommandInputSchema = z.object({
  command: z
    .string({ required_error: "Missing 'command' parameter" })
    .min(1, "command is required"),
  timeout: z.number().positive().optional().default(BUILTIN_TOOL_DEFAULTS.RUN_COMMAND_TIMEOUT_MS),
});

// ── Tool Executor ───────────────────────────────────────────────────────────

/** Names of tools that mutate state (write, delete, terminal). Blocked in read-only mode. */
const WRITE_TOOL_NAMES = new Set(["write_file", "delete_file", "run_command"]);

export interface BuiltinToolExecutorOptions {
  workingDirectory: string;
  securityManager: SecurityManager;
  maxOutputSize?: number;
  /** Max total disk usage in MB for all file writes (0 = unlimited). Default: 500 */
  maxDiskUsageMB?: number;
  /** When true, only read_file and list_directory are available. Default: false */
  readOnly?: boolean;
}

export interface ToolResult {
  success: boolean;
  output: string;
  error?: string;
}

export interface Artifact {
  type: "file_created" | "file_modified" | "file_deleted" | "command_output";
  path?: string;
  content?: string;
}

export class BuiltinToolExecutor {
  private readonly workingDir: string;
  private readonly security: SecurityManager;
  private readonly maxOutputSize: number;
  private readonly maxDiskUsageBytes: number;
  private readonly readOnly: boolean;
  private totalBytesWritten = 0;
  private artifacts: Artifact[] = [];

  constructor(options: BuiltinToolExecutorOptions) {
    this.workingDir = resolve(options.workingDirectory);
    this.security = options.securityManager;
    this.maxOutputSize = options.maxOutputSize ?? BUILTIN_TOOL_DEFAULTS.MAX_OUTPUT_SIZE_BYTES;
    this.maxDiskUsageBytes =
      (options.maxDiskUsageMB ?? BUILTIN_TOOL_DEFAULTS.MAX_DISK_USAGE_MB) * 1024 * 1024;
    this.readOnly = options.readOnly ?? false;
  }

  getToolDefinitions(): ToolDefinition[] {
    return this.readOnly ? READ_ONLY_TOOL_DEFINITIONS : BUILTIN_TOOL_DEFINITIONS;
  }

  isBuiltinTool(name: string): boolean {
    return BUILTIN_TOOL_DEFINITIONS.some((t) => t.name === name);
  }

  getAndClearArtifacts(): Artifact[] {
    const result = this.artifacts;
    this.artifacts = [];
    return result;
  }

  async execute(
    agentId: string,
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<ToolResult> {
    // Defense-in-depth: reject write tools even if they somehow reach execute()
    if (this.readOnly && WRITE_TOOL_NAMES.has(toolName)) {
      return {
        success: false,
        output: "",
        error: `Tool "${toolName}" is not available in read-only mode. The directory is trusted for reading only.`,
      };
    }

    switch (toolName) {
      case "read_file":
        return this.readFile(agentId, input);
      case "write_file":
        return this.writeFile(agentId, input);
      case "delete_file":
        return this.deleteFile(agentId, input);
      case "list_directory":
        return this.listDirectory(agentId, input);
      case "run_command":
        return this.runCommand(agentId, input);
      default:
        return { success: false, output: "", error: `Unknown tool: ${toolName}` };
    }
  }

  // ── File Operations ─────────────────────────────────────────────────────

  private isWithinWorkingDir(resolvedPath: string): boolean {
    if (process.platform === "win32") {
      return resolvedPath.toLowerCase().startsWith(this.workingDir.toLowerCase());
    }
    return resolvedPath.startsWith(this.workingDir);
  }

  private resolvePath(relativePath: string): string {
    // Block null bytes that could trick path resolution
    if (relativePath.includes("\0")) {
      throw new ValidationError("Path contains null byte", "path");
    }

    // Block UNC paths
    if (relativePath.startsWith("\\\\") || relativePath.startsWith("//")) {
      throw new ValidationError("UNC paths are not allowed", "path");
    }

    const resolved = resolve(this.workingDir, relativePath);
    // Basic check: path must stay within working directory
    if (!this.isWithinWorkingDir(resolved)) {
      throw new ValidationError(`Path escapes working directory: ${relativePath}`, "path");
    }
    // Follow symlinks to prevent symlink escape from sandbox
    if (existsSync(resolved)) {
      const real = realpathSync(resolved);
      if (!this.isWithinWorkingDir(real)) {
        throw new ValidationError(
          `Symlink target escapes working directory: ${relativePath}`,
          "path",
        );
      }
      return real;
    }
    // For non-existing paths (e.g. write_file creating new file),
    // resolve the parent directory to detect symlink escapes
    const parentDir = resolve(resolved, "..");
    if (existsSync(parentDir)) {
      const realParent = realpathSync(parentDir);
      if (!this.isWithinWorkingDir(realParent)) {
        throw new ValidationError(
          `Symlink target escapes working directory: ${relativePath}`,
          "path",
        );
      }
    }
    return resolved;
  }

  private async readFile(agentId: string, input: Record<string, unknown>): Promise<ToolResult> {
    const parsed = ReadFileInputSchema.safeParse(input);
    if (!parsed.success)
      return { success: false, output: "", error: parsed.error.issues[0].message };
    const { path } = parsed.data;

    try {
      const fullPath = this.resolvePath(path);

      const check = await this.security.checkFileOp(agentId, fullPath, "read");
      if (!check.allowed) {
        return { success: false, output: "", error: `Blocked: ${check.reason}` };
      }

      if (!existsSync(fullPath)) {
        return { success: false, output: "", error: `File not found: ${path}` };
      }

      const content = readFileSync(fullPath, "utf-8");
      const truncated =
        content.length > this.maxOutputSize
          ? content.slice(0, this.maxOutputSize) + "\n... (truncated)"
          : content;
      return { success: true, output: wrapFileContent(path, truncated) };
    } catch (err) {
      return { success: false, output: "", error: String(err) };
    }
  }

  private async writeFile(agentId: string, input: Record<string, unknown>): Promise<ToolResult> {
    const parsed = WriteFileInputSchema.safeParse(input);
    if (!parsed.success)
      return { success: false, output: "", error: parsed.error.issues[0].message };
    const { path, content } = parsed.data;

    try {
      const fullPath = this.resolvePath(path);

      const check = await this.security.checkFileOp(agentId, fullPath, "write");
      if (!check.allowed) {
        return { success: false, output: "", error: `Blocked: ${check.reason}` };
      }

      // Enforce project disk budget
      const contentBytes = Buffer.byteLength(content, "utf-8");
      if (
        this.maxDiskUsageBytes > 0 &&
        this.totalBytesWritten + contentBytes > this.maxDiskUsageBytes
      ) {
        const usedMB = this.totalBytesWritten / (1024 * 1024);
        const budgetMB = this.maxDiskUsageBytes / (1024 * 1024);
        return {
          success: false,
          output: "",
          error: `Disk budget exceeded: ${usedMB.toFixed(1)}MB used of ${budgetMB}MB allowed. Cannot write ${contentBytes} bytes.`,
        };
      }

      const dir = resolve(fullPath, "..");
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }

      writeFileSync(fullPath, content, "utf-8");
      this.totalBytesWritten += contentBytes;
      this.artifacts.push({ type: "file_created", path });
      return { success: true, output: `Written ${content.length} bytes to ${path}` };
    } catch (err) {
      return { success: false, output: "", error: String(err) };
    }
  }

  private async deleteFile(agentId: string, input: Record<string, unknown>): Promise<ToolResult> {
    const parsed = DeleteFileInputSchema.safeParse(input);
    if (!parsed.success)
      return { success: false, output: "", error: parsed.error.issues[0].message };
    const { path } = parsed.data;

    try {
      const fullPath = this.resolvePath(path);

      const check = await this.security.checkFileOp(agentId, fullPath, "delete");
      if (!check.allowed) {
        return { success: false, output: "", error: `Blocked: ${check.reason}` };
      }

      if (!existsSync(fullPath)) {
        return { success: false, output: "", error: `File not found: ${path}` };
      }

      unlinkSync(fullPath);
      this.artifacts.push({ type: "file_deleted", path });
      return { success: true, output: `Deleted ${path}` };
    } catch (err) {
      return { success: false, output: "", error: String(err) };
    }
  }

  private async listDirectory(
    agentId: string,
    input: Record<string, unknown>,
  ): Promise<ToolResult> {
    const parsed = ListDirectoryInputSchema.safeParse(input);
    if (!parsed.success)
      return { success: false, output: "", error: parsed.error.issues[0].message };
    const { path } = parsed.data;

    try {
      const fullPath = this.resolvePath(path);

      const check = await this.security.checkFileOp(agentId, fullPath, "list");
      if (!check.allowed) {
        return { success: false, output: "", error: `Blocked: ${check.reason}` };
      }

      if (!existsSync(fullPath)) {
        return { success: false, output: "", error: `Directory not found: ${path}` };
      }

      const entries = readdirSync(fullPath).map((name) => {
        const stat = statSync(join(fullPath, name));
        return `${stat.isDirectory() ? "[dir]" : "[file]"} ${name}`;
      });

      return { success: true, output: entries.join("\n") };
    } catch (err) {
      return { success: false, output: "", error: String(err) };
    }
  }

  // ── Terminal Operations ─────────────────────────────────────────────────

  private async runCommand(agentId: string, input: Record<string, unknown>): Promise<ToolResult> {
    const parsed = RunCommandInputSchema.safeParse(input);
    if (!parsed.success)
      return { success: false, output: "", error: parsed.error.issues[0].message };
    const { command, timeout } = parsed.data;

    try {
      const check = await this.security.checkCommand(agentId, command);
      if (!check.allowed) {
        return { success: false, output: "", error: `Blocked: ${check.reason}` };
      }

      const result = spawnSync(command, [], {
        shell: true,
        encoding: "utf-8",
        timeout,
        cwd: this.workingDir,
        maxBuffer: this.maxOutputSize,
        killSignal: "SIGTERM",
        env: sanitizeEnv(),
      });

      if (result.error) {
        throw result.error;
      }

      if (result.status !== 0) {
        return {
          success: false,
          output: (result.stdout || "").trim(),
          error: (result.stderr || "").trim() || `Command exited with code ${result.status}`,
        };
      }

      const trimmed = (result.stdout || "").trim();
      this.artifacts.push({ type: "command_output", content: trimmed });
      return { success: true, output: wrapToolOutput("run_command", trimmed) };
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes("TIMEOUT")) {
        return { success: false, output: "", error: `Command timed out after ${timeout}ms` };
      }
      const execErr = err as { status?: number; stdout?: string; stderr?: string };
      return {
        success: false,
        output: execErr.stdout || "",
        error: execErr.stderr || String(err),
      };
    }
  }
}
