import OpenAI from "openai";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  AIProvider,
  ModelInfo,
  ProviderChatParams,
  ProviderChatResult,
} from "./types.js";
import type { StreamEvent } from "../types.js";
import { ModelTokenLimitError, ProviderError, ProviderAuthError, ProviderRateLimitError } from "../../errors.js";
import { logger } from "../../logger.js";

// ── Constants ───────────────────────────────────────────────────────────────

/**
 * GitHub Copilot OAuth client ID (same as used by Copilot plugins).
 * This is a public client ID for device code flow.
 */
const COPILOT_CLIENT_ID = "Iv1.b507a08c87ecfe98";

/**
 * Cache TTL for available models (24 hours).
 */
const MODELS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Copilot API endpoints
 */
const ENDPOINTS = {
  deviceCode: "https://github.com/login/device/code",
  accessToken: "https://github.com/login/oauth/access_token",
  copilotToken: "https://api.github.com/copilot_internal/v2/token",
  chat: "https://api.githubcopilot.com",
  models: "https://api.githubcopilot.com/models",
} as const;

/**
 * Required headers for Copilot API requests.
 */
const COPILOT_HEADERS = {
  "User-Agent": "Powerplay/1.0",
  "Editor-Version": "vscode/1.96.0",
  "Editor-Plugin-Version": "copilot-chat/0.24.0",
  "Openai-Intent": "conversation-panel",
} as const;

// ── Types ───────────────────────────────────────────────────────────────────

export interface CopilotProviderOptions {
  /**
   * Access token obtained from OAuth device flow.
   * If not provided, will need to authenticate.
   */
  accessToken?: string;

  /**
   * Copilot session token (short-lived, ~30 min).
   * Obtained from copilot_internal/v2/token endpoint.
   */
  sessionToken?: string;

  /**
   * Callback when tokens are refreshed (for persistence).
   */
  onTokenRefresh?: (tokens: { accessToken: string; sessionToken: string }) => void;
}

interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

interface AccessTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface CopilotTokenResponse {
  token?: string;
  expires_at?: number;
  error_details?: string;
}

export interface DeviceFlowResult {
  userCode: string;
  verificationUri: string;
  pollForToken: () => Promise<string>;
}

// ── Copilot Provider ────────────────────────────────────────────────────────

/**
 * Provider for GitHub Copilot API.
 * Uses device code OAuth flow for authentication.
 * Provides access to premium models (Claude Opus, GPT-4o, etc.).
 */
export class CopilotProvider implements AIProvider {
  readonly name: string = "copilot";
  private client: OpenAI;
  private accessToken: string | undefined;
  private sessionToken: string | undefined;
  private sessionTokenExpiry: number = 0;
  private onTokenRefresh?: (tokens: { accessToken: string; sessionToken: string }) => void;

