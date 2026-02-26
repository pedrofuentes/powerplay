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
    /** Dev mode: use sandbox directory for agent file operations */
    devMode: z.boolean().optional(),
    /** Custom sandbox path (defaults to ./sandbox relative to cwd) */
    sandboxPath: z.string().optional(),
  })
  .strict();

export type CliConfig = z.infer<typeof CliConfigSchema> & {
  security?: SecurityPolicy;
};

// ── Project Config (.powerplay.json) ────────────────────────────────────────

const PROJECT_CONFIG_FILE = ".powerplay.json";

export const ProjectConfigSchema = z.object({
  team: z.string(),
  provider: z.enum(["anthropic", "cloudflare-gateway", "github-models", "copilot"]).optional(),
  defaultModel: z.string().optional(),
  sandboxPath: z.string().optional(),
  devMode: z.boolean().optional(),
}).strict();

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

export type EffectiveConfig = CliConfig & {
  teamSource: "project" | "global";
  projectConfigPath?: string;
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

/**
 * Get API key with keychain support (async version).
 * Checks: environment > keychain > config file
 */
export async function getApiKeyAsync(): Promise<string> {
  // 1. Environment variable (highest priority)
  const envKey = process.env["ANTHROPIC_API_KEY"];
  if (envKey) return envKey;

  // 2. Keychain (dynamic import to avoid load-time failures)
  try {
    const { getCredential } = await import("./credentials.js");
    const keychainKey = await getCredential("anthropic-key");
    if (keychainKey) return keychainKey;
  } catch {
    // Keychain not available, continue to config
  }

  // 3. Config file (legacy, plaintext)
  const config = loadConfig();
  if (config.anthropicKey) return config.anthropicKey;

  throw new Error(
    "No API key found. Set ANTHROPIC_API_KEY env var or run: powerplay config set anthropic-key <key>",
  );
}

// ── Project config functions ────────────────────────────────────────────────

/**
 * Load project-level configuration from .powerplay.json in the given directory.
 * Returns null if no project config file exists.
 */
export function loadProjectConfig(dir: string = process.cwd()): ProjectConfig | null {
  const configPath = join(dir, PROJECT_CONFIG_FILE);
  if (!existsSync(configPath)) return null;
  try {
    const content = readFileSync(configPath, "utf-8");
    const raw = JSON.parse(content);
    const result = ProjectConfigSchema.safeParse(raw);
    if (!result.success) {
      const issues = result.error.issues
        .map((i) => `  ${i.path.join(".")}: ${i.message}`)
        .join("\n");
      console.warn(
        `Warning: .powerplay.json has invalid fields:\n${issues}`,
      );
      return null;
    }
    return result.data;
  } catch {
    return null;
  }
}

/**
 * Save a project configuration to .powerplay.json.
 */
export function saveProjectConfig(config: ProjectConfig, dir: string = process.cwd()): void {
  const configPath = join(dir, PROJECT_CONFIG_FILE);
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf-8");
}

/**
 * Get the path to the project config file.
 */
export function getProjectConfigPath(dir: string = process.cwd()): string {
  return join(dir, PROJECT_CONFIG_FILE);
}

/**
 * Check if a project config file exists in the given directory.
 */
export function hasProjectConfig(dir: string = process.cwd()): boolean {
  return existsSync(join(dir, PROJECT_CONFIG_FILE));
}

/**
 * Load the effective configuration by merging global and project configs.
 * Project config takes precedence for team, provider, and model settings.
 */
export function loadEffectiveConfig(dir: string = process.cwd()): EffectiveConfig {
  const globalConfig = loadConfig();
  const projectConfig = loadProjectConfig(dir);

  if (!projectConfig) {
    return { ...globalConfig, teamSource: "global" };
  }

  return {
    ...globalConfig,
    defaultTeam: projectConfig.team,
    provider: projectConfig.provider ?? globalConfig.provider,
    defaultModel: projectConfig.defaultModel ?? globalConfig.defaultModel,
    sandboxPath: projectConfig.sandboxPath ?? globalConfig.sandboxPath,
    devMode: projectConfig.devMode ?? globalConfig.devMode,
    teamSource: "project",
    projectConfigPath: getProjectConfigPath(dir),
  };
}

// ── Provider config resolution ─────────────────────────────────────────────

/**
 * Resolve provider configuration from environment and config.
 * Optionally accepts an effective config to allow project-level overrides.
 */
export function resolveProviderConfig(effectiveConfig?: EffectiveConfig): ProviderConfig {
  const config = effectiveConfig ?? loadConfig();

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

/**
 * Resolve provider configuration with keychain support (async version).
 * Checks credentials in order: environment > keychain > config file
 */
export async function resolveProviderConfigAsync(
  effectiveConfig?: EffectiveConfig
): Promise<ProviderConfig> {
  const config = effectiveConfig ?? loadConfig();

  // Dynamic import to avoid load-time failures
  let getCredentialFn: ((key: string) => Promise<string | null>) | undefined;
  try {
    const credentials = await import("./credentials.js");
    // Cast to accept string since we know the keys we pass are valid
    getCredentialFn = credentials.getCredential as (key: string) => Promise<string | null>;
  } catch {
    // Keychain not available
  }

  const providerType =
    process.env["POWERPLAY_PROVIDER"] ?? config.provider ?? "anthropic";

  if (providerType === "github-models") {
    // Check env > keychain > config
    let token = process.env["GITHUB_TOKEN"];
    if (!token && getCredentialFn) {
      token = (await getCredentialFn("github-token")) ?? undefined;
    }
    if (!token) {
      token = config.githubToken;
    }
    if (!token) {
      throw new Error(
        "GitHub Models requires a GitHub Personal Access Token. " +
          "Set GITHUB_TOKEN env var or run: powerplay config set github-token <token>",
      );
    }
    return { type: "github-models", token };
  }

  if (providerType === "copilot") {
    // Check keychain > config for copilot access token
    let accessToken: string | undefined;
    if (getCredentialFn) {
      accessToken = (await getCredentialFn("copilot-access-token")) ?? undefined;
    }
    if (!accessToken) {
      accessToken = config.copilotAccessToken;
    }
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

    // Check env > keychain > config for tokens
    let cfApiToken = process.env["CLOUDFLARE_API_TOKEN"];
    if (!cfApiToken && getCredentialFn) {
      cfApiToken = (await getCredentialFn("cloudflare-api-token")) ?? undefined;
    }
    if (!cfApiToken) {
      cfApiToken = config.cloudflareApiToken;
    }

    let cfUpstreamApiKey: string | undefined;
    if (getCredentialFn) {
      cfUpstreamApiKey =
        (await getCredentialFn("cf-upstream-api-key")) ?? undefined;
    }
    if (!cfUpstreamApiKey) {
      cfUpstreamApiKey = config.cfUpstreamApiKey;
    }

    const cfUpstream = config.cfUpstream;

    // For Anthropic upstream (default), try to get the Anthropic API key
    let apiKey: string | undefined;
    if (!cfUpstream || cfUpstream === "anthropic") {
      try {
        apiKey = await getApiKeyAsync();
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

  // Default: Anthropic
  const apiKey = await getApiKeyAsync();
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
    config.githubToken ||
    config.copilotAccessToken;

  if (hasKeys) {
    warnings.push(
      "API keys are stored in plain text in config.json. " +
        "Run 'powerplay credentials migrate' to move them to your system keychain.",
    );
  }

  return warnings;
}

/**
 * Async version of checkConfigSecurity that also checks keychain availability.
 */
export async function checkConfigSecurityAsync(): Promise<string[]> {
  const warnings = checkConfigSecurity();

  try {
    const { isKeychainAvailable } = await import("./credentials.js");
    const available = await isKeychainAvailable();
    if (!available) {
      warnings.push(
        "System keychain is not available. Credentials will be stored in plain text.",
      );
    }
  } catch {
    // Credentials module not available
  }

  return warnings;
}
