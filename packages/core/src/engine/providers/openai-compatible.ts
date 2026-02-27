import OpenAI from "openai";
import type {
  AIProvider,
  ModelInfo,
  ProviderChatParams,
  ProviderChatResult,
} from "./types.js";
import type { StreamEvent } from "../types.js";
import { ModelTokenLimitError, ProviderError, ProviderAuthError, ProviderRateLimitError } from "../../errors.js";

// ── Options ─────────────────────────────────────────────────────────────────

export interface OpenAICompatibleProviderOptions {
  baseURL: string;
  apiKey: string;
  models: ModelInfo[];
  name: string;
}

// ── OpenAI-Compatible Provider ──────────────────────────────────────────────

/**
 * Generic provider for any API that implements the OpenAI chat completions
 * format. Used as a base for GitHub Models, Groq, Mistral, DeepSeek, etc.
 */
export class OpenAICompatibleProvider implements AIProvider {
  readonly name: string;
  private readonly _models: ModelInfo[];
  protected client: OpenAI;

  get models(): ModelInfo[] {
    return this._models;
  }

  constructor(options: OpenAICompatibleProviderOptions) {
    this.name = options.name;
    this._models = options.models;
    this.client = new OpenAI({
      baseURL: options.baseURL,
      apiKey: options.apiKey,
    });
  }

  /**
   * Handle API errors and convert to typed Powerplay errors.
   */
  protected handleApiError(err: unknown, model: string): never {
    const message = err instanceof Error ? err.message : String(err);
    const statusCode = (err as { status?: number })?.status;

    // 413: Request body too large (token limit exceeded)
    if (statusCode === 413 || message.includes("413") || message.toLowerCase().includes("too large")) {
      // Extract max tokens from error message if present (e.g., "Max size: 8000 tokens")
      const maxMatch = message.match(/(\d[\d,]*)\s*tokens?/i);
      const maxTokens = maxMatch ? parseInt(maxMatch[1].replace(/,/g, ""), 10) : undefined;

      // Suggest models with higher limits for this provider
      const suggestions = this.getSuggestedModels(model);

      throw new ModelTokenLimitError(model, this.name, { maxTokens, suggestions });
    }

    // 429: Rate limit
    if (statusCode === 429 || message.includes("429") || message.toLowerCase().includes("rate limit")) {
      const retryMatch = message.match(/retry.+?(\d+)/i);
      const retryAfterMs = retryMatch ? parseInt(retryMatch[1], 10) * 1000 : undefined;
      throw new ProviderRateLimitError(this.name, retryAfterMs);
    }

    // 401/403: Authentication error
    if (statusCode === 401 || statusCode === 403 || message.includes("Unauthorized") || message.includes("Forbidden")) {
      throw new ProviderAuthError(this.name, `Authentication failed for ${this.name}: ${message}`);
    }

    // Wrap all other errors in ProviderError for consistent handling
    throw new ProviderError(this.name, `${this.name} API error${statusCode ? ` (${statusCode})` : ""}: ${message}`);
  }

  /**
   * Get suggested alternative models with higher token limits.
   */
  protected getSuggestedModels(currentModel: string): string[] {
    // Models generally known to have higher free-tier limits
    const preferred = ["gpt-4o", "claude-sonnet", "llama-3.3-70b", "mistral-large"];
    return preferred.filter(
      (m) => m !== currentModel && this._models.some((info) => info.id === m),
    );
  }

  async chat(params: ProviderChatParams): Promise<ProviderChatResult> {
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
    // Track tool calls being assembled across chunks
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
              // New tool call starting
              pendingTools.set(idx, {
                id: tc.id ?? "",
                name: tc.function.name,
                argsJson: tc.function.arguments ?? "",
              });
            } else if (tc.function?.arguments) {
              // Continuation of tool call arguments
              const pending = pendingTools.get(idx);
              if (pending) {
                pending.argsJson += tc.function.arguments;
              }
            }
          }
        }

        if (choice.finish_reason) {
          // Yield all assembled tool calls before message_stop
          for (const [, tool] of pendingTools) {
            yield {
              type: "tool_use",
              id: tool.id,
              name: tool.name,
              input: JSON.parse(tool.argsJson || "{}") as Record<
                string,
                unknown
              >,
            };
          }
          pendingTools.clear();
          yield { type: "message_stop" };
        }
      }
    }
  }

  /**
   * Validate that a model ID works with this provider.
   * Makes a minimal API call to verify the model is accessible.
   */
  async validateModel(modelId: string): Promise<{ valid: boolean; error?: string }> {
    try {
      await this.client.chat.completions.create({
        model: modelId,
        max_tokens: 1,
        messages: [{ role: "user", content: "test" }],
      });
      return { valid: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Extract user-friendly error message
      if (message.includes("model") || message.includes("Model")) {
        return { valid: false, error: `Model "${modelId}" is not available: ${message}` };
      }
      if (message.includes("401") || message.includes("Unauthorized")) {
        return { valid: false, error: "Invalid API token" };
      }
      if (message.includes("403") || message.includes("Forbidden")) {
        return { valid: false, error: `No access to model "${modelId}"` };
      }
      return { valid: false, error: message };
    }
  }
}
