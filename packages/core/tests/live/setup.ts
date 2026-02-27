/**
 * Shared setup for live tests — resolves which provider to use based on
 * available environment variables or stored credentials.
 *
 * Credential resolution order (for each key):
 *   1. Environment variable (ANTHROPIC_API_KEY, CLOUDFLARE_*, etc.)
 *   2. Stored config (~/.powerplay/config.json)
 *
 * Supports:
 *   - Anthropic direct  (ANTHROPIC_API_KEY or stored anthropic-key)
 *   - Cloudflare Gateway unified billing (CF account + gateway + token)
 *   - Cloudflare Gateway pass-through (CF account + gateway + Anthropic key)
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { AIProvider } from "../../src/engine/providers/types.js";
import { AnthropicProvider } from "../../src/engine/providers/anthropic.js";
import { CloudflareGatewayProvider } from "../../src/engine/providers/cloudflare.js";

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
const CF_ACCOUNT = resolve("CLOUDFLARE_ACCOUNT_ID", "cloudflareAccountId");
const CF_GATEWAY = resolve("CLOUDFLARE_GATEWAY_ID", "cloudflareGatewayId");
const CF_TOKEN = resolve("CLOUDFLARE_API_TOKEN", "cloudflareApiToken");

/** True when at least one provider can be constructed. */
export const HAS_PROVIDER =
  !!ANTHROPIC_KEY || (!!CF_ACCOUNT && !!CF_GATEWAY && !!CF_TOKEN);

/** Default cheap model — works on both Anthropic direct and Cloudflare gateway. */
export const MODEL = "claude-haiku-3-5-20241022";

/** Create the appropriate provider from available env vars or stored config. */
export function createLiveProvider(): AIProvider {
  // Prefer Cloudflare if all three vars are set (unified billing or pass-through)
  if (CF_ACCOUNT && CF_GATEWAY && (CF_TOKEN || ANTHROPIC_KEY)) {
    const providerName = CF_TOKEN ? "Cloudflare Gateway (unified billing)" : "Cloudflare Gateway (pass-through)";
    console.log(`  🔌 Provider: ${providerName}`);
    return new CloudflareGatewayProvider({
      accountId: CF_ACCOUNT,
      gatewayId: CF_GATEWAY,
      cfApiToken: CF_TOKEN,
      apiKey: ANTHROPIC_KEY,
    });
  }

  // Fall back to direct Anthropic
  if (ANTHROPIC_KEY) {
    console.log("  🔌 Provider: Anthropic (direct)");
    return new AnthropicProvider({ apiKey: ANTHROPIC_KEY });
  }

  throw new Error(
    "No provider credentials found. Set ANTHROPIC_API_KEY or " +
      "CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_GATEWAY_ID + CLOUDFLARE_API_TOKEN, " +
      "or store them via: powerplay config set <key> <value>",
  );
}