  static readonly MODEL_CATALOG: ModelInfo[] = [
    // ── Claude Models ───────────────────────────────────────────────────────
    {
      id: "claude-sonnet",
      apiId: "claude-sonnet-4-6",
      description: "Claude Sonnet 4.6 — balanced intelligence and speed",
      contextWindow: 200_000,
    },
    {
      id: "claude-opus",
      apiId: "claude-opus-4-6",
      description: "Claude Opus 4.6 — highest intelligence (premium)",
      contextWindow: 200_000,
    },
    {
      id: "claude-haiku",
      apiId: "claude-haiku-4-5-20251001",
      description: "Claude Haiku 4.5 — fastest and most cost-effective",
      contextWindow: 200_000,
    },
    // ── OpenAI Models ───────────────────────────────────────────────────────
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
      id: "o3-mini",
      apiId: "o3-mini",
      description: "OpenAI o3-mini — latest reasoning model",
      contextWindow: 200_000,
    },
  ];

  private availableModels: ModelInfo[] | undefined;

  get models(): ModelInfo[] {
    // Return fetched models if available, otherwise return static catalog
    return this.availableModels ?? CopilotProvider.MODEL_CATALOG;
  }

  /**
   * Fetch available models from the Copilot API.
   * Uses disk cache (24-hour TTL) to avoid repeated API calls.
   * @param forceRefresh - If true, bypasses cache and fetches from API
   */
  async fetchAvailableModels(forceRefresh = false): Promise<ModelInfo[]> {
    // Check memory cache first
    if (this.availableModels && !forceRefresh) {
      return this.availableModels;
    }

    // Check disk cache
    if (!forceRefresh) {
      const cached = this.readModelsCache();
      if (cached) {
        this.availableModels = cached;
        return cached;
      }
    }

    // Fetch from API
    await this.ensureToken();

    const response = await fetch(ENDPOINTS.models, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${this.sessionToken}`,
        "Accept": "application/json",
        ...COPILOT_HEADERS,
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch models: ${response.status} ${response.statusText}`);
    }

    interface ApiModel {
      id: string;
      name?: string;
      version?: string;
      capabilities?: {
        limits?: {
          max_prompt_tokens?: number;
        };
      };
    }

    interface ModelsResponse {
      data?: ApiModel[];
      models?: ApiModel[];
    }

    const data = await response.json() as ModelsResponse;
    const apiModels = data.data ?? data.models ?? [];

    this.availableModels = apiModels.map((m: ApiModel) => {
      // Try to find matching catalog entry for description
      const catalogMatch = CopilotProvider.MODEL_CATALOG.find(
        (c) => c.apiId === m.id || c.id === m.id
      );

      return {
        id: m.id,
        apiId: m.id,
        description: catalogMatch?.description ?? m.name ?? m.id,
        contextWindow: m.capabilities?.limits?.max_prompt_tokens ?? catalogMatch?.contextWindow ?? 128_000,
      };
    });

    // Write to disk cache
    this.writeModelsCache(this.availableModels);

    return this.availableModels;
  }

  // ── Models Cache ───────────────────────────────────────────────────────────

  private getModelsCachePath(): string {
    return join(homedir(), ".powerplay", "cache", "copilot-models.json");
  }

  private readModelsCache(): ModelInfo[] | null {
    try {
      const cachePath = this.getModelsCachePath();
      if (!existsSync(cachePath)) {
        return null;
      }

      const data = JSON.parse(readFileSync(cachePath, "utf-8")) as {
        models: ModelInfo[];
        fetchedAt: number;
      };

      // Check if cache is expired
      if (Date.now() - data.fetchedAt > MODELS_CACHE_TTL_MS) {
        return null;
      }

      return data.models;
    } catch {
      return null;
    }
  }

  private writeModelsCache(models: ModelInfo[]): void {
    try {
      const cachePath = this.getModelsCachePath();
      const cacheDir = join(homedir(), ".powerplay", "cache");
      
      if (!existsSync(cacheDir)) {
        mkdirSync(cacheDir, { recursive: true });
      }

      writeFileSync(cachePath, JSON.stringify({
        models,
        fetchedAt: Date.now(),
      }, null, 2));
    } catch (err) {
      logger.debug("Failed to write models cache", { error: String(err) });
    }
  }

  constructor(options: CopilotProviderOptions = {}) {
    this.accessToken = options.accessToken;
    this.sessionToken = options.sessionToken;
    this.onTokenRefresh = options.onTokenRefresh;

    // Initialize client (token will be set before each request)
    this.client = new OpenAI({
      baseURL: ENDPOINTS.chat,
      apiKey: "placeholder", // Will be replaced with session token
      defaultHeaders: COPILOT_HEADERS,
    });
  }

  // ── Device Code Authentication ────────────────────────────────────────────

  /**
   * Start the device code authentication flow.
   * Returns user code and verification URI for the user to authorize.
   */
  static async startDeviceFlow(): Promise<DeviceFlowResult> {
    const response = await fetch(ENDPOINTS.deviceCode, {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        ...COPILOT_HEADERS,
      },
      body: JSON.stringify({
        client_id: COPILOT_CLIENT_ID,
        scope: "read:user",
      }),
    });

    if (!response.ok) {
      throw new Error(`Device code request failed: ${response.status}`);
    }

    const data = await response.json() as DeviceCodeResponse;

    return {
      userCode: data.user_code,
      verificationUri: data.verification_uri,
      pollForToken: async () => {
        const interval = (data.interval || 5) * 1000;
        const expiresAt = Date.now() + data.expires_in * 1000;

        while (Date.now() < expiresAt) {
          await new Promise((resolve) => setTimeout(resolve, interval));

          const tokenResponse = await fetch(ENDPOINTS.accessToken, {
            method: "POST",
            headers: {
              "Accept": "application/json",
              "Content-Type": "application/json",
              ...COPILOT_HEADERS,
            },
            body: JSON.stringify({
              client_id: COPILOT_CLIENT_ID,
              device_code: data.device_code,
              grant_type: "urn:ietf:params:oauth:grant-type:device_code",
            }),
          });

          const tokenData = await tokenResponse.json() as AccessTokenResponse;

          if (tokenData.access_token) {
            return tokenData.access_token;
          }

          if (tokenData.error === "authorization_pending") {
            continue; // Keep polling
          }

          if (tokenData.error === "slow_down") {
            await new Promise((resolve) => setTimeout(resolve, 5000));
            continue;
          }

          if (tokenData.error) {
            throw new Error(tokenData.error_description ?? tokenData.error);
          }
        }

        throw new Error("Device code flow timed out");
      },
    };
  }

  /**
   * Exchange GitHub access token for Copilot session token.
   */
  private async refreshSessionToken(): Promise<void> {
    if (!this.accessToken) {
      throw new Error("No access token. Run: powerplay init copilot");
    }

    const response = await fetch(ENDPOINTS.copilotToken, {
      method: "GET",
      headers: {
        "Authorization": `token ${this.accessToken}`,
        "Accept": "application/json",
        ...COPILOT_HEADERS,
      },
    });

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("Copilot access token expired. Run: powerplay init copilot");
      }
      throw new Error(`Failed to get Copilot token: ${response.status}`);
    }

    const data = await response.json() as CopilotTokenResponse;

    if (!data.token) {
      throw new Error(data.error_details ?? "No token in response. Ensure you have an active Copilot subscription.");
    }

    this.sessionToken = data.token;
    // Token typically expires in ~30 minutes, refresh at 25 min
    this.sessionTokenExpiry = Date.now() + 25 * 60 * 1000;

    // Notify callback for persistence
    if (this.onTokenRefresh && this.accessToken) {
      this.onTokenRefresh({
        accessToken: this.accessToken,
        sessionToken: this.sessionToken,
      });
    }
  }

  /**
   * Ensure we have a valid session token before making API calls.
   */
  private async ensureToken(): Promise<void> {
    if (!this.sessionToken || Date.now() >= this.sessionTokenExpiry) {
      await this.refreshSessionToken();
    }

    // Update the client with current token
    this.client = new OpenAI({
      baseURL: ENDPOINTS.chat,
      apiKey: this.sessionToken!,
      defaultHeaders: COPILOT_HEADERS,
    });
  }

  // ── API Error Handling ────────────────────────────────────────────────────

  private handleApiError(err: unknown, model: string): never {
    const message = err instanceof Error ? err.message : String(err);
    const statusCode = (err as { status?: number })?.status;

    // 413: Request body too large
    if (statusCode === 413 || message.includes("413") || message.toLowerCase().includes("too large")) {
      const maxMatch = message.match(/(\d[\d,]*)\s*tokens?/i);
      const maxTokens = maxMatch ? parseInt(maxMatch[1].replace(/,/g, ""), 10) : undefined;
      throw new ModelTokenLimitError(model, this.name, {
        maxTokens,
        suggestions: ["claude-opus", "gpt-4o"],
      });
    }

    // 429: Rate limit
    if (statusCode === 429 || message.includes("429") || message.toLowerCase().includes("rate limit")) {
      const retryMatch = message.match(/retry.+?(\d+)/i);
      const retryAfterMs = retryMatch ? parseInt(retryMatch[1], 10) * 1000 : undefined;
      throw new ProviderRateLimitError(this.name, retryAfterMs);
    }

    // 401: Token expired
    if (statusCode === 401) {
      this.sessionToken = undefined;
      this.sessionTokenExpiry = 0;
      throw new ProviderAuthError(this.name, "Copilot session expired. Run: powerplay init copilot");
    }

    // Wrap all other errors in ProviderError for consistent handling
    throw new ProviderError(this.name, `${this.name} API error${statusCode ? ` (${statusCode})` : ""}: ${message}`);
  }

  // ── Chat API ──────────────────────────────────────────────────────────────

  async chat(params: ProviderChatParams): Promise<ProviderChatResult> {
    await this.ensureToken();

    const messages: OpenAI.ChatCompletionMessageParam[] = [
      { role: "system" as const, content: params.system },
      ...params.messages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    ];

    const requestParams: OpenAI.ChatCompletionCreateParamsNonStreaming = {
      model: params.model,
      max_tokens: params.maxTokens,
      messages,
    };

    if (params.tools && params.tools.length > 0) {
      requestParams.tools = params.tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema as OpenAI.FunctionParameters,
        },
      }));
    }

    let response;
    try {
      response = await this.client.chat.completions.create(requestParams);
    } catch (err) {
      this.handleApiError(err, params.model);
    }

    const choice = response.choices[0];

    const toolCalls = (choice.message.tool_calls ?? [])
      .filter(
        (tc): tc is OpenAI.ChatCompletionMessageToolCall & { type: "function" } =>
          tc.type === "function",
      )
      .map((tc) => ({
        id: tc.id,
        name: tc.function.name,
        input: JSON.parse(tc.function.arguments) as Record<string, unknown>,
      }));

    return {
      id: response.id,
      text: choice.message.content ?? "",
      toolCalls,
      stopReason: choice.finish_reason ?? "stop",
      usage: {
        inputTokens: response.usage?.prompt_tokens ?? 0,
        outputTokens: response.usage?.completion_tokens ?? 0,
      },
    };
  }

  async *stream(params: ProviderChatParams): AsyncGenerator<StreamEvent> {
    await this.ensureToken();

    const messages: OpenAI.ChatCompletionMessageParam[] = [
      { role: "system" as const, content: params.system },
      ...params.messages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    ];

    const requestParams: OpenAI.ChatCompletionCreateParamsStreaming = {
      model: params.model,
      max_tokens: params.maxTokens,
      messages,
      stream: true,
    };

    if (params.tools && params.tools.length > 0) {
      requestParams.tools = params.tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema as OpenAI.FunctionParameters,
        },
      }));
    }

    let stream;
    try {
      stream = await this.client.chat.completions.create(requestParams);
    } catch (err) {
      this.handleApiError(err, params.model);
    }

    let messageStarted = false;
    const pendingTools = new Map<
      number,
      { id: string; name: string; argsJson: string }
    >();

    for await (const chunk of stream) {
      if (!messageStarted && chunk.id) {
        messageStarted = true;
        yield { type: "message_start", messageId: chunk.id };
      }

      for (const choice of chunk.choices) {
        const delta = choice.delta;

        if (delta.content) {
          yield { type: "text_delta", text: delta.content };
        }

        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index;
            if (tc.function?.name) {
              pendingTools.set(idx, {
                id: tc.id ?? "",
                name: tc.function.name,
                argsJson: tc.function.arguments ?? "",
              });
            } else if (tc.function?.arguments) {
              const pending = pendingTools.get(idx);
              if (pending) {
                pending.argsJson += tc.function.arguments;
              }
            }
          }
        }

        if (choice.finish_reason) {
          for (const [, tool] of pendingTools) {
            yield {
              type: "tool_use",
              id: tool.id,
              name: tool.name,
              input: JSON.parse(tool.argsJson || "{}") as Record<string, unknown>,
            };
          }
          pendingTools.clear();
          yield { type: "message_stop" };
        }
      }
    }
  }

  /**
   * Validate model and token access.
   */
  async validateModel(modelId: string): Promise<{ valid: boolean; error?: string }> {
    try {
      await this.ensureToken();
      await this.client.chat.completions.create({
        model: modelId,
        max_tokens: 1,
        messages: [{ role: "user", content: "test" }],
      });
      return { valid: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("401") || message.includes("Unauthorized")) {
        return { valid: false, error: "Copilot authentication required. Run: powerplay init copilot" };
      }
      if (message.includes("model") || message.includes("Model")) {
        return { valid: false, error: `Model "${modelId}" not available with your Copilot subscription` };
      }
      return { valid: false, error: message };
    }
  }

  /**
   * Set access token (after device flow authentication).
   */
  setAccessToken(token: string): void {
    this.accessToken = token;
    this.sessionToken = undefined;
    this.sessionTokenExpiry = 0;
  }
}
