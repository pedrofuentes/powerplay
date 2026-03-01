import type {
  ConversationMessage,
  MemoryManagerOptions,
  MemoryCompressionResult,
} from "./types.js";
import type { AIProvider } from "./providers/types.js";
import { getModelLookupMap, getModelMapById } from "./model-cache.js";

// ── Constants ────────────────────────────────────────────────────────────────

export const SUMMARY_MARKER = "[CONVERSATION SUMMARY]";

// ── MemoryManager ────────────────────────────────────────────────────────────

export class MemoryManager {
  private compressionThreshold: number;
  private keepRecentMessages: number;
  private defaultContextWindow: number;
  private lastKnownInputTokens: number = 0;

  constructor(options: MemoryManagerOptions = {}) {
    this.compressionThreshold = options.compressionThreshold ?? 0.5;
    this.keepRecentMessages = options.keepRecentMessages ?? 10;
    this.defaultContextWindow = options.defaultContextWindow ?? 200_000;
  }

  // ── Token Estimation ───────────────────────────────────────────────────

  /**
   * Estimates token count using ~4 chars per token heuristic.
   * Fast, no API call, used for threshold checks.
   */
  estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  /**
   * Estimates total tokens for a conversation history + system prompt.
   */
  estimateHistoryTokens(history: ConversationMessage[], systemPrompt: string): number {
    let total = this.estimateTokens(systemPrompt);
    for (const msg of history) {
      total += this.estimateTokens(msg.content);
      total += 4; // per-message overhead (role tokens, formatting)
    }
    return total;
  }

  // ── Hybrid Tracking ────────────────────────────────────────────────────

  /**
   * Updates the tracker with actual input tokens from provider response.
   */
  updateActualUsage(inputTokens: number): void {
    this.lastKnownInputTokens = inputTokens;
  }

  getLastKnownInputTokens(): number {
    return this.lastKnownInputTokens;
  }

  // ── Context Window ─────────────────────────────────────────────────────

  /**
   * Looks up context window for a model in the provider's catalog.
   */
  getContextWindow(modelId: string, provider: AIProvider): number {
    const modelMap = getModelLookupMap(provider);
    const found = modelMap.get(modelId);
    return found?.contextWindow ?? this.defaultContextWindow;
  }

  // ── Compression Check ──────────────────────────────────────────────────

  /**
   * Returns true if the history exceeds the compression threshold.
   * Uses hybrid approach: max(localEstimate, lastKnownActual).
   */
  shouldCompress(
    history: ConversationMessage[],
    systemPrompt: string,
    modelId: string,
    provider: AIProvider,
  ): boolean {
    const contextWindow = this.getContextWindow(modelId, provider);
    const threshold = contextWindow * this.compressionThreshold;
    const estimated = this.estimateHistoryTokens(history, systemPrompt);
    const effectiveTokens = Math.max(estimated, this.lastKnownInputTokens);
    return effectiveTokens > threshold;
  }

  // ── Compression ────────────────────────────────────────────────────────

  /**
   * Compresses conversation history by summarizing older messages.
   * Uses the same provider/model the agent is configured with.
   *
   * Mutates history in-place: [summaryMessage, ...recentVerbatimMessages]
   */
  async compress(
    history: ConversationMessage[],
    systemPrompt: string,
    modelId: string,
    provider: AIProvider,
    maxTokens: number,
    tokenTracker?: {
      isOverBudget(): boolean;
      record(usage: { inputTokens: number; outputTokens: number; timestamp: Date }): void;
      getBudget(): number | undefined;
      totalTokens: number;
    },
  ): Promise<MemoryCompressionResult> {
    const tokensBefore = this.estimateHistoryTokens(history, systemPrompt);

    // Not enough messages to compress
    if (history.length <= this.keepRecentMessages + 1) {
      return { compressed: false, tokensBefore };
    }

    // Budget check: skip compression if over budget (avoid hidden API costs)
    if (tokenTracker?.isOverBudget()) {
      return { compressed: false, tokensBefore };
    }

    // Split: older messages to summarize vs recent to keep verbatim
    const splitIndex = history.length - this.keepRecentMessages;
    const olderMessages = history.slice(0, splitIndex);
    const recentMessages = history.slice(splitIndex);

    // Check if there's an existing summary in the older messages
    const hasExistingSummary = olderMessages[0]?.content.startsWith(SUMMARY_MARKER);

    // Build the conversation text for summarization
    const conversationText = olderMessages.map((m) => `${m.role}: ${m.content}`).join("\n\n");

    const summarizationPrompt = hasExistingSummary
      ? `You are summarizing a conversation. The conversation begins with a previous summary, followed by newer messages. Create an updated comprehensive summary that merges the old summary with new information.

Previous conversation (including prior summary):
${conversationText}

Create a concise but comprehensive summary that captures:
- Key decisions made
- Important facts established
- Current state of any ongoing work
- Any unresolved questions or pending items

Respond ONLY with the summary text, no preamble.`
      : `Summarize the following conversation concisely. Capture:
- Key decisions made
- Important facts established
- Current state of any ongoing work
- Any unresolved questions or pending items

Conversation:
${conversationText}

Respond ONLY with the summary text, no preamble.`;

    // Resolve model ID for the API call (O(1) via cached Map)
    const modelMap = getModelMapById(provider);
    const apiModelId = modelMap.get(modelId)?.apiId ?? modelId;

    // Call provider to generate summary using the same model
    const result = await provider.chat({
      model: apiModelId,
      maxTokens,
      system: "You are a conversation summarizer. Be concise but thorough.",
      messages: [{ role: "user", content: summarizationPrompt }],
    });

    // Track compression token usage
    if (tokenTracker) {
      tokenTracker.record({
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        timestamp: new Date(),
      });
    }

    const summaryContent = `${SUMMARY_MARKER}\n${result.text}`;
    const summaryMessage: ConversationMessage = {
      role: "user",
      content: summaryContent,
    };

    // Mutate history in-place
    const newHistory = [summaryMessage, ...recentMessages];
    history.length = 0;
    history.push(...newHistory);

    const tokensAfter = this.estimateHistoryTokens(history, systemPrompt);

    return {
      compressed: true,
      tokensBefore,
      tokensAfter,
      summary: result.text,
    };
  }

  /**
   * Convenience: checks threshold and compresses if needed.
   */
  async maybeCompress(
    history: ConversationMessage[],
    systemPrompt: string,
    modelId: string,
    provider: AIProvider,
    maxTokens: number,
    tokenTracker?: {
      isOverBudget(): boolean;
      record(usage: { inputTokens: number; outputTokens: number; timestamp: Date }): void;
      getBudget(): number | undefined;
      totalTokens: number;
    },
  ): Promise<MemoryCompressionResult> {
    if (!this.shouldCompress(history, systemPrompt, modelId, provider)) {
      return {
        compressed: false,
        tokensBefore: this.estimateHistoryTokens(history, systemPrompt),
      };
    }
    return this.compress(history, systemPrompt, modelId, provider, maxTokens, tokenTracker);
  }
}
