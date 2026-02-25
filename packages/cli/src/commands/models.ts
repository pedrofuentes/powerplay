import { Command } from "commander";
import { SUPPORTED_MODELS, createProvider, type ModelInfo } from "@powerplay/core";
import { loadConfig, resolveProviderConfig } from "../utils/config.js";
import { header, info, dim } from "../utils/output.js";

// ── Models command ──────────────────────────────────────────────────────────

export function createModelsCommand(): Command {
  return new Command("models")
    .description("List available AI models for the current provider")
    .action(() => {
      const config = loadConfig();
      const defaultModel = config.defaultModel ?? "claude-sonnet";

      let models: ModelInfo[];
      let providerName = "anthropic";

      try {
        const providerConfig = resolveProviderConfig();
        const provider = createProvider(providerConfig);
        models = provider.models;
        providerName = provider.name;
      } catch {
        // Fall back to Anthropic defaults when provider can't be resolved
        models = SUPPORTED_MODELS;
      }

      header(`Available Models (${providerName})`);

      for (const model of models) {
        const isDefault = model.id === defaultModel;
        const marker = isDefault ? " *" : "";
        info(`${model.id}${marker}`);
        dim(`  API ID: ${model.apiId}`);
        dim(`  ${model.description}`);
      }

      console.log("");
      dim("* = configured default model");
      dim("Change with: powerplay config set default-model <model>");
    });
}
