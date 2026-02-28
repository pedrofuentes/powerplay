import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfigData: Record<string, unknown> = {};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfigData })),
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfigData, cfg);
  }),
}));

// ── Mock credentials utilities ──────────────────────────────────────────────

vi.mock("../../src/utils/credentials.js", () => ({
  isKeychainAvailable: vi.fn(async () => true),
  setCredential: vi.fn(async () => true),
  getCredential: vi.fn(async () => null),
  deleteCredential: vi.fn(async () => true),
  listCredentials: vi.fn(async () => []),
  CREDENTIAL_NAMES: {
    "anthropic-key": "Anthropic API Key",
    "github-token": "GitHub Token",
    "copilot-access-token": "Copilot Access Token",
    "cloudflare-api-token": "Cloudflare API Token",
    "cf-upstream-api-key": "Upstream API Key",
  },
  CREDENTIAL_CONFIG_KEYS: {
    "anthropic-key": "anthropicKey",
    "github-token": "githubToken",
    "copilot-access-token": "copilotAccessToken",
    "cloudflare-api-token": "cloudflareApiToken",
    "cf-upstream-api-key": "cfUpstreamApiKey",
  },
}));

// ── Mock chalk (pass-through, no ANSI codes) ────────────────────────────────

vi.mock("chalk", () => {
  const createChalk = (): unknown =>
    new Proxy((...args: unknown[]) => args.join(""), {
      get: (_target: unknown, prop: string) => {
        if (prop === "default") return createChalk();
        return createChalk();
      },
    });
  return { default: createChalk() };
});

// ── Mock node:readline/promises ─────────────────────────────────────────────

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => ({
    question: vi.fn(),
    close: vi.fn(),
  })),
}));

// ── Import command after mocks ──────────────────────────────────────────────

