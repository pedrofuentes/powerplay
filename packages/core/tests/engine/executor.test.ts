import { describe, it, expect, beforeEach, vi } from "vitest";
import type { AgentDefinition } from "../../src/agents/types.js";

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
import { AgentExecutor } from "../../src/engine/executor.js";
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

function makeToolUseResponse(
  toolName: string,
  toolInput: Record<string, unknown>,
  text = "",
) {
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
      expect(() => executor.getSessionOrThrow("missing")).toThrow(
        'Session "missing" not found',
      );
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
      expect(executor.mapModelId("claude-sonnet")).toBe(
        "claude-sonnet-4-20250514",
      );
    });

    it("maps claude-opus to the real model ID", () => {
      expect(executor.mapModelId("claude-opus")).toBe(
        "claude-opus-4-20250514",
      );
    });

    it("throws for unknown model", () => {
      expect(() =>
        executor.mapModelId("gpt-4" as "claude-sonnet"),
      ).toThrow("Unknown model: gpt-4");
    });
  });

  // ── run() ─────────────────────────────────────────────────────────────

  describe("run", () => {
    it("calls the API with correct parameters and returns text response", async () => {
      mockCreate.mockResolvedValueOnce(
        makeTextResponse("Hello, I can help with that!"),
      );

      const agent = makeAgent();
      const session = executor.createSession(agent);
      const result = await executor.run(session.id, "Help me with TypeScript");

      expect(mockCreate).toHaveBeenCalledOnce();
      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.model).toBe("claude-sonnet-4-20250514");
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
        makeToolUseResponse(
          "read_file",
          { path: "/src/index.ts" },
          "Let me read that file.",
        ),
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

    it("throws when session does not exist", async () => {
      await expect(
        executor.run("nonexistent", "hello"),
      ).rejects.toThrow('Session "nonexistent" not found');
    });

    it("handles API errors gracefully", async () => {
      mockCreate.mockRejectedValueOnce(new Error("API rate limit exceeded"));

      const session = executor.createSession(makeAgent());
      await expect(
        executor.run(session.id, "hello"),
      ).rejects.toThrow("API rate limit exceeded");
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

    it("uses defaultModel when agent model is the default", async () => {
      const customExecutor = new AgentExecutor({
        apiKey: "test-key",
        defaultModel: "claude-opus",
      });
      mockCreate.mockResolvedValueOnce(makeTextResponse("OK"));

      const agent = makeAgent({ model: "claude-opus" });
      const session = customExecutor.createSession(agent);
      await customExecutor.run(session.id, "hello");

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.model).toBe("claude-opus-4-20250514");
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

    it("does not add empty response text to history", async () => {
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

      // Only user message in history, no empty assistant message
      const currentSession = executor.getSession(session.id);
      expect(currentSession!.history).toHaveLength(1);
      expect(currentSession!.history[0].role).toBe("user");
    });
  });

  // ── stream() ──────────────────────────────────────────────────────────

  describe("stream", () => {
    it("throws for non-existent session", async () => {
      const gen = executor.stream("nonexistent", "hello");
      await expect(gen.next()).rejects.toThrow(
        'Session "nonexistent" not found',
      );
    });
  });
});
