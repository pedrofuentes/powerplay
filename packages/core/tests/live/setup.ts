/**
 * Shared setup for live tests — resolves which provider to use based on
 * available environment variables or stored credentials.
 *
 * Credential resolution order (for each key):
 *   1. Environment variable (ANTHROPIC_API_KEY, GITHUB_TOKEN, CLOUDFLARE_*, etc.)
 *   2. Stored config (~/.powerplay/config.json)
 *
 * Provider priority:
 *   1. Cloudflare Gateway (if CF account + gateway + Anthropic key available)
 *   2. Anthropic direct (if API key available)
 *   3. GitHub Models (if GitHub token available)
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { AIProvider } from "../../src/engine/providers/types.js";
import { AnthropicProvider } from "../../src/engine/providers/anthropic.js";
import { CloudflareGatewayProvider } from "../../src/engine/providers/cloudflare.js";
import { GitHubModelsProvider } from "../../src/engine/providers/github-models.js";

export const LIVE = process.env.POWERPLAY_LIVE_TESTS === "true";

// ── Load stored config as fallback ──────────────────────────────────────────

function loadStoredConfig(): Record<string, string> {
  try {
    const configPath = join(homedir(), ".powerplay", "config.json");
    if (existsSync(configPath)) {
      const raw = readFileSync(configPath, "utf-8");
      return JSON.parse(raw);
    }
  } catch {
    // ignore
  }
  return {};
}

const stored = loadStoredConfig();

function resolve(envVar: string, configKey?: string): string | undefined {
  return process.env[envVar] || (configKey ? stored[configKey] : undefined);
}

const ANTHROPIC_KEY = resolve("ANTHROPIC_API_KEY", "anthropicKey");
const GITHUB_TOKEN = resolve("GITHUB_TOKEN", "githubToken");
const CF_ACCOUNT = resolve("CLOUDFLARE_ACCOUNT_ID", "cloudflareAccountId");
const CF_GATEWAY = resolve("CLOUDFLARE_GATEWAY_ID", "cloudflareGatewayId");
const CF_TOKEN = resolve("CLOUDFLARE_API_TOKEN", "cloudflareApiToken");
const CF_UPSTREAM = stored.cfUpstream || "anthropic";
const CF_UPSTREAM_KEY = stored.cfUpstreamApiKey;

/** True when at least one provider can be constructed. */
export const HAS_PROVIDER =
  !!ANTHROPIC_KEY ||
  !!GITHUB_TOKEN ||
  (!!CF_ACCOUNT && !!CF_GATEWAY && (!!ANTHROPIC_KEY || !!CF_UPSTREAM_KEY));

/** Model ID — set dynamically based on provider. */
export let MODEL = "claude-haiku-3-5-20241022";

/** Create the appropriate provider from available credentials. */
export function createLiveProvider(): AIProvider {
  // Cloudflare Gateway with upstream API key (pass-through)
  if (CF_ACCOUNT && CF_GATEWAY && (ANTHROPIC_KEY || CF_UPSTREAM_KEY)) {
    const mode = ANTHROPIC_KEY ? "pass-through" : "pass-through (upstream key)";
    console.log(`  🔌 Provider: Cloudflare Gateway (${mode}, upstream: ${CF_UPSTREAM})`);
    MODEL = "claude-haiku-3-5-20241022";
    return new CloudflareGatewayProvider({
      accountId: CF_ACCOUNT,
      gatewayId: CF_GATEWAY,
      cfApiToken: CF_TOKEN,
      apiKey: ANTHROPIC_KEY,
      upstream: CF_UPSTREAM,
      upstreamApiKey: CF_UPSTREAM_KEY,
    });
  }

  // Cloudflare Gateway unified billing (CF token only, no upstream key)
  if (CF_ACCOUNT && CF_GATEWAY && CF_TOKEN) {
    console.log(`  🔌 Provider: Cloudflare Gateway (unified billing, upstream: ${CF_UPSTREAM})`);
    MODEL = "claude-haiku-3-5-20241022";
    return new CloudflareGatewayProvider({
      accountId: CF_ACCOUNT,
      gatewayId: CF_GATEWAY,
      cfApiToken: CF_TOKEN,
      upstream: CF_UPSTREAM,
    });
  }

  // Direct Anthropic
  if (ANTHROPIC_KEY) {
    console.log("  🔌 Provider: Anthropic (direct)");
    MODEL = "claude-haiku-3-5-20241022";
    return new AnthropicProvider({ apiKey: ANTHROPIC_KEY });
  }

  // GitHub Models
  if (GITHUB_TOKEN) {
    console.log("  🔌 Provider: GitHub Models");
    MODEL = "gpt-4o-mini";
    return new GitHubModelsProvider({ token: GITHUB_TOKEN });
  }

  throw new Error(
    "No provider credentials found. Set ANTHROPIC_API_KEY, GITHUB_TOKEN, " +
      "or store them via: powerplay config set <key> <value>",
  );
}

