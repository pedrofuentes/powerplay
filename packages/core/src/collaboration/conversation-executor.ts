import type { AgentDefinition } from "../agents/types.js";
import type { AgentExecutor } from "../engine/executor.js";
import type { Conversation } from "./conversation-types.js";
import type { ConversationManager } from "./conversation-manager.js";
import { logger } from "../logger.js";

/** End-of-conversation signal that agents can include in their response. */
const END_CONVERSATION_SIGNAL = "[END_CONVERSATION]";

export interface ConversationUsageResult {
  conversation: Conversation;
  totalInputTokens: number;
  totalOutputTokens: number;
}

/**
 * Executes multi-turn conversations between agent pairs using isolated sessions.
 * Supports parallel execution of multiple conversations.
 * @public
 */
export class ConversationExecutor {
  constructor(
    private readonly executor: AgentExecutor,
    private readonly manager: ConversationManager,
  ) {}

  /**
   * Execute a conversation to completion.
   * Creates isolated sessions for both agents that are cleaned up after.
   */
  async executeConversation(
    conversationId: string,
    agentA: AgentDefinition,
    agentB: AgentDefinition,
  ): Promise<Conversation> {
    const result = await this.executeConversationWithUsage(conversationId, agentA, agentB);
    return result.conversation;
  }

  /**
   * Execute a conversation and return both the conversation and token usage.
   */
  async executeConversationWithUsage(
    conversationId: string,
    agentA: AgentDefinition,
    agentB: AgentDefinition,
  ): Promise<ConversationUsageResult> {
    const conv = this.manager.getConversation(conversationId);
    if (!conv) {
      throw new Error(`Conversation "${conversationId}" not found.`);
    }

    let sessionA: { id: string } | undefined;
    let sessionB: { id: string } | undefined;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    try {
      // Create isolated sessions for both agents inside try for safe cleanup
      sessionA = this.executor.createSession(agentA);
      sessionB = this.executor.createSession(agentB);

      // The conversation already has the initiator's first message.
      // We need to alternate: participant responds, then initiator, etc.
      while (conv.status === "active" || conv.status === "waiting_reply") {
        const lastTurn = conv.turns[conv.turns.length - 1];
        if (!lastTurn) break;

        // Determine who needs to respond next
        const isParticipantTurn = lastTurn.from === conv.initiator;
        const respondingAgent = isParticipantTurn ? agentB : agentA;
        const respondingSessionId = isParticipantTurn ? sessionB.id : sessionA.id;

        // Build the prompt with conversation context
        const prompt = this.buildTurnPrompt(conv, respondingAgent.id);

        const result = await this.executor.run(respondingSessionId, prompt);

        totalInputTokens += result.usage?.inputTokens ?? 0;
        totalOutputTokens += result.usage?.outputTokens ?? 0;

        const response = result.response || "";

        // Check for end-of-conversation signal
        const hasEndSignal = response.includes(END_CONVERSATION_SIGNAL);
        const cleanResponse = response.replace(END_CONVERSATION_SIGNAL, "").trim();

        // Add the reply to the conversation
        this.manager.reply(conversationId, respondingAgent.id, cleanResponse || response);

        // If the agent signaled end, complete the conversation
        if (hasEndSignal) {
          this.manager.endConversation(conversationId);
          break;
        }
      }
    } catch (err) {
      logger.warn("Conversation execution error", {
        conversationId,
        error: err instanceof Error ? err.message : String(err),
      });
      // Cancel the conversation on error
      try {
        this.manager.cancelConversation(conversationId);
      } catch {
        // Already completed/cancelled
      }
    } finally {
      // Clean up isolated sessions (guard for cases where creation failed)
      if (sessionA) this.executor.endSession(sessionA.id);
      if (sessionB) this.executor.endSession(sessionB.id);
    }

    return {
      conversation: this.manager.getConversation(conversationId)!,
      totalInputTokens,
      totalOutputTokens,
    };
  }

  private buildTurnPrompt(conv: Conversation, agentId: string): string {
    const otherAgent = conv.initiator === agentId ? conv.participant : conv.initiator;
    const recentTurns = conv.turns.slice(-5); // Include last 5 turns for context

    const history = recentTurns
      .map((t) => `${t.from === agentId ? "You" : otherAgent}: ${t.content}`)
      .join("\n\n");

    return `You are in a conversation with ${otherAgent} about: "${conv.topic}"

Recent conversation:
${history}

Please respond to continue the conversation. If you believe the conversation has reached a natural conclusion, include [END_CONVERSATION] in your response.`;
  }
}
