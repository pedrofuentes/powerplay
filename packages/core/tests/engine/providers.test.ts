import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock @anthropic-ai/sdk ──────────────────────────────────────────────────

const mockCreate = vi.fn();
const mockStreamFn = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: class MockAnthropic {
      apiKey?: string;
      baseURL?: string;
      defaultHeaders?: Record<string, string | null>;

      constructor(opts: {
        apiKey?: string;
        baseURL?: string;
        defaultHeaders?: Record<string, string | null>;
      }) {
        this.apiKey = opts.apiKey;
        this.baseURL = opts.baseURL;
        this.defaultHeaders = opts.defaultHeaders;
        // Store for assertions
        constructorCalls.push(opts);
      }

      messages = {
        create: mockCreate,
        stream: mockStreamFn,
      };
    },
  };
});

const constructorCalls: Array<{
  apiKey?: string;
  baseURL?: string;
  defaultHeaders?: Record<string, string | null>;
}> = [];

// ── Mock openai SDK ──────────────────────────────────────────────────────────

const mockOpenAICreate = vi.fn();

vi.mock("openai", () => {
  return {
    default: class MockOpenAI {
      chat = {
        completions: {
          create: mockOpenAICreate,
        },
      };

      constructor() {}
    },
  };
});

// Must import after vi.mock
import { AnthropicProvider } from "../../src/engine/providers/anthropic.js";
import {
  CloudflareGatewayProvider,
  CF_UPSTREAM_PROVIDERS,
} from "../../src/engine/providers/cloudflare.js";
import { GitHubModelsProvider } from "../../src/engine/providers/github-models.js";
import { OpenAICompatibleProvider } from "../../src/engine/providers/openai-compatible.js";
import { createProvider } from "../../src/engine/providers/factory.js";
import type { ProviderConfig } from "../../src/engine/providers/types.js";
import {
  ProviderError,
  ProviderAuthError,
  ProviderRateLimitError,
  ModelTokenLimitError,
} from "../../src/errors.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeTextResponse(text: string) {
  return {
    id: "msg-123",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

function makeToolUseResponse(toolName: string, toolInput: Record<string, unknown>) {
  return {
    id: "msg-456",
    content: [
      { type: "text", text: "Calling tool" },
      { type: "tool_use", id: "tool-1", name: toolName, input: toolInput },
    ],
    stop_reason: "tool_use",
    usage: { input_tokens: 80, output_tokens: 40 },
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("AnthropicProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    constructorCalls.length = 0;
  });

  it("has name 'anthropic'", () => {
    const provider = new AnthropicProvider({ apiKey: "sk-test" });
    expect(provider.name).toBe("anthropic");
  });

  it("exposes model catalog via models getter", () => {
    const provider = new AnthropicProvider({ apiKey: "sk-test" });
    expect(provider.models).toEqual(AnthropicProvider.MODEL_CATALOG);
    expect(provider.models.length).toBe(3);
    const ids = provider.models.map((m) => m.id);
    expect(ids).toContain("claude-sonnet");
    expect(ids).toContain("claude-opus");
    expect(ids).toContain("claude-haiku");
    for (const model of provider.models) {
      expect(model.apiId).toBeDefined();
      expect(model.description).toBeDefined();
      expect(model.contextWindow).toBeDefined();
      expect(model.contextWindow).toBeGreaterThan(0);
    }
  });

  it("all Anthropic models have contextWindow of 200_000", () => {
    const provider = new AnthropicProvider({ apiKey: "sk-test" });
    for (const model of provider.models) {
      expect(model.contextWindow).toBe(200_000);
    }
  });

  it("creates Anthropic client with apiKey", () => {
    new AnthropicProvider({ apiKey: "sk-test-key" });
    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].apiKey).toBe("sk-test-key");
    expect(constructorCalls[0].baseURL).toBeUndefined();
  });

  it("creates Anthropic client with custom baseURL", () => {
    new AnthropicProvider({ apiKey: "sk-test", baseURL: "https://custom.api" });
    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].baseURL).toBe("https://custom.api");
  });

  it("passes defaultHeaders to Anthropic client", () => {
    new AnthropicProvider({
      apiKey: "sk-test",
      defaultHeaders: { "x-custom": "value" },
    });
    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].defaultHeaders).toEqual({ "x-custom": "value" });
  });

  describe("chat", () => {
    it("returns normalized text result", async () => {
      mockCreate.mockResolvedValue(makeTextResponse("Hello world"));

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      const result = await provider.chat({
        model: "claude-sonnet-4-6",
        maxTokens: 1024,
        system: "You are helpful.",
        messages: [{ role: "user", content: "Hi" }],
      });

      expect(result.id).toBe("msg-123");
      expect(result.text).toBe("Hello world");
      expect(result.toolCalls).toHaveLength(0);
      expect(result.stopReason).toBe("end_turn");
      expect(result.usage.inputTokens).toBe(100);
      expect(result.usage.outputTokens).toBe(50);
    });

    it("returns tool calls when present", async () => {
      mockCreate.mockResolvedValue(makeToolUseResponse("read_file", { path: "/src/index.ts" }));

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      const result = await provider.chat({
        model: "claude-sonnet-4-6",
        maxTokens: 1024,
        system: "You are helpful.",
        messages: [{ role: "user", content: "Read the file" }],
      });

      expect(result.text).toBe("Calling tool");
      expect(result.toolCalls).toHaveLength(1);
      expect(result.toolCalls[0].name).toBe("read_file");
      expect(result.toolCalls[0].input).toEqual({ path: "/src/index.ts" });
      expect(result.stopReason).toBe("tool_use");
    });

    it("passes tools to the API when provided", async () => {
      mockCreate.mockResolvedValue(makeTextResponse("OK"));

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      await provider.chat({
        model: "claude-sonnet-4-6",
        maxTokens: 1024,
        system: "You are helpful.",
        messages: [{ role: "user", content: "Hi" }],
        tools: [
          {
            name: "read_file",
            description: "Read a file",
            input_schema: {
              type: "object",
              properties: { path: { type: "string" } },
              required: ["path"],
            },
          },
        ],
      });

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.tools).toBeDefined();
      expect(callArgs.tools).toHaveLength(1);
      expect(callArgs.tools[0].name).toBe("read_file");
    });

    it("maps maxTokens to max_tokens", async () => {
      mockCreate.mockResolvedValue(makeTextResponse("OK"));

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      await provider.chat({
        model: "claude-sonnet-4-6",
        maxTokens: 2048,
        system: "System prompt",
        messages: [{ role: "user", content: "Hello" }],
      });

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.max_tokens).toBe(2048);
      expect(callArgs.system).toBe("System prompt");
      expect(callArgs.model).toBe("claude-sonnet-4-6");
    });
  });

  describe("error handling", () => {
    it("wraps 429 errors as ProviderRateLimitError", async () => {
      const err = Object.assign(new Error("rate limit exceeded"), { status: 429 });
      mockCreate.mockRejectedValue(err);

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      await expect(
        provider.chat({
          model: "claude-sonnet-4-6",
          maxTokens: 1024,
          system: "test",
          messages: [{ role: "user", content: "hi" }],
        }),
      ).rejects.toThrow(ProviderRateLimitError);
    });

    it("wraps 413 errors as ModelTokenLimitError", async () => {
      const err = Object.assign(new Error("Request too large"), { status: 413 });
      mockCreate.mockRejectedValue(err);

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      await expect(
        provider.chat({
          model: "claude-sonnet-4-6",
          maxTokens: 1024,
          system: "test",
          messages: [{ role: "user", content: "hi" }],
        }),
      ).rejects.toThrow(ModelTokenLimitError);
    });

    it("wraps 401 errors as ProviderAuthError", async () => {
      const err = Object.assign(new Error("authentication failed"), { status: 401 });
      mockCreate.mockRejectedValue(err);

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      await expect(
        provider.chat({
          model: "claude-sonnet-4-6",
          maxTokens: 1024,
          system: "test",
          messages: [{ role: "user", content: "hi" }],
        }),
      ).rejects.toThrow(ProviderAuthError);
    });

    it("wraps unknown errors as ProviderError", async () => {
      const err = Object.assign(new Error("Internal server error"), { status: 500 });
      mockCreate.mockRejectedValue(err);

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      await expect(
        provider.chat({
          model: "claude-sonnet-4-6",
          maxTokens: 1024,
          system: "test",
          messages: [{ role: "user", content: "hi" }],
        }),
      ).rejects.toThrow(ProviderError);
    });
  });

  describe("stream", () => {
    it("yields text_delta events", async () => {
      const mockEvents = [
        { type: "message_start", message: { id: "msg-s1" } },
        { type: "content_block_start", index: 0, content_block: { type: "text" } },
        { type: "content_block_delta", delta: { type: "text_delta", text: "Hello" } },
        { type: "content_block_delta", delta: { type: "text_delta", text: " world" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];

      mockStreamFn.mockReturnValue(
        (async function* () {
          for (const event of mockEvents) yield event;
        })(),
      );

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      const events = [];
      for await (const event of provider.stream({
        model: "claude-sonnet-4-6",
        maxTokens: 1024,
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
      })) {
        events.push(event);
      }

      expect(events).toHaveLength(6);
      expect(events[0]).toEqual({ type: "message_start", messageId: "msg-s1" });
      expect(events[1]).toEqual({ type: "content_block_start", index: 0 });
      expect(events[2]).toEqual({ type: "text_delta", text: "Hello" });
      expect(events[3]).toEqual({ type: "text_delta", text: " world" });
      expect(events[4]).toEqual({ type: "content_block_stop", index: 0 });
      expect(events[5]).toEqual({ type: "message_stop" });
    });

    it("yields tool_use events from content blocks", async () => {
      const mockEvents = [
        { type: "message_start", message: { id: "msg-s2" } },
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "tool_use", id: "tool-1", name: "read_file" },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];

      mockStreamFn.mockReturnValue(
        (async function* () {
          for (const event of mockEvents) yield event;
        })(),
      );

      const provider = new AnthropicProvider({ apiKey: "sk-test" });
      const events = [];
      for await (const event of provider.stream({
        model: "claude-sonnet-4-6",
        maxTokens: 1024,
        system: "System",
        messages: [{ role: "user", content: "Read file" }],
      })) {
        events.push(event);
      }

      const toolEvent = events.find((e) => e.type === "tool_use");
      expect(toolEvent).toBeDefined();
      expect(toolEvent).toEqual({
        type: "tool_use",
        id: "tool-1",
        name: "read_file",
        input: {},
      });
    });
  });
});

