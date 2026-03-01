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

  clear(): void {
    this.messages = [];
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
