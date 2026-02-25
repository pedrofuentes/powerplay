import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { SUPPORTED_MODELS, createProvider } from "@powerplay/core";
import { loadConfig, saveConfig, getConfigDir, resolveProviderConfig } from "../utils/config.js";
import { success, error, info, header, dim } from "../utils/output.js";

// ── Valid config keys and their display names ───────────────────────────────

const VALID_KEYS: Record<string, string> = {
  "anthropic-key": "anthropicKey",
  "default-team": "defaultTeam",
  "active-team-id": "activeTeamId",
  "provider": "provider",
  "default-model": "defaultModel",
  "cloudflare-account-id": "cloudflareAccountId",
  "cloudflare-gateway-id": "cloudflareGatewayId",
  "cloudflare-api-token": "cloudflareApiToken",
  "github-token": "githubToken",
  "release-channel": "releaseChannel",
  "token-budget": "tokenBudget",
};

const SENSITIVE_KEYS = new Set(["anthropic-key", "cloudflare-api-token", "github-token"]);

function resolveKey(key: string): string | undefined {
  return VALID_KEYS[key];
}

function getValidModels(): Set<string> {
  try {
    const providerConfig = resolveProviderConfig();
    const provider = createProvider(providerConfig);
    return new Set(provider.models.map((m) => m.id));
  } catch {
    // Fall back to default Anthropic models when provider can't be resolved
    return new Set(SUPPORTED_MODELS.map((m) => m.id));
  }
}

// ── Config command ──────────────────────────────────────────────────────────

export function createConfigCommand(): Command {
  const cmd = new Command("config").description("Manage CLI configuration");

  // ── set ─────────────────────────────────────────────────────────────────

  cmd
    .command("set <key> [value]")
    .description(
      "Set a config value (anthropic-key, default-team, default-model, provider, cloudflare-account-id, cloudflare-gateway-id, cloudflare-api-token, github-token)",
    )
    .action(async (key: string, value?: string) => {
      try {
        const configKey = resolveKey(key);
        if (!configKey) {
          error(
            `Unknown config key "${key}". Valid keys: ${Object.keys(VALID_KEYS).join(", ")}`,
          );
          return;
        }

        let finalValue = value;
        if (finalValue === undefined) {
          const rl = createInterface({
            input: process.stdin,
            output: process.stdout,
          });
          try {
            finalValue = (await rl.question(`Enter value for ${key}: `)).trim();
          } finally {
            rl.close();
          }
          if (!finalValue) {
            error("No value provided.");
            return;
          }
        }

        const config = loadConfig();

        // Validate model name against current provider's model list
        if (key === "default-model") {
          const validModels = getValidModels();
          if (!validModels.has(finalValue)) {
            error(
              `Invalid model "${finalValue}". Valid models: ${[...validModels].join(", ")}`,
            );
            return;
          }
        }

        (config as Record<string, unknown>)[configKey] = finalValue;
        saveConfig(config);

        const displayValue = SENSITIVE_KEYS.has(key) ? maskKey(finalValue) : finalValue;
        success(`Set ${key} = ${displayValue}`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── get ─────────────────────────────────────────────────────────────────

  cmd
    .command("get <key>")
    .description("Get a config value")
    .action((key: string) => {
      try {
        const configKey = resolveKey(key);
        if (!configKey) {
          error(
            `Unknown config key "${key}". Valid keys: ${Object.keys(VALID_KEYS).join(", ")}`,
          );
          return;
        }

        const config = loadConfig();
        const value = (config as Record<string, unknown>)[configKey];

        if (value === undefined) {
          dim(`${key} is not set`);
        } else {
          const displayValue =
            SENSITIVE_KEYS.has(key) ? maskKey(String(value)) : String(value);
          info(`${key} = ${displayValue}`);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── list ────────────────────────────────────────────────────────────────

  cmd
    .command("list")
    .description("Show all config values")
    .action(() => {
      try {
        const config = loadConfig();
        header("Configuration");

        for (const [displayKey, configKey] of Object.entries(VALID_KEYS)) {
          const value = (config as Record<string, unknown>)[configKey];
          if (value !== undefined) {
            const displayValue =
              SENSITIVE_KEYS.has(displayKey)
                ? maskKey(String(value))
                : String(value);
            info(`${displayKey} = ${displayValue}`);
          } else {
            dim(`${displayKey} = (not set)`);
          }
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── path ────────────────────────────────────────────────────────────────

  cmd
    .command("path")
    .description("Show config directory path")
    .action(() => {
      info(getConfigDir());
    });

  return cmd;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function maskKey(key: string): string {
  if (key.length <= 8) return "****";
  return key.slice(0, 4) + "…" + key.slice(-4);
}