describe("CloudflareGatewayProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    constructorCalls.length = 0;
  });

  it("has name 'cloudflare-gateway'", () => {
    const provider = new CloudflareGatewayProvider({
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
    });
    expect(provider.name).toBe("cloudflare-gateway");
  });

  it("defaults to anthropic upstream", () => {
    new CloudflareGatewayProvider({
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
    });

    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].apiKey).toBe("sk-test");
    expect(constructorCalls[0].baseURL).toBe(
      "https://gateway.ai.cloudflare.com/v1/acc-123/gw-456/anthropic",
    );
  });

  it("does not set defaultHeaders when no cfApiToken", () => {
    new CloudflareGatewayProvider({
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
    });

    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].defaultHeaders).toBeUndefined();
  });

  it("sets cf-aig-authorization header when cfApiToken is provided", () => {
    new CloudflareGatewayProvider({
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
      cfApiToken: "my-cf-token",
    });

    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].defaultHeaders).toEqual({
      "cf-aig-authorization": "Bearer my-cf-token",
      Authorization: "Bearer my-cf-token",
    });
  });

  it("works with unified billing (no apiKey, only cfApiToken)", () => {
    const provider = new CloudflareGatewayProvider({
      accountId: "acc-123",
      gatewayId: "gw-456",
      cfApiToken: "cf-unified-token",
    });

    expect(provider.name).toBe("cloudflare-gateway");
    // Two client constructions: first from AnthropicProvider, then a replacement
    // ExternalAuthAnthropic client that skips SDK auth validation
    expect(constructorCalls).toHaveLength(2);
    // The replacement client (used for requests) has correct headers and placeholder apiKey
    const replacementCall = constructorCalls[1];
    expect(replacementCall.apiKey).toBe("cf-unified-billing");
    expect(replacementCall.defaultHeaders).toEqual({
      "cf-aig-authorization": "Bearer cf-unified-token",
      Authorization: "Bearer cf-unified-token",
    });
  });

  it("delegates chat to inner provider", async () => {
    mockCreate.mockResolvedValue(makeTextResponse("Via gateway"));

    const provider = new CloudflareGatewayProvider({
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
    });

    const result = await provider.chat({
      model: "claude-sonnet-4-6",
      maxTokens: 1024,
      system: "System",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(result.text).toBe("Via gateway");
    expect(mockCreate).toHaveBeenCalledOnce();
  });

  it("exposes upstream provider's model catalog", () => {
    const provider = new CloudflareGatewayProvider({
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
    });
    // Default upstream is anthropic
    expect(provider.models).toEqual(AnthropicProvider.MODEL_CATALOG);
  });

  // ── Upstream provider selection ──────────────────────────────────────────

  it("creates OpenAI-compatible provider for openai upstream", () => {
    const provider = new CloudflareGatewayProvider({
      accountId: "acc-123",
      gatewayId: "gw-456",
      upstream: "openai",
      upstreamApiKey: "sk-openai-test",
    });

    expect(provider.name).toBe("cloudflare-gateway");
    const modelIds = provider.models.map((m) => m.id);
    expect(modelIds).toContain("gpt-4o");
  });

  it("creates OpenAI-compatible provider for groq upstream", () => {
    const provider = new CloudflareGatewayProvider({
      accountId: "acc-123",
      gatewayId: "gw-456",
      upstream: "groq",
      upstreamApiKey: "gsk-test",
    });

    expect(provider.name).toBe("cloudflare-gateway");
    const modelIds = provider.models.map((m) => m.id);
    expect(modelIds).toContain("llama-3.3-70b");
  });

  it("creates OpenAI-compatible provider for deepseek upstream", () => {
    const provider = new CloudflareGatewayProvider({
      accountId: "acc-123",
      gatewayId: "gw-456",
      upstream: "deepseek",
      upstreamApiKey: "sk-ds-test",
    });

    const modelIds = provider.models.map((m) => m.id);
    expect(modelIds).toContain("deepseek-chat");
    expect(modelIds).toContain("deepseek-reasoner");
  });

  it("throws for unknown upstream provider", () => {
    expect(
      () =>
        new CloudflareGatewayProvider({
          accountId: "acc-123",
          gatewayId: "gw-456",
          upstream: "unknown-provider",
          upstreamApiKey: "key",
        }),
    ).toThrow("Unknown Cloudflare AI Gateway upstream provider");
  });

  it("throws when anthropic upstream has no API key and no cfApiToken", () => {
    expect(
      () =>
        new CloudflareGatewayProvider({
          accountId: "acc-123",
          gatewayId: "gw-456",
          upstream: "anthropic",
        }),
    ).toThrow("requires either an Anthropic API key or a Cloudflare API token");
  });

  it("getUpstreamProviders returns all supported providers", () => {
    const providers = CloudflareGatewayProvider.getUpstreamProviders();
    expect(providers.length).toBeGreaterThanOrEqual(7);
    const slugs = providers.map((p) => p.slug);
    expect(slugs).toContain("anthropic");
    expect(slugs).toContain("openai");
    expect(slugs).toContain("groq");
    expect(slugs).toContain("mistral");
    expect(slugs).toContain("deepseek");
    expect(slugs).toContain("grok");
    expect(slugs).toContain("google-ai-studio");
  });

  it("CF_UPSTREAM_PROVIDERS has models for each entry", () => {
    for (const provider of CF_UPSTREAM_PROVIDERS) {
      expect(provider.models.length).toBeGreaterThan(0);
      expect(provider.label).toBeDefined();
      expect(provider.slug).toBeDefined();
      expect(provider.apiType).toMatch(/^(anthropic|openai-compatible)$/);
    }
  });
});

