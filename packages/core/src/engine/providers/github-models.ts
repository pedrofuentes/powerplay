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
    // ── OpenAI Models ───────────────────────────────────────────────────────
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
      id: "o1",
      apiId: "o1",
      description: "OpenAI o1 — advanced reasoning",
      contextWindow: 200_000,
    },
    {
      id: "o1-mini",
      apiId: "o1-mini",
      description: "OpenAI o1-mini — fast reasoning",
      contextWindow: 128_000,
    },
    {
      id: "o1-preview",
      apiId: "o1-preview",
      description: "OpenAI o1 Preview — reasoning preview",
      contextWindow: 128_000,
    },
    {
      id: "o3-mini",
      apiId: "o3-mini",
      description: "OpenAI o3-mini — latest reasoning model",
      contextWindow: 200_000,
    },
    // ── Meta Llama Models ───────────────────────────────────────────────────
    {
      id: "llama-3.3-70b",
      apiId: "Meta-Llama-3.3-70B-Instruct",
      description: "Meta Llama 3.3 70B — large open model",
      contextWindow: 128_000,
    },
    {
      id: "llama-3.2-90b-vision",
      apiId: "Llama-3.2-90B-Vision-Instruct",
      description: "Meta Llama 3.2 90B Vision — multimodal",
      contextWindow: 128_000,
    },
    {
      id: "llama-3.2-11b-vision",
      apiId: "Llama-3.2-11B-Vision-Instruct",
      description: "Meta Llama 3.2 11B Vision — compact multimodal",
      contextWindow: 128_000,
    },
    {
      id: "llama-3.1-405b",
      apiId: "Meta-Llama-3.1-405B-Instruct",
      description: "Meta Llama 3.1 405B — flagship model",
      contextWindow: 128_000,
    },
    {
      id: "llama-3.1-70b",
      apiId: "Meta-Llama-3.1-70B-Instruct",
      description: "Meta Llama 3.1 70B — capable open model",
      contextWindow: 128_000,
    },
    {
      id: "llama-3.1-8b",
      apiId: "Meta-Llama-3.1-8B-Instruct",
      description: "Meta Llama 3.1 8B — fast and efficient",
      contextWindow: 128_000,
    },
    // ── Mistral Models ──────────────────────────────────────────────────────
    {
      id: "mistral-large",
      apiId: "Mistral-large-2411",
      description: "Mistral Large — top-tier reasoning",
      contextWindow: 128_000,
    },
    {
      id: "mistral-large-2407",
      apiId: "Mistral-Large-2407",
      description: "Mistral Large 2407 — stable version",
      contextWindow: 128_000,
    },
    {
      id: "mistral-small",
      apiId: "Mistral-small",
      description: "Mistral Small — balanced performance",
      contextWindow: 32_000,
    },
    {
      id: "mistral-nemo",
      apiId: "Mistral-Nemo",
      description: "Mistral Nemo — lightweight model",
      contextWindow: 128_000,
    },
    {
      id: "ministral-3b",
      apiId: "Ministral-3B",
      description: "Ministral 3B — ultra-fast edge model",
      contextWindow: 128_000,
    },
    {
      id: "codestral-2501",
      apiId: "Codestral-2501",
      description: "Codestral — coding specialist",
      contextWindow: 256_000,
    },
    // ── Cohere Models ───────────────────────────────────────────────────────
    {
      id: "cohere-command-r",
      apiId: "Cohere-command-r-08-2024",
      description: "Cohere Command R — RAG optimized",
      contextWindow: 128_000,
    },
    {
      id: "cohere-command-r-plus",
      apiId: "Cohere-command-r-plus-08-2024",
      description: "Cohere Command R+ — enhanced RAG",
      contextWindow: 128_000,
    },
    // ── AI21 Models ─────────────────────────────────────────────────────────
    {
      id: "jamba-1.5-large",
      apiId: "AI21-Jamba-1.5-Large",
      description: "AI21 Jamba 1.5 Large — hybrid architecture",
      contextWindow: 256_000,
    },
    {
      id: "jamba-1.5-mini",
      apiId: "AI21-Jamba-1.5-Mini",
      description: "AI21 Jamba 1.5 Mini — efficient hybrid",
      contextWindow: 256_000,
    },
    // ── DeepSeek Models ─────────────────────────────────────────────────────
    {
      id: "deepseek-r1",
      apiId: "DeepSeek-R1",
      description: "DeepSeek R1 — advanced reasoning",
      contextWindow: 64_000,
    },
    // ── Microsoft Phi Models ────────────────────────────────────────────────
    {
      id: "phi-4",
      apiId: "Phi-4",
      description: "Microsoft Phi-4 — compact powerhouse",
      contextWindow: 16_000,
    },
    {
      id: "phi-3.5-moe",
      apiId: "Phi-3.5-MoE-instruct",
      description: "Microsoft Phi-3.5 MoE — mixture of experts",
      contextWindow: 128_000,
    },
    {
      id: "phi-3.5-mini",
      apiId: "Phi-3.5-mini-instruct",
      description: "Microsoft Phi-3.5 Mini — ultra-compact",
      contextWindow: 128_000,
    },
    {
      id: "phi-3.5-vision",
      apiId: "Phi-3.5-vision-instruct",
      description: "Microsoft Phi-3.5 Vision — multimodal",
      contextWindow: 128_000,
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
