import { z } from "zod";

// ── Conversation Status ─────────────────────────────────────────────────────

export const ConversationStatus = z.enum(["active", "waiting_reply", "completed", "cancelled"]);
export type ConversationStatus = z.infer<typeof ConversationStatus>;

// ── Conversation Turn ───────────────────────────────────────────────────────

export const ConversationTurnSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  content: z.string(),
  timestamp: z.date(),
});
export type ConversationTurn = z.infer<typeof ConversationTurnSchema>;

// ── Conversation ────────────────────────────────────────────────────────────

export const ConversationSchema = z.object({
  id: z.string().min(1),
  initiator: z.string().min(1),
  participant: z.string().min(1),
  topic: z.string().min(1),
  status: ConversationStatus,
  turns: z.array(ConversationTurnSchema),
  maxTurns: z.number().int().min(1).default(10),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Conversation = z.infer<typeof ConversationSchema>;

// ── Conversation Options ────────────────────────────────────────────────────

export interface ConversationManagerOptions {
  /** Maximum number of active conversations (0 = unlimited, default: 10) */
  maxActiveConversations?: number;
  /** Default max turns per conversation (default: 10) */
  defaultMaxTurns?: number;
}

export interface StartConversationInput {
  initiator: string;
  participant: string;
  topic: string;
  message: string;
  maxTurns?: number;
}
