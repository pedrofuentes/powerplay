import type { StreamEvent, ToolDefinition } from "../types.js";

// ── Model metadata ─────────────────────────────────────────────────────────

export interface ModelInfo {
  id: string;
  apiId: string;
  description: string;
  contextWindow: number;
}

// ── Provider-neutral chat request ───────────────────────────────────────────

export interface ProviderChatParams {
  model: string;
  maxTokens: number;
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  tools?: ToolDefinition[];
}

// ── Provider-neutral chat result ────────────────────────────────────────────

export interface ProviderChatResult {
  id: string;
  text: string;
  toolCalls: Array<{
    id: string;
    name: string;
    input: Record<string, unknown>;
  }>;
  stopReason: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}

// ── AI Provider interface ───────────────────────────────────────────────────

export interface AIProvider {
  readonly name: string;
  readonly models: ModelInfo[];
  chat(params: ProviderChatParams): Promise<ProviderChatResult>;
  stream(params: ProviderChatParams): AsyncGenerator<StreamEvent>;
  
  /**
   * Fetch available models from the provider API.
   * Optional - some providers require API calls to get actual availability.
   * @param forceRefresh - If true, bypasses cache and fetches fresh data
   */
  fetchAvailableModels?(forceRefresh?: boolean): Promise<ModelInfo[]>;
  
  /**
   * Validate that a model ID works with this provider.
   * Makes a minimal API call to verify the model is accessible.
   * @returns true if model is valid, false otherwise
   */
  validateModel?(modelId: string): Promise<{ valid: boolean; error?: string }>;
}

// ── Provider configuration union ────────────────────────────────────────────

export type ProviderConfig =
  | { type: "anthropic"; apiKey: string }
  | {
      type: "cloudflare-gateway";
      apiKey?: string;
      accountId: string;
      gatewayId: string;
      cfApiToken?: string;
      cfUpstream?: string;
      cfUpstreamApiKey?: string;
    }
  | { type: "github-models"; token: string }
  | { type: "copilot"; accessToken: string; sessionToken?: string }
  | { type: "openai"; apiKey: string; baseURL?: string }
  | { type: "ollama"; baseURL?: string };
