import type { AIProvider, ProviderConfig } from "./types.js";
import { AnthropicProvider } from "./anthropic.js";
import { CloudflareGatewayProvider } from "./cloudflare.js";
import { GitHubModelsProvider } from "./github-models.js";
import { CopilotProvider } from "./copilot.js";
import { OpenAIDirectProvider } from "./openai-direct.js";
import { OllamaProvider } from "./ollama.js";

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

    case "openai":
      return new OpenAIDirectProvider({ apiKey: config.apiKey, baseURL: config.baseURL });

    case "ollama":
      return new OllamaProvider({ baseURL: config.baseURL });

    default: {
      throw new Error(
        `Unknown provider type: ${(config as { type: string }).type}`,
      );
    }
  }
}