describe("createProvider (factory)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    constructorCalls.length = 0;
  });

  it("creates AnthropicProvider for 'anthropic' type", () => {
    const provider = createProvider({ type: "anthropic", apiKey: "sk-test" });
    expect(provider).toBeInstanceOf(AnthropicProvider);
    expect(provider.name).toBe("anthropic");
  });

  it("creates CloudflareGatewayProvider for 'cloudflare-gateway' type", () => {
    const provider = createProvider({
      type: "cloudflare-gateway",
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
    });
    expect(provider).toBeInstanceOf(CloudflareGatewayProvider);
    expect(provider.name).toBe("cloudflare-gateway");
  });

  it("passes cfApiToken through to CloudflareGatewayProvider", () => {
    createProvider({
      type: "cloudflare-gateway",
      apiKey: "sk-test",
      accountId: "acc-123",
      gatewayId: "gw-456",
      cfApiToken: "cf-token-xyz",
    });

    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].defaultHeaders).toEqual({
      "cf-aig-authorization": "Bearer cf-token-xyz",
      Authorization: "Bearer cf-token-xyz",
    });
  });

  it("passes cfUpstream through to CloudflareGatewayProvider", () => {
    const provider = createProvider({
      type: "cloudflare-gateway",
      accountId: "acc-123",
      gatewayId: "gw-456",
      cfUpstream: "openai",
      cfUpstreamApiKey: "sk-openai-key",
    });

    expect(provider).toBeInstanceOf(CloudflareGatewayProvider);
    const modelIds = provider.models.map((m) => m.id);
    expect(modelIds).toContain("gpt-4o");
  });

  it("throws for unknown provider type", () => {
    expect(() => createProvider({ type: "nonexistent" } as unknown as ProviderConfig)).toThrow(
      "Unknown provider type",
    );
  });

  it("creates GitHubModelsProvider for 'github-models' type", () => {
    const provider = createProvider({
      type: "github-models",
      token: "ghp-test-token",
    });
    expect(provider).toBeInstanceOf(GitHubModelsProvider);
    expect(provider.name).toBe("github-models");
  });
});

