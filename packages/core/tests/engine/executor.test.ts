import { describe, it, expect, beforeEach, vi } from "vitest";
import type { AgentDefinition } from "../../src/agents/types.js";
import type {
  AIProvider,
  ModelInfo,
  ProviderChatResult,
} from "../../src/engine/providers/types.js";
import type { SessionStore } from "../../src/persistence/sessions.js";
import type { PersistedSession } from "../../src/persistence/sessions.js";
import type { StreamEvent } from "../../src/engine/types.js";
import { logger } from "../../src/logger.js";

// ── Mock @anthropic-ai/sdk ──────────────────────────────────────────────────

const mockCreate = vi.fn();
const mockStream = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: class MockAnthropic {
      messages = {
        create: mockCreate,
        stream: mockStream,
      };
    },
  };
});

// Must import after vi.mock
import { AgentExecutor, SUPPORTED_MODELS } from "../../src/engine/executor.js";
import type { ToolDefinition } from "../../src/engine/types.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeAgent(overrides: Partial<AgentDefinition> = {}): AgentDefinition {
  return {
    id: "agent-dev",
    name: "Developer",
    role: {
      id: "role-dev",
      title: "Developer",
      domain: "engineering",
      responsibilities: ["write code", "review PRs"],
      systemPrompt: "You are a senior developer.",
    },
    skills: [
      {
        name: "typescript",
        level: "senior",
        description: "TypeScript expertise",
      },
      {
        name: "testing",
        level: "mid",
        description: "Testing proficiency",
      },
    ],
    personality: "Precise and detail-oriented",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
    ...overrides,
  };
}

