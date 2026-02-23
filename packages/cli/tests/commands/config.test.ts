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
  mkdirSync: vi.fn(),
  existsSync: vi.fn((path: string) => mockFs[path.replace(/\\/g, "/")] !== undefined),
  readdirSync: vi.fn((dirPath: string) => {
    const normalizedDir = dirPath.replace(/\\/g, "/");
    const prefix = normalizedDir.endsWith("/")
      ? normalizedDir
      : normalizedDir + "/";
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

// Now import the module under test — it will use the mocked fs
import {
  loadConfig,
  saveConfig,
  getApiKey,
  getConfigDir,
  ensureConfigDir,
  saveTeamFile,
  loadTeamFile,
  listTeamFiles,
  loadAllTeamFiles,
  deleteTeamFile,
  type CliConfig,
  type SerializedTeamConfig,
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
      expect(dir).toContain(".copilot-leader");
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

  describe("team file storage", () => {
    const sampleTeam: SerializedTeamConfig = {
      id: "team-123",
      name: "test-team",
      description: "A test team",
      leader: {
        id: "agent-1",
        name: "Lead Agent",
        role: {
          id: "leader",
          title: "Team Leader",
          domain: "management",
        },
      },
      members: [
        {
          agent: {
            id: "agent-2",
            name: "Dev Agent",
            role: {
              id: "developer",
              title: "Developer",
              domain: "engineering",
            },
          },
          status: "idle",
        },
      ],
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    };

    it("should save a team file", () => {
      saveTeamFile(sampleTeam);
      const filePath = configDir() + "/teams/test-team.json";
      expect(mockFs[filePath]).toBeDefined();
      const parsed = JSON.parse(mockFs[filePath]);
      expect(parsed.name).toBe("test-team");
    });

    it("should load a saved team file", () => {
      saveTeamFile(sampleTeam);
      const loaded = loadTeamFile("test-team");
      expect(loaded).toBeDefined();
      expect(loaded?.id).toBe("team-123");
      expect(loaded?.name).toBe("test-team");
      expect(loaded?.description).toBe("A test team");
    });

    it("should return undefined for non-existent team", () => {
      const loaded = loadTeamFile("non-existent");
      expect(loaded).toBeUndefined();
    });

    it("should list saved team files", () => {
      saveTeamFile(sampleTeam);
      saveTeamFile({ ...sampleTeam, id: "team-456", name: "other-team" });
      const names = listTeamFiles();
      expect(names).toContain("test-team");
      expect(names).toContain("other-team");
    });

    it("should load all team files", () => {
      saveTeamFile(sampleTeam);
      saveTeamFile({ ...sampleTeam, id: "team-456", name: "other-team" });
      const teams = loadAllTeamFiles();
      expect(teams.length).toBe(2);
      const names = teams.map((t) => t.name);
      expect(names).toContain("test-team");
      expect(names).toContain("other-team");
    });

    it("should delete a team file", () => {
      saveTeamFile(sampleTeam);
      const deleted = deleteTeamFile("test-team");
      expect(deleted).toBe(true);
      const loaded = loadTeamFile("test-team");
      expect(loaded).toBeUndefined();
    });

    it("should return false when deleting non-existent team", () => {
      const deleted = deleteTeamFile("non-existent");
      expect(deleted).toBe(false);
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
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );
    const cmd = createConfigCommand();
    expect(cmd.name()).toBe("config");
  });

  it("should have set, get, list, and path subcommands", async () => {
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );
    const cmd = createConfigCommand();
    const subcommands = cmd.commands.map((c) => c.name());
    expect(subcommands).toContain("set");
    expect(subcommands).toContain("get");
    expect(subcommands).toContain("list");
    expect(subcommands).toContain("path");
  });

  it("should execute config path without error", async () => {
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );
    const cmd = createConfigCommand();
    await cmd.parseAsync(["path"], { from: "user" });
    expect(consoleLogs.length).toBeGreaterThan(0);
    const allOutput = consoleLogs.join(" ");
    expect(allOutput).toContain(".copilot-leader");
  });

  it("should set and get a config value", async () => {
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );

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
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );
    const cmd = createConfigCommand();
    await cmd.parseAsync(["set", "unknown-key", "value"], { from: "user" });
    expect(
      consoleErrors.some((l) => l.includes("Unknown config key")),
    ).toBe(true);
  });

  it("should reject unknown config keys on get", async () => {
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );
    const cmd = createConfigCommand();
    await cmd.parseAsync(["get", "bad-key"], { from: "user" });
    expect(
      consoleErrors.some((l) => l.includes("Unknown config key")),
    ).toBe(true);
  });

  it("should list all config values", async () => {
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );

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
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );

    const setCmd = createConfigCommand();
    await setCmd.parseAsync(
      ["set", "anthropic-key", "sk-ant-api-1234567890abcdef"],
      { from: "user" },
    );

    const allOutput = consoleLogs.join("\n");
    expect(allOutput).not.toContain("sk-ant-api-1234567890abcdef");
    expect(allOutput).toContain("sk-a");
    expect(allOutput).toContain("cdef");
  });

  it("should show not set for missing values", async () => {
    const { createConfigCommand } = await import(
      "../../src/commands/config.js"
    );

    const cmd = createConfigCommand();
    await cmd.parseAsync(["get", "default-team"], { from: "user" });
    const allOutput = consoleLogs.join("\n");
    expect(allOutput).toContain("not set");
  });
});