import { createCredentialsCommand } from "../../src/commands/credentials.js";
import {
  isKeychainAvailable,
  setCredential,
  getCredential,
  deleteCredential,
  listCredentials,
} from "../../src/utils/credentials.js";
import { loadConfig, saveConfig } from "../../src/utils/config.js";
import { createInterface } from "node:readline/promises";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearMockConfig(): void {
  for (const key of Object.keys(mockConfigData)) {
    delete mockConfigData[key];
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("credentials command", () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    clearMockConfig();
    vi.clearAllMocks();
    consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    // Default mock return values
    vi.mocked(isKeychainAvailable).mockResolvedValue(true);
    vi.mocked(setCredential).mockResolvedValue(true);
    vi.mocked(getCredential).mockResolvedValue(null);
    vi.mocked(deleteCredential).mockResolvedValue(true);
    vi.mocked(listCredentials).mockResolvedValue([]);
    vi.mocked(loadConfig).mockReturnValue({ ...mockConfigData });
  });

  // ── status ──────────────────────────────────────────────────────────────

  describe("status", () => {
    it("shows keychain available message", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      expect(isKeychainAvailable).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("System keychain is available")
      );
    });

    it("shows keychain not available message", async () => {
      vi.mocked(isKeychainAvailable).mockResolvedValue(false);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("not available")
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("plain text")
      );
    });

    it("shows credential from environment variable", async () => {
      const origKey = process.env["ANTHROPIC_API_KEY"];
      process.env["ANTHROPIC_API_KEY"] = "test-key";

      try {
        const cmd = createCredentialsCommand();
        await cmd.parseAsync(["node", "test", "status"]);

        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("environment variable")
        );
      } finally {
        if (origKey === undefined) {
          delete process.env["ANTHROPIC_API_KEY"];
        } else {
          process.env["ANTHROPIC_API_KEY"] = origKey;
        }
      }
    });

    it("shows credential from keychain", async () => {
      vi.mocked(listCredentials).mockResolvedValue(["anthropic-key"] as never);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("keychain")
      );
    });

    it("shows credential from config (plaintext)", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-abc" });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("config (plaintext)")
      );
    });

    it("shows credential as not set", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("not set")
      );
    });
  });

  // ── set ─────────────────────────────────────────────────────────────────

  describe("set", () => {
    it("stores credential in keychain with value argument", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key", "sk-abc123"]);

      expect(setCredential).toHaveBeenCalledWith("anthropic-key", "sk-abc123");
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Stored in keychain")
      );
    });

    it("removes plaintext config after keychain store", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "old-key" });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key", "sk-new"]);

      expect(saveConfig).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Removed plaintext copy")
      );
    });

    it("shows error for unknown key", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "unknown-key", "val"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Unknown credential")
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Valid keys")
      );
    });

    it("falls back to config when keychain not available", async () => {
      vi.mocked(isKeychainAvailable).mockResolvedValue(false);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key", "sk-abc"]);

      expect(saveConfig).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Stored in config file (plaintext)")
      );
    });

    it("prompts for value when not provided (keychain available)", async () => {
      const mockQuestion = vi.fn().mockResolvedValue("prompted-value");
      const mockClose = vi.fn();
      vi.mocked(createInterface).mockReturnValue({
        question: mockQuestion,
        close: mockClose,
      } as never);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key"]);

      expect(mockQuestion).toHaveBeenCalledWith(
        expect.stringContaining("Anthropic API Key")
      );
      expect(mockClose).toHaveBeenCalled();
      expect(setCredential).toHaveBeenCalledWith("anthropic-key", "prompted-value");
    });

    it("prompts for value when not provided (keychain not available)", async () => {
      vi.mocked(isKeychainAvailable).mockResolvedValue(false);
      const mockQuestion = vi.fn().mockResolvedValue("prompted-value");
      const mockClose = vi.fn();
      vi.mocked(createInterface).mockReturnValue({
        question: mockQuestion,
        close: mockClose,
      } as never);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key"]);

      expect(mockQuestion).toHaveBeenCalled();
      expect(saveConfig).toHaveBeenCalled();
    });

    it("shows error when prompted value is empty (keychain available)", async () => {
      const mockQuestion = vi.fn().mockResolvedValue("");
      vi.mocked(createInterface).mockReturnValue({
        question: mockQuestion,
        close: vi.fn(),
      } as never);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("No value provided")
      );
      expect(setCredential).not.toHaveBeenCalled();
    });

    it("shows error when prompted value is empty (keychain not available)", async () => {
      vi.mocked(isKeychainAvailable).mockResolvedValue(false);
      const mockQuestion = vi.fn().mockResolvedValue("");
      vi.mocked(createInterface).mockReturnValue({
        question: mockQuestion,
        close: vi.fn(),
      } as never);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("No value provided")
      );
      expect(saveConfig).not.toHaveBeenCalled();
    });

    it("shows error when setCredential fails", async () => {
      vi.mocked(setCredential).mockResolvedValue(false);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropic-key", "sk-abc"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Failed to store credential")
      );
    });

    it("accepts config key format (normalizeKey)", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "anthropicKey", "sk-abc"]);

      expect(setCredential).toHaveBeenCalledWith("anthropic-key", "sk-abc");
    });

    it("accepts underscore format (normalizeKey)", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "ANTHROPIC-KEY", "sk-abc"]);

      expect(setCredential).toHaveBeenCalledWith("anthropic-key", "sk-abc");
    });
  });

  // ── get ─────────────────────────────────────────────────────────────────

  describe("get", () => {
    it("shows source as environment variable when set", async () => {
      const origKey = process.env["ANTHROPIC_API_KEY"];
      process.env["ANTHROPIC_API_KEY"] = "test-env-key";

      try {
        const cmd = createCredentialsCommand();
        await cmd.parseAsync(["node", "test", "get", "anthropic-key"]);

        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("environment variable")
        );
        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("ANTHROPIC_API_KEY")
        );
      } finally {
        if (origKey === undefined) {
          delete process.env["ANTHROPIC_API_KEY"];
        } else {
          process.env["ANTHROPIC_API_KEY"] = origKey;
        }
      }
    });

    it("shows source as keychain when credential in keychain", async () => {
      vi.mocked(getCredential).mockResolvedValue("sk-keychain-val");

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("system keychain")
      );
    });

    it("shows source as config when credential in config", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-config-val" });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("config file (plaintext)")
      );
    });

    it("shows not set when credential not found anywhere", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Not set")
      );
    });

    it("shows masked value with --show from env", async () => {
      const origKey = process.env["ANTHROPIC_API_KEY"];
      process.env["ANTHROPIC_API_KEY"] = "sk-1234567890abcdef";

      try {
        const cmd = createCredentialsCommand();
        await cmd.parseAsync(["node", "test", "get", "anthropic-key", "--show"]);

        // maskValue: "sk-1...cdef"
        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("sk-1...cdef")
        );
      } finally {
        if (origKey === undefined) {
          delete process.env["ANTHROPIC_API_KEY"];
        } else {
          process.env["ANTHROPIC_API_KEY"] = origKey;
        }
      }
    });

    it("shows masked value with --show from keychain", async () => {
      vi.mocked(getCredential).mockResolvedValue("sk-abcdefghijklmnop");

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key", "--show"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("sk-a...mnop")
      );
    });

    it("shows masked value with --show from config", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-config12345678" });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key", "--show"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("sk-c...5678")
      );
    });

    it("masks short values (<=8 chars) as ****", async () => {
      vi.mocked(getCredential).mockResolvedValue("short");

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key", "--show"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("****")
      );
    });

    it("does not show value without --show flag", async () => {
      vi.mocked(getCredential).mockResolvedValue("sk-secret");

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "anthropic-key"]);

      const allArgs = consoleSpy.mock.calls.flat().join(" ");
      expect(allArgs).not.toContain("sk-secret");
    });

    it("shows error for unknown key", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "invalid-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Unknown credential")
      );
    });

    it("handles github-token env var (GITHUB_TOKEN)", async () => {
      const origKey = process.env["GITHUB_TOKEN"];
      process.env["GITHUB_TOKEN"] = "ghp_12345678abcdefgh";

      try {
        const cmd = createCredentialsCommand();
        await cmd.parseAsync(["node", "test", "get", "github-token"]);

        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("GITHUB_TOKEN")
        );
      } finally {
        if (origKey === undefined) {
          delete process.env["GITHUB_TOKEN"];
        } else {
          process.env["GITHUB_TOKEN"] = origKey;
        }
      }
    });

    it("handles cloudflare-api-token env var (CLOUDFLARE_API_TOKEN)", async () => {
      const origKey = process.env["CLOUDFLARE_API_TOKEN"];
      process.env["CLOUDFLARE_API_TOKEN"] = "cf-token-value-here";

      try {
        const cmd = createCredentialsCommand();
        await cmd.parseAsync(["node", "test", "get", "cloudflare-api-token"]);

        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("CLOUDFLARE_API_TOKEN")
        );
      } finally {
        if (origKey === undefined) {
          delete process.env["CLOUDFLARE_API_TOKEN"];
        } else {
          process.env["CLOUDFLARE_API_TOKEN"] = origKey;
        }
      }
    });

    it("returns no env var for keys without env mapping (copilot-access-token)", async () => {
      // copilot-access-token has no env var mapping, should fall through to keychain/config/not set
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "get", "copilot-access-token"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Not set")
      );
    });
  });

  // ── delete ──────────────────────────────────────────────────────────────

  describe("delete", () => {
    it("deletes credential from keychain", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "delete", "anthropic-key"]);

      expect(deleteCredential).toHaveBeenCalledWith("anthropic-key");
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Deleted from keychain")
      );
    });

    it("shows not found when credential not in keychain", async () => {
      vi.mocked(deleteCredential).mockResolvedValue(false);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "delete", "anthropic-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Not found in keychain")
      );
    });

    it("also deletes from config with --all flag", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-config-val" });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "delete", "anthropic-key", "--all"]);

      expect(deleteCredential).toHaveBeenCalledWith("anthropic-key");
      expect(saveConfig).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Deleted from config file")
      );
    });

    it("with --all does not call saveConfig when no config value", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "delete", "anthropic-key", "--all"]);

      expect(deleteCredential).toHaveBeenCalledWith("anthropic-key");
      expect(saveConfig).not.toHaveBeenCalled();
    });

    it("shows error for unknown key", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "delete", "bad-key"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Unknown credential")
      );
      expect(deleteCredential).not.toHaveBeenCalled();
    });
  });

  // ── migrate ─────────────────────────────────────────────────────────────

  describe("migrate", () => {
    it("migrates credentials from config to keychain", async () => {
      vi.mocked(loadConfig).mockReturnValue({
        anthropicKey: "sk-abc",
        githubToken: "ghp-123",
      });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(setCredential).toHaveBeenCalledWith("anthropic-key", "sk-abc");
      expect(setCredential).toHaveBeenCalledWith("github-token", "ghp-123");
      expect(saveConfig).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Migrated 2 credential(s)")
      );
    });

    it("skips credentials already in keychain", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-abc" });
      vi.mocked(getCredential).mockResolvedValue("existing-value");

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(setCredential).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("already in keychain")
      );
    });

    it("shows dry-run output without making changes", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-abc" });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate", "--dry-run"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Would migrate")
      );
      expect(setCredential).not.toHaveBeenCalled();
      expect(saveConfig).not.toHaveBeenCalled();
    });

    it("shows error when keychain not available", async () => {
      vi.mocked(isKeychainAvailable).mockResolvedValue(false);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("keychain is not available")
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Cannot migrate")
      );
    });

    it("shows no credentials to migrate when config is empty", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("No credentials found in config.json")
      );
    });

    it("shows all already in keychain message", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-abc" });
      vi.mocked(getCredential).mockResolvedValue("existing");

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("All credentials already in keychain")
      );
    });

    it("handles failed migration for individual credentials", async () => {
      vi.mocked(loadConfig).mockReturnValue({ anthropicKey: "sk-abc" });
      vi.mocked(setCredential).mockResolvedValue(false);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Failed")
      );
    });

    it("shows skipped count alongside migrated count", async () => {
      vi.mocked(loadConfig).mockReturnValue({
        anthropicKey: "sk-abc",
        githubToken: "ghp-123",
      });
      // First call: getCredential for anthropic-key returns existing, second: null
      vi.mocked(getCredential)
        .mockResolvedValueOnce("existing")
        .mockResolvedValueOnce(null);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Skipped 1")
      );
    });

    it("dry-run shows count of would-be-migrated credentials", async () => {
      vi.mocked(loadConfig).mockReturnValue({
        anthropicKey: "sk-abc",
        githubToken: "ghp-123",
        cloudflareApiToken: "cf-tok",
      });

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "migrate", "--dry-run"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Would migrate 3 credential(s)")
      );
    });
  });

  // ── list ────────────────────────────────────────────────────────────────

  describe("list", () => {
    it("shows empty message when no credentials in keychain", async () => {
      vi.mocked(listCredentials).mockResolvedValue([]);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "list"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("No credentials stored")
      );
    });

    it("lists credentials stored in keychain", async () => {
      vi.mocked(listCredentials).mockResolvedValue([
        "anthropic-key",
        "github-token",
      ] as never);

      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "list"]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Credentials in keychain")
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Anthropic API Key")
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("GitHub Token")
      );
    });
  });

  // ── normalizeKey (tested through commands) ────────────────────────────

  describe("normalizeKey (via set command)", () => {
    it("accepts standard credential key", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "github-token", "ghp-val"]);

      expect(setCredential).toHaveBeenCalledWith("github-token", "ghp-val");
    });

    it("accepts config key format", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "githubToken", "ghp-val"]);

      expect(setCredential).toHaveBeenCalledWith("github-token", "ghp-val");
    });

    it("accepts uppercase with dashes", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "GITHUB-TOKEN", "ghp-val"]);

      expect(setCredential).toHaveBeenCalledWith("github-token", "ghp-val");
    });

    it("accepts underscore format and normalizes", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "GITHUB_TOKEN", "ghp-val"]);

      expect(setCredential).toHaveBeenCalledWith("github-token", "ghp-val");
    });

    it("rejects unknown key", async () => {
      const cmd = createCredentialsCommand();
      await cmd.parseAsync(["node", "test", "set", "not-a-real-key", "val"]);

      expect(setCredential).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Unknown credential")
      );
    });
  });
});
