import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import {
  SUPPORTED_MODELS,
  createProvider,
  DEFAULT_PRICING,
  parsePricingResponse,
  buildPricingPrompt,
} from "@powerplay/core";
import { loadConfig, saveConfig, getConfigDir, resolveProviderConfig } from "../utils/config.js";
import { success, error, info, header, dim, warn } from "../utils/output.js";

// ── Valid config keys and their display names ───────────────────────────────

const VALID_KEYS: Record<string, string> = {
  "anthropic-key": "anthropicKey",
  "default-team": "defaultTeam",
  "active-team-id": "activeTeamId",
  provider: "provider",
  "default-model": "defaultModel",
  "cloudflare-account-id": "cloudflareAccountId",
  "cloudflare-gateway-id": "cloudflareGatewayId",
  "cloudflare-api-token": "cloudflareApiToken",
  "github-token": "githubToken",
  "release-channel": "releaseChannel",
  "token-budget": "tokenBudget",
  "dev-mode": "devMode",
  "sandbox-path": "sandboxPath",
  "max-concurrent-tasks": "maxConcurrentTasks",
  "max-questions-per-task": "maxQuestionsPerAgentPerTask",
  "question-timeout": "questionTimeout",
};

const SENSITIVE_KEYS = new Set(["anthropic-key", "cloudflare-api-token", "github-token"]);

const BOOLEAN_KEYS = new Set(["dev-mode"]);

const NUMERIC_KEYS = new Set([
  "token-budget",
  "max-concurrent-tasks",
  "max-questions-per-task",
  "question-timeout",
]);

function resolveKey(key: string): string | undefined {
  return VALID_KEYS[key];
}

// ── Provider cache (reused within CLI command lifecycle) ───────────────────
let cachedProvider: ReturnType<typeof createProvider> | null = null;
let cachedModelSet: Set<string> | null = null;

function getCachedProvider() {
  if (!cachedProvider) {
    const providerConfig = resolveProviderConfig();
    cachedProvider = createProvider(providerConfig);
  }
  return cachedProvider;
}

function getValidModels(): Set<string> {
  if (cachedModelSet) return cachedModelSet;

  try {
    const provider = getCachedProvider();
    cachedModelSet = new Set(provider.models.map((m) => m.id));
    return cachedModelSet;
  } catch {
    // Fall back to default Anthropic models when provider can't be resolved
    return new Set(SUPPORTED_MODELS.map((m) => m.id));
  }
}

/**
 * Validate a model ID by making a test API call.
 * Returns { valid: true } if the model works, or { valid: false, error: string } if not.
 */
