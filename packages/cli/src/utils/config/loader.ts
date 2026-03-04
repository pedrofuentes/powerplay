import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { TeamStore } from "@powerplay/core";
import {
  CliConfigSchema,
  ProjectConfigSchema,
  type CliConfig,
  type ProjectConfig,
  type EffectiveConfig,
} from "./schema.js";

// ── Paths ───────────────────────────────────────────────────────────────────

const CONFIG_DIR = join(homedir(), ".powerplay");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");
const PROJECT_CONFIG_FILE = ".powerplay.json";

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
  const tmpPath = CONFIG_FILE + ".tmp";
  writeFileSync(tmpPath, JSON.stringify(config, null, 2), "utf-8");
  renameSync(tmpPath, CONFIG_FILE);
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
    const { getCredential } = await import("../credentials.js");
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
      console.warn(`Warning: .powerplay.json has invalid fields:\n${issues}`);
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
  const tmpPath = configPath + ".tmp";
  writeFileSync(tmpPath, JSON.stringify(config, null, 2) + "\n", "utf-8");
  renameSync(tmpPath, configPath);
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
    tokenBudget: projectConfig.tokenBudget ?? globalConfig.tokenBudget,
    maxConcurrentTasks: projectConfig.maxConcurrentTasks ?? globalConfig.maxConcurrentTasks,
    teamSource: "project",
    projectConfigPath: getProjectConfigPath(dir),
  };
}

// ── Team store (shared with web via core TeamStore) ─────────────────────────

let _teamStore: TeamStore | null = null;

export function getTeamStore(): TeamStore {
  if (!_teamStore) _teamStore = new TeamStore();
  return _teamStore;
}
