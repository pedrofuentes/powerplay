import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sanitizeEnv, SENSITIVE_ENV_PATTERNS } from "../../src/engine/tools/builtin.js";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BuiltinToolExecutor } from "../../src/engine/tools/builtin.js";
import { SecurityManager, getDefaultSecurityPolicy } from "../../src/security/index.js";
import type { SpawnSyncReturns, SpawnSyncOptions } from "node:child_process";

const spawnSyncMock = vi.fn<() => SpawnSyncReturns<string>>();
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawnSync: (...args: unknown[]) => spawnSyncMock(...args) };
});

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), "pp-env-test-"));
}

function makeDefaultSecurity(workingDirectory: string): SecurityManager {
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

// ── sanitizeEnv() unit tests ────────────────────────────────────────────────

describe("sanitizeEnv", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("strips ANTHROPIC_API_KEY", () => {
    process.env.ANTHROPIC_API_KEY = "sk-secret";
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("ANTHROPIC_API_KEY");
  });

  it("strips OPENAI_API_KEY", () => {
    process.env.OPENAI_API_KEY = "sk-secret";
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("OPENAI_API_KEY");
  });

  it("strips AWS_SECRET_ACCESS_KEY", () => {
    process.env.AWS_SECRET_ACCESS_KEY = "aws-secret";
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("AWS_SECRET_ACCESS_KEY");
  });

  it("strips GITHUB_TOKEN", () => {
    process.env.GITHUB_TOKEN = "ghp_abc123";
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("GITHUB_TOKEN");
  });

  it("preserves PATH, HOME, NODE_ENV, USER", () => {
    process.env.PATH = "/usr/bin";
    process.env.HOME = "/home/user";
    process.env.NODE_ENV = "test";
    process.env.USER = "testuser";
    const result = sanitizeEnv();
    expect(result.PATH).toBe("/usr/bin");
    expect(result.HOME).toBe("/home/user");
    expect(result.NODE_ENV).toBe("test");
    expect(result.USER).toBe("testuser");
  });

  it("strips POWERPLAY_* vars", () => {
    process.env.POWERPLAY_LOG_LEVEL = "DEBUG";
    process.env.POWERPLAY_API_KEY = "pp-secret";
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("POWERPLAY_LOG_LEVEL");
    expect(result).not.toHaveProperty("POWERPLAY_API_KEY");
  });

  it("is case-insensitive for patterns", () => {
    process.env.anthropic_api_key = "lower-case-key";
    process.env.Openai_Secret = "mixed-case";
    process.env.API_KEY = "api-key-upper";
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("anthropic_api_key");
    expect(result).not.toHaveProperty("Openai_Secret");
    expect(result).not.toHaveProperty("API_KEY");
  });

  it("skips entries with undefined values", () => {
    // Explicitly set to undefined to simulate sparse env
    process.env.SOME_UNDEF_VAR = undefined as unknown as string;
    const result = sanitizeEnv();
    expect(result).not.toHaveProperty("SOME_UNDEF_VAR");
  });

  it("strips all documented sensitive patterns", () => {
    const sensitiveKeys = [
      "API_KEY",
      "SECRET",
      "TOKEN",
      "PASSWORD",
      "CREDENTIAL",
      "AUTH_TOKEN",
      "AWS_ACCESS_KEY_ID",
      "AZURE_CLIENT_SECRET",
      "GCP_SA_KEY",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "COPILOT_TOKEN",
      "CLAUDE_API_KEY",
      "NPM_CONFIG_AUTH",
      "NPM_TOKEN",
      "GITHUB_TOKEN",
      "GH_TOKEN",
      "GITLAB_TOKEN",
      "POWERPLAY_SECRET",
      "DATABASE_URL",
      "REDIS_URL",
      "MONGO_URI",
      "PRIVATE_KEY",
      "SIGNING_KEY",
      "ENCRYPTION_KEY",
    ];

    for (const key of sensitiveKeys) {
      process.env[key] = "secret-value";
    }

    const result = sanitizeEnv();

    for (const key of sensitiveKeys) {
      expect(result, `expected ${key} to be stripped`).not.toHaveProperty(key);
    }
  });
});

// ── SENSITIVE_ENV_PATTERNS ──────────────────────────────────────────────────

describe("SENSITIVE_ENV_PATTERNS", () => {
  it("is an array of RegExp", () => {
    expect(Array.isArray(SENSITIVE_ENV_PATTERNS)).toBe(true);
    for (const pattern of SENSITIVE_ENV_PATTERNS) {
      expect(pattern).toBeInstanceOf(RegExp);
    }
  });
});

// ── Integration: run_command uses sanitized env ─────────────────────────────

describe("run_command env sanitization integration", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("passes sanitized env to spawnSync", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test-secret";
    process.env.OPENAI_API_KEY = "sk-openai-secret";

    spawnSyncMock.mockReturnValue({
      status: 0,
      stdout: "ok",
      stderr: "",
      pid: 1234,
      output: ["ok", ""],
      signal: null,
      error: undefined,
    } as SpawnSyncReturns<string>);

    const policy = getDefaultSecurityPolicy();
    policy.commandPolicy.mode = "permissive";
    policy.fileSystemPolicy.workingDirectory = tmpDir;
    const security = new SecurityManager({ policy });
    const executor = new BuiltinToolExecutor({
      workingDirectory: tmpDir,
      securityManager: security,
    });

    await executor.execute("agent-1", "run_command", { command: "echo hello" });

    expect(spawnSyncMock).toHaveBeenCalledOnce();
    const options = spawnSyncMock.mock.calls[0][2] as SpawnSyncOptions;
    expect(options).toHaveProperty("env");
    expect(typeof options.env).toBe("object");

    const env = options.env as Record<string, string>;
    expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(env).not.toHaveProperty("OPENAI_API_KEY");

    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });
});
