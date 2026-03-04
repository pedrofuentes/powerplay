import { describe, it, expect, beforeEach } from "vitest";
import { ConversationManager } from "../../src/collaboration/conversation-manager.js";

describe("ConversationManager", () => {
  let manager: ConversationManager;

  beforeEach(() => {
    manager = new ConversationManager();
  });

  describe("startConversation", () => {
    it("creates a conversation with correct initial state", () => {
      const conv = manager.startConversation({
        initiator: "agent-a",
        participant: "agent-b",
        topic: "API design",
        message: "How should we structure the endpoints?",
      });

      expect(conv.id).toBeTruthy();
      expect(conv.initiator).toBe("agent-a");
      expect(conv.participant).toBe("agent-b");
      expect(conv.topic).toBe("API design");
      expect(conv.status).toBe("waiting_reply");
      expect(conv.turns).toHaveLength(1);
      expect(conv.turns[0].from).toBe("agent-a");
      expect(conv.turns[0].content).toBe("How should we structure the endpoints?");
      expect(conv.maxTurns).toBe(10);
    });

    it("respects custom maxTurns", () => {
      const conv = manager.startConversation({
        initiator: "agent-a",
        participant: "agent-b",
        topic: "Quick question",
        message: "Hello",
        maxTurns: 3,
      });
      expect(conv.maxTurns).toBe(3);
    });

    it("throws when maxActiveConversations limit is reached", () => {
      const limited = new ConversationManager({ maxActiveConversations: 2 });

      limited.startConversation({
        initiator: "a",
        participant: "b",
        topic: "t1",
        message: "m1",
      });
      limited.startConversation({
        initiator: "c",
        participant: "d",
        topic: "t2",
        message: "m2",
      });

      expect(() =>
        limited.startConversation({
          initiator: "e",
          participant: "f",
          topic: "t3",
          message: "m3",
        }),
      ).toThrow(/active conversation/i);
    });

    it("allows new conversation after one completes", () => {
      const limited = new ConversationManager({ maxActiveConversations: 1 });

      const conv = limited.startConversation({
        initiator: "a",
        participant: "b",
        topic: "t1",
        message: "m1",
      });
      limited.endConversation(conv.id);

      // Should not throw
      const conv2 = limited.startConversation({
        initiator: "c",
        participant: "d",
        topic: "t2",
        message: "m2",
      });
      expect(conv2.id).toBeTruthy();
    });
  });

  describe("reply", () => {
    it("adds a turn from the participant", () => {
      const conv = manager.startConversation({
        initiator: "agent-a",
        participant: "agent-b",
        topic: "Test",
        message: "Hello",
      });

      const updated = manager.reply(conv.id, "agent-b", "Hi there!");
      expect(updated.turns).toHaveLength(2);
      expect(updated.turns[1].from).toBe("agent-b");
      expect(updated.turns[1].content).toBe("Hi there!");
      expect(updated.status).toBe("active");
    });

    it("alternates status between active and waiting_reply", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg1",
      });
      expect(conv.status).toBe("waiting_reply");

      const r1 = manager.reply(conv.id, "b", "reply1");
      expect(r1.status).toBe("active");

      const r2 = manager.reply(conv.id, "a", "reply2");
      expect(r2.status).toBe("waiting_reply");
    });

    it("throws when conversation not found", () => {
      expect(() => manager.reply("nonexistent", "agent-a", "msg")).toThrow(/not found/i);
    });

    it("throws when agent is not a participant", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      expect(() => manager.reply(conv.id, "agent-c", "msg")).toThrow(/not a participant/i);
    });

    it("throws when conversation is completed", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      manager.endConversation(conv.id);
      expect(() => manager.reply(conv.id, "b", "msg")).toThrow(/not active/i);
    });

    it("auto-completes conversation when maxTurns reached", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg1",
        maxTurns: 3,
      });
      manager.reply(conv.id, "b", "msg2");
      const final = manager.reply(conv.id, "a", "msg3");

      expect(final.turns).toHaveLength(3);
      expect(final.status).toBe("completed");
    });

    it("throws when replying after maxTurns auto-completion", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "m1",
        maxTurns: 2,
      });
      manager.reply(conv.id, "b", "m2");

      expect(() => manager.reply(conv.id, "a", "m3")).toThrow(/not active/i);
    });
  });

  describe("getConversation", () => {
    it("returns existing conversation", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      const found = manager.getConversation(conv.id);
      expect(found).toBeDefined();
      expect(found!.id).toBe(conv.id);
    });

    it("returns undefined for nonexistent id", () => {
      expect(manager.getConversation("nope")).toBeUndefined();
    });
  });

  describe("getPendingConversations", () => {
    it("returns conversations waiting for agent's reply", () => {
      manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T1",
        message: "msg",
      });
      manager.startConversation({
        initiator: "c",
        participant: "b",
        topic: "T2",
        message: "msg",
      });
      manager.startConversation({
        initiator: "a",
        participant: "d",
        topic: "T3",
        message: "msg",
      });

      // Agent B has 2 conversations waiting for reply
      const pendingB = manager.getPendingConversations("b");
      expect(pendingB).toHaveLength(2);

      // Agent D has 1 conversation waiting for reply
      const pendingD = manager.getPendingConversations("d");
      expect(pendingD).toHaveLength(1);

      // Agent A has 0 pending (they initiated all, waiting for others)
      const pendingA = manager.getPendingConversations("a");
      expect(pendingA).toHaveLength(0);
    });

    it("includes active conversations where it's the agent's turn", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      // B replies, now it's A's turn
      manager.reply(conv.id, "b", "reply");

      const pendingA = manager.getPendingConversations("a");
      expect(pendingA).toHaveLength(1);

      const pendingB = manager.getPendingConversations("b");
      expect(pendingB).toHaveLength(0);
    });
  });

  describe("endConversation", () => {
    it("marks conversation as completed", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      const ended = manager.endConversation(conv.id);
      expect(ended.status).toBe("completed");
    });

    it("throws for nonexistent conversation", () => {
      expect(() => manager.endConversation("nope")).toThrow(/not found/i);
    });

    it("is idempotent (ending completed conversation is fine)", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      manager.endConversation(conv.id);
      const again = manager.endConversation(conv.id);
      expect(again.status).toBe("completed");
    });
  });

  describe("cancelConversation", () => {
    it("marks conversation as cancelled", () => {
      const conv = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T",
        message: "msg",
      });
      const cancelled = manager.cancelConversation(conv.id);
      expect(cancelled.status).toBe("cancelled");
    });

    it("throws for nonexistent conversation", () => {
      expect(() => manager.cancelConversation("nope")).toThrow(/not found/i);
    });
  });

  describe("getActiveConversations", () => {
    it("returns only active/waiting_reply conversations", () => {
      const c1 = manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T1",
        message: "m1",
      });
      manager.startConversation({
        initiator: "c",
        participant: "d",
        topic: "T2",
        message: "m2",
      });
      manager.endConversation(c1.id);

      const active = manager.getActiveConversations();
      expect(active).toHaveLength(1);
      expect(active[0].topic).toBe("T2");
    });
  });

  describe("getActiveCount", () => {
    it("returns count of non-completed conversations", () => {
      expect(manager.getActiveCount()).toBe(0);

      manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T1",
        message: "m1",
      });
      expect(manager.getActiveCount()).toBe(1);

      const c2 = manager.startConversation({
        initiator: "c",
        participant: "d",
        topic: "T2",
        message: "m2",
      });
      expect(manager.getActiveCount()).toBe(2);

      manager.endConversation(c2.id);
      expect(manager.getActiveCount()).toBe(1);
    });
  });

  describe("getConversationsForAgent", () => {
    it("returns all conversations agent is involved in", () => {
      manager.startConversation({
        initiator: "a",
        participant: "b",
        topic: "T1",
        message: "m1",
      });
      manager.startConversation({
        initiator: "b",
        participant: "c",
        topic: "T2",
        message: "m2",
      });
      manager.startConversation({
        initiator: "d",
        participant: "e",
        topic: "T3",
        message: "m3",
      });

      const agentB = manager.getConversationsForAgent("b");
      expect(agentB).toHaveLength(2);
    });
  });
});
