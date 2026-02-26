import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  statSync,
} from "node:fs";
import { join, resolve, relative, normalize, sep, basename } from "node:path";
import { homedir, tmpdir } from "node:os";
import { TeamStore, type ProviderConfig, type SecurityPolicy } from "@powerplay/core";
import { z } from "zod";

// ── Paths ───────────────────────────────────────────────────────────────────

const CONFIG_DIR = join(homedir(), ".powerplay");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

// ── Trust entry schema ──────────────────────────────────────────────────────

export const TrustedDirectoryEntrySchema = z.object({
  path: z.string(),
  mode: z.enum(["read-only", "full"]).default("full"),
  expiresAt: z.string().optional(),
});
export type TrustedDirectoryEntry = z.infer<typeof TrustedDirectoryEntrySchema>;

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
    /** Directories permanently trusted for agent file operations (legacy: string[]) */
    trustedDirectories: z.array(
      z.union([z.string(), TrustedDirectoryEntrySchema])
    ).optional(),
    /** Files explicitly unprotected (override default protected patterns) */
    unprotectedFiles: z.array(z.string()).optional(),
    /** Protect git-tracked files more strictly */
    protectGitTracked: z.boolean().optional(),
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

// ── Directory Trust Management ──────────────────────────────────────────────

// ── Default protected file patterns ─────────────────────────────────────────

/**
 * Default protected file patterns. These files are protected even within
 * trusted directories unless explicitly unprotected via config.
 */
export const DEFAULT_PROTECTED_PATTERNS = [
  // Credentials and secrets
  ".env",
  ".env.*",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "id_rsa*",
  "id_ed25519*",
  "id_ecdsa*",
  "*.gpg",
  "*.asc",
  // System files
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".git-credentials",
  // Config with potential secrets
  "**/credentials.json",
  "**/service-account*.json",
  "**/.aws/credentials",
  "**/.kube/config",
];

/**
 * Normalize a directory path for consistent comparison.
 */