/**
 * Verify provider connectivity with a minimal API call.
 * Returns true if the provider works, false if auth fails.
 * Throws on unexpected errors (network, timeout, etc.).
 */
export async function verifyProviderConnectivity(provider: AIProvider): Promise<boolean> {
  try {
    await provider.chat({
      model: MODEL,
      maxTokens: 1,
      system: "test",
      messages: [{ role: "user", content: "hi" }],
    });
    return true;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const status = (err as { status?: number }).status;
    if (status === 401 || status === 403 || message.includes("authentication")) {
      return false;
    }
    throw err;
  }
}

/**
 * Create a provider and verify it works. Tries providers in priority order,
 * falling back to the next one if auth fails.
 * Returns { provider, connected } — connected is false only when ALL providers fail.
 */
export async function createVerifiedProvider(): Promise<{ provider: AIProvider; connected: boolean }> {
  const candidates: Array<() => AIProvider> = [];

  // Priority 1: Cloudflare with upstream key
  if (CF_ACCOUNT && CF_GATEWAY && (ANTHROPIC_KEY || CF_UPSTREAM_KEY)) {
    candidates.push(() => {
      console.log(`  🔌 Trying: Cloudflare Gateway (pass-through, upstream: ${CF_UPSTREAM})`);
      MODEL = "claude-haiku-3-5-20241022";
      return new CloudflareGatewayProvider({
        accountId: CF_ACCOUNT!, gatewayId: CF_GATEWAY!,
        cfApiToken: CF_TOKEN, apiKey: ANTHROPIC_KEY,
        upstream: CF_UPSTREAM, upstreamApiKey: CF_UPSTREAM_KEY,
      });
    });
  }

  // Priority 2: Cloudflare unified billing
  if (CF_ACCOUNT && CF_GATEWAY && CF_TOKEN) {
    candidates.push(() => {
      console.log(`  🔌 Trying: Cloudflare Gateway (unified billing, upstream: ${CF_UPSTREAM})`);
      MODEL = "claude-haiku-3-5-20241022";
      return new CloudflareGatewayProvider({
        accountId: CF_ACCOUNT!, gatewayId: CF_GATEWAY!,
        cfApiToken: CF_TOKEN, upstream: CF_UPSTREAM,
      });
    });
  }

  // Priority 3: Direct Anthropic
  if (ANTHROPIC_KEY) {
    candidates.push(() => {
      console.log("  🔌 Trying: Anthropic (direct)");
      MODEL = "claude-haiku-3-5-20241022";
      return new AnthropicProvider({ apiKey: ANTHROPIC_KEY! });
    });
  }

  // Priority 4: GitHub Models
  if (GITHUB_TOKEN) {
    candidates.push(() => {
      console.log("  🔌 Trying: GitHub Models");
      MODEL = "gpt-4o-mini";
      return new GitHubModelsProvider({ token: GITHUB_TOKEN! });
    });
  }

  // Try each candidate in order
  for (const create of candidates) {
    const provider = create();
    const ok = await verifyProviderConnectivity(provider);
    if (ok) {
      console.log("  ✅ Provider connected successfully");
      return { provider, connected: true };
    }
    console.warn("  ⚠️  Auth failed, trying next provider...");
  }

  console.warn("  ⚠️  All providers failed. Skipping live provider tests.");
  return { provider: candidates.length > 0 ? candidates[0]() : createLiveProvider(), connected: false };
}
