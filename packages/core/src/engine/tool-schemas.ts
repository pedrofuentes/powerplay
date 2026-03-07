/**
 * Zod schemas for validating tool inputs from AI models.
 *
 * AI model outputs are untyped JSON — these schemas provide a type-safe
 * validation boundary between model responses and tool handlers.
 */

import { z } from "zod";

// ── Helper ──────────────────────────────────────────────────────────────────

/**
 * Extract the first Zod issue message from a ZodError, or a generic fallback.
 */
export function zodFirstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}

// ── Orchestrator Communication Tool Schemas ─────────────────────────────────

export const SendMessageInputSchema = z.object({
  to: z.string({ required_error: "Missing 'to' parameter" }).min(1, "'to' is required"),
  content: z
    .string({ required_error: "Missing 'content' parameter" })
    .min(1, "'content' is required"),
  type: z.enum(["chat", "status_update", "result", "help_request"]).optional().default("chat"),
});

export const ScratchpadWriteInputSchema = z.object({
  section: z
    .string({ required_error: "Missing 'section' parameter" })
    .min(1, "'section' is required"),
  content: z
    .string({ required_error: "Missing 'content' parameter" })
    .min(1, "'content' is required"),
});

export const ScratchpadReadInputSchema = z.object({
  section: z.string().optional(),
});

export const ScratchpadAppendInputSchema = z.object({
  section: z
    .string({ required_error: "Missing 'section' parameter" })
    .min(1, "'section' is required"),
  content: z
    .string({ required_error: "Missing 'content' parameter" })
    .min(1, "'content' is required"),
});

export const StartConversationInputSchema = z.object({
  to: z.string({ required_error: "Missing 'to' parameter" }).min(1, "'to' is required"),
  topic: z.string({ required_error: "Missing 'topic' parameter" }).min(1, "'topic' is required"),
  message: z
    .string({ required_error: "Missing 'message' parameter" })
    .min(1, "'message' is required"),
  maxTurns: z.number().int().positive().optional(),
});

export const GetConversationInputSchema = z.object({
  conversationId: z
    .string({ required_error: "Missing 'conversationId' parameter" })
    .min(1, "'conversationId' is required"),
});

export const EndConversationInputSchema = z.object({
  conversationId: z
    .string({ required_error: "Missing 'conversationId' parameter" })
    .min(1, "'conversationId' is required"),
});

export const AskUserInputSchema = z.object({
  question: z
    .string({ required_error: "Missing 'question' parameter" })
    .min(1, "'question' is required"),
  context: z.string().optional(),
  options: z.array(z.string()).optional(),
});

// ── Manager Tool Schemas ────────────────────────────────────────────────────

export const CreateTaskInputSchema = z.object({
  title: z.string({ required_error: "Missing 'title' parameter" }).min(1, "'title' is required"),
  description: z
    .string({ required_error: "Missing 'description' parameter" })
    .min(1, "'description' is required"),
  priority: z.enum(["low", "medium", "high", "critical"]).optional(),
  dependencies: z.array(z.string()).optional().default([]),
});

export const AssignTaskInputSchema = z.object({
  taskId: z.string({ required_error: "Missing 'taskId' parameter" }).min(1, "'taskId' is required"),
  agentId: z
    .string({ required_error: "Missing 'agentId' parameter" })
    .min(1, "'agentId' is required"),
});

export const CheckStatusInputSchema = z.object({
  taskId: z.string().optional(),
});

export const ManagerSendMessageInputSchema = z.object({
  to: z.string({ required_error: "Missing 'to' parameter" }).min(1, "'to' is required"),
  content: z
    .string({ required_error: "Missing 'content' parameter" })
    .min(1, "'content' is required"),
  type: z.enum(["chat", "delegation", "status_update", "result"]).optional().default("chat"),
});

export const RequestApprovalInputSchema = z.object({
  summary: z
    .string({ required_error: "Missing 'summary' parameter" })
    .min(1, "'summary' is required"),
  taskIds: z.array(z.string()).optional(),
});

export const SetDependencyInputSchema = z.object({
  taskId: z.string({ required_error: "Missing 'taskId' parameter" }).min(1, "'taskId' is required"),
  dependsOn: z
    .string({ required_error: "Missing 'dependsOn' parameter" })
    .min(1, "'dependsOn' is required"),
});

export const CheckMessagesInputSchema = z.object({
  agentId: z.string().optional(),
});

export const MarkCompleteInputSchema = z.object({
  taskId: z.string({ required_error: "Missing 'taskId' parameter" }).min(1, "'taskId' is required"),
  result: z.string().optional().default(""),
});
