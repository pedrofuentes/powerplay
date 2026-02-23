import { Command } from "commander";
import { loadConfig, saveConfig, getConfigDir } from "../utils/config.js";
import { success, error, info, header, dim } from "../utils/output.js";

// ── Valid config keys and their display names ───────────────────────────────

const VALID_KEYS: Record<string, string> = {
  "anthropic-key": "anthropicKey",
  "default-team": "defaultTeam",
  "active-team-id": "activeTeamId",
};

function resolveKey(key: string): string | undefined {
  return VALID_KEYS[key];
}

// ── Config command ──────────────────────────────────────────────────────────

export function createConfigCommand(): Command {
  const cmd = new Command("config").description("Manage CLI configuration");

  // ── set ─────────────────────────────────────────────────────────────────

  cmd
    .command("set <key> <value>")
    .description(
      "Set a config value (anthropic-key, default-team, active-team-id)",
    )
    .action((key: string, value: string) => {
      try {
        const configKey = resolveKey(key);
        if (!configKey) {
          error(
            `Unknown config key "${key}". Valid keys: ${Object.keys(VALID_KEYS).join(", ")}`,
          );
          return;
        }

        const config = loadConfig();
        (config as Record<string, unknown>)[configKey] = value;
        saveConfig(config);

        // Mask sensitive values
        const displayValue = key === "anthropic-key" ? maskKey(value) : value;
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
            key === "anthropic-key" ? maskKey(String(value)) : String(value);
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
              displayKey === "anthropic-key"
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
