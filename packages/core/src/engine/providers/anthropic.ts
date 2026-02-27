import Anthropic from "@anthropic-ai/sdk";
import type {
  AIProvider,
  ModelInfo,
  ProviderChatParams,
  ProviderChatResult,
} from "./types.js";
import type { StreamEvent } from "../types.js";
import { ModelTokenLimitError, ProviderError, ProviderAuthError, ProviderRateLimitError } from "../../errors.js";

// ── Options ─────────────────────────────────────────────────────────────────

export interface AnthropicProviderOptions {
  apiKey?: string;
  baseURL?: string;
  defaultHeaders?: Record<string, string | null>;
}

// ── Anthropic Provider ──────────────────────────────────────────────────────

export class AnthropicProvider implements AIProvider {
  readonly name: string = "anthropic";
  protected client: Anthropic;

  static readonly MODEL_CATALOG: ModelInfo[] = [
    {
      id: "claude-sonnet",
      apiId: "claude-sonnet-4-6",
      description: "Best balance of speed and intelligence (default)",
      contextWindow: 200_000,
    },
    {
      id: "claude-opus",
      apiId: "claude-opus-4-6",
      description: "Highest intelligence, best for complex reasoning",
      contextWindow: 200_000,
    },
    {
      id: "claude-haiku",
      apiId: "claude-haiku-4-5-20251001",
      description: "Fastest and most cost-effective",
      contextWindow: 200_000,
    },
  ];

  get models(): ModelInfo[] {
    return AnthropicProvider.MODEL_CATALOG;
  }

  constructor(options: AnthropicProviderOptions) {
    const clientOptions: {
      apiKey?: string;
      baseURL?: string;
      defaultHeaders?: Record<string, string | null>;
    } = {};
    if (options.apiKey) {
      clientOptions.apiKey = options.apiKey;
    }
    if (options.baseURL) {
      clientOptions.baseURL = options.baseURL;
    }
    if (options.defaultHeaders) {
      clientOptions.defaultHeaders = options.defaultHeaders;
    }
    this.client = new Anthropic(clientOptions);
  }

  /**
   * Handle API errors and convert to typed Powerplay errors.
   */
  protected handleApiError(err: unknown, model: string): never {
    const message = err instanceof Error ? err.message : String(err);
    const statusCode = (err as { status?: number })?.status;

    // 413: Request body too large
    if (statusCode === 413 || message.includes("413") || message.toLowerCase().includes("too large")) {
      const maxMatch = message.match(/(\d[\d,]*)\s*tokens?/i);
      const maxTokens = maxMatch ? parseInt(maxMatch[1].replace(/,/g, ""), 10) : undefined;
      throw new ModelTokenLimitError(model, this.name, {
        maxTokens,
        suggestions: ["claude-sonnet", "claude-opus"],
      });
    }

    // 429: Rate limit
    if (statusCode === 429 || message.includes("429") || message.toLowerCase().includes("rate limit")) {
      const retryMatch = message.match(/retry.+?(\d+)/i);
      const retryAfterMs = retryMatch ? parseInt(retryMatch[1], 10) * 1000 : undefined;
      throw new ProviderRateLimitError(this.name, retryAfterMs);
    }

    // 401: Authentication error
    if (statusCode === 401 || message.includes("401") || message.toLowerCase().includes("authentication")) {
      throw new ProviderAuthError(this.name, `Authentication failed for ${this.name}: ${message}`);
    }

    // Wrap all other errors in ProviderError for consistent handling
    throw new ProviderError(this.name, `${this.name} API error${statusCode ? ` (${statusCode})` : ""}: ${message}`);
  }

  async chat(params: ProviderChatParams): Promise<ProviderChatResult> {
    const apiParams: Anthropic.MessageCreateParams = {
      model: params.model,
      max_tokens: params.maxTokens,
      system: params.system,
      messages: params.messages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    };

    if (params.tools && params.tools.length > 0) {
      apiParams.tools = params.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema as Anthropic.Tool.InputSchema,
      }));
    }

    let response;
    try {
      response = await this.client.messages.create(apiParams);
    } catch (err) {
      this.handleApiError(err, params.model);
    }

    let text = "";
    const toolCalls: ProviderChatResult["toolCalls"] = [];

    for (const block of response.content) {
      if (block.type === "text") {
        text += block.text;
      } else if (block.type === "tool_use") {
        toolCalls.push({
          id: block.id,
          name: block.name,
          input: block.input as Record<string, unknown>,
        });
      }
    }

    return {
      id: response.id,
      text,
      toolCalls,
      stopReason: response.stop_reason ?? "end_turn",
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
    };
  }

  async *stream(params: ProviderChatParams): AsyncGenerator<StreamEvent> {
    const apiParams: Anthropic.MessageCreateParams = {
      model: params.model,
      max_tokens: params.maxTokens,
      system: params.system,
      messages: params.messages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
      stream: true,
    };

    if (params.tools && params.tools.length > 0) {
      apiParams.tools = params.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema as Anthropic.Tool.InputSchema,
      }));
    }

    const stream = this.client.messages.stream(apiParams);

    // Track in-progress tool-use blocks by content block index
    const toolBlocks = new Map<
      number,
      { id: string; name: string; inputJson: string }
    >();

    try {
      for await (const event of stream) {
        if (event.type === "message_start") {
          yield {
            type: "message_start",
            messageId: (event as { message: { id: string } }).message.id,
          };
        } else if (event.type === "content_block_start") {
          yield {
            type: "content_block_start",
            index: (event as { index: number }).index,
          };
          const contentBlock = (
            event as {
              content_block: { type: string; id?: string; name?: string };
            }
          ).content_block;
          if (contentBlock.type === "tool_use") {
            // Start tracking — do NOT yield tool_use yet (input is incomplete)
            toolBlocks.set((event as { index: number }).index, {
              id: contentBlock.id!,
              name: contentBlock.name!,
              inputJson: "",
            });
          }
        } else if (event.type === "content_block_delta") {
          const delta = (
            event as {
              delta: { type: string; text?: string; partial_json?: string };
              index: number;
            }
          );
          if (delta.delta.type === "text_delta") {
            yield { type: "text_delta", text: delta.delta.text! };
          } else if (delta.delta.type === "input_json_delta") {
            const block = toolBlocks.get(delta.index);
            if (block) {
              block.inputJson += delta.delta.partial_json ?? "";
            }
          }
        } else if (event.type === "content_block_stop") {
          const idx = (event as { index: number }).index;
          const block = toolBlocks.get(idx);
          if (block) {
            // Yield complete tool_use with fully assembled input
            yield {
              type: "tool_use",
              id: block.id,
              name: block.name,
              input: JSON.parse(block.inputJson || "{}") as Record<
                string,
                unknown
              >,
            };
            toolBlocks.delete(idx);
          }
          yield { type: "content_block_stop", index: idx };
        } else if (event.type === "message_stop") {
          yield { type: "message_stop" };
        }
      }
    } catch (err) {
      this.handleApiError(err, params.model);
    }
  }

  /**
   * Validate that a model ID works with this provider.
   * Makes a minimal API call to verify the model is accessible.
   */
  async validateModel(modelId: string): Promise<{ valid: boolean; error?: string }> {
    try {
      await this.client.messages.create({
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
      if (message.includes("401") || message.includes("authentication")) {
        return { valid: false, error: "Invalid API key" };
      }
      if (message.includes("403") || message.includes("permission")) {
        return { valid: false, error: `No access to model "${modelId}"` };
      }
      return { valid: false, error: message };
    }
  }
}
