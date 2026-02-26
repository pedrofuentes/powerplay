import {
  loadConfig,
  saveConfig,
  resolveProviderConfig,
} from "../../utils/config.js";
import {
  success,
  error,
  info,
  dim,
} from "../../utils/output.js";
import {
  CopilotProvider,
  CF_UPSTREAM_PROVIDERS,
} from "@powerplay/core";
import type { createInterface } from "node:readline/promises";

/**
 * Interactive provider selection and configuration.
 * Returns true if a provider was successfully configured.
 */
export async function setupProvider(rl: ReturnType<typeof createInterface>): Promise<boolean> {
  // Choose provider
  info("Select your AI provider:");
  dim("  1. Anthropic (direct) — Claude models via Anthropic API");
  dim("  2. Cloudflare AI Gateway — Route through Cloudflare to any provider");
  dim("  3. GitHub Models — GPT-4o, Llama, Mistral, DeepSeek & more via GitHub token");
  dim("  4. GitHub Copilot — Premium models via your Copilot subscription");

  const providerInput = (
    await rl.question("Choose a provider (1-4, default=1): ")
  ).trim();

  const config = loadConfig();

  if (providerInput === "4") {
    // GitHub Copilot
    console.log();
    info("This will authenticate Powerplay with your GitHub Copilot subscription.");
    info("You'll need an active GitHub Copilot subscription.");
    console.log();

    dim("Starting device code authentication flow...");
    console.log();

    const deviceFlow = await CopilotProvider.startDeviceFlow();

    // Display the code prominently
    success(`Your verification code: ${deviceFlow.userCode}`);
    console.log();
    info(`Open: ${deviceFlow.verificationUri}`);
    info("Enter the code above to authorize Powerplay.");
    console.log();
    dim("Waiting for authorization...");

    const accessToken = await deviceFlow.pollForToken();
    config.copilotAccessToken = accessToken;
    config.provider = "copilot";
  } else if (providerInput === "3") {
    // GitHub Models
    config.provider = "github-models";
    const token = (
      await rl.question("Enter your GitHub Personal Access Token: ")
    ).trim();
    if (!token) {
      error("GitHub token is required to continue.");
      return false;
    }
    config.githubToken = token;
  } else if (providerInput === "2") {
    // Cloudflare AI Gateway
    config.provider = "cloudflare-gateway";
    const accountId = (
      await rl.question("Enter your Cloudflare Account ID: ")
    ).trim();
    if (!accountId) {
      error("Cloudflare Account ID is required.");
      return false;
    }
    config.cloudflareAccountId = accountId;

    const gatewayId = (
      await rl.question("Enter your Cloudflare Gateway ID: ")
    ).trim();
    if (!gatewayId) {
      error("Cloudflare Gateway ID is required.");
      return false;
    }
    config.cloudflareGatewayId = gatewayId;

    // Choose upstream provider
    console.log();
    info("Which AI provider do you want to route through Cloudflare?");
    for (let i = 0; i < CF_UPSTREAM_PROVIDERS.length; i++) {
      dim(`  ${i + 1}. ${CF_UPSTREAM_PROVIDERS[i].label}`);
    }

    const upstreamInput = (
      await rl.question(`Choose upstream provider (1-${CF_UPSTREAM_PROVIDERS.length}, default=1): `)
    ).trim();

    const upstreamIdx = parseInt(upstreamInput, 10) - 1;
    const selectedUpstream = CF_UPSTREAM_PROVIDERS[upstreamIdx] ?? CF_UPSTREAM_PROVIDERS[0];
    config.cfUpstream = selectedUpstream.slug;

    console.log();
    info("How do you want to authenticate?");
    dim("  1. Upstream provider API key (pass-through)");
    dim("  2. Cloudflare API token (unified billing)");

    const authChoice = (
      await rl.question("Choose auth method (1-2, default=1): ")
    ).trim();

    if (authChoice === "2") {
      const cfToken = (
        await rl.question("Enter your Cloudflare API token: ")
      ).trim();
      if (!cfToken) {
        error("Cloudflare API token is required.");
        return false;
      }
      config.cloudflareApiToken = cfToken;
    } else {
      const keyLabel = selectedUpstream.slug === "anthropic"
        ? "Anthropic API key"
        : `${selectedUpstream.label} API key`;
      const upstreamKey = (
        await rl.question(`Enter your ${keyLabel}: `)
      ).trim();
      if (!upstreamKey) {
        error(`${keyLabel} is required.`);
        return false;
      }
      if (selectedUpstream.slug === "anthropic") {
        config.anthropicKey = upstreamKey;
      } else {
        config.cfUpstreamApiKey = upstreamKey;
      }
    }
  } else {
    // Anthropic (default)
    config.provider = "anthropic";
    const apiKey = (
      await rl.question("Enter your Anthropic API key: ")
    ).trim();
    if (!apiKey) {
      error("API key is required to continue.");
      return false;
    }
    config.anthropicKey = apiKey;
  }

  saveConfig(config);
  success(`Provider "${config.provider}" configured.`);
  return true;
}

export { resolveProviderConfig };
