import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { ModelInfo } from "./types.js";

// ── Options ─────────────────────────────────────────────────────────────────

export interface OpenAIDirectProviderOptions {
  apiKey: string;
  baseURL?: string;
}

// ── OpenAI Direct Provider ──────────────────────────────────────────────────

export class OpenAIDirectProvider extends OpenAICompatibleProvider {
  static readonly MODEL_CATALOG: ModelInfo[] = [
    {
      id: "gpt-4o",
      apiId: "gpt-4o",
      description: "GPT-4o — fast multimodal model",
      contextWindow: 128_000,
    },
    {
      id: "gpt-4o-mini",
      apiId: "gpt-4o-mini",
      description: "GPT-4o Mini — cost-effective",
      contextWindow: 128_000,
    },
    {
      id: "gpt-4-turbo",
      apiId: "gpt-4-turbo",
      description: "GPT-4 Turbo — latest GPT-4",
      contextWindow: 128_000,
    },
    { id: "o1", apiId: "o1", description: "o1 — reasoning model", contextWindow: 200_000 },
    {
      id: "o1-mini",
      apiId: "o1-mini",
      description: "o1 Mini — fast reasoning",
      contextWindow: 128_000,
    },
    {
      id: "o3-mini",
      apiId: "o3-mini",
      description: "o3 Mini — next-gen reasoning",
      contextWindow: 200_000,
    },
  ];

  constructor(options: OpenAIDirectProviderOptions) {
    super({
      apiKey: options.apiKey,
      baseURL: options.baseURL ?? "https://api.openai.com/v1",
      models: OpenAIDirectProvider.MODEL_CATALOG,
      name: "openai",
    });
  }
}
