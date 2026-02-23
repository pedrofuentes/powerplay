import { describe, it, expect, beforeEach, vi } from "vitest";
import { ZodError } from "zod";
import { MessageBus } from "../../src/messages/bus.js";
import type { Message, CreateMessageInput } from "../../src/messages/types.js";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Builds a minimal valid CreateMessageInput with optional overrides. */
function makeInput(
  overrides: Partial<CreateMessageInput> = {},
): CreateMessageInput {
  return {
    from: "user",
    to: "agent-1",
    channel: "chan-1",
    content: "Hello, world!",
    type: "chat",
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("MessageBus", () => {
  let bus: MessageBus;

  beforeEach(() => {
    bus = new MessageBus();
  });

  // ── Publishing messages ──────────────────────────────────────────────

  describe("publish", () => {
    it("publishes a valid message and returns it with id and timestamp", () => {
      const msg = bus.publish(makeInput());
      expect(msg.id).toBeDefined();
      expect(msg.id.length).toBeGreaterThan(0);
      expect(msg.from).toBe("user");
      expect(msg.to).toBe("agent-1");
      expect(msg.channel).toBe("chan-1");
      expect(msg.content).toBe("Hello, world!");
      expect(msg.type).toBe("chat");
      expect(msg.timestamp).toBeInstanceOf(Date);
      expect(bus.messageCount).toBe(1);
    });

    it("assigns unique ids to each published message", () => {
      const m1 = bus.publish(makeInput());
      const m2 = bus.publish(makeInput());
      expect(m1.id).not.toBe(m2.id);
    });

    it("allows empty content", () => {
      const msg = bus.publish(makeInput({ content: "" }));
      expect(msg.content).toBe("");
    });

    it("preserves metadata when provided", () => {
      const msg = bus.publish(
        makeInput({ metadata: { priority: "high", tags: ["urgent"] } }),
      );
      expect(msg.metadata).toEqual({ priority: "high", tags: ["urgent"] });
    });

    it("allows metadata to be undefined", () => {
      const msg = bus.publish(makeInput());
      expect(msg.metadata).toBeUndefined();
    });

    it("supports all message types", () => {
      const types = [
        "chat",
        "plan",
        "approval_request",
        "approval_response",
        "status_update",
        "delegation",
        "result",
      ] as const;
      for (const type of types) {
        const msg = bus.publish(makeInput({ type }));
        expect(msg.type).toBe(type);
      }
    });

    it("rejects an invalid message type", () => {
      expect(() =>
        bus.publish(makeInput({ type: "invalid" as "chat" })),
      ).toThrow(ZodError);
    });

    it("rejects empty 'from' field", () => {
      expect(() => bus.publish(makeInput({ from: "" }))).toThrow(ZodError);
    });

    it("rejects empty 'to' field", () => {
      expect(() => bus.publish(makeInput({ to: "" }))).toThrow(ZodError);
    });

    it("rejects empty 'channel' field", () => {
      expect(() => bus.publish(makeInput({ channel: "" }))).toThrow(ZodError);
    });

    it("handles special characters in content", () => {
      const special = "Hello 🌍 <script>alert('xss')</script> \n\t\r\0";
      const msg = bus.publish(makeInput({ content: special }));
      expect(msg.content).toBe(special);
    });

    it("handles special characters in channel and participant ids", () => {
      const msg = bus.publish(
        makeInput({
          from: "user@domain.com",
          to: "agent/special#1",
          channel: "thread::main::sub-1",
        }),
      );
      expect(msg.from).toBe("user@domain.com");
      expect(msg.to).toBe("agent/special#1");
      expect(msg.channel).toBe("thread::main::sub-1");
    });
  });

  // ── Channel subscriptions ────────────────────────────────────────────

  describe("subscribe (channel)", () => {
    it("receives messages published to the subscribed channel", () => {
      const received: Message[] = [];
      bus.subscribe("chan-1", (m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received).toHaveLength(1);
      expect(received[0].channel).toBe("chan-1");
    });

    it("does not receive messages from other channels", () => {
      const received: Message[] = [];
      bus.subscribe("chan-1", (m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-2" }));
      expect(received).toHaveLength(0);
    });

    it("supports multiple subscribers on the same channel", () => {
      const received1: Message[] = [];
      const received2: Message[] = [];
      bus.subscribe("chan-1", (m) => received1.push(m));
      bus.subscribe("chan-1", (m) => received2.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received1).toHaveLength(1);
      expect(received2).toHaveLength(1);
    });

    it("stops receiving after unsubscribe", () => {
      const received: Message[] = [];
      const unsub = bus.subscribe("chan-1", (m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received).toHaveLength(1);

      unsub();

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received).toHaveLength(1);
    });

    it("unsubscribe is idempotent (double call does not throw)", () => {
      const unsub = bus.subscribe("chan-1", () => {});
      unsub();
      expect(() => unsub()).not.toThrow();
    });

    it("does not affect other channel subscribers when one unsubscribes", () => {
      const received1: Message[] = [];
      const received2: Message[] = [];
      const unsub1 = bus.subscribe("chan-1", (m) => received1.push(m));
      bus.subscribe("chan-1", (m) => received2.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      unsub1();
      bus.publish(makeInput({ channel: "chan-1" }));

      expect(received1).toHaveLength(1);
      expect(received2).toHaveLength(2);
    });
  });

  // ── Global subscriptions ─────────────────────────────────────────────

  describe("subscribeAll (global)", () => {
    it("receives all messages regardless of channel", () => {
      const received: Message[] = [];
      bus.subscribeAll((m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      bus.publish(makeInput({ channel: "chan-2" }));
      bus.publish(makeInput({ channel: "chan-3" }));

      expect(received).toHaveLength(3);
    });

    it("stops receiving after unsubscribe", () => {
      const received: Message[] = [];
      const unsub = bus.subscribeAll((m) => received.push(m));

      bus.publish(makeInput());
      unsub();
      bus.publish(makeInput());

      expect(received).toHaveLength(1);
    });

    it("unsubscribe is idempotent", () => {
      const unsub = bus.subscribeAll(() => {});
      unsub();
      expect(() => unsub()).not.toThrow();
    });

    it("works alongside channel subscriptions", () => {
      const global: Message[] = [];
      const channel: Message[] = [];
      bus.subscribeAll((m) => global.push(m));
      bus.subscribe("chan-1", (m) => channel.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      bus.publish(makeInput({ channel: "chan-2" }));

      expect(global).toHaveLength(2);
      expect(channel).toHaveLength(1);
    });
  });

  // ── Listener error resilience ────────────────────────────────────────

  describe("listener error handling", () => {
    it("a throwing channel listener does not break other channel listeners", () => {
      const received: Message[] = [];

      bus.subscribe("chan-1", () => {
        throw new Error("boom");
      });
      bus.subscribe("chan-1", (m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received).toHaveLength(1);
    });

    it("a throwing channel listener does not break global listeners", () => {
      const received: Message[] = [];

      bus.subscribe("chan-1", () => {
        throw new Error("boom");
      });
      bus.subscribeAll((m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received).toHaveLength(1);
    });

    it("a throwing global listener does not break other global listeners", () => {
      const received: Message[] = [];

      bus.subscribeAll(() => {
        throw new Error("boom");
      });
      bus.subscribeAll((m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      expect(received).toHaveLength(1);
    });
  });

  // ── getHistory ───────────────────────────────────────────────────────

  describe("getHistory", () => {
    it("returns all messages in a channel in insertion order when no limit", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "first" }));
      bus.publish(makeInput({ channel: "chan-1", content: "second" }));
      bus.publish(makeInput({ channel: "chan-1", content: "third" }));

      const history = bus.getHistory("chan-1");
      expect(history).toHaveLength(3);
      expect(history[0].content).toBe("first");
      expect(history[1].content).toBe("second");
      expect(history[2].content).toBe("third");
    });

    it("returns most recent messages first when limit is provided", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "first" }));
      bus.publish(makeInput({ channel: "chan-1", content: "second" }));
      bus.publish(makeInput({ channel: "chan-1", content: "third" }));

      const history = bus.getHistory("chan-1", 2);
      expect(history).toHaveLength(2);
      expect(history[0].content).toBe("third");
      expect(history[1].content).toBe("second");
    });

    it("returns all messages when limit exceeds count", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "only" }));

      const history = bus.getHistory("chan-1", 100);
      expect(history).toHaveLength(1);
      expect(history[0].content).toBe("only");
    });

    it("returns empty array for an unknown channel", () => {
      expect(bus.getHistory("nonexistent")).toEqual([]);
    });

    it("returns empty array for an empty channel with limit", () => {
      expect(bus.getHistory("nonexistent", 5)).toEqual([]);
    });

    it("does not include messages from other channels", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "A" }));
      bus.publish(makeInput({ channel: "chan-2", content: "B" }));

      const history = bus.getHistory("chan-1");
      expect(history).toHaveLength(1);
      expect(history[0].content).toBe("A");
    });

    it("handles limit of 0", () => {
      bus.publish(makeInput({ channel: "chan-1" }));
      const history = bus.getHistory("chan-1", 0);
      expect(history).toHaveLength(0);
    });
  });

  // ── getMessagesFor ───────────────────────────────────────────────────

  describe("getMessagesFor", () => {
    it("returns messages addressed directly to the recipient", () => {
      bus.publish(makeInput({ to: "agent-1", content: "for agent-1" }));
      bus.publish(makeInput({ to: "agent-2", content: "for agent-2" }));

      const msgs = bus.getMessagesFor("agent-1");
      expect(msgs).toHaveLength(1);
      expect(msgs[0].content).toBe("for agent-1");
    });

    it("includes broadcast messages (to: 'all')", () => {
      bus.publish(makeInput({ to: "agent-1", content: "direct" }));
      bus.publish(makeInput({ to: "all", content: "broadcast" }));
      bus.publish(makeInput({ to: "agent-2", content: "not for me" }));

      const msgs = bus.getMessagesFor("agent-1");
      expect(msgs).toHaveLength(2);
      expect(msgs[0].content).toBe("direct");
      expect(msgs[1].content).toBe("broadcast");
    });

    it("returns empty array when no messages match", () => {
      bus.publish(makeInput({ to: "agent-1" }));
      expect(bus.getMessagesFor("agent-99")).toEqual([]);
    });

    it("respects limit parameter", () => {
      bus.publish(makeInput({ to: "agent-1", content: "first" }));
      bus.publish(makeInput({ to: "agent-1", content: "second" }));
      bus.publish(makeInput({ to: "agent-1", content: "third" }));

      const msgs = bus.getMessagesFor("agent-1", 2);
      expect(msgs).toHaveLength(2);
      expect(msgs[0].content).toBe("second");
      expect(msgs[1].content).toBe("third");
    });
  });

  // ── getMessagesFrom ──────────────────────────────────────────────────

  describe("getMessagesFrom", () => {
    it("returns messages from the specified sender", () => {
      bus.publish(makeInput({ from: "user", content: "from user" }));
      bus.publish(makeInput({ from: "agent-1", content: "from agent" }));

      const msgs = bus.getMessagesFrom("user");
      expect(msgs).toHaveLength(1);
      expect(msgs[0].content).toBe("from user");
    });

    it("returns empty array when no messages match", () => {
      bus.publish(makeInput({ from: "user" }));
      expect(bus.getMessagesFrom("nobody")).toEqual([]);
    });

    it("respects limit parameter", () => {
      bus.publish(makeInput({ from: "user", content: "first" }));
      bus.publish(makeInput({ from: "user", content: "second" }));
      bus.publish(makeInput({ from: "user", content: "third" }));

      const msgs = bus.getMessagesFrom("user", 2);
      expect(msgs).toHaveLength(2);
      expect(msgs[0].content).toBe("second");
      expect(msgs[1].content).toBe("third");
    });
  });

  // ── getChannels ──────────────────────────────────────────────────────

  describe("getChannels", () => {
    it("returns empty array when no messages exist", () => {
      expect(bus.getChannels()).toEqual([]);
    });

    it("returns unique channel names", () => {
      bus.publish(makeInput({ channel: "chan-1" }));
      bus.publish(makeInput({ channel: "chan-2" }));
      bus.publish(makeInput({ channel: "chan-1" }));
      bus.publish(makeInput({ channel: "chan-3" }));

      const channels = bus.getChannels();
      expect(channels).toHaveLength(3);
      expect(channels).toContain("chan-1");
      expect(channels).toContain("chan-2");
      expect(channels).toContain("chan-3");
    });
  });

  // ── clear and messageCount ───────────────────────────────────────────

  describe("clear", () => {
    it("removes all messages", () => {
      bus.publish(makeInput());
      bus.publish(makeInput());
      bus.publish(makeInput());
      expect(bus.messageCount).toBe(3);

      bus.clear();
      expect(bus.messageCount).toBe(0);
      expect(bus.getChannels()).toEqual([]);
    });

    it("does not affect subscriptions", () => {
      const received: Message[] = [];
      bus.subscribe("chan-1", (m) => received.push(m));

      bus.publish(makeInput({ channel: "chan-1" }));
      bus.clear();
      bus.publish(makeInput({ channel: "chan-1" }));

      expect(received).toHaveLength(2);
    });
  });

  describe("messageCount", () => {
    it("returns 0 for an empty bus", () => {
      expect(bus.messageCount).toBe(0);
    });

    it("tracks published messages", () => {
      bus.publish(makeInput());
      expect(bus.messageCount).toBe(1);
      bus.publish(makeInput());
      expect(bus.messageCount).toBe(2);
    });

    it("resets to 0 after clear", () => {
      bus.publish(makeInput());
      bus.publish(makeInput());
      bus.clear();
      expect(bus.messageCount).toBe(0);
    });
  });

  // ── Ordering ─────────────────────────────────────────────────────────

  describe("ordering", () => {
    it("messages arrive to listeners in publish order", () => {
      const received: string[] = [];
      bus.subscribe("chan-1", (m) => received.push(m.content));

      bus.publish(makeInput({ channel: "chan-1", content: "1" }));
      bus.publish(makeInput({ channel: "chan-1", content: "2" }));
      bus.publish(makeInput({ channel: "chan-1", content: "3" }));

      expect(received).toEqual(["1", "2", "3"]);
    });

    it("getHistory returns messages in correct insertion order", () => {
      bus.publish(makeInput({ channel: "chan-1", content: "A" }));
      bus.publish(makeInput({ channel: "chan-1", content: "B" }));
      bus.publish(makeInput({ channel: "chan-1", content: "C" }));

      const history = bus.getHistory("chan-1");
      expect(history.map((m) => m.content)).toEqual(["A", "B", "C"]);
    });

    it("global listeners receive messages in publish order across channels", () => {
      const received: string[] = [];
      bus.subscribeAll((m) => received.push(m.content));

      bus.publish(makeInput({ channel: "chan-1", content: "1" }));
      bus.publish(makeInput({ channel: "chan-2", content: "2" }));
      bus.publish(makeInput({ channel: "chan-1", content: "3" }));

      expect(received).toEqual(["1", "2", "3"]);
    });
  });

  // ── Edge cases ───────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("handles very long content", () => {
      const longContent = "x".repeat(100_000);
      const msg = bus.publish(makeInput({ content: longContent }));
      expect(msg.content.length).toBe(100_000);
    });

    it("handles rapid sequential publishes", () => {
      for (let i = 0; i < 1000; i++) {
        bus.publish(makeInput({ content: `msg-${i}` }));
      }
      expect(bus.messageCount).toBe(1000);
      const history = bus.getHistory("chan-1");
      expect(history).toHaveLength(1000);
    });

    it("handles publishing to many different channels", () => {
      for (let i = 0; i < 100; i++) {
        bus.publish(makeInput({ channel: `chan-${i}` }));
      }
      expect(bus.getChannels()).toHaveLength(100);
    });

    it("handles multiple subscribe/unsubscribe cycles", () => {
      const received: Message[] = [];
      for (let i = 0; i < 10; i++) {
        const unsub = bus.subscribe("chan-1", (m) => received.push(m));
        bus.publish(makeInput({ channel: "chan-1" }));
        unsub();
      }
      expect(received).toHaveLength(10);
    });

    it("all message types are accepted", () => {
      const types = [
        "chat",
        "plan",
        "approval_request",
        "approval_response",
        "status_update",
        "delegation",
        "result",
      ] as const;

      for (const type of types) {
        const msg = bus.publish(makeInput({ type }));
        expect(msg.type).toBe(type);
      }
      expect(bus.messageCount).toBe(types.length);
    });
  });
});
