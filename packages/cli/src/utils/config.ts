import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { TeamStore, type ProviderConfig } from "@powerplay/core";

// ── Paths ───────────────────────────────────────────────────────────────────

const CONFIG_DIR = join(homedir(), ".powerplay");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

// ── CLI Config ──────────────────────────────────────────────────────────────

export interface CliConfig {
  anthropicKey?: string;
  defaultTeam?: string;
  activeTeamId?: string;
  provider?: string;
  defaultModel?: string;
  cloudflareAccountId?: string;
  cloudflareGatewayId?: string;
  cloudflareApiToken?: string;
  cfUpstream?: string;
  cfUpstreamApiKey?: string;
  githubToken?: string;
}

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
    return JSON.parse(content) as CliConfig;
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