describe("GitHubModelsProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOpenAICreate.mockReset();
  });

  it("has name 'github-models'", () => {
    const provider = new GitHubModelsProvider({ token: "ghp-test" });
    expect(provider.name).toBe("github-models");
  });

  it("is an instance of OpenAICompatibleProvider", () => {
    const provider = new GitHubModelsProvider({ token: "ghp-test" });
    expect(provider).toBeInstanceOf(OpenAICompatibleProvider);
  });

  it("exposes model catalog via models getter", () => {
    const provider = new GitHubModelsProvider({ token: "ghp-test" });
    expect(provider.models).toEqual(GitHubModelsProvider.MODEL_CATALOG);
    expect(provider.models.length).toBeGreaterThanOrEqual(3);
    const ids = provider.models.map((m) => m.id);
    expect(ids).toContain("gpt-4o");
    expect(ids).toContain("gpt-4o-mini");
    expect(ids).toContain("o3-mini");
    for (const model of provider.models) {
      expect(model.contextWindow).toBeDefined();
      expect(model.contextWindow).toBeGreaterThan(0);
    }
  });

  it("has correct contextWindow values for GitHub models", () => {
    const provider = new GitHubModelsProvider({ token: "ghp-test" });
    const gpt4o = provider.models.find((m) => m.id === "gpt-4o");
    const gpt4oMini = provider.models.find((m) => m.id === "gpt-4o-mini");
    const o3Mini = provider.models.find((m) => m.id === "o3-mini");
    expect(gpt4o!.contextWindow).toBe(128_000);
    expect(gpt4oMini!.contextWindow).toBe(128_000);
    expect(o3Mini!.contextWindow).toBe(200_000);
  });

  describe("chat", () => {
    it("returns normalized text result from OpenAI format", async () => {
      mockOpenAICreate.mockResolvedValue({
        id: "chatcmpl-123",
        choices: [
          {
            message: { content: "Hello from GitHub Models", tool_calls: null },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 50, completion_tokens: 25 },
      });

      const provider = new GitHubModelsProvider({ token: "ghp-test" });
      const result = await provider.chat({
        model: "gpt-4o",
        maxTokens: 1024,
        system: "You are helpful.",
        messages: [{ role: "user", content: "Hi" }],
      });

      expect(result.id).toBe("chatcmpl-123");
      expect(result.text).toBe("Hello from GitHub Models");
      expect(result.toolCalls).toHaveLength(0);
      expect(result.stopReason).toBe("stop");
      expect(result.usage.inputTokens).toBe(50);
      expect(result.usage.outputTokens).toBe(25);
    });

    it("returns tool calls when present", async () => {
      mockOpenAICreate.mockResolvedValue({
        id: "chatcmpl-456",
        choices: [
          {
            message: {
              content: "Calling tool",
              tool_calls: [
                {
                  id: "call-1",
                  type: "function",
                  function: {
                    name: "read_file",
                    arguments: JSON.stringify({ path: "/src/index.ts" }),
                  },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
        usage: { prompt_tokens: 80, completion_tokens: 40 },
      });

      const provider = new GitHubModelsProvider({ token: "ghp-test" });
      const result = await provider.chat({
        model: "gpt-4o",
        maxTokens: 1024,
        system: "You are helpful.",
        messages: [{ role: "user", content: "Read the file" }],
        tools: [
          {
            name: "read_file",
            description: "Read a file",
            input_schema: {
              type: "object",
              properties: { path: { type: "string" } },
              required: ["path"],
            },
          },
        ],
      });

      expect(result.text).toBe("Calling tool");
      expect(result.toolCalls).toHaveLength(1);
      expect(result.toolCalls[0].id).toBe("call-1");
      expect(result.toolCalls[0].name).toBe("read_file");
      expect(result.toolCalls[0].input).toEqual({ path: "/src/index.ts" });
      expect(result.stopReason).toBe("tool_calls");
    });
  });
});
