import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { ModelInfo } from "./types.js";

// ── Options ─────────────────────────────────────────────────────────────────

export interface GitHubModelsProviderOptions {
  token: string;
}

// ── GitHub Models Provider ──────────────────────────────────────────────────

/**
 * Connects to GitHub Models (OpenAI-compatible API) at
 * https://models.inference.ai.azure.com.
 * Authenticate with a GitHub Personal Access Token.
 */
export class GitHubModelsProvider extends OpenAICompatibleProvider {
  static readonly MODEL_CATALOG: ModelInfo[] = [
    {
      id: "gpt-4o",
      apiId: "gpt-4o",
      description: "OpenAI GPT-4o — fast multimodal model",
      contextWindow: 128_000,
    },
    {
      id: "gpt-4o-mini",
      apiId: "gpt-4o-mini",
      description: "OpenAI GPT-4o Mini — cost-effective",
      contextWindow: 128_000,
    },
    {
      id: "o3-mini",
      apiId: "o3-mini",
      description: "OpenAI o3-mini — reasoning model",
      contextWindow: 200_000,
    },
  ];

  constructor(options: GitHubModelsProviderOptions) {
    super({
      baseURL: "https://models.inference.ai.azure.com",
      apiKey: options.token,
      models: GitHubModelsProvider.MODEL_CATALOG,
      name: "github-models",
    });
  }
}
