import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { ModelInfo } from "./types.js";

// ── Options ─────────────────────────────────────────────────────────────────

export interface OllamaProviderOptions {
  baseURL?: string;
  models?: ModelInfo[];
}

// ── Ollama Provider ─────────────────────────────────────────────────────────

export class OllamaProvider extends OpenAICompatibleProvider {
  static readonly DEFAULT_MODELS: ModelInfo[] = [
    { id: "llama3.1", apiId: "llama3.1", description: "Llama 3.1 8B", contextWindow: 128_000 },
    {
      id: "llama3.1:70b",
      apiId: "llama3.1:70b",
      description: "Llama 3.1 70B",
      contextWindow: 128_000,
    },
    { id: "codellama", apiId: "codellama", description: "Code Llama", contextWindow: 16_000 },
    { id: "mistral", apiId: "mistral", description: "Mistral 7B", contextWindow: 32_000 },
    { id: "mixtral", apiId: "mixtral", description: "Mixtral 8x7B", contextWindow: 32_000 },
    {
      id: "deepseek-coder-v2",
      apiId: "deepseek-coder-v2",
      description: "DeepSeek Coder V2",
      contextWindow: 128_000,
    },
    {
      id: "qwen2.5-coder",
      apiId: "qwen2.5-coder",
      description: "Qwen 2.5 Coder",
      contextWindow: 32_000,
    },
    { id: "phi3", apiId: "phi3", description: "Phi-3 Mini", contextWindow: 128_000 },
  ];

  constructor(options: OllamaProviderOptions = {}) {
    super({
      apiKey: "ollama", // Ollama doesn't need an API key
      baseURL: options.baseURL ?? "http://localhost:11434/v1",
      models: options.models ?? OllamaProvider.DEFAULT_MODELS,
      name: "ollama",
    });
  }
}
