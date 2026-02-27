import type { ProviderConfig } from "@powerplay/core";
import { loadConfig, getApiKey, getApiKeyAsync } from "./loader.js";
import type { EffectiveConfig } from "./schema.js";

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

  if (providerType === "openai") {
    const apiKey =
      process.env["OPENAI_API_KEY"] ?? config.openaiApiKey;
    if (!apiKey) {
      throw new Error(
        "OpenAI provider requires an API key. " +
          "Set OPENAI_API_KEY env var or run: powerplay config set openai-key <key>",
      );
    }
    return { type: "openai", apiKey };
  }

  if (providerType === "ollama") {
    const baseURL =
      process.env["OLLAMA_BASE_URL"] ?? config.ollamaBaseUrl;
    return { type: "ollama", baseURL };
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
    const credentials = await import("../credentials.js");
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

  if (providerType === "openai") {
    let apiKey = process.env["OPENAI_API_KEY"];
    if (!apiKey && getCredentialFn) {
      apiKey = (await getCredentialFn("openai-api-key")) ?? undefined;
    }
    if (!apiKey) {
      apiKey = config.openaiApiKey;
    }
    if (!apiKey) {
      throw new Error(
        "OpenAI provider requires an API key. " +
          "Set OPENAI_API_KEY env var or run: powerplay config set openai-key <key>",
      );
    }
    return { type: "openai", apiKey };
  }

  if (providerType === "ollama") {
    const baseURL =
      process.env["OLLAMA_BASE_URL"] ?? config.ollamaBaseUrl;
    return { type: "ollama", baseURL };
  }

  // Default: Anthropic
  const apiKey = await getApiKeyAsync();
  return { type: "anthropic", apiKey };
}
