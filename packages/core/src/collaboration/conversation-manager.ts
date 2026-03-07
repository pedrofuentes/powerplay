import { nanoid } from "nanoid";
import type {
  Conversation,
  ConversationManagerOptions,
  StartConversationInput,
} from "./conversation-types.js";
import { ConversationSchema } from "./conversation-types.js";
import { CONVERSATION_DEFAULTS } from "../constants.js";

/**
 * Manages the lifecycle of agent-to-agent conversations.
 * Supports parallel conversations between multiple agent pairs.
 * @public
 */
export class ConversationManager {
  private conversations: Map<string, Conversation> = new Map();
  private readonly maxActiveConversations: number;
  private readonly defaultMaxTurns: number;

  constructor(options?: ConversationManagerOptions) {
    this.maxActiveConversations =
      options?.maxActiveConversations ?? CONVERSATION_DEFAULTS.MAX_ACTIVE_CONVERSATIONS;
    this.defaultMaxTurns = options?.defaultMaxTurns ?? CONVERSATION_DEFAULTS.DEFAULT_MAX_TURNS;
  }

  startConversation(input: StartConversationInput): Conversation {
    // Enforce active conversation limit
    if (this.maxActiveConversations > 0 && this.getActiveCount() >= this.maxActiveConversations) {
      throw new Error(
        `Active conversation limit (${this.maxActiveConversations}) reached. End a conversation before starting a new one.`,
      );
    }

    const now = new Date();
    const conversation = ConversationSchema.parse({
      id: nanoid(),
      initiator: input.initiator,
      participant: input.participant,
      topic: input.topic,
      status: "waiting_reply",
      turns: [
        {
          id: nanoid(),
          from: input.initiator,
          content: input.message,
          timestamp: now,
        },
      ],
      maxTurns: input.maxTurns ?? this.defaultMaxTurns,
      createdAt: now,
      updatedAt: now,
    });

    this.conversations.set(conversation.id, conversation);
    return conversation;
  }

  reply(conversationId: string, agentId: string, message: string): Conversation {
    const conv = this.conversations.get(conversationId);
    if (!conv) {
      throw new Error(`Conversation "${conversationId}" not found.`);
    }
    if (conv.status === "completed" || conv.status === "cancelled") {
      throw new Error(`Conversation "${conversationId}" is not active (status: ${conv.status}).`);
    }
    if (agentId !== conv.initiator && agentId !== conv.participant) {
      throw new Error(
        `Agent "${agentId}" is not a participant in conversation "${conversationId}".`,
      );
    }

    const now = new Date();
    conv.turns.push({
      id: nanoid(),
      from: agentId,
      content: message,
      timestamp: now,
    });
    conv.updatedAt = now;

    // Determine next status based on who replied
    if (conv.turns.length >= conv.maxTurns) {
      conv.status = "completed";
    } else {
      // If the last speaker is the initiator, participant needs to reply (waiting_reply)
      // If the last speaker is the participant, initiator can continue (active)
      conv.status = agentId === conv.participant ? "active" : "waiting_reply";
    }

    return conv;
  }

  getConversation(conversationId: string): Conversation | undefined {
    return this.conversations.get(conversationId);
  }

  /**
   * Returns conversations where it's the given agent's turn to reply.
   */
  getPendingConversations(agentId: string): Conversation[] {
    return Array.from(this.conversations.values()).filter((conv) => {
      if (conv.status === "completed" || conv.status === "cancelled") return false;
      // Determine whose turn it is based on the last speaker
      const lastTurn = conv.turns[conv.turns.length - 1];
      if (!lastTurn) return false;
      // It's this agent's turn if they are NOT the last speaker
      return (
        (conv.initiator === agentId || conv.participant === agentId) && lastTurn.from !== agentId
      );
    });
  }

  endConversation(conversationId: string): Conversation {
    const conv = this.conversations.get(conversationId);
    if (!conv) {
      throw new Error(`Conversation "${conversationId}" not found.`);
    }
    conv.status = "completed";
    conv.updatedAt = new Date();
    return conv;
  }

  cancelConversation(conversationId: string): Conversation {
    const conv = this.conversations.get(conversationId);
    if (!conv) {
      throw new Error(`Conversation "${conversationId}" not found.`);
    }
    conv.status = "cancelled";
    conv.updatedAt = new Date();
    return conv;
  }

  getActiveConversations(): Conversation[] {
    return Array.from(this.conversations.values()).filter(
      (c) => c.status === "active" || c.status === "waiting_reply",
    );
  }

  getActiveCount(): number {
    return this.getActiveConversations().length;
  }

  getConversationsForAgent(agentId: string): Conversation[] {
    return Array.from(this.conversations.values()).filter(
      (c) => c.initiator === agentId || c.participant === agentId,
    );
  }
}
