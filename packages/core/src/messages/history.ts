import type { Message } from "./types.js";
import type { MessageBus } from "./bus.js";

export class ConversationHistory {
  private bus: MessageBus;

  constructor(bus: MessageBus) {
    this.bus = bus;
  }

  getConversation(agentId: string, withId: string): Message[] {
    const channels = this.bus.getChannels();
    const result: Message[] = [];

    for (const channel of channels) {
      const history = this.bus.getHistory(channel);
      for (const msg of history) {
        const isBetween =
          (msg.from === agentId && (msg.to === withId || msg.to === "all")) ||
          (msg.from === withId && (msg.to === agentId || msg.to === "all"));
        if (isBetween) {
          result.push(msg);
        }
      }
    }

    result.sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
    );
    return result;
  }

  getThread(channel: string): Message[] {
    const history = this.bus.getHistory(channel);
    // getHistory without limit returns in insertion order (chronological)
    return [...history].sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
    );
  }

  getLatestPerChannel(limit?: number): Map<string, Message> {
    const channels = this.bus.getChannels();
    const result = new Map<string, Message>();

    for (const channel of channels) {
      // getHistory with limit=1 returns the most recent message (reversed)
      const latest = this.bus.getHistory(channel, 1);
      if (latest.length > 0) {
        result.set(channel, latest[0]);
      }
    }

    if (limit !== undefined && limit >= 0) {
      // Sort channels by their latest message timestamp (most recent first),
      // then keep only the first `limit` entries
      const sorted = Array.from(result.entries()).sort(
        ([, a], [, b]) => b.timestamp.getTime() - a.timestamp.getTime(),
      );
      const limited = new Map<string, Message>();
      for (const [channel, msg] of sorted.slice(0, limit)) {
        limited.set(channel, msg);
      }
      return limited;
    }

    return result;
  }

  search(query: string): Message[] {
    const channels = this.bus.getChannels();
    const results: Message[] = [];
    const lowerQuery = query.toLowerCase();

    for (const channel of channels) {
      const history = this.bus.getHistory(channel);
      for (const msg of history) {
        if (msg.content.toLowerCase().includes(lowerQuery)) {
          results.push(msg);
        }
      }
    }

    results.sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
    );
    return results;
  }
}
