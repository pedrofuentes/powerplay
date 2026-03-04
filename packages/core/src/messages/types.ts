import { z } from "zod";

export const MessageType = z.enum([
  "chat",
  "plan",
  "approval_request",
  "approval_response",
  "status_update",
  "delegation",
  "result",
  "help_request",
  "help_response",
  "unblock",
]);
export type MessageType = z.infer<typeof MessageType>;

export const MessageSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  channel: z.string().min(1),
  content: z.string(),
  type: MessageType,
  metadata: z.record(z.unknown()).optional(),
  timestamp: z.date(),
});
export type Message = z.infer<typeof MessageSchema>;

export const CreateMessageInputSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  channel: z.string().min(1),
  content: z.string(),
  type: MessageType,
  metadata: z.record(z.unknown()).optional(),
});
export type CreateMessageInput = z.infer<typeof CreateMessageInputSchema>;
