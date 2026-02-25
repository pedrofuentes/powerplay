import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryManager, SUMMARY_MARKER } from "../../src/engine/memory.js";
import type { ConversationMessage } from "../../src/engine/types.js";
import type { AIProvider, ModelInfo, ProviderChatResult } from "../../src/engine/providers/types.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeHistory(count: number): ConversationMessage[] {
  const history: ConversationMessage[] = [];
  for (let i = 0; i < count; i++) {
    history.push({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `Message ${i}: ${"x".repeat(100)}`,
    });
  }
  return history;
}

function makeMockProvider(
  contextWindow: number = 200_000,
  summaryText: string = "This is a summary of the conversation.",
): AIProvider {
  const models: ModelInfo[] = [
    {
      id: "claude-sonnet",
      apiId: "claude-sonnet-4-6",
      description: "Test model",
      contextWindow,
    },
  ];

  return {
    name: "test-provider",
    models,
    chat: vi.fn().mockResolvedValue({
      id: "msg-1",
      text: summaryText,
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 500, outputTokens: 100 },
    } as ProviderChatResult),
    stream: vi.fn(),
  } as unknown as AIProvider;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("MemoryManager", () => {
  let manager: MemoryManager;

  beforeEach(() => {
    manager = new MemoryManager();
  });

  // ── Token Estimation ────────────────────────────────────────────────

  describe("estimateTokens", () => {
    it("estimates ~4 chars per token", () => {
      // 100 chars -> ~25 tokens
      const text = "x".repeat(100);
      expect(manager.estimateTokens(text)).toBe(25);
    });

    it("rounds up for non-divisible lengths", () => {
      const text = "x".repeat(5);
      expect(manager.estimateTokens(text)).toBe(2); // ceil(5/4)
    });

    it("returns 0 for empty string", () => {
      expect(manager.estimateTokens("")).toBe(0);
    });
  });

  describe("estimateHistoryTokens", () => {
    it("sums message tokens plus system prompt and overhead", () => {
      const history: ConversationMessage[] = [
        { role: "user", content: "x".repeat(40) },     // 10 tokens + 4 overhead
        { role: "assistant", content: "x".repeat(80) }, // 20 tokens + 4 overhead
      ];
      const systemPrompt = "x".repeat(20); // 5 tokens

      const result = manager.estimateHistoryTokens(history, systemPrompt);
      // 5 + (10 + 4) + (20 + 4) = 43
      expect(result).toBe(43);
    });

    it("returns only system prompt tokens for empty history", () => {
      const result = manager.estimateHistoryTokens([], "x".repeat(100));
      expect(result).toBe(25);
    });
  });

  // ── Hybrid Tracking ─────────────────────────────────────────────────

  describe("hybrid tracking", () => {
    it("tracks actual usage from provider", () => {
      manager.updateActualUsage(50_000);
      expect(manager.getLastKnownInputTokens()).toBe(50_000);
    });

    it("starts at 0", () => {
      expect(manager.getLastKnownInputTokens()).toBe(0);
    });
  });

  // ── Context Window ──────────────────────────────────────────────────

  describe("getContextWindow", () => {
    it("looks up model in provider catalog", () => {
      const provider = makeMockProvider(128_000);
      expect(manager.getContextWindow("claude-sonnet", provider)).toBe(128_000);
    });

    it("matches by apiId too", () => {
      const provider = makeMockProvider(200_000);
      expect(manager.getContextWindow("claude-sonnet-4-6", provider)).toBe(200_000);
    });

    it("falls back to default for unknown models", () => {
      const provider = makeMockProvider(200_000);
      expect(manager.getContextWindow("unknown-model", provider)).toBe(200_000);
    });

    it("respects custom default context window", () => {
      const custom = new MemoryManager({ defaultContextWindow: 50_000 });
      const provider = makeMockProvider(200_000);
      expect(custom.getContextWindow("unknown-model", provider)).toBe(50_000);
    });
  });

  // ── Compression Check ──────────────────────────────────────────────

  describe("shouldCompress", () => {
    it("returns false when under threshold", () => {
      const provider = makeMockProvider(200_000);
      const history = makeHistory(5); // very small
      expect(
        manager.shouldCompress(history, "system prompt", "claude-sonnet", provider),
      ).toBe(false);
    });

    it("returns true when estimated tokens exceed threshold", () => {
      // Use a tiny context window to trigger compression easily
      const provider = makeMockProvider(100); // 100 tokens context
      const history = makeHistory(5); // ~5 * (28 + 4) = ~160 tokens
      expect(
        manager.shouldCompress(history, "system prompt", "claude-sonnet", provider),
      ).toBe(true);
    });

    it("uses lastKnownInputTokens when higher than estimate (hybrid)", () => {
      const provider = makeMockProvider(1_000);
      const history = makeHistory(2); // small estimate
      // But report huge actual usage
      manager.updateActualUsage(900);
      expect(
        manager.shouldCompress(history, "sys", "claude-sonnet", provider),
      ).toBe(true); // 900 > 1000 * 0.7 = 700
    });
  });

  // ── Compression ────────────────────────────────────────────────────

  describe("compress", () => {
    it("generates summary and restructures history", async () => {
      const provider = makeMockProvider(200_000, "Key decisions were made.");
      const history = makeHistory(20); // 20 messages
      const originalLength = history.length;

      const result = await manager.compress(
        history,
        "system",
        "claude-sonnet",
        provider,
        4096,
      );

      expect(result.compressed).toBe(true);
      expect(result.summary).toBe("Key decisions were made.");
      expect(result.tokensBefore).toBeGreaterThan(0);
      expect(result.tokensAfter).toBeDefined();
      expect(result.tokensAfter!).toBeLessThan(result.tokensBefore);

      // History should be restructured: [summary, ...last 10 messages]
      expect(history.length).toBe(11); // 1 summary + 10 recent
      expect(history[0].content).toContain(SUMMARY_MARKER);
      expect(history[0].role).toBe("user");

      // Recent messages preserved verbatim
      expect(history[10].content).toContain(`Message ${originalLength - 1}`);
    });

    it("preserves recent N messages verbatim", async () => {
      const provider = makeMockProvider();
      const history = makeHistory(15);
      const lastFiveMessages = history.slice(-10).map((m) => m.content);

      await manager.compress(history, "system", "claude-sonnet", provider, 4096);

      // Last 10 should be preserved
      for (let i = 1; i < history.length; i++) {
        expect(lastFiveMessages).toContain(history[i].content);
      }
    });

    it("handles existing summary (re-summarization)", async () => {
      const provider = makeMockProvider(200_000, "Updated merged summary.");
      const history: ConversationMessage[] = [
        { role: "user", content: `${SUMMARY_MARKER}\nOld summary here.` },
        ...makeHistory(20),
      ];

      const result = await manager.compress(
        history,
        "system",
        "claude-sonnet",
        provider,
        4096,
      );

      expect(result.compressed).toBe(true);
      expect(result.summary).toBe("Updated merged summary.");

      // The provider.chat prompt should mention merging old summary
      const chatCall = (provider.chat as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(chatCall.messages[0].content).toContain("previous summary");
    });

    it("does not compress when too few messages", async () => {
      const provider = makeMockProvider();
      const history = makeHistory(5); // less than keepRecentMessages + 1

      const result = await manager.compress(
        history,
        "system",
        "claude-sonnet",
        provider,
        4096,
      );

      expect(result.compressed).toBe(false);
      expect(history).toHaveLength(5); // unchanged
    });

    it("mutates original history array", async () => {
      const provider = makeMockProvider();
      const history = makeHistory(20);
      const historyRef = history;

      await manager.compress(history, "system", "claude-sonnet", provider, 4096);

      // Same array reference, different contents
      expect(historyRef).toBe(history);
      expect(historyRef.length).toBe(11);
    });

    it("resolves model alias to API ID for provider call", async () => {
      const provider = makeMockProvider();
      const history = makeHistory(15);

      await manager.compress(history, "system", "claude-sonnet", provider, 4096);

      const chatCall = (provider.chat as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(chatCall.model).toBe("claude-sonnet-4-6");
    });
  });

  // ── maybeCompress ──────────────────────────────────────────────────

  describe("maybeCompress", () => {
    it("no-op when under threshold", async () => {
      const provider = makeMockProvider(200_000);
      const history = makeHistory(5);

      const result = await manager.maybeCompress(
        history,
        "system",
        "claude-sonnet",
        provider,
        4096,
      );

      expect(result.compressed).toBe(false);
      expect(history).toHaveLength(5);
      expect(provider.chat).not.toHaveBeenCalled();
    });

    it("compresses when over threshold", async () => {
      const provider = makeMockProvider(100); // tiny context window
      const history = makeHistory(20);

      const result = await manager.maybeCompress(
        history,
        "system",
        "claude-sonnet",
        provider,
        4096,
      );

      expect(result.compressed).toBe(true);
      expect(history.length).toBe(11);
    });
  });

  // ── Custom Options ─────────────────────────────────────────────────

  describe("custom options", () => {
    it("respects custom keepRecentMessages", async () => {
      const custom = new MemoryManager({ keepRecentMessages: 3 });
      const provider = makeMockProvider();
      const history = makeHistory(20);

      await custom.compress(history, "system", "claude-sonnet", provider, 4096);

      // 1 summary + 3 recent = 4
      expect(history.length).toBe(4);
    });

    it("respects custom compressionThreshold", () => {
      const custom = new MemoryManager({ compressionThreshold: 0.1 });
      const provider = makeMockProvider(1_000);
      const history = makeHistory(5);
      // With 0.1 threshold: 1000 * 0.1 = 100. History ~160 tokens > 100.
      expect(
        custom.shouldCompress(history, "sys", "claude-sonnet", provider),
      ).toBe(true);
    });
  });

  // ── SUMMARY_MARKER constant ────────────────────────────────────────

  describe("SUMMARY_MARKER", () => {
    it("is the expected string", () => {
      expect(SUMMARY_MARKER).toBe("[CONVERSATION SUMMARY]");
    });
  });
});
