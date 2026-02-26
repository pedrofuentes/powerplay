import {
  loadConfig,
  saveConfig,
  resolveProviderConfig,
} from "../../utils/config.js";
import {
  success,
  error,
  info,
  warn,
  dim,
} from "../../utils/output.js";
import { validateModel } from "../config.js";
import { createProvider } from "@powerplay/core";
import type { createInterface } from "node:readline/promises";

/**
 * Interactive model selection and validation.
 * Returns true if a model was successfully configured, false otherwise.
 */
export async function setupModel(rl: ReturnType<typeof createInterface>): Promise<boolean> {
  try {
    const providerConfig = resolveProviderConfig();
    const provider = createProvider(providerConfig);
    
    // Fetch available models from API if supported (e.g., Copilot)
    let models = provider.models;
    if (provider.fetchAvailableModels) {
      try {
        info("Fetching available models from your subscription...");
        models = await provider.fetchAvailableModels();
      } catch (err) {
        warn(`Could not fetch models: ${err instanceof Error ? err.message : String(err)}`);
        warn("Showing default model catalog instead.");
      }
    }

    if (models.length === 0) {
      warn("No models available for this provider.");
      return false;
    }

    info("Available models:");
    for (let i = 0; i < models.length; i++) {
      dim(`  ${i + 1}. ${models[i].id} — ${models[i].description}`);
    }
    dim(`  ${models.length + 1}. [Custom] — Enter a custom model ID`);

    const modelInput = (
      await rl.question(`Choose a default model (1-${models.length + 1}, default=1): `)
    ).trim();

    const modelIdx = parseInt(modelInput, 10) - 1;
    let selectedModelId: string;
    
    if (modelIdx === models.length) {
      // Custom model selected
      const customModel = (
        await rl.question("Enter custom model ID: ")
      ).trim();
      
      if (!customModel) {
        warn("No model entered, using default.");
        selectedModelId = models[0].id;
      } else {
        selectedModelId = customModel;
      }
    } else {
      selectedModelId = (models[modelIdx] ?? models[0]).id;
    }
    
    // Validate the model
    info(`Validating model "${selectedModelId}"...`);
    const validation = await validateModel(selectedModelId);
    
    if (!validation.valid) {
      error(`Model validation failed: ${validation.error}`);
      warn("Using default model instead.");
      selectedModelId = models[0].id;
      
      // Validate the fallback too
      const fallbackValidation = await validateModel(selectedModelId);
      if (!fallbackValidation.valid) {
        error(`Default model also failed: ${fallbackValidation.error}`);
        warn("You can set a model later: powerplay config set default-model <model>");
        return false;
      }
    }
    
    const config = loadConfig();
    config.defaultModel = selectedModelId;
    saveConfig(config);
    success(`Default model set to "${selectedModelId}".`);
    return true;
  } catch (err) {
    warn(`Could not configure model: ${err instanceof Error ? err.message : String(err)}`);
    warn("You can set one later: powerplay config set default-model <model>");
    return false;
  }
}
