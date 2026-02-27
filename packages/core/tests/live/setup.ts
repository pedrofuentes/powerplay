/**
 * Shared setup for live tests — resolves which provider to use based on
 * available environment variables.
 *
 * Supports:
 *   1. Anthropic direct  (ANTHROPIC_API_KEY)
 *   2. Cloudflare Gateway unified billing (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_GATEWAY_ID + CLOUDFLARE_API_TOKEN)
 *   3. Cloudflare Gateway pass-through    (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_GATEWAY_ID + ANTHROPIC_API_KEY)
 */
import type { AIProvider } from "../../src/engine/providers/types.js";
import { AnthropicProvider } from "../../src/engine/providers/anthropic.js";
import { CloudflareGatewayProvider } from "../../src/engine/providers/cloudflare.js";

export const LIVE = process.env.POWERPLAY_LIVE_TESTS === "true";

const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const CF_ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const CF_GATEWAY = process.env.CLOUDFLARE_GATEWAY_ID;
const CF_TOKEN = process.env.CLOUDFLARE_API_TOKEN;

/** True when at least one provider can be constructed. */
export const HAS_PROVIDER =
  !!ANTHROPIC_KEY || (!!CF_ACCOUNT && !!CF_GATEWAY && !!CF_TOKEN);

/** Default cheap model — works on both Anthropic direct and Cloudflare gateway. */
export const MODEL = "claude-haiku-3-5-20241022";

/** Create the appropriate provider from available env vars. */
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
      "CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_GATEWAY_ID + CLOUDFLARE_API_TOKEN",
  );
}
