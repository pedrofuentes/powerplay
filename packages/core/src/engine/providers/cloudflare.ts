import Anthropic from "@anthropic-ai/sdk";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { AIProvider, ModelInfo, ProviderChatParams, ProviderChatResult } from "./types.js";
import type { StreamEvent } from "../types.js";

// ── Options ─────────────────────────────────────────────────────────────────

export interface CloudflareGatewayOptions {
  apiKey?: string;
  accountId: string;
  gatewayId: string;
  cfApiToken?: string;
  upstream?: string;
  upstreamApiKey?: string;
}

// ── Upstream provider registry ──────────────────────────────────────────────

export interface UpstreamProviderInfo {
  slug: string;
  label: string;
  apiType: "anthropic" | "openai-compatible";
  models: ModelInfo[];
}

export const CF_UPSTREAM_PROVIDERS: UpstreamProviderInfo[] = [
  {
    slug: "anthropic",
    label: "Anthropic (Claude)",
    apiType: "anthropic",
    models: AnthropicProvider.MODEL_CATALOG,
  },
  {
    slug: "openai",
    label: "OpenAI",
    apiType: "openai-compatible",
    models: [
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
        id: "gpt-4.1",
        apiId: "gpt-4.1",
        description: "GPT-4.1 — latest flagship model",
        contextWindow: 1_000_000,
      },
      {
        id: "gpt-4.1-mini",
        apiId: "gpt-4.1-mini",
        description: "GPT-4.1 Mini — balanced performance",
        contextWindow: 1_000_000,
      },
      {
        id: "o3-mini",
        apiId: "o3-mini",
        description: "o3-mini — reasoning model",
        contextWindow: 200_000,
      },
    ],
  },
  {
    slug: "groq",
    label: "Groq",
    apiType: "openai-compatible",
    models: [
      {
        id: "llama-3.3-70b",
        apiId: "llama-3.3-70b-versatile",
        description: "Llama 3.3 70B — versatile open model",
        contextWindow: 128_000,
      },
      {
        id: "llama-3.1-8b",
        apiId: "llama-3.1-8b-instant",
        description: "Llama 3.1 8B — ultra-fast inference",
        contextWindow: 128_000,
      },
      {
        id: "mixtral-8x7b",
        apiId: "mixtral-8x7b-32768",
        description: "Mixtral 8x7B — MoE architecture",
        contextWindow: 32_768,
      },
    ],
  },
  {
    slug: "mistral",
    label: "Mistral AI",
    apiType: "openai-compatible",
    models: [
      {
        id: "mistral-large",
        apiId: "mistral-large-latest",
        description: "Mistral Large — flagship model",
        contextWindow: 128_000,
      },
      {
        id: "mistral-small",
        apiId: "mistral-small-latest",
        description: "Mistral Small — cost-effective",
        contextWindow: 128_000,
      },
      {
        id: "codestral",
        apiId: "codestral-latest",
        description: "Codestral — optimized for code",
        contextWindow: 256_000,
      },
    ],
  },
  {
    slug: "deepseek",
    label: "DeepSeek",
    apiType: "openai-compatible",
    models: [
      {
        id: "deepseek-chat",
        apiId: "deepseek-chat",
        description: "DeepSeek Chat — general purpose",
        contextWindow: 128_000,
      },
      {
        id: "deepseek-reasoner",
        apiId: "deepseek-reasoner",
        description: "DeepSeek Reasoner — chain-of-thought",
        contextWindow: 128_000,
      },
    ],
  },
  {
    slug: "grok",
    label: "xAI (Grok)",
    apiType: "openai-compatible",
    models: [
      {
        id: "grok-3",
        apiId: "grok-3",
        description: "Grok 3 — flagship model",
        contextWindow: 131_072,
      },
      {
        id: "grok-3-mini",
        apiId: "grok-3-mini",
        description: "Grok 3 Mini — fast reasoning",
        contextWindow: 131_072,
      },
    ],
  },
  {
    slug: "google-ai-studio",
    label: "Google AI Studio (Gemini)",
    apiType: "openai-compatible",
    models: [
      {
        id: "gemini-2.0-flash",
        apiId: "gemini-2.0-flash",
        description: "Gemini 2.0 Flash — fast and capable",
        contextWindow: 1_048_576,
      },
      {
        id: "gemini-2.5-pro",
        apiId: "gemini-2.5-pro-preview-05-06",
        description: "Gemini 2.5 Pro — highest capability",
        contextWindow: 1_048_576,
      },
    ],
  },
];