export async function validateModel(modelId: string): Promise<{ valid: boolean; error?: string }> {
  try {
    const provider = getCachedProvider();

    // Get the actual API model ID for catalog models (O(1) via Set lookup)
    const validModels = getValidModels();
    const isInCatalog = validModels.has(modelId);
    const catalogModel = isInCatalog ? provider.models.find((m) => m.id === modelId) : undefined;
    const apiModelId = catalogModel?.apiId ?? modelId;

    if (provider.validateModel) {
      return await provider.validateModel(apiModelId);
    }

    // Provider doesn't support validation, allow the model
    return { valid: true };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Config command ──────────────────────────────────────────────────────────

export function createConfigCommand(): Command {
  const cmd = new Command("config").description("Manage CLI configuration");

  // ── set ─────────────────────────────────────────────────────────────────

  cmd
    .command("set <key> [value]")
    .description(
      "Set a config value (anthropic-key, default-team, default-model, provider, cloudflare-account-id, cloudflare-gateway-id, cloudflare-api-token, github-token)",
    )
    .action(async (key: string, value?: string) => {
      try {
        const configKey = resolveKey(key);
        if (!configKey) {
          error(`Unknown config key "${key}". Valid keys: ${Object.keys(VALID_KEYS).join(", ")}`);
          return;
        }

        let finalValue = value;
        if (finalValue === undefined) {
          const rl = createInterface({
            input: process.stdin,
            output: process.stdout,
          });
          try {
            finalValue = (await rl.question(`Enter value for ${key}: `)).trim();
          } finally {
            rl.close();
          }
          if (!finalValue) {
            error("No value provided.");
            return;
          }
        }

        const config = loadConfig();

        // Validate model via API test call
        if (key === "default-model") {
          const validModels = getValidModels();
          const isInCatalog = validModels.has(finalValue);
          const looksLikeCustomModel =
            finalValue.includes("-") || finalValue.includes("/") || finalValue.includes(":");

          if (!isInCatalog && !looksLikeCustomModel) {
            error(
              `Invalid model "${finalValue}". Valid models: ${[...validModels].join(", ")}\n` +
                `Or use a custom API model ID (e.g., "gpt-4o-2024-08-06").`,
            );
            return;
          }

          // Validate the model via API test call
          info(`Validating model "${finalValue}"...`);
          const result = await validateModel(finalValue);

          if (!result.valid) {
            error(`Model "${finalValue}" validation failed: ${result.error}`);
            return;
          }

          if (!isInCatalog) {
            warn(`Using custom model "${finalValue}" (not in catalog).`);
          }
        }

        // Boolean parsing for boolean config keys
        let parsedValue: string | boolean | number = finalValue;
        if (BOOLEAN_KEYS.has(key)) {
          if (finalValue === "true" || finalValue === "1" || finalValue === "yes") {
            parsedValue = true;
          } else if (finalValue === "false" || finalValue === "0" || finalValue === "no") {
            parsedValue = false;
          } else {
            error(`Invalid boolean value "${finalValue}" for ${key}. Use: true/false, yes/no, 1/0`);
            return;
          }
        }

        // Numeric parsing for numeric config keys
        if (NUMERIC_KEYS.has(key)) {
          const num = parseInt(finalValue, 10);
          if (isNaN(num) || num < 0) {
            error(
              `Invalid numeric value "${finalValue}" for ${key}. Must be a non-negative integer.`,
            );
            return;
          }
          parsedValue = num;
        }

        (config as Record<string, unknown>)[configKey] = parsedValue;
        saveConfig(config);

        const displayValue = SENSITIVE_KEYS.has(key) ? maskKey(finalValue) : String(parsedValue);
        success(`Set ${key} = ${displayValue}`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── get ─────────────────────────────────────────────────────────────────

  cmd
    .command("get <key>")
    .description("Get a config value")
    .action((key: string) => {
      try {
        const configKey = resolveKey(key);
        if (!configKey) {
          error(`Unknown config key "${key}". Valid keys: ${Object.keys(VALID_KEYS).join(", ")}`);
          return;
        }

        const config = loadConfig();
        const value = (config as Record<string, unknown>)[configKey];

        if (value === undefined) {
          dim(`${key} is not set`);
        } else {
          const displayValue = SENSITIVE_KEYS.has(key) ? maskKey(String(value)) : String(value);
          info(`${key} = ${displayValue}`);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── list ────────────────────────────────────────────────────────────────

  cmd
    .command("list")
    .description("Show all config values")
    .action(() => {
      try {
        const config = loadConfig();
        header("Configuration");

        for (const [displayKey, configKey] of Object.entries(VALID_KEYS)) {
          const value = (config as Record<string, unknown>)[configKey];
          if (value !== undefined) {
            const displayValue = SENSITIVE_KEYS.has(displayKey)
              ? maskKey(String(value))
              : String(value);
            info(`${displayKey} = ${displayValue}`);
          } else {
            dim(`${displayKey} = (not set)`);
          }
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── path ────────────────────────────────────────────────────────────────

  cmd
    .command("path")
    .description("Show config directory path")
    .action(() => {
      info(getConfigDir());
    });

  // ── update-pricing ──────────────────────────────────────────────────────

  cmd
    .command("update-pricing")
    .description("Use AI to fetch current model pricing and save to config")
    .action(async () => {
      try {
        const providerConfig = resolveProviderConfig();
        const provider = createProvider(providerConfig);
        const config = loadConfig();
        const modelId = config.defaultModel ?? "claude-sonnet";

        // Resolve API model ID
        const catalogModel = provider.models.find((m) => m.id === modelId);
        const apiModelId = catalogModel?.apiId ?? modelId;

        // Collect all known model IDs
        const modelIds = Array.from(DEFAULT_PRICING.keys());

        info(`Querying ${provider.name} (${modelId}) for current pricing...`);

        const result = await provider.chat({
          model: apiModelId,
          maxTokens: 1024,
          system:
            "You are a helpful assistant that provides accurate, up-to-date API pricing information. Respond only with the requested data in the exact format specified.",
          messages: [{ role: "user", content: buildPricingPrompt(modelIds) }],
        });

        const parsed = parsePricingResponse(result.text);
        const count = Object.keys(parsed).length;

        if (count === 0) {
          warn("Could not parse any pricing data from the AI response.");
          dim("Raw response:");
          dim(result.text);
          return;
        }

        // Merge with existing pricing
        const existing = config.modelPricing ?? {};
        const merged = { ...existing, ...parsed };

        // Show before/after
        header("Pricing Update ($/1M tokens: input/output)");
        for (const [model, price] of Object.entries(parsed)) {
          const old = existing[model];
          const fmt = (p: string) => p.replace(/(\d+(?:\.\d+)?)/g, "$$$1");
          if (old && old !== price) {
            info(`  ${model}: ${fmt(old)} → ${fmt(price)}`);
          } else if (!old) {
            info(`  ${model}: ${fmt(price)} (new)`);
          } else {
            dim(`  ${model}: ${fmt(price)} (unchanged)`);
          }
        }

        // Save
        config.modelPricing = merged;
        saveConfig(config);
        console.log();
        success(`${count} model price(s) updated.`);
        dim(`Tokens used: ${result.usage.inputTokens} input / ${result.usage.outputTokens} output`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  return cmd;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function maskKey(key: string): string {
  if (key.length <= 8) return "****";
  return key.slice(0, 4) + "…" + key.slice(-4);
}
