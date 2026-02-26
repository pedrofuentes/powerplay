import type { TeamConfig, ProviderConfig } from "@powerplay/core";
import type { CliConfig, EffectiveConfig } from "./config.js";
import { getTeamStore, hasProjectConfig, resolveProviderConfig } from "./config.js";
import { error, warn } from "./output.js";

export interface ResolveTeamOptions {
  /** Use project-config-aware error messages (for commands that support .powerplay.json). */
  useProjectConfig?: boolean;
}

/**
 * Resolve the active team from config.
 * Prints appropriate warnings/errors and returns `null` when resolution fails.
 */
export function resolveActiveTeam(
  config: CliConfig,
  options?: ResolveTeamOptions,
): TeamConfig | null {
  const teamName = config.defaultTeam;
  if (!teamName) {
    if (options?.useProjectConfig) {
      if (hasProjectConfig()) {
        error("Project .powerplay.json is missing 'team' field.");
      } else {
        warn("No team configured. Run: powerplay init project");
      }
    } else {
      warn("No active team. Run: powerplay team use <name>");
    }
    return null;
  }

  const team = getTeamStore().findByName(teamName);
  if (!team) {
    error(`Team "${teamName}" not found.`);
    return null;
  }

  return team;
}

/**
 * Resolve provider configuration from config.
 * Prints an error and returns `null` when no API key is available.
 */
export function resolveProviderOrWarn(
  config: EffectiveConfig,
): ProviderConfig | null {
  try {
    return resolveProviderConfig(config);
  } catch {
    error(
      "No API key configured. Set ANTHROPIC_API_KEY or run: powerplay config set anthropic-key <key>",
    );
    return null;
  }
}