// ── Anthropic client with external auth ─────────────────────────────────────

/**
 * Anthropic SDK client that skips built-in auth validation.
 * Used for Cloudflare AI Gateway unified billing where authentication
 * is handled externally via the cf-aig-authorization header rather than
 * the SDK's X-Api-Key or Authorization headers.
 */
class ExternalAuthAnthropic extends Anthropic {
  protected override validateHeaders() {
    // No-op: auth handled externally via cf-aig-authorization
  }

  protected override authHeaders() {
    // Return empty — Cloudflare handles auth via cf-aig-authorization header
    return {};
  }
}

// ── Cloudflare AI Gateway Provider ──────────────────────────────────────────

/**
 * Routes requests through Cloudflare AI Gateway to any supported upstream
 * provider. The gateway is a transparent proxy — API format matches the
 * upstream provider.
 *
 * Supports unified billing: when cfApiToken is provided, Cloudflare handles
 * auth via the cf-aig-authorization header. Otherwise, the upstream
 * provider's own API key is used (pass-through).
 */
export class CloudflareGatewayProvider implements AIProvider {
  readonly name = "cloudflare-gateway";
  private inner: AIProvider;

  get models(): ModelInfo[] {
    return this.inner.models;
  }

  static getUpstreamProviders(): UpstreamProviderInfo[] {
    return CF_UPSTREAM_PROVIDERS;
  }

  constructor(options: CloudflareGatewayOptions) {
    const upstream = options.upstream ?? "anthropic";
    const upstreamInfo = CF_UPSTREAM_PROVIDERS.find((p) => p.slug === upstream);

    if (!upstreamInfo) {
      throw new Error(
        `Unknown Cloudflare AI Gateway upstream provider: "${upstream}". ` +
          `Supported: ${CF_UPSTREAM_PROVIDERS.map((p) => p.slug).join(", ")}`,
      );
    }

    const baseURL = `https://gateway.ai.cloudflare.com/v1/${options.accountId}/${options.gatewayId}/${upstream}`;
    const defaultHeaders: Record<string, string> = {};
    if (options.cfApiToken) {
      // Cloudflare AI Gateway uses Authorization header for gateway auth
      // (per official docs: https://developers.cloudflare.com/ai-gateway/providers/anthropic/)
      defaultHeaders["cf-aig-authorization"] = `Bearer ${options.cfApiToken}`;
      defaultHeaders["Authorization"] = `Bearer ${options.cfApiToken}`;
    }

    if (upstreamInfo.apiType === "anthropic") {
      // Anthropic upstream — use Anthropic SDK
      const apiKey = options.upstreamApiKey ?? options.apiKey;
      if (apiKey) {
        // Pass-through mode: use the Anthropic API key directly
        const provider = new AnthropicProvider({
          apiKey,
          baseURL,
          defaultHeaders: Object.keys(defaultHeaders).length > 0 ? defaultHeaders : undefined,
        });
        this.inner = provider;
      } else if (options.cfApiToken) {
        // Unified billing mode: skip auth validation
        const provider = new AnthropicProvider({
          baseURL,
          defaultHeaders: Object.keys(defaultHeaders).length > 0 ? defaultHeaders : undefined,
        });
        // Replace the client with ExternalAuthAnthropic using a placeholder key.
        // Cloudflare handles auth via cf-aig-authorization header; the x-api-key
        // is required by the SDK but ignored by the gateway in unified billing mode.
        (provider as unknown as { client: Anthropic }).client = new ExternalAuthAnthropic({
          apiKey: "cf-unified-billing",
          baseURL,
          defaultHeaders: Object.keys(defaultHeaders).length > 0 ? defaultHeaders : undefined,
        });
        this.inner = provider;
      } else {
        throw new Error(
          "Cloudflare AI Gateway with Anthropic upstream requires either an " +
            "Anthropic API key or a Cloudflare API token for unified billing.",
        );
      }
    } else {
      // OpenAI-compatible upstream — use OpenAI SDK
      const apiKey = options.upstreamApiKey ?? options.apiKey ?? "";
      this.inner = new OpenAICompatibleProvider({
        baseURL,
        apiKey: apiKey || "cf-unified-billing",
        models: upstreamInfo.models,
        name: `cloudflare-gateway/${upstream}`,
      });
    }
  }

  async chat(params: ProviderChatParams): Promise<ProviderChatResult> {
    return this.inner.chat(params);
  }

  async *stream(params: ProviderChatParams): AsyncGenerator<StreamEvent> {
    yield* this.inner.stream(params);
  }
}
