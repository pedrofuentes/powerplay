import type { AIProvider, ProviderConfig } from "./types.js";
import { AnthropicProvider } from "./anthropic.js";
import { CloudflareGatewayProvider } from "./cloudflare.js";
import { GitHubModelsProvider } from "./github-models.js";
import { CopilotProvider } from "./copilot.js";

// ── Provider Factory ────────────────────────────────────────────────────────

export function createProvider(config: ProviderConfig): AIProvider {
  switch (config.type) {
    case "anthropic":
      return new AnthropicProvider({ apiKey: config.apiKey });

    case "cloudflare-gateway":
      return new CloudflareGatewayProvider({
        apiKey: config.apiKey,
        accountId: config.accountId,
        gatewayId: config.gatewayId,
        cfApiToken: config.cfApiToken,
        upstream: config.cfUpstream,
        upstreamApiKey: config.cfUpstreamApiKey,
      });

    case "github-models":
      return new GitHubModelsProvider({ token: config.token });

    case "copilot":
      return new CopilotProvider({
        accessToken: config.accessToken,
        sessionToken: config.sessionToken,
      });

    default: {
      const _exhaustive: never = config;
      throw new Error(
        `Unknown provider type: ${(config as { type: string }).type}`,
      );
    }
  }
}
