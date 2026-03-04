import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// ── Mock node:fs before importing the module under test ─────────────────────
// All paths stored in mockFs are normalized to forward slashes for consistency
// across platforms (Windows uses backslash, Unix uses forward slash).

const mockFs: Record<string, string> = {};

function norm(p: string): string {
  return p.replace(/\\/g, "/");
}

vi.mock("node:fs", () => ({
  readFileSync: vi.fn((path: string) => {
    const n = path.replace(/\\/g, "/");
    if (mockFs[n] !== undefined) return mockFs[n];
    throw new Error(`ENOENT: no such file or directory, open '${path}'`);
  }),
  writeFileSync: vi.fn((path: string, data: string) => {
    mockFs[path.replace(/\\/g, "/")] = data;
  }),
  renameSync: vi.fn((oldPath: string, newPath: string) => {
    const oldNorm = oldPath.replace(/\\/g, "/");
    const newNorm = newPath.replace(/\\/g, "/");
    if (mockFs[oldNorm] !== undefined) {
      mockFs[newNorm] = mockFs[oldNorm];
      delete mockFs[oldNorm];
    }
  }),
  mkdirSync: vi.fn(),
  existsSync: vi.fn((path: string) => mockFs[path.replace(/\\/g, "/")] !== undefined),
  readdirSync: vi.fn((dirPath: string) => {
    const normalizedDir = dirPath.replace(/\\/g, "/");
    const prefix = normalizedDir.endsWith("/") ? normalizedDir : normalizedDir + "/";
    return Object.keys(mockFs)
      .filter((p) => {
        if (!p.startsWith(prefix)) return false;
        const remainder = p.slice(prefix.length);
        return remainder.length > 0 && !remainder.includes("/");
      })
      .map((p) => p.slice(prefix.length));
  }),
  unlinkSync: vi.fn((path: string) => {
    delete mockFs[path.replace(/\\/g, "/")];
  }),
}));

vi.mock("node:os", () => ({
  homedir: vi.fn(() => "/mock-home"),
}));

vi.mock("@powerplay/core", () => ({
  SUPPORTED_MODELS: [
    { id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Default" },
    { id: "claude-opus", apiId: "claude-opus-4-6", description: "Best" },
    { id: "claude-haiku", apiId: "claude-haiku-4-5-20251001", description: "Fast" },
  ],
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: [
      { id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Default" },
      { id: "claude-opus", apiId: "claude-opus-4-6", description: "Best" },
      { id: "claude-haiku", apiId: "claude-haiku-4-5-20251001", description: "Fast" },
    ],
  })),
  TeamStore: vi.fn(() => ({
    save: vi.fn(),
    get: vi.fn(),
    list: vi.fn(() => []),
    findByName: vi.fn(() => null),
    delete: vi.fn(),
    exists: vi.fn(),
    clear: vi.fn(),
  })),
}));

// Now import the module under test — it will use the mocked fs
import {
  loadConfig,
  saveConfig,
  getApiKey,
  getConfigDir,
  ensureConfigDir,
  getTeamStore,
  resolveProviderConfig,
  type CliConfig,
} from "../../src/utils/config.js";

// Helper to get normalized config dir
function configDir(): string {
  return norm(getConfigDir());
}

