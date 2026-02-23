import { describe, it, expect, beforeEach } from "vitest";
import { MessageBus } from "../../src/messages/bus.js";
import { ConversationHistory } from "../../src/messages/history.js";
import type { CreateMessageInput } from "../../src/messages/types.js";

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeInput(
  overrides: Partial<CreateMessageInput> = {},
): CreateMessageInput {
  return {
    from: "user",
    to: "agent-1",
    channel: "chan-1",
    content: "Hello",
    type: "chat",
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("ConversationHistory", () => {
  let bus: MessageBus;
  let history: ConversationHistory;

  beforeEach(() => {
    bus = new MessageBus();
    history = new ConversationHistory(bus);
  });

  // ── getConversation ──────────────────────────────────────────────────

  describe("getConversation", () => {
    it("returns messages exchanged between two participants", () => {
      bus.publish(makeInput({ from: "user", to: "agent-1", content: "Hi agent" }));
      bus.publish(
        makeInput({ from: "agent-1", to: "user", content: "Hi user" }),
      );
      bus.publish(
        makeInput({ from: "agent-2", to: "user", content: "Hi from agent-2" }),
      );

      const convo = history.getConversation("user", "agent-1");
      expect(convo).toHaveLength(2);
      expect(convo[0].content).toBe("Hi agent");
      expect(convo[1].content).toBe("Hi user");
    });

    it("returns messages in chronological order", () => {
      bus.publish(makeInput({ from: "user", to: "agent-1", content: "1" }));
      bus.publish(makeInput({ from: "agent-1", to: "user", content: "2" }));
      bus.publish(makeInput({ from: "user", to: "agent-1", content: "3" }));

      const convo = history.getConversation("user", "agent-1");
      expect(convo.map((m) => m.content)).toEqual(["1", "2", "3"]);
    });

    it("returns empty array when no messages exist between participants", () => {
      bus.publish(makeInput({ from: "user", to: "agent-2" }));
      const convo = history.getConversation("user", "agent-1");
      expect(convo).toEqual([]);
    });

    it("includes broadcast messages (to: 'all') from either participant", () => {
      bus.publish(makeInput({ from: "user", to: "all", content: "broadcast" }));
      bus.publish(
        makeInput({ from: "agent-1", to: "all", content: "agent broadcast" }),
      );
      bus.publish(
        makeInput({ from: "agent-2", to: "all", content: "other broadcast" }),
      );

      const convo = history.getConversation("user", "agent-1");
      expect(convo).toHaveLength(2);
      expect(convo[0].content).toBe("broadcast");
      expect(convo[1].content).toBe("agent broadcast");
    });

    it("works across multiple channels", () => {
      bus.publish(
        makeInput({
          from: "user",
          to: "agent-1",
          channel: "chan-1",
          content: "A",
        }),
      );
      bus.publish(
        makeInput({
          from: "agent-1",
          to: "user",
          channel: "chan-2",
          content: "B",
        }),
      );

      const convo = history.getConversation("user", "agent-1");
      expect(convo).toHaveLength(2);
    });

    it("is symmetric (same results regardless of argument order)", () => {
      bus.publish(makeInput({ from: "user", to: "agent-1", content: "Hi" }));
      bus.publish(
        makeInput({ from: "agent-1", to: "user", content: "Hello" }),
      );

      const convo1 = history.getConversation("user", "agent-1");
      const convo2 = history.getConversation("agent-1", "user");
      expect(convo1).toHaveLength(2);
      expect(convo2).toHaveLength(2);
      expect(convo1.map((m) => m.id)).toEqual(convo2.map((m) => m.id));
    });
  });

  // ── getThread ────────────────────────────────────────────────────────

  describe("getThread", () => {
    it("returns all messages in a channel ordered by timestamp", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "first" }));
      bus.publish(makeInput({ channel: "chan-1", content: "second" }));
      bus.publish(makeInput({ channel: "chan-1", content: "third" }));

      const thread = history.getThread("chan-1");
      expect(thread).toHaveLength(3);
      expect(thread[0].content).toBe("first");
      expect(thread[1].content).toBe("second");
      expect(thread[2].content).toBe("third");
    });

    it("returns empty array for unknown channel", () => {
      expect(history.getThread("nonexistent")).toEqual([]);
    });

    it("does not include messages from other channels", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "A" }));
      bus.publish(makeInput({ channel: "chan-2", content: "B" }));

      const thread = history.getThread("chan-1");
      expect(thread).toHaveLength(1);
      expect(thread[0].content).toBe("A");
    });

    it("includes messages from multiple senders", () => {
      bus.publish(
        makeInput({ channel: "chan-1", from: "user", content: "from user" }),
      );
      bus.publish(
        makeInput({
          channel: "chan-1",
          from: "agent-1",
          content: "from agent",
        }),
      );

      const thread = history.getThread("chan-1");
      expect(thread).toHaveLength(2);
    });
  });

  // ── getLatestPerChannel ──────────────────────────────────────────────

  describe("getLatestPerChannel", () => {
    it("returns the latest message for each channel", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "old" }));
      bus.publish(makeInput({ channel: "chan-1", content: "new" }));
      bus.publish(makeInput({ channel: "chan-2", content: "only" }));

      const latest = history.getLatestPerChannel();
      expect(latest.size).toBe(2);
      expect(latest.get("chan-1")!.content).toBe("new");
      expect(latest.get("chan-2")!.content).toBe("only");
    });

    it("returns empty map when no messages exist", () => {
      const latest = history.getLatestPerChannel();
      expect(latest.size).toBe(0);
    });

    it("respects limit parameter", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "A" }));
      bus.publish(makeInput({ channel: "chan-2", content: "B" }));
      bus.publish(makeInput({ channel: "chan-3", content: "C" }));

      const latest = history.getLatestPerChannel(2);
      expect(latest.size).toBe(2);
    });

    it("returns all channels when limit exceeds channel count", () => {
      bus.publish(makeInput({ channel: "chan-1" }));
      bus.publish(makeInput({ channel: "chan-2" }));

      const latest = history.getLatestPerChannel(100);
      expect(latest.size).toBe(2);
    });

    it("limit of 0 returns empty map", () => {
      bus.publish(makeInput({ channel: "chan-1" }));
      const latest = history.getLatestPerChannel(0);
      expect(latest.size).toBe(0);
    });
  });

  // ── search ───────────────────────────────────────────────────────────

  describe("search", () => {
    it("finds messages containing the query string", () => {
      bus.publish(makeInput({ content: "Hello world" }));
      bus.publish(makeInput({ content: "Goodbye world" }));
      bus.publish(makeInput({ content: "Nothing here" }));

      const results = history.search("world");
      expect(results).toHaveLength(2);
    });

    it("is case-insensitive", () => {
      bus.publish(makeInput({ content: "Hello World" }));
      bus.publish(makeInput({ content: "hello world" }));
      bus.publish(makeInput({ content: "HELLO WORLD" }));

      const results = history.search("hello");
      expect(results).toHaveLength(3);
    });

    it("returns empty array when nothing matches", () => {
      bus.publish(makeInput({ content: "Hello" }));
      const results = history.search("xyz");
      expect(results).toEqual([]);
    });

    it("returns empty array when no messages exist", () => {
      const results = history.search("anything");
      expect(results).toEqual([]);
    });

    it("searches across all channels", () => {
      bus.publish(
        makeInput({ channel: "chan-1", content: "needle in chan-1" }),
      );
      bus.publish(
        makeInput({ channel: "chan-2", content: "needle in chan-2" }),
      );
      bus.publish(
        makeInput({ channel: "chan-3", content: "no match" }),
      );

      const results = history.search("needle");
      expect(results).toHaveLength(2);
    });

    it("returns results in chronological order", () => {
      bus.publish(makeInput({ content: "needle first" }));
      bus.publish(makeInput({ content: "no match" }));
      bus.publish(makeInput({ content: "needle second" }));

      const results = history.search("needle");
      expect(results).toHaveLength(2);
      expect(results[0].content).toBe("needle first");
      expect(results[1].content).toBe("needle second");
    });

    it("finds partial matches", () => {
      bus.publish(makeInput({ content: "implementation details" }));

      const results = history.search("implement");
      expect(results).toHaveLength(1);
    });

    it("handles special characters in query", () => {
      bus.publish(makeInput({ content: "price is $100.00" }));
      bus.publish(makeInput({ content: "no match" }));

      const results = history.search("$100");
      expect(results).toHaveLength(1);
    });

    it("matches empty query against all messages", () => {
      bus.publish(makeInput({ content: "A" }));
      bus.publish(makeInput({ content: "B" }));

      const results = history.search("");
      expect(results).toHaveLength(2);
    });
  });
});