function makeTextResponse(text: string) {
  return {
    id: "msg-123",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

function makeToolUseResponse(toolName: string, toolInput: Record<string, unknown>, text = "") {
  const content: Array<Record<string, unknown>> = [];
  if (text) {
    content.push({ type: "text", text });
  }
  content.push({
    type: "tool_use",
    id: "tool-call-1",
    name: toolName,
    input: toolInput,
  });
  return {
    id: "msg-456",
    content,
    stop_reason: "tool_use",
    usage: { input_tokens: 150, output_tokens: 75 },
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("AgentExecutor", () => {
  let executor: AgentExecutor;

  beforeEach(() => {
    vi.clearAllMocks();
    executor = new AgentExecutor({ apiKey: "test-key" });
  });

  // ── Session Management ──────────────────────────────────────────────

  describe("session management", () => {
    it("creates a session with a unique id", () => {
      const agent = makeAgent();
      const session = executor.createSession(agent);
      expect(session.id).toBeDefined();
      expect(session.id.length).toBeGreaterThan(0);
      expect(session.agentId).toBe("agent-dev");
      expect(session.agentDefinition).toEqual(agent);
      expect(session.history).toEqual([]);
      expect(session.createdAt).toBeInstanceOf(Date);
      expect(session.updatedAt).toBeInstanceOf(Date);
    });

    it("creates sessions with unique ids", () => {
      const agent = makeAgent();
      const s1 = executor.createSession(agent);
      const s2 = executor.createSession(agent);
      expect(s1.id).not.toBe(s2.id);
    });

    it("retrieves a session by id", () => {
      const agent = makeAgent();
      const created = executor.createSession(agent);
      const found = executor.getSession(created.id);
      expect(found).toBeDefined();
      expect(found!.id).toBe(created.id);
    });

    it("returns undefined for non-existent session", () => {
      expect(executor.getSession("nonexistent")).toBeUndefined();
    });

    it("getSessionOrThrow throws for missing session", () => {
      expect(() => executor.getSessionOrThrow("missing")).toThrow('Session "missing" not found');
    });

    it("getSessionOrThrow returns session when it exists", () => {
      const session = executor.createSession(makeAgent());
      const found = executor.getSessionOrThrow(session.id);
      expect(found.id).toBe(session.id);
    });

    it("lists all sessions", () => {
      const agent = makeAgent();
      executor.createSession(agent);
      executor.createSession(agent);
      executor.createSession(agent);
      expect(executor.listSessions()).toHaveLength(3);
    });

    it("ends a session", () => {
      const session = executor.createSession(makeAgent());
      const result = executor.endSession(session.id);
      expect(result).toBe(true);
      expect(executor.getSession(session.id)).toBeUndefined();
    });

    it("returns false when ending non-existent session", () => {
      expect(executor.endSession("nonexistent")).toBe(false);
    });
  });

  // ── buildSystemPrompt ───────────────────────────────────────────────

  describe("buildSystemPrompt", () => {
    it("includes the role system prompt", () => {
      const agent = makeAgent();
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).toContain("You are a senior developer.");
    });

    it("includes personality", () => {
      const agent = makeAgent({ personality: "Calm and methodical" });
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).toContain("Personality: Calm and methodical");
    });

    it("includes skills descriptions", () => {
      const agent = makeAgent();
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).toContain("Skills:");
      expect(prompt).toContain("typescript (senior): TypeScript expertise");
      expect(prompt).toContain("testing (mid): Testing proficiency");
    });

    it("includes responsibilities", () => {
      const agent = makeAgent();
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).toContain("Responsibilities:");
      expect(prompt).toContain("- write code");
      expect(prompt).toContain("- review PRs");
    });

    it("handles agent with no skills", () => {
      const agent = makeAgent({ skills: [] });
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).not.toContain("Skills:");
      expect(prompt).toContain("You are a senior developer.");
    });

    it("handles agent with no responsibilities", () => {
      const agent = makeAgent({
        role: {
          id: "role-min",
          title: "Min",
          domain: "test",
          responsibilities: [],
          systemPrompt: "Minimal agent.",
        },
      });
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).not.toContain("Responsibilities:");
      expect(prompt).toContain("Minimal agent.");
    });

    it("handles agent with empty personality", () => {
      const agent = makeAgent({ personality: "" });
      const prompt = executor.buildSystemPrompt(agent);
      expect(prompt).not.toContain("Personality:");
    });

    it("combines all parts in the correct order", () => {
      const agent = makeAgent();
      const prompt = executor.buildSystemPrompt(agent);
      const systemIdx = prompt.indexOf("You are a senior developer.");
      const personalityIdx = prompt.indexOf("Personality:");
      const skillsIdx = prompt.indexOf("Skills:");
      const responsibilitiesIdx = prompt.indexOf("Responsibilities:");

      expect(systemIdx).toBeLessThan(personalityIdx);
      expect(personalityIdx).toBeLessThan(skillsIdx);
      expect(skillsIdx).toBeLessThan(responsibilitiesIdx);
    });
  });

  // ── mapModelId ────────────────────────────────────────────────────────

  describe("mapModelId", () => {
    it("maps claude-sonnet to the real model ID", () => {
      expect(executor.mapModelId("claude-sonnet")).toBe("claude-sonnet-4-6");
    });

    it("maps claude-opus to the real model ID", () => {
      expect(executor.mapModelId("claude-opus")).toBe("claude-opus-4-6");
    });

    it("maps claude-haiku to the real model ID", () => {
      expect(executor.mapModelId("claude-haiku")).toBe("claude-haiku-4-5-20251001");
    });

    it("falls back to first model for unknown model without dashes (cross-provider support)", () => {
      // Suppress the warning for this test
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

      // Unknown model without dashes should fallback to first model (claude-sonnet)
      const result = executor.mapModelId("unknownmodel");
      expect(result).toBe("claude-sonnet-4-6");
      expect(warnSpy).toHaveBeenCalledWith(
        "Model not available for provider, using fallback",
        expect.objectContaining({ model: "unknownmodel" }),
      );

      warnSpy.mockRestore();
    });

    it("passes through custom model IDs with dashes", () => {
      // Custom model IDs (not known aliases) are passed through directly
      expect(executor.mapModelId("my-custom-model")).toBe("my-custom-model");
      expect(executor.mapModelId("gpt-4o-2024-08-06")).toBe("gpt-4o-2024-08-06");
    });

    it("falls back for known provider aliases not in catalog", () => {
      // Known aliases like claude-opus, gpt-4 should fall back if not in provider's catalog
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

      // claude-opus IS in this provider's catalog, so it should map to the API ID
      expect(executor.mapModelId("claude-opus")).toBe("claude-opus-4-6");

      // But gpt-4 and gpt-4o are known aliases that aren't in the Anthropic catalog
      // They should fall back to the provider's first model
      expect(executor.mapModelId("gpt-4")).toBe("claude-sonnet-4-6");
      expect(executor.mapModelId("gpt-4o")).toBe("claude-sonnet-4-6");

      warnSpy.mockRestore();
    });

    it("passes through raw API model IDs", () => {
      expect(executor.mapModelId("claude-sonnet-4-20250514")).toBe("claude-sonnet-4-20250514");
    });
  });

  // ── SUPPORTED_MODELS ──────────────────────────────────────────────────

  describe("SUPPORTED_MODELS", () => {
    it("contains all three models", () => {
      expect(SUPPORTED_MODELS).toHaveLength(3);
      const ids = SUPPORTED_MODELS.map((m) => m.id);
      expect(ids).toContain("claude-sonnet");
      expect(ids).toContain("claude-opus");
      expect(ids).toContain("claude-haiku");
    });

    it("each model has id, apiId, and description", () => {
      for (const model of SUPPORTED_MODELS) {
        expect(model.id).toBeDefined();
        expect(model.apiId).toBeDefined();
        expect(model.description).toBeDefined();
        expect(model.apiId.length).toBeGreaterThan(0);
        expect(model.description.length).toBeGreaterThan(0);
      }
    });

    it("apiIds match mapModelId results", () => {
      for (const model of SUPPORTED_MODELS) {
        expect(model.apiId).toBe(executor.mapModelId(model.id));
      }
    });
  });

  // ── run() ─────────────────────────────────────────────────────────────

  describe("run", () => {
    it("calls the API with correct parameters and returns text response", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("Hello, I can help with that!"));

      const agent = makeAgent();
      const session = executor.createSession(agent);
      const result = await executor.run(session.id, "Help me with TypeScript");

      expect(mockCreate).toHaveBeenCalledOnce();
      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.model).toBe("claude-sonnet-4-6");
      expect(callArgs.system).toContain("You are a senior developer.");
      expect(callArgs.messages).toHaveLength(1);
      expect(callArgs.messages[0]).toEqual({
        role: "user",
        content: "Help me with TypeScript",
      });

      expect(result.sessionId).toBe(session.id);
      expect(result.response).toBe("Hello, I can help with that!");
      expect(result.toolCalls).toEqual([]);
      expect(result.stopReason).toBe("end_turn");
      expect(result.usage.inputTokens).toBe(100);
      expect(result.usage.outputTokens).toBe(50);
    });

    it("accumulates conversation history", async () => {
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("First reply"))
        .mockResolvedValueOnce(makeTextResponse("Second reply"));

      const session = executor.createSession(makeAgent());
      await executor.run(session.id, "First message");
      await executor.run(session.id, "Second message");

      const secondCallArgs = mockCreate.mock.calls[1][0];
      expect(secondCallArgs.messages).toHaveLength(3);
      expect(secondCallArgs.messages[0]).toEqual({
        role: "user",
        content: "First message",
      });
      expect(secondCallArgs.messages[1]).toEqual({
        role: "assistant",
        content: "First reply",
      });
      expect(secondCallArgs.messages[2]).toEqual({
        role: "user",
        content: "Second message",
      });
    });

    it("handles tool_use response blocks", async () => {
      mockCreate.mockResolvedValueOnce(
        makeToolUseResponse("read_file", { path: "/src/index.ts" }, "Let me read that file."),
      );

      const session = executor.createSession(makeAgent());
      const tools: ToolDefinition[] = [
        {
          name: "read_file",
          description: "Read a file",
          input_schema: {
            type: "object",
            properties: {
              path: { type: "string" },
            },
            required: ["path"],
          },
        },
      ];

      const result = await executor.run(session.id, "Read index.ts", tools);

      expect(result.response).toBe("Let me read that file.");
      expect(result.toolCalls).toHaveLength(1);
      expect(result.toolCalls[0]).toEqual({
        id: "tool-call-1",
        name: "read_file",
        input: { path: "/src/index.ts" },
      });
      expect(result.stopReason).toBe("tool_use");

      // Verify tools were sent to the API
      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.tools).toHaveLength(1);
      expect(callArgs.tools[0].name).toBe("read_file");
    });

    it("stores assistant message in history even when response has only tool_use (no text)", async () => {
      // AI returns only tool_use blocks, no text content
      mockCreate
        .mockResolvedValueOnce(makeToolUseResponse("read_file", { path: "/src/index.ts" }))
        .mockResolvedValueOnce(makeTextResponse("Here is the file content."));

      const session = executor.createSession(makeAgent());
      const tools: ToolDefinition[] = [
        {
          name: "read_file",
          description: "Read a file",
          input_schema: {
            type: "object",
            properties: { path: { type: "string" } },
            required: ["path"],
          },
        },
      ];

      // First call: AI returns tool_use with no text
      await executor.run(session.id, "Read index.ts", tools);

      // Second call: simulate tool result feedback
      await executor.run(session.id, "Tool result: file contents here", tools);

      // Verify history alternates properly: user, assistant, user, assistant
      const secondCallMessages = mockCreate.mock.calls[1][0].messages;
      expect(secondCallMessages).toHaveLength(3); // user, assistant, user
      expect(secondCallMessages[0].role).toBe("user");
      expect(secondCallMessages[1].role).toBe("assistant");
      expect(secondCallMessages[2].role).toBe("user");
      // Assistant message should mention the tool that was called
      expect(secondCallMessages[1].content).toContain("read_file");
    });

    it("throws when session does not exist", async () => {
      await expect(executor.run("nonexistent", "hello")).rejects.toThrow(
        'Session "nonexistent" not found',
      );
    });

    it("handles API errors gracefully", async () => {
      // Simulate a rate limit error (429) - now converted to ProviderRateLimitError
      const rateLimitError = new Error("API rate limit exceeded");
      (rateLimitError as { status?: number }).status = 429;
      mockCreate.mockRejectedValueOnce(rateLimitError);

      const session = executor.createSession(makeAgent());
      await expect(executor.run(session.id, "hello")).rejects.toThrow("Rate limit exceeded");
    });

    it("passes max_tokens to the API", async () => {
      const customExecutor = new AgentExecutor({
        apiKey: "test-key",
        maxTokens: 8192,
      });
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));

      const session = customExecutor.createSession(makeAgent());
      await customExecutor.run(session.id, "hello");

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.max_tokens).toBe(8192);
    });

    it("uses per-agent model instead of global defaultModel", async () => {
      const customExecutor = new AgentExecutor({
        apiKey: "test-key",
        defaultModel: "claude-opus",
      });
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));

      // Agent has claude-sonnet; executor default is claude-opus
      // Per-agent model should take precedence
      const agent = makeAgent({ model: "claude-sonnet" });
      const session = customExecutor.createSession(agent);
      await customExecutor.run(session.id, "hello");

      const callArgs = mockCreate.mock.calls[0][0];
      // Should use the agent's model, not the executor's defaultModel
      expect(callArgs.model).toBe("claude-sonnet-4-6");
    });

    it("uses per-agent model for each agent independently", async () => {
      mockCreate
        .mockResolvedValueOnce(makeTextResponse("OK from opus"))
        .mockResolvedValueOnce(makeTextResponse("OK from haiku"));

      const opusAgent = makeAgent({ id: "agent-opus", model: "claude-opus" });
      const haikuAgent = makeAgent({ id: "agent-haiku", model: "claude-haiku" });

      const opusSession = executor.createSession(opusAgent);
      const haikuSession = executor.createSession(haikuAgent);

      await executor.run(opusSession.id, "hello");
      await executor.run(haikuSession.id, "hello");

      expect(mockCreate.mock.calls[0][0].model).toBe("claude-opus-4-6");
      expect(mockCreate.mock.calls[1][0].model).toBe("claude-haiku-4-5-20251001");
    });

    it("does not include tools param when no tools provided", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));

      const session = executor.createSession(makeAgent());
      await executor.run(session.id, "hello");

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.tools).toBeUndefined();
    });

    it("does not include tools param when empty array provided", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));

      const session = executor.createSession(makeAgent());
      await executor.run(session.id, "hello", []);

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.tools).toBeUndefined();
    });

    it("stores tool call description in history when response has only tool_use", async () => {
      // Tool-only response with no text
      mockCreate.mockResolvedValueOnce({
        id: "msg-789",
        content: [
          {
            type: "tool_use",
            id: "tool-1",
            name: "read_file",
            input: { path: "/test" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 50, output_tokens: 30 },
      });

      const session = executor.createSession(makeAgent());
      await executor.run(session.id, "do something");

      // User message + assistant tool call description in history
      const currentSession = executor.getSession(session.id);
      expect(currentSession!.history).toHaveLength(2);
      expect(currentSession!.history[0].role).toBe("user");
      expect(currentSession!.history[1].role).toBe("assistant");
      expect(currentSession!.history[1].content).toContain("read_file");
    });
  });

  // ── stream() ──────────────────────────────────────────────────────────

  describe("stream", () => {
    it("throws for non-existent session", async () => {
      const gen = executor.stream("nonexistent", "hello");
      await expect(gen.next()).rejects.toThrow('Session "nonexistent" not found');
    });

    // Provider-based stream tests
    function makeStreamProvider(streamFn?: ReturnType<typeof vi.fn>): AIProvider {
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
          text: "unused",
          toolCalls: [],
          stopReason: "end_turn",
          usage: { inputTokens: 100, outputTokens: 50 },
        } as ProviderChatResult),
        stream:
          streamFn ??
          vi.fn(async function* (): AsyncGenerator<StreamEvent> {
            yield { type: "message_start", messageId: "msg-1" };
            yield { type: "text_delta", text: "Hello " };
            yield { type: "text_delta", text: "world" };
            yield { type: "message_stop" };
          }),
      } as unknown as AIProvider;
    }

    async function collectEvents(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
      const result: StreamEvent[] = [];
      for await (const ev of gen) result.push(ev);
      return result;
    }

    it("yields text_delta events from provider stream", async () => {
      const provider = makeStreamProvider();
      const streamExecutor = new AgentExecutor({ provider });
      const session = streamExecutor.createSession(makeAgent());

      const events = await collectEvents(streamExecutor.stream(session.id, "hi"));
      const textEvents = events.filter((e) => e.type === "text_delta");

      expect(textEvents).toHaveLength(2);
      expect((textEvents[0] as { text: string }).text).toBe("Hello ");
      expect((textEvents[1] as { text: string }).text).toBe("world");
    });

    it("adds accumulated text to session history", async () => {
      const provider = makeStreamProvider();
      const streamExecutor = new AgentExecutor({ provider });
      const session = streamExecutor.createSession(makeAgent());

      await collectEvents(streamExecutor.stream(session.id, "hi"));

      // Session should have: user message + assistant response
      expect(session.history).toHaveLength(2);
      expect(session.history[0]).toEqual({ role: "user", content: "hi" });
      expect(session.history[1]).toEqual({ role: "assistant", content: "Hello world" });
    });

    it("yields tool_use events inline", async () => {
      const streamFn = vi.fn(async function* (): AsyncGenerator<StreamEvent> {
        yield { type: "text_delta", text: "Using tool..." };
        yield {
          type: "tool_use",
          id: "tc-1",
          name: "read_file",
          input: { path: "/test.ts" },
        };
        yield { type: "message_stop" };
      });

      const provider = makeStreamProvider(streamFn);
      const streamExecutor = new AgentExecutor({ provider });
      const session = streamExecutor.createSession(makeAgent());

      const events = await collectEvents(streamExecutor.stream(session.id, "hi"));
      const toolEvents = events.filter((e) => e.type === "tool_use");

      expect(toolEvents).toHaveLength(1);
      expect((toolEvents[0] as { name: string }).name).toBe("read_file");
    });

    it("yields error event on provider failure", async () => {
      const streamFn = vi.fn(async function* (): AsyncGenerator<StreamEvent> {
        yield { type: "text_delta", text: "Start..." };
        throw new Error("Provider connection lost");
      });

      const provider = makeStreamProvider(streamFn);
      const streamExecutor = new AgentExecutor({ provider });
      const session = streamExecutor.createSession(makeAgent());

      const events = await collectEvents(streamExecutor.stream(session.id, "hi"));
      const errorEvents = events.filter((e) => e.type === "error");

      expect(errorEvents).toHaveLength(1);
      expect((errorEvents[0] as { error: string }).error).toContain("Provider connection lost");
    });

    it("yields error event when budget is exceeded", async () => {
      const provider = makeStreamProvider();
      const { TokenTracker } = await import("../../src/engine/token-tracker.js");
      const tracker = new TokenTracker(100);
      // Record usage right at the budget limit
      tracker.record({ inputTokens: 50, outputTokens: 50, timestamp: new Date() });

      const streamExecutor = new AgentExecutor({ provider, tokenTracker: tracker });
      const session = streamExecutor.createSession(makeAgent());

      const events = await collectEvents(streamExecutor.stream(session.id, "hi"));
      const errorEvents = events.filter((e) => e.type === "error");

      expect(errorEvents).toHaveLength(1);
      expect((errorEvents[0] as { error: string }).error).toContain("budget exceeded");
    });

    it("persists session after streaming completes", async () => {
      const sessionStore = {
        save: vi.fn(),
        get: vi.fn(() => null),
        list: vi.fn(() => []),
        listByTeam: vi.fn(() => []),
        listByAgent: vi.fn(() => []),
        delete: vi.fn(),
        clear: vi.fn(),
      } as unknown as SessionStore;

      const provider = makeStreamProvider();
      const streamExecutor = new AgentExecutor({
        provider,
        sessionStore,
        teamId: "team-1",
      });
      const session = streamExecutor.createSession(makeAgent());

      await collectEvents(streamExecutor.stream(session.id, "hi"));

      expect(sessionStore.save).toHaveBeenCalled();
    });

    it("uses per-agent model when streaming", async () => {
      const streamFn = vi.fn(async function* (): AsyncGenerator<StreamEvent> {
        yield { type: "message_start", messageId: "msg-1" };
        yield { type: "text_delta", text: "Hello" };
        yield { type: "message_stop" };
      });

      const opusModel: ModelInfo = {
        id: "claude-opus",
        apiId: "claude-opus-4-6",
        description: "Test opus",
        contextWindow: 200_000,
      };
      const sonnetModel: ModelInfo = {
        id: "claude-sonnet",
        apiId: "claude-sonnet-4-6",
        description: "Test sonnet",
        contextWindow: 200_000,
      };

      const provider: AIProvider = {
        name: "test-provider",
        models: [opusModel, sonnetModel],
        chat: vi.fn(),
        stream: streamFn,
      } as unknown as AIProvider;

      const streamExecutor = new AgentExecutor({ provider, defaultModel: "claude-sonnet" });
      // Agent specifies claude-opus
      const agent = makeAgent({ model: "claude-opus" });
      const session = streamExecutor.createSession(agent);

      await collectEvents(streamExecutor.stream(session.id, "hi"));

      const callArgs = streamFn.mock.calls[0][0];
      // Should use the agent's model (opus), not the executor default (sonnet)
      expect(callArgs.model).toBe("claude-opus-4-6");
    });
  });

  // ── Memory Management ────────────────────────────────────────────────

  describe("memory management", () => {
    it("exposes MemoryManager via getMemoryManager()", () => {
      const mm = executor.getMemoryManager();
      expect(mm).toBeDefined();
      expect(mm.estimateTokens).toBeDefined();
    });

    it("updates hybrid token tracking after run()", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));

      const session = executor.createSession(makeAgent());
      await executor.run(session.id, "hello");

      const mm = executor.getMemoryManager();
      expect(mm.getLastKnownInputTokens()).toBe(100); // from makeTextResponse fixture
    });
  });

  // ── Provider-based executor (with mock provider) ──────────────────────

  describe("with provider option", () => {
    function makeMockProvider(): AIProvider {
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
      } as unknown as AIProvider;
    }

    it("creates executor with custom provider", async () => {
      const provider = makeMockProvider();
      const providerExecutor = new AgentExecutor({ provider });

      const session = providerExecutor.createSession(makeAgent());
      const result = await providerExecutor.run(session.id, "hello");

      expect(result.response).toBe("Provider response");
      expect(provider.chat).toHaveBeenCalledOnce();
    });

    it("tracks token usage via memory manager with provider", async () => {
      const provider = makeMockProvider();
      const providerExecutor = new AgentExecutor({ provider });

      const session = providerExecutor.createSession(makeAgent());
      await providerExecutor.run(session.id, "hello");

      const mm = providerExecutor.getMemoryManager();
      expect(mm.getLastKnownInputTokens()).toBe(200);
    });
  });

  // ── Session Persistence ──────────────────────────────────────────────

  describe("session persistence", () => {
    function makeMockProvider(): AIProvider {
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
          text: "Response",
          toolCalls: [],
          stopReason: "end_turn",
          usage: { inputTokens: 100, outputTokens: 50 },
        } as ProviderChatResult),
        stream: vi.fn(),
      } as unknown as AIProvider;
    }

    function makeMockSessionStore(): SessionStore {
      const sessions = new Map<string, PersistedSession>();
      return {
        save: vi.fn((s: PersistedSession) => {
          sessions.set(s.id, s);
        }),
        get: vi.fn((id: string) => sessions.get(id) ?? null),
        list: vi.fn(() => Array.from(sessions.values())),
        listByTeam: vi.fn((teamId: string) =>
          Array.from(sessions.values()).filter((s) => s.teamId === teamId),
        ),
        listByAgent: vi.fn((agentId: string) =>
          Array.from(sessions.values()).filter((s) => s.agentId === agentId),
        ),
        delete: vi.fn((id: string) => sessions.delete(id)),
        clear: vi.fn(() => sessions.clear()),
      } as unknown as SessionStore;
    }

    it("persists session after run() when sessionStore is configured", async () => {
      const provider = makeMockProvider();
      const sessionStore = makeMockSessionStore();
      const persistExecutor = new AgentExecutor({
        provider,
        sessionStore,
        teamId: "team-1",
      });

      const session = persistExecutor.createSession(makeAgent());
      await persistExecutor.run(session.id, "hello");

      expect(sessionStore.save).toHaveBeenCalled();
      const savedSession = (sessionStore.save as ReturnType<typeof vi.fn>).mock.calls.at(
        -1,
      )?.[0] as PersistedSession;
      expect(savedSession.id).toBe(session.id);
      expect(savedSession.teamId).toBe("team-1");
      expect(savedSession.status).toBe("active");
      expect(savedSession.messages.length).toBeGreaterThan(0);
    });

    it("does not persist when sessionStore is not configured", async () => {
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));
      const session = executor.createSession(makeAgent());
      await executor.run(session.id, "hello");
      // No errors thrown — silently skips persistence
    });

    it("resumes session from persisted store", () => {
      const provider = makeMockProvider();
      const sessionStore = makeMockSessionStore();

      // Pre-populate a persisted session
      const persisted: PersistedSession = {
        id: "persisted-session-1",
        agentId: "agent-dev",
        teamId: "team-1",
        messages: [
          { role: "user", content: "Previous message" },
          { role: "assistant", content: "Previous response" },
        ],
        status: "paused",
        createdAt: new Date("2025-01-01"),
        updatedAt: new Date("2025-01-02"),
      };
      sessionStore.save(persisted);

      const persistExecutor = new AgentExecutor({
        provider,
        sessionStore,
        teamId: "team-1",
      });

      const session = persistExecutor.createSession(makeAgent());

      // Should resume the persisted session
      expect(session.id).toBe("persisted-session-1");
      expect(session.history).toHaveLength(2);
      expect(session.history[0].content).toBe("Previous message");
    });

    it("pauseAllSessions marks sessions as paused", async () => {
      const provider = makeMockProvider();
      const sessionStore = makeMockSessionStore();
      const persistExecutor = new AgentExecutor({
        provider,
        sessionStore,
        teamId: "team-1",
      });

      persistExecutor.createSession(makeAgent());
      persistExecutor.pauseAllSessions();

      const lastSaveCall = (sessionStore.save as ReturnType<typeof vi.fn>).mock.calls.at(
        -1,
      )?.[0] as PersistedSession;
      expect(lastSaveCall.status).toBe("paused");
    });
  });
});