describe("config utilities", () => {
  const originalEnv = process.env["ANTHROPIC_API_KEY"];

  beforeEach(() => {
    for (const key of Object.keys(mockFs)) {
      delete mockFs[key];
    }
    delete process.env["ANTHROPIC_API_KEY"];
  });

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env["ANTHROPIC_API_KEY"] = originalEnv;
    } else {
      delete process.env["ANTHROPIC_API_KEY"];
    }
  });

  describe("getConfigDir", () => {
    it("should return the config directory path", () => {
      const dir = getConfigDir();
      expect(dir).toContain(".powerplay");
      expect(dir).toContain("mock-home");
    });
  });

  describe("ensureConfigDir", () => {
    it("should not throw", () => {
      expect(() => ensureConfigDir()).not.toThrow();
    });
  });

  describe("loadConfig", () => {
    it("should return empty config when no file exists", () => {
      const config = loadConfig();
      expect(config).toEqual({});
    });

    it("should load config from file", () => {
      const configPath = configDir() + "/config.json";
      mockFs[configPath] = JSON.stringify({
        anthropicKey: "sk-test",
        defaultTeam: "my-team",
      });

      const config = loadConfig();
      expect(config.anthropicKey).toBe("sk-test");
      expect(config.defaultTeam).toBe("my-team");
    });

    it("should return empty object on invalid JSON", () => {
      const configPath = configDir() + "/config.json";
      mockFs[configPath] = "not-valid-json{{{";

      const config = loadConfig();
      expect(config).toEqual({});
    });
  });

  describe("saveConfig", () => {
    it("should write config to file", () => {
      const testConfig: CliConfig = {
        defaultTeam: "test-team",
        activeTeamId: "abc123",
      };

      saveConfig(testConfig);

      const configPath = configDir() + "/config.json";
      expect(mockFs[configPath]).toBeDefined();
      const parsed = JSON.parse(mockFs[configPath]);
      expect(parsed.defaultTeam).toBe("test-team");
      expect(parsed.activeTeamId).toBe("abc123");
    });

    it("should round-trip through save/load", () => {
      saveConfig({ defaultTeam: "round-trip", anthropicKey: "sk-key" });
      const loaded = loadConfig();
      expect(loaded.defaultTeam).toBe("round-trip");
      expect(loaded.anthropicKey).toBe("sk-key");
    });

    it("should overwrite existing config on save", () => {
      saveConfig({ defaultTeam: "first" });
      saveConfig({ defaultTeam: "second" });
      const loaded = loadConfig();
      expect(loaded.defaultTeam).toBe("second");
    });
  });

  describe("getApiKey", () => {
    it("should return ANTHROPIC_API_KEY from environment", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-from-env-12345";
      expect(getApiKey()).toBe("sk-from-env-12345");
    });

    it("should fall back to config file key", () => {
      delete process.env["ANTHROPIC_API_KEY"];
      saveConfig({ anthropicKey: "sk-from-config" });
      expect(getApiKey()).toBe("sk-from-config");
    });

    it("should prefer env var over config file", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-env";
      saveConfig({ anthropicKey: "sk-config" });
      expect(getApiKey()).toBe("sk-env");
    });

    it("should throw when no key is available", () => {
      delete process.env["ANTHROPIC_API_KEY"];
      expect(() => getApiKey()).toThrow("No API key found");
    });
  });

  describe("resolveProviderConfig", () => {
    const savedEnv: Record<string, string | undefined> = {};

    beforeEach(() => {
      savedEnv["POWERPLAY_PROVIDER"] = process.env["POWERPLAY_PROVIDER"];
      savedEnv["CLOUDFLARE_ACCOUNT_ID"] = process.env["CLOUDFLARE_ACCOUNT_ID"];
      savedEnv["CLOUDFLARE_GATEWAY_ID"] = process.env["CLOUDFLARE_GATEWAY_ID"];
      savedEnv["CLOUDFLARE_API_TOKEN"] = process.env["CLOUDFLARE_API_TOKEN"];
      savedEnv["GITHUB_TOKEN"] = process.env["GITHUB_TOKEN"];
      delete process.env["POWERPLAY_PROVIDER"];
      delete process.env["CLOUDFLARE_ACCOUNT_ID"];
      delete process.env["CLOUDFLARE_GATEWAY_ID"];
      delete process.env["CLOUDFLARE_API_TOKEN"];
      delete process.env["GITHUB_TOKEN"];
    });

    afterEach(() => {
      for (const [key, val] of Object.entries(savedEnv)) {
        if (val !== undefined) {
          process.env[key] = val;
        } else {
          delete process.env[key];
        }
      }
    });

    it("should default to anthropic provider", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      const config = resolveProviderConfig();
      expect(config.type).toBe("anthropic");
      expect(config.apiKey).toBe("sk-test");
    });

    it("should use provider from config file", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      saveConfig({ provider: "anthropic" });
      const config = resolveProviderConfig();
      expect(config.type).toBe("anthropic");
    });

    it("should use POWERPLAY_PROVIDER env var", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      process.env["POWERPLAY_PROVIDER"] = "anthropic";
      const config = resolveProviderConfig();
      expect(config.type).toBe("anthropic");
    });

    it("should resolve cloudflare-gateway from env vars", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";
      process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc-123";
      process.env["CLOUDFLARE_GATEWAY_ID"] = "gw-456";

      const config = resolveProviderConfig();
      expect(config.type).toBe("cloudflare-gateway");
      if (config.type === "cloudflare-gateway") {
        expect(config.accountId).toBe("acc-123");
        expect(config.gatewayId).toBe("gw-456");
      }
    });

    it("should resolve cloudflare-gateway from config file", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      saveConfig({
        provider: "cloudflare-gateway",
        cloudflareAccountId: "acc-cfg",
        cloudflareGatewayId: "gw-cfg",
      });

      const config = resolveProviderConfig();
      expect(config.type).toBe("cloudflare-gateway");
      if (config.type === "cloudflare-gateway") {
        expect(config.accountId).toBe("acc-cfg");
        expect(config.gatewayId).toBe("gw-cfg");
      }
    });

    it("should prefer env vars over config for cloudflare IDs", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";
      process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc-env";
      process.env["CLOUDFLARE_GATEWAY_ID"] = "gw-env";
      saveConfig({
        cloudflareAccountId: "acc-cfg",
        cloudflareGatewayId: "gw-cfg",
      });

      const config = resolveProviderConfig();
      if (config.type === "cloudflare-gateway") {
        expect(config.accountId).toBe("acc-env");
        expect(config.gatewayId).toBe("gw-env");
      }
    });

    it("should include cfApiToken from env var", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";
      process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc-123";
      process.env["CLOUDFLARE_GATEWAY_ID"] = "gw-456";
      process.env["CLOUDFLARE_API_TOKEN"] = "cf-token-xyz";

      const config = resolveProviderConfig();
      if (config.type === "cloudflare-gateway") {
        expect(config.cfApiToken).toBe("cf-token-xyz");
      }
    });

    it("should include cfApiToken from config file", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      saveConfig({
        provider: "cloudflare-gateway",
        cloudflareAccountId: "acc-123",
        cloudflareGatewayId: "gw-456",
        cloudflareApiToken: "cf-token-cfg",
      });

      const config = resolveProviderConfig();
      if (config.type === "cloudflare-gateway") {
        expect(config.cfApiToken).toBe("cf-token-cfg");
      }
    });

    it("should omit cfApiToken when not configured", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";
      process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc-123";
      process.env["CLOUDFLARE_GATEWAY_ID"] = "gw-456";

      const config = resolveProviderConfig();
      if (config.type === "cloudflare-gateway") {
        expect(config.cfApiToken).toBeUndefined();
      }
    });

    it("should work with unified billing (cfApiToken only, no API key)", () => {
      delete process.env["ANTHROPIC_API_KEY"];
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";
      process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc-123";
      process.env["CLOUDFLARE_GATEWAY_ID"] = "gw-456";
      process.env["CLOUDFLARE_API_TOKEN"] = "cf-unified-token";

      const config = resolveProviderConfig();
      expect(config.type).toBe("cloudflare-gateway");
      if (config.type === "cloudflare-gateway") {
        expect(config.apiKey).toBeUndefined();
        expect(config.cfApiToken).toBe("cf-unified-token");
      }
    });

    it("should throw when cloudflare-gateway has neither API key nor cfApiToken", () => {
      delete process.env["ANTHROPIC_API_KEY"];
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";
      process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc-123";
      process.env["CLOUDFLARE_GATEWAY_ID"] = "gw-456";

      expect(() => resolveProviderConfig()).toThrow(
        "Cloudflare AI Gateway requires either an Anthropic API key or a Cloudflare API token",
      );
    });

    it("should throw when cloudflare-gateway is missing account ID", () => {
      process.env["ANTHROPIC_API_KEY"] = "sk-test";
      process.env["POWERPLAY_PROVIDER"] = "cloudflare-gateway";

      expect(() => resolveProviderConfig()).toThrow(
        "Cloudflare AI Gateway requires account ID and gateway ID",
      );
    });

    it("should throw when no API key is available", () => {
      delete process.env["ANTHROPIC_API_KEY"];
      expect(() => resolveProviderConfig()).toThrow("No API key found");
    });

    it("should resolve github-models from env var", () => {
      process.env["POWERPLAY_PROVIDER"] = "github-models";
      process.env["GITHUB_TOKEN"] = "ghp-test-token";

      const config = resolveProviderConfig();
      expect(config.type).toBe("github-models");
      if (config.type === "github-models") {
        expect(config.token).toBe("ghp-test-token");
      }
    });

    it("should resolve github-models from config file", () => {
      saveConfig({
        provider: "github-models",
        githubToken: "ghp-config-token",
      });

      const config = resolveProviderConfig();
      expect(config.type).toBe("github-models");
      if (config.type === "github-models") {
        expect(config.token).toBe("ghp-config-token");
      }
    });

    it("should prefer GITHUB_TOKEN env var over config for github-models", () => {
      process.env["POWERPLAY_PROVIDER"] = "github-models";
      process.env["GITHUB_TOKEN"] = "ghp-env-token";
      saveConfig({ githubToken: "ghp-config-token" });

      const config = resolveProviderConfig();
      if (config.type === "github-models") {
        expect(config.token).toBe("ghp-env-token");
      }
    });

    it("should throw when github-models has no token", () => {
      process.env["POWERPLAY_PROVIDER"] = "github-models";
      delete process.env["GITHUB_TOKEN"];

      expect(() => resolveProviderConfig()).toThrow(
        "GitHub Models requires a GitHub Personal Access Token",
      );
    });
  });

  describe("team store", () => {
    it("should export getTeamStore as a function", () => {
      expect(typeof getTeamStore).toBe("function");
    });
  });
});