function normalizeDirPath(dir: string): string {
  let normalized = resolve(dir);
  // Ensure consistent casing on Windows
  if (process.platform === "win32") {
    normalized = normalized.toLowerCase();
  }
  // Remove trailing separator
  if (normalized.endsWith(sep) && normalized.length > 1) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

/**
 * Get the path from a trusted directory entry (handles legacy string format).
 */
function getTrustedPath(entry: string | TrustedDirectoryEntry): string {
  return typeof entry === "string" ? entry : entry.path;
}

/**
 * Get the trust mode from a trusted directory entry.
 */
function getTrustMode(entry: string | TrustedDirectoryEntry): "read-only" | "full" {
  return typeof entry === "string" ? "full" : (entry.mode ?? "full");
}

/**
 * Check if a trusted directory entry has expired.
 */
function isExpired(entry: string | TrustedDirectoryEntry): boolean {
  if (typeof entry === "string") return false;
  if (!entry.expiresAt) return false;
  return new Date(entry.expiresAt) < new Date();
}

/**
 * Check if a directory is within the system temp directory.
 */
export function isWithinTempDir(dir: string): boolean {
  const normalizedDir = normalizeDirPath(dir);
  const systemTemp = normalizeDirPath(tmpdir());
  
  // Check if within system temp
  if (normalizedDir === systemTemp) return true;
  const rel = relative(systemTemp, normalizedDir);
  if (rel && !rel.startsWith("..") && !rel.startsWith(sep)) {
    return true;
  }
  
  // Also check TEMP/TMP env vars on Windows
  if (process.platform === "win32") {
    for (const envVar of ["TEMP", "TMP"]) {
      const envPath = process.env[envVar];
      if (envPath) {
        const normalizedEnv = normalizeDirPath(envPath);
        if (normalizedDir === normalizedEnv) return true;
        const relEnv = relative(normalizedEnv, normalizedDir);
        if (relEnv && !relEnv.startsWith("..") && !relEnv.startsWith(sep)) {
          return true;
        }
      }
    }
  }
  
  return false;
}

/**
 * Information about a trust match including mode.
 */
export interface TrustInfo {
  trusted: boolean;
  mode: "read-only" | "full" | null;
  reason: "trusted-dir" | "temp-dir" | "project-config" | "sandbox" | null;
  expiresAt?: string;
}

/**
 * Check if a directory is within a trusted directory and get trust info.
 * Filters out expired entries and returns most specific match.
 */
function findTrustEntry(
  dir: string, 
  trustedDirs: Array<string | TrustedDirectoryEntry>
): { entry: string | TrustedDirectoryEntry; exact: boolean } | null {
  const normalizedDir = normalizeDirPath(dir);
  let bestMatch: { entry: string | TrustedDirectoryEntry; exact: boolean; depth: number } | null = null;
  
  for (const entry of trustedDirs) {
    // Skip expired entries
    if (isExpired(entry)) continue;
    
    const trustedPath = getTrustedPath(entry);
    const normalizedTrusted = normalizeDirPath(trustedPath);
    
    // Exact match
    if (normalizedDir === normalizedTrusted) {
      return { entry, exact: true };
    }
    
    // Check if dir is a subdirectory of trusted
    const rel = relative(normalizedTrusted, normalizedDir);
    if (rel && !rel.startsWith("..") && !rel.startsWith(sep)) {
      // Calculate depth for specificity
      const depth = rel.split(sep).length;
      if (!bestMatch || depth < bestMatch.depth) {
        bestMatch = { entry, exact: false, depth };
      }
    }
  }
  
  return bestMatch;
}

/**
 * Check if the current directory (or specified path) is trusted and get detailed info.
 */
export function getDirectoryTrustInfo(dir: string = process.cwd()): TrustInfo {
  const config = loadConfig();
  const trustedDirs = config.trustedDirectories ?? [];
  
  // Dev mode implicitly trusts sandbox directories
  if (config.devMode) {
    const sandboxPath = config.sandboxPath 
      ? resolve(config.sandboxPath)
      : resolve(process.cwd(), "sandbox");
    const sandboxMatch = findTrustEntry(dir, [sandboxPath]);
    if (sandboxMatch) {
      return { trusted: true, mode: "full", reason: "sandbox" };
    }
  }
  
  // Check if within a trusted directory
  const trustMatch = findTrustEntry(dir, trustedDirs);
  if (trustMatch) {
    const mode = getTrustMode(trustMatch.entry);
    const expiresAt = typeof trustMatch.entry !== "string" ? trustMatch.entry.expiresAt : undefined;
    return { trusted: true, mode, reason: "trusted-dir", expiresAt };
  }
  
  // Temp directories have implicit full trust
  if (isWithinTempDir(dir)) {
    return { trusted: true, mode: "full", reason: "temp-dir" };
  }
  
  // Directories with .powerplay.json have implicit full trust
  if (hasProjectConfig(dir)) {
    return { trusted: true, mode: "full", reason: "project-config" };
  }
  
  return { trusted: false, mode: null, reason: null };
}

/**
 * Check if the current directory (or specified path) is trusted.
 */
export function isDirectoryTrusted(dir: string = process.cwd()): boolean {
  return getDirectoryTrustInfo(dir).trusted;
}

/**
 * Check if a directory has write access (full trust, not read-only).
 */
export function hasWriteAccess(dir: string = process.cwd()): boolean {
  const info = getDirectoryTrustInfo(dir);
  return info.trusted && info.mode === "full";
}

/**
 * Get the list of trusted directories (active, non-expired).
 */
export function getTrustedDirectories(): TrustedDirectoryEntry[] {
  const config = loadConfig();
  const trustedDirs = config.trustedDirectories ?? [];
  
  return trustedDirs
    .filter(entry => !isExpired(entry))
    .map(entry => {
      if (typeof entry === "string") {
        return { path: entry, mode: "full" as const };
      }
      return entry;
    });
}

/**
 * Get all trusted directories including expired ones (for cleanup display).
 */
export function getAllTrustedDirectories(): Array<TrustedDirectoryEntry & { expired?: boolean }> {
  const config = loadConfig();
  const trustedDirs = config.trustedDirectories ?? [];
  
  return trustedDirs.map(entry => {
    if (typeof entry === "string") {
      return { path: entry, mode: "full" as const };
    }
    return { ...entry, expired: isExpired(entry) };
  });
}

/**
 * Remove expired trust entries from config.
 * Returns the number of entries removed.
 */
export function cleanupExpiredTrust(): number {
  const config = loadConfig();
  const trustedDirs = config.trustedDirectories ?? [];
  const originalLength = trustedDirs.length;
  
  const activeDirs = trustedDirs.filter(entry => !isExpired(entry));
  
  if (activeDirs.length < originalLength) {
    config.trustedDirectories = activeDirs;
    saveConfig(config);
  }
  
  return originalLength - activeDirs.length;
}

export interface TrustOptions {
  mode?: "read-only" | "full";
  /** Duration in hours for time-limited trust */
  expiresInHours?: number;
}

/**
 * Trust a directory permanently (or with expiration).
 * Returns true if the directory was added, false if already trusted with same or higher permissions.
 */
export function trustDirectory(dir: string, options: TrustOptions = {}): boolean {
  const config = loadConfig();
  const trustedDirs = config.trustedDirectories ?? [];
  const normalizedDir = normalizeDirPath(dir);
  const mode = options.mode ?? "full";
  
  // Find existing trust entry for this exact directory
  const existingIndex = trustedDirs.findIndex(entry => {
    const path = getTrustedPath(entry);
    return normalizeDirPath(path) === normalizedDir;
  });
  
  // Calculate expiration if specified
  let expiresAt: string | undefined;
  if (options.expiresInHours !== undefined && options.expiresInHours > 0) {
    const expiry = new Date();
    expiry.setHours(expiry.getHours() + options.expiresInHours);
    expiresAt = expiry.toISOString();
  }
  
  const newEntry: TrustedDirectoryEntry = {
    path: resolve(dir),
    mode,
    ...(expiresAt && { expiresAt }),
  };
  
  if (existingIndex !== -1) {
    const existing = trustedDirs[existingIndex];
    const existingMode = getTrustMode(existing);
    
    // If requesting full access but already has full, no change needed
    // If requesting read-only but already has full, no change (don't downgrade)
    if (existingMode === "full" && mode === "read-only") {
      return false; // Already has higher permissions
    }
    
    // Update existing entry
    trustedDirs[existingIndex] = newEntry;
  } else {
    // Check if a parent directory already provides sufficient trust
    const parentMatch = findTrustEntry(normalizedDir, trustedDirs);
    if (parentMatch) {
      const parentMode = getTrustMode(parentMatch.entry);
      // If parent provides full access and we want read-only, already covered
      // If parent provides same or better access, already covered
      if (parentMode === "full" || parentMode === mode) {
        return false;
      }
    }
    
    // Add new entry
    trustedDirs.push(newEntry);
  }
  
  config.trustedDirectories = trustedDirs;
  saveConfig(config);
  
  return true;
}

/**
 * Remove trust from a directory.
 * Returns true if removed, false if not found.
 */
export function untrustDirectory(dir: string): boolean {
  const config = loadConfig();
  const trustedDirs = config.trustedDirectories ?? [];
  const normalizedDir = normalizeDirPath(dir);
  
  const index = trustedDirs.findIndex(entry => {
    const path = getTrustedPath(entry);
    return normalizeDirPath(path) === normalizedDir;
  });
  
  if (index === -1) {
    return false;
  }
  
  trustedDirs.splice(index, 1);
  config.trustedDirectories = trustedDirs;
  saveConfig(config);
  
  return true;
}

/**
 * Check if the home directory would be trusted (dangerous).
 */
export function wouldTrustHomeDirectory(dir: string): boolean {
  const normalizedDir = normalizeDirPath(dir);
  const normalizedHome = normalizeDirPath(homedir());
  return normalizedDir === normalizedHome;
}

// ── Protected file checking ─────────────────────────────────────────────────

/**
 * Check if a file matches a protected pattern.
 */
function matchesProtectedPattern(filePath: string, pattern: string): boolean {
  const fileName = basename(filePath);
  const normalizedPath = normalize(filePath);
  
  // Convert glob pattern to regex.
  // IMPORTANT: Escape dots and convert path separators BEFORE expanding
  // glob wildcards to avoid corrupting the generated regex.
  const regexPattern = pattern
    .replace(/\./g, "\\.")              // escape dots first
    .replace(/\//g, "[\\\\/]")          // cross-platform path separators
    .replace(/\*\*/g, "<<<GLOBSTAR>>>")
    .replace(/\*/g, "[^/\\\\]*")
    .replace(/<<<GLOBSTAR>>>/g, ".*")
    .replace(/\?/g, ".");
  
  const regex = new RegExp(`(^|[\\\\/])${regexPattern}$`, "i");
  
  return regex.test(normalizedPath) || regex.test(fileName);
}

/**
 * Check if a file is protected (even within trusted directories).
 * Protected files require explicit unprotection in config.
 */
export function isFileProtected(filePath: string): boolean {
  const config = loadConfig();
  const unprotectedFiles = config.unprotectedFiles ?? [];
  const normalizedPath = normalize(resolve(filePath));
  
  // Check if explicitly unprotected
  for (const unprotected of unprotectedFiles) {
    const normalizedUnprotected = normalize(resolve(unprotected));
    if (normalizedPath === normalizedUnprotected) {
      return false;
    }
    // Also check if it matches an unprotected pattern
    if (matchesProtectedPattern(normalizedPath, unprotected)) {
      return false;
    }
  }
  
  // Check against default protected patterns
  for (const pattern of DEFAULT_PROTECTED_PATTERNS) {
    if (matchesProtectedPattern(normalizedPath, pattern)) {
      return true;
    }
  }
  
  return false;
}

/**
 * Unprotect a specific file (add to unprotected list).
 */
export function unprotectFile(filePath: string): void {
  const config = loadConfig();
  const unprotectedFiles = config.unprotectedFiles ?? [];
  const normalizedPath = resolve(filePath);
  
  if (!unprotectedFiles.includes(normalizedPath)) {
    unprotectedFiles.push(normalizedPath);
    config.unprotectedFiles = unprotectedFiles;
    saveConfig(config);
  }
}

/**
 * Re-protect a file (remove from unprotected list).
 */
export function protectFile(filePath: string): boolean {
  const config = loadConfig();
  const unprotectedFiles = config.unprotectedFiles ?? [];
  const normalizedPath = resolve(filePath);
  
  const index = unprotectedFiles.indexOf(normalizedPath);
  if (index === -1) {
    return false;
  }
  
  unprotectedFiles.splice(index, 1);
  config.unprotectedFiles = unprotectedFiles;
  saveConfig(config);
  return true;
}

// ── Git-tracked file protection ─────────────────────────────────────────────

/**
 * Check if a path is within a git repository.
 */
export function isInGitRepo(dir: string = process.cwd()): boolean {
  let current = resolve(dir);
  const root = process.platform === "win32" ? current.split(sep)[0] + sep : "/";
  
  while (current !== root) {
    if (existsSync(join(current, ".git"))) {
      return true;
    }
    const parent = resolve(current, "..");
    if (parent === current) break;
    current = parent;
  }
  
  return false;
}

/**
 * Check if git-tracked file protection is enabled.
 */
export function isGitTrackedProtectionEnabled(): boolean {
  const config = loadConfig();
  return config.protectGitTracked === true;
}
