import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { TeamStore, type ProviderConfig, type SecurityPolicy } from "@powerplay/core";
import { z } from "zod";

// ── Paths ───────────────────────────────────────────────────────────────────

const CONFIG_DIR = join(homedir(), ".powerplay");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

// ── CLI Config Schema ───────────────────────────────────────────────────────

/** @public */
export const CliConfigSchema = z
  .object({
    anthropicKey: z.string().optional(),
    defaultTeam: z.string().optional(),
    activeTeamId: z.string().optional(),
    provider: z.enum(["anthropic", "cloudflare-gateway", "github-models", "copilot"]).optional(),
    defaultModel: z.string().optional(),
    cloudflareAccountId: z.string().optional(),
    cloudflareGatewayId: z.string().optional(),
    cloudflareApiToken: z.string().optional(),
    cfUpstream: z.string().optional(),
    cfUpstreamApiKey: z.string().optional(),
    githubToken: z.string().optional(),
    copilotAccessToken: z.string().optional(),
    tokenBudget: z.number().int().positive().optional(),
    releaseChannel: z.enum(["stable", "beta", "edge"]).optional(),
    // Security policy stored as pass-through (validated by core)
    security: z.any().optional(),
  })
  .strict();

export type CliConfig = z.infer<typeof CliConfigSchema> & {
  security?: SecurityPolicy;
};

// ── Config directory ────────────────────────────────────────────────────────

export function getConfigDir(): string {
  return CONFIG_DIR;
}

export function ensureConfigDir(): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
}

// ── Config read/write ───────────────────────────────────────────────────────

export function loadConfig(): CliConfig {
  ensureConfigDir();
  if (!existsSync(CONFIG_FILE)) {
    return {};
  }
  try {
    const content = readFileSync(CONFIG_FILE, "utf-8");
    const raw = JSON.parse(content);
    const result = CliConfigSchema.safeParse(raw);
    if (!result.success) {
      // Log validation issues but return gracefully with fallback
      const issues = result.error.issues
        .map((i) => `  ${i.path.join(".")}: ${i.message}`)
        .join("\n");
      console.warn(
        `Warning: config.json has invalid fields (using defaults for those):\n${issues}`,
      );
      // Strip invalid fields by parsing with passthrough then picking known keys
      const partial = CliConfigSchema.partial().safeParse(raw);
      return partial.success ? partial.data : {};
    }
    return result.data;
  } catch {
    return {};
  }
}

export function saveConfig(config: CliConfig): void {
  ensureConfigDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
}

// ── API Key ─────────────────────────────────────────────────────────────────

export function getApiKey(): string {
  const envKey = process.env["ANTHROPIC_API_KEY"];
  if (envKey) return envKey;

  const config = loadConfig();
  if (config.anthropicKey) return config.anthropicKey;

  throw new Error(
    "No API key found. Set ANTHROPIC_API_KEY env var or run: powerplay config set anthropic-key <key>",
  );
}

// ── Provider config resolution ─────────────────────────────────────────────

export function resolveProviderConfig(): ProviderConfig {
  const config = loadConfig();

  const providerType =
    process.env["POWERPLAY_PROVIDER"] ?? config.provider ?? "anthropic";

  if (providerType === "github-models") {
    const token = process.env["GITHUB_TOKEN"] ?? config.githubToken;
    if (!token) {
      throw new Error(
        "GitHub Models requires a GitHub Personal Access Token. " +
          "Set GITHUB_TOKEN env var or run: powerplay config set github-token <token>",
      );
    }
    return { type: "github-models", token };
  }

  if (providerType === "copilot") {
    const accessToken = config.copilotAccessToken;
    if (!accessToken) {
      throw new Error(
        "GitHub Copilot requires authentication. " +
          "Run: powerplay init copilot",
      );
    }
    return { type: "copilot", accessToken };
  }

  if (providerType === "cloudflare-gateway") {
    const accountId =
      process.env["CLOUDFLARE_ACCOUNT_ID"] ?? config.cloudflareAccountId;
    const gatewayId =
      process.env["CLOUDFLARE_GATEWAY_ID"] ?? config.cloudflareGatewayId;

    if (!accountId || !gatewayId) {
      throw new Error(
        "Cloudflare AI Gateway requires account ID and gateway ID. " +
          "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID env vars or run:\n" +
          "  powerplay config set cloudflare-account-id <id>\n" +
          "  powerplay config set cloudflare-gateway-id <id>",
      );
    }

    const cfApiToken =
      process.env["CLOUDFLARE_API_TOKEN"] ?? config.cloudflareApiToken;
    const cfUpstream = config.cfUpstream;
    const cfUpstreamApiKey = config.cfUpstreamApiKey;

    // For Anthropic upstream (default), try to get the Anthropic API key
    // For other upstreams, the upstream API key is used instead
    let apiKey: string | undefined;
    if (!cfUpstream || cfUpstream === "anthropic") {
      try {
        apiKey = getApiKey();
      } catch {
        if (!cfApiToken) {
          throw new Error(
            "Cloudflare AI Gateway requires either an Anthropic API key or a Cloudflare API token for unified billing. " +
              "Set ANTHROPIC_API_KEY env var or run:\n" +
              "  powerplay config set anthropic-key <key>\n" +
              "Or for unified billing, set CLOUDFLARE_API_TOKEN env var or run:\n" +
              "  powerplay config set cloudflare-api-token <token>",
          );
        }
      }
    }

    return {
      type: "cloudflare-gateway",
      apiKey,
      accountId,
      gatewayId,
      cfApiToken,
      cfUpstream,
      cfUpstreamApiKey,
    };
  }

  const apiKey = getApiKey();
  return { type: "anthropic", apiKey };
}

// ── Team store (shared with web via core TeamStore) ─────────────────────────

let _teamStore: TeamStore | null = null;

export function getTeamStore(): TeamStore {
  if (!_teamStore) _teamStore = new TeamStore();
  return _teamStore;
}

// ── Security checks ─────────────────────────────────────────────────────────

/**
 * Check config file permissions and warn if API keys may be exposed.
 * Returns an array of warning messages (empty if everything is OK).
 *
 * @public
 */
export function checkConfigSecurity(): string[] {
  const warnings: string[] = [];

  if (!existsSync(CONFIG_FILE)) return warnings;

  // On Unix-like systems, check file permissions
  if (process.platform !== "win32") {
    try {
      const stats = statSync(CONFIG_FILE);
      const mode = stats.mode & 0o777;
      if (mode & 0o077) {
        warnings.push(
          `Config file ${CONFIG_FILE} is readable by other users (mode: ${mode.toString(8)}). ` +
            `Run: chmod 600 ${CONFIG_FILE}`,
        );
      }
    } catch {
      // Can't check permissions — skip
    }
  }

  // Check if config contains API keys
  const config = loadConfig();
  const hasKeys =
    config.anthropicKey ||
    config.cloudflareApiToken ||
    config.cfUpstreamApiKey ||
    config.githubToken;

  if (hasKeys) {
    warnings.push(
      "API keys are stored in plain text in config.json. " +
        "For production use, prefer environment variables (ANTHROPIC_API_KEY, GITHUB_TOKEN, etc).",
    );
  }

  return warnings;
}