describe("config command", () => {
  let consoleLogs: string[];
  let consoleErrors: string[];
  const originalLog = console.log;
  const originalError = console.error;

  beforeEach(() => {
    for (const key of Object.keys(mockFs)) {
      delete mockFs[key];
    }
    consoleLogs = [];
    consoleErrors = [];
    console.log = (...args: unknown[]) => {
      consoleLogs.push(args.map(String).join(" "));
    };
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args.map(String).join(" "));
    };
  });

  afterEach(() => {
    console.log = originalLog;
    console.error = originalError;
  });

  it("should import createConfigCommand without error", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");
    const cmd = createConfigCommand();
    expect(cmd.name()).toBe("config");
  });

  it("should have set, get, list, and path subcommands", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");
    const cmd = createConfigCommand();
    const subcommands = cmd.commands.map((c) => c.name());
    expect(subcommands).toContain("set");
    expect(subcommands).toContain("get");
    expect(subcommands).toContain("list");
    expect(subcommands).toContain("path");
  });

  it("should execute config path without error", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");
    const cmd = createConfigCommand();
    await cmd.parseAsync(["path"], { from: "user" });
    expect(consoleLogs.length).toBeGreaterThan(0);
    const allOutput = consoleLogs.join(" ");
    expect(allOutput).toContain(".powerplay");
  });

  it("should set and get a config value", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const setCmd = createConfigCommand();
    await setCmd.parseAsync(["set", "default-team", "my-team"], {
      from: "user",
    });
    expect(consoleLogs.some((l) => l.includes("my-team"))).toBe(true);

    consoleLogs = [];

    const getCmd = createConfigCommand();
    await getCmd.parseAsync(["get", "default-team"], { from: "user" });
    expect(consoleLogs.some((l) => l.includes("my-team"))).toBe(true);
  });

  it("should reject unknown config keys on set", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");
    const cmd = createConfigCommand();
    await cmd.parseAsync(["set", "unknown-key", "value"], { from: "user" });
    expect(consoleErrors.some((l) => l.includes("Unknown config key"))).toBe(true);
  });

  it("should reject unknown config keys on get", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");
    const cmd = createConfigCommand();
    await cmd.parseAsync(["get", "bad-key"], { from: "user" });
    expect(consoleErrors.some((l) => l.includes("Unknown config key"))).toBe(true);
  });

  it("should list all config values", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const setCmd = createConfigCommand();
    await setCmd.parseAsync(["set", "default-team", "listed-team"], {
      from: "user",
    });

    consoleLogs = [];

    const listCmd = createConfigCommand();
    await listCmd.parseAsync(["list"], { from: "user" });
    const allOutput = consoleLogs.join("\n");
    expect(allOutput).toContain("listed-team");
    expect(allOutput).toContain("anthropic-key");
  });

  it("should mask API key in output", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const setCmd = createConfigCommand();
    await setCmd.parseAsync(["set", "anthropic-key", "sk-ant-api-1234567890abcdef"], {
      from: "user",
    });

    const allOutput = consoleLogs.join("\n");
    expect(allOutput).not.toContain("sk-ant-api-1234567890abcdef");
    expect(allOutput).toContain("sk-a");
    expect(allOutput).toContain("cdef");
  });

  it("should show not set for missing values", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const cmd = createConfigCommand();
    await cmd.parseAsync(["get", "default-team"], { from: "user" });
    const allOutput = consoleLogs.join("\n");
    expect(allOutput).toContain("not set");
  });

  it("should set default-model with valid model name", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const cmd = createConfigCommand();
    await cmd.parseAsync(["set", "default-model", "claude-haiku"], {
      from: "user",
    });
    // Should show validation message
    expect(consoleLogs.some((l) => l.includes("Validating"))).toBe(true);
    // Model should be set (validation passes or fails gracefully since this is a catalog model)
    expect(consoleLogs.some((l) => l.includes("claude-haiku"))).toBe(true);
  });

  it("should reject invalid model name without dashes for default-model", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const cmd = createConfigCommand();
    // Use a model name without dashes to trigger the "Invalid model" error
    // Model names with dashes are now treated as custom model IDs
    await cmd.parseAsync(["set", "default-model", "notamodel"], {
      from: "user",
    });
    expect(consoleErrors.some((l) => l.includes("Invalid model"))).toBe(true);
  });

  it("should attempt validation for custom model IDs with dashes", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const cmd = createConfigCommand();
    // Custom model IDs with dashes trigger validation via API test call
    // In this test environment, the API call will fail (no real API)
    // but we should see "Validating" message, not "Invalid model"
    await cmd.parseAsync(["set", "default-model", "gpt-4o-custom"], {
      from: "user",
    });

    // Should NOT see the "Invalid model" error - custom models are validated, not rejected outright
    expect(consoleErrors.some((l) => l.includes("Invalid model") && !l.includes("custom"))).toBe(
      false,
    );
    // Should see validation-related messages (info or error about validation)
    const hasValidationMessage =
      consoleLogs.some((l) => l.includes("Validating")) ||
      consoleErrors.some((l) => l.includes("validation"));
    expect(hasValidationMessage).toBe(true);
  });

  it("should include default-model in config list", async () => {
    const { createConfigCommand } = await import("../../src/commands/config.js");

    const cmd = createConfigCommand();
    await cmd.parseAsync(["list"], { from: "user" });
    const allOutput = consoleLogs.join("\n");
    expect(allOutput).toContain("default-model");
  });
});
