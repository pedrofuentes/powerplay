/**
 * Shared setup for live tests — resolves the provider using the same
 * credential resolution chain as the CLI (env → keychain → config file).
 *
 * Provider selection:
 *   - Set POWERPLAY_LIVE_PROVIDER=anthropic|cloudflare-gateway|github-models
 *     to force a specific provider
 *   - Otherwise uses the configured provider from ~/.powerplay/config.json
 *   - Falls back through providers until one connects
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { AIProvider, ProviderConfig } from "../../src/engine/providers/types.js";
import { createProvider } from "../../src/engine/providers/factory.js";

export const LIVE = process.env.POWERPLAY_LIVE_TESTS === "true";
export const VERBOSE = process.env.POWERPLAY_LIVE_VERBOSE === "true";

/** Log only when verbose mode is enabled. Uses process.stderr.write for immediate output. */
export function verbose(...args: unknown[]): void {
  if (VERBOSE) {
    const msg = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    process.stderr.write(`  📝 ${msg}\n`);
  }
}

// ── Load stored config ──────────────────────────────────────────────────────

function loadStoredConfig(): Record<string, string | undefined> {
  try {
    const configPath = join(homedir(), ".powerplay", "config.json");
    if (existsSync(configPath)) {
      return JSON.parse(readFileSync(configPath, "utf-8"));
    }
  } catch {
    // ignore
  }
  return {};
}

function env(key: string): string | undefined {
  return process.env[key] || undefined;
}

// ── Resolve provider config (mirrors CLI's resolveProviderConfig) ───────────

function resolveProviderConfigs(): ProviderConfig[] {
  const config = loadStoredConfig();
  const forced = env("POWERPLAY_LIVE_PROVIDER");
  const configured = forced ?? config.provider ?? "anthropic";
  const configs: ProviderConfig[] = [];

  // Helper to get a credential from env or config
  const cred = (envKey: string, configKey: string) =>
    env(envKey) ?? config[configKey] ?? undefined;

  // Build configs in priority order. If a specific provider is forced, only use that one.
  const tryProvider = (type: string) => {
    if (forced && forced !== type) return;

    if (type === "cloudflare-gateway") {
      const accountId = cred("CLOUDFLARE_ACCOUNT_ID", "cloudflareAccountId");
      const gatewayId = cred("CLOUDFLARE_GATEWAY_ID", "cloudflareGatewayId");
      if (!accountId || !gatewayId) return;
      const cfApiToken = cred("CLOUDFLARE_API_TOKEN", "cloudflareApiToken");
      const apiKey = cred("ANTHROPIC_API_KEY", "anthropicKey");
      if (!cfApiToken && !apiKey) return;
      configs.push({
        type: "cloudflare-gateway",
        accountId,
        gatewayId,
        cfApiToken,
        apiKey,
        cfUpstream: config.cfUpstream,
        cfUpstreamApiKey: config.cfUpstreamApiKey,
      });
    }

    if (type === "anthropic") {
      const apiKey = cred("ANTHROPIC_API_KEY", "anthropicKey");
      if (!apiKey) return;
      configs.push({ type: "anthropic", apiKey });
    }

    if (type === "github-models") {
      const token = cred("GITHUB_TOKEN", "githubToken");
      if (!token) return;
      configs.push({ type: "github-models", token });
    }

    if (type === "copilot") {
      const accessToken = config.copilotAccessToken;
      if (!accessToken) return;
      configs.push({ type: "copilot", accessToken });
    }
  };

  // Try configured provider first, then others as fallbacks
  tryProvider(configured);
  if (!forced) {
    for (const type of ["cloudflare-gateway", "anthropic", "github-models", "copilot"]) {
      if (type !== configured) tryProvider(type);
    }
  }

  return configs;
}

// ── Model selection per provider ────────────────────────────────────────────

const PROVIDER_MODELS: Record<string, string> = {
  anthropic: "claude-haiku-4-5-20251001",
  "cloudflare-gateway": "claude-haiku-4-5-20251001",
  "github-models": "gpt-4o-mini",
  copilot: "gpt-4o-mini",
};

/** Model ID — set dynamically based on active provider. */
export let MODEL = "gpt-4o-mini";

/** True when at least one provider config can be built. */
const providerConfigs = resolveProviderConfigs();
export const HAS_PROVIDER = providerConfigs.length > 0;

// ── Provider creation with connectivity verification ────────────────────────

async function verifyProvider(provider: AIProvider, model: string): Promise<boolean> {
  try {
    await provider.chat({
      model,
      maxTokens: 1,
      system: "test",
      messages: [{ role: "user", content: "hi" }],
    });
    return true;
  } catch (err: unknown) {
    const status = (err as { status?: number }).status;
    if (status === 401 || status === 403) return false;
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("authentication") || msg.includes("unauthorized")) return false;
    throw err;
  }
}

/**
 * Create a verified provider. Tries configured providers in order,
 * falls back to the next one if auth fails.
 */
export async function createVerifiedProvider(): Promise<{
  provider: AIProvider;
  connected: boolean;
}> {
  for (const config of providerConfigs) {
    const model = PROVIDER_MODELS[config.type] ?? "gpt-4o-mini";
    console.log(`  🔌 Trying: ${config.type}`);
    try {
      const provider = createProvider(config);
      const ok = await verifyProvider(provider, model);
      if (ok) {
        MODEL = model;
        console.log(`  ✅ Connected via ${config.type}`);
        return { provider, connected: true };
      }
      console.warn(`  ⚠️  ${config.type}: auth failed, trying next...`);
    } catch (err) {
      console.warn(`  ⚠️  ${config.type}: ${err instanceof Error ? err.message : err}`);
    }
  }

  console.warn("  ⚠️  All providers failed. Skipping live provider tests.");
  return {
    provider: createProvider(providerConfigs[0]),
    connected: false,
  };
}

/** Create provider without verification (for use in non-API tests). */
export function createLiveProvider(): AIProvider {
  if (providerConfigs.length === 0) {
    throw new Error("No provider credentials found.");
  }
  const config = providerConfigs[0];
  MODEL = PROVIDER_MODELS[config.type] ?? "gpt-4o-mini";
  return createProvider(config);
}
