import { describe, it, expect } from "vitest";
import {
  ConversationSchema,
  ConversationTurnSchema,
  ConversationStatus,
} from "../../src/collaboration/conversation-types.js";

describe("Conversation types", () => {
  describe("ConversationStatus", () => {
    it("accepts valid statuses", () => {
      expect(ConversationStatus.parse("active")).toBe("active");
      expect(ConversationStatus.parse("waiting_reply")).toBe("waiting_reply");
      expect(ConversationStatus.parse("completed")).toBe("completed");
      expect(ConversationStatus.parse("cancelled")).toBe("cancelled");
    });

    it("rejects invalid status", () => {
      expect(() => ConversationStatus.parse("unknown")).toThrow();
      expect(() => ConversationStatus.parse("")).toThrow();
    });
  });

  describe("ConversationTurnSchema", () => {
    it("validates a valid turn", () => {
      const turn = ConversationTurnSchema.parse({
        id: "turn-1",
        from: "agent-a",
        content: "Hello!",
        timestamp: new Date(),
      });
      expect(turn.id).toBe("turn-1");
      expect(turn.from).toBe("agent-a");
      expect(turn.content).toBe("Hello!");
    });

    it("rejects turn with empty id", () => {
      expect(() =>
        ConversationTurnSchema.parse({
          id: "",
          from: "agent-a",
          content: "Hello!",
          timestamp: new Date(),
        }),
      ).toThrow();
    });

    it("rejects turn with empty from", () => {
      expect(() =>
        ConversationTurnSchema.parse({
          id: "turn-1",
          from: "",
          content: "Hello!",
          timestamp: new Date(),
        }),
      ).toThrow();
    });

    it("allows empty content", () => {
      const turn = ConversationTurnSchema.parse({
        id: "turn-1",
        from: "agent-a",
        content: "",
        timestamp: new Date(),
      });
      expect(turn.content).toBe("");
    });
  });

  describe("ConversationSchema", () => {
    const validConversation = {
      id: "conv-1",
      initiator: "agent-a",
      participant: "agent-b",
      topic: "API design",
      status: "active" as const,
      turns: [],
      maxTurns: 10,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("validates a valid conversation", () => {
      const conv = ConversationSchema.parse(validConversation);
      expect(conv.id).toBe("conv-1");
      expect(conv.initiator).toBe("agent-a");
      expect(conv.participant).toBe("agent-b");
      expect(conv.topic).toBe("API design");
      expect(conv.status).toBe("active");
      expect(conv.turns).toHaveLength(0);
      expect(conv.maxTurns).toBe(10);
    });

    it("defaults maxTurns to 10 when omitted", () => {
      const { maxTurns: _, ...withoutMaxTurns } = validConversation;
      const conv = ConversationSchema.parse(withoutMaxTurns);
      expect(conv.maxTurns).toBe(10);
    });

    it("rejects maxTurns less than 1", () => {
      expect(() => ConversationSchema.parse({ ...validConversation, maxTurns: 0 })).toThrow();
      expect(() => ConversationSchema.parse({ ...validConversation, maxTurns: -1 })).toThrow();
    });

    it("rejects empty topic", () => {
      expect(() => ConversationSchema.parse({ ...validConversation, topic: "" })).toThrow();
    });

    it("rejects empty initiator", () => {
      expect(() => ConversationSchema.parse({ ...validConversation, initiator: "" })).toThrow();
    });

    it("rejects empty participant", () => {
      expect(() => ConversationSchema.parse({ ...validConversation, participant: "" })).toThrow();
    });

    it("validates conversation with turns", () => {
      const conv = ConversationSchema.parse({
        ...validConversation,
        turns: [
          { id: "t1", from: "agent-a", content: "Hello", timestamp: new Date() },
          { id: "t2", from: "agent-b", content: "Hi there", timestamp: new Date() },
        ],
      });
      expect(conv.turns).toHaveLength(2);
      expect(conv.turns[0].from).toBe("agent-a");
      expect(conv.turns[1].from).toBe("agent-b");
    });

    it("rejects invalid status in conversation", () => {
      expect(() => ConversationSchema.parse({ ...validConversation, status: "bogus" })).toThrow();
    });
  });
});
