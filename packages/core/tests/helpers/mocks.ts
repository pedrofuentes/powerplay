import { vi } from "vitest";
import type {
  AIProvider,
  ModelInfo,
  ProviderChatResult,
} from "../../src/engine/providers/types.js";

/**
 * Create a mock AIProvider with `chat` and `stream` stubs.
 */
export function makeMockProvider(
  overrides: Partial<AIProvider> = {},
): AIProvider {
  const models: ModelInfo[] = [
    {
      id: "claude-sonnet",
      apiId: "claude-sonnet-4-6",
      description: "Test model",
      contextWindow: 200_000,
    },
  ];

  return {
    name: "test-provider",
    models,
    chat: vi.fn().mockResolvedValue({
      id: "msg-1",
      text: "Provider response",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 200, outputTokens: 50 },
    } as ProviderChatResult),
    stream: vi.fn(),
    ...overrides,
  } as unknown as AIProvider;
}

/**
 * Return a properly structured Anthropic API text response mock.
 */
export function mockAnthropicResponse(text: string) {
  return {
    id: "msg-123",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}
