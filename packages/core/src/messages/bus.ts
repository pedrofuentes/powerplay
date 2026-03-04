import { nanoid } from "nanoid";
import {
  type Message,
  type CreateMessageInput,
  MessageSchema,
  CreateMessageInputSchema,
} from "./types.js";
import { logger } from "../logger.js";

export class MessageBus {
  private messages: Message[] = [];
  private channelListeners: Map<string, Set<(msg: Message) => void>> = new Map();
  private globalListeners: Set<(msg: Message) => void> = new Set();
  private readonly maxMessages: number;
  /** Tracks which messages have been read by which recipients: Set<"messageId:recipientId"> */
  private readReceipts: Set<string> = new Set();

  constructor(options?: { maxMessages?: number }) {
    this.maxMessages = options?.maxMessages ?? 10_000;
  }

  publish(input: CreateMessageInput): Message {
    const validated = CreateMessageInputSchema.parse(input);

    const message = MessageSchema.parse({
      id: nanoid(),
      from: validated.from,
      to: validated.to,
      channel: validated.channel,
      content: validated.content,
      type: validated.type,
      metadata: validated.metadata,
      timestamp: new Date(),
    });

    this.messages.push(message);

    // Prune oldest messages if over capacity
    if (this.maxMessages > 0 && this.messages.length > this.maxMessages) {
      this.messages = this.messages.slice(-this.maxMessages);
    }

    this.notifyListeners(message);
    return message;
  }

  subscribe(channel: string, listener: (msg: Message) => void): () => void {
    let listeners = this.channelListeners.get(channel);
    if (!listeners) {
      listeners = new Set();
      this.channelListeners.set(channel, listeners);
    }
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.channelListeners.delete(channel);
      }
    };
  }

  subscribeAll(listener: (msg: Message) => void): () => void {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }

  getHistory(channel: string, limit?: number): Message[] {
    const channelMessages = this.messages.filter((m) => m.channel === channel);
    if (limit !== undefined && limit >= 0) {
      if (limit === 0) return [];
      return channelMessages.slice(-limit).reverse();
    }
    return channelMessages;
  }

  getMessagesFor(recipientId: string, limit?: number): Message[] {
    const matching = this.messages.filter((m) => m.to === recipientId || m.to === "all");
    if (limit !== undefined && limit >= 0) {
      return matching.slice(-limit);
    }
    return matching;
  }

  getMessagesFrom(senderId: string, limit?: number): Message[] {
    const matching = this.messages.filter((m) => m.from === senderId);
    if (limit !== undefined && limit >= 0) {
      return matching.slice(-limit);
    }
    return matching;
  }

  getChannels(): string[] {
    const channels = new Set<string>();
    for (const message of this.messages) {
      channels.add(message.channel);
    }
    return Array.from(channels);
  }

  /**
   * Mark a message as read by a specific recipient.
   */
  markAsRead(messageId: string, recipientId: string): void {
    this.readReceipts.add(`${messageId}:${recipientId}`);
  }

  /**
   * Get unread messages for a recipient (messages addressed to them or "all", excluding own sends).
   * Returns most recent `limit` messages if specified.
   */
  getUnreadFor(recipientId: string, limit?: number): Message[] {
    const matching = this.messages.filter((m) => {
      // Skip messages sent by the recipient themselves
      if (m.from === recipientId) return false;
      // Must be addressed to this recipient or "all"
      if (m.to !== recipientId && m.to !== "all") return false;
      // Must not be already read
      return !this.readReceipts.has(`${m.id}:${recipientId}`);
    });
    if (limit !== undefined && limit >= 0 && matching.length > limit) {
      return matching.slice(-limit);
    }
    return matching;
  }

  clear(): void {
    this.messages = [];
    this.readReceipts.clear();
  }

  get messageCount(): number {
    return this.messages.length;
  }

  private notifyListeners(message: Message): void {
    // Notify channel-specific listeners
    const channelSet = this.channelListeners.get(message.channel);
    if (channelSet) {
      for (const listener of channelSet) {
        try {
          listener(message);
        } catch (err) {
          logger.warn("Message listener threw an error", {
            channel: message.channel,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    // Notify global listeners
    for (const listener of this.globalListeners) {
      try {
        listener(message);
      } catch (err) {
        logger.warn("Message listener threw an error", {
          channel: message.channel,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}
