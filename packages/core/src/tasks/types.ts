import { z } from "zod";

// ── Token Count ──────────────────────────────────────────────────────────────

/** Reusable schema for input/output token counts. */
export const TokenCountSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});
export type TokenCount = z.infer<typeof TokenCountSchema>;

// ── Task Status ──────────────────────────────────────────────────────────────

export const TaskStatus = z.enum([
  "pending",
  "planned",
  "approved",
  "in_progress",
  "review",
  "completed",
  "rejected",
]);
export type TaskStatus = z.infer<typeof TaskStatus>;

// ── Task Priority ────────────────────────────────────────────────────────────

export const TaskPriority = z.enum(["low", "medium", "high", "critical"]);
export type TaskPriority = z.infer<typeof TaskPriority>;

// ── Task Schema ──────────────────────────────────────────────────────────────

export const TaskSchema = z.object({
  id: z.string().min(1),
  title: z
    .string()
    .min(1)
    .refine((s) => s.trim().length > 0, { message: "Title must not be whitespace-only" }),
  description: z.string(),
  status: TaskStatus,
  assignee: z.string().optional(),
  createdBy: z
    .string()
    .min(1)
    .refine((s) => s.trim().length > 0, { message: "createdBy must not be whitespace-only" }),
  dependencies: z.array(z.string()),
  subtasks: z.array(z.string()),
  parentTask: z.string().optional(),
  plan: z.string().optional(),
  result: z.string().optional(),
  priority: TaskPriority.optional(),
  /** Team that owns this task (optional for backward compat) */
  teamId: z.string().optional(),
  /** Unique execution ID to prevent duplicate execution on crash/retry */
  executionId: z.string().optional(),
  /** Token usage from the last execution (persisted for cost estimation) */
  tokenUsage: TokenCountSchema.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Task = z.infer<typeof TaskSchema>;

// ── CreateTaskInput ──────────────────────────────────────────────────────────

export const CreateTaskInputSchema = z.object({
  title: z
    .string()
    .min(1)
    .refine((s) => s.trim().length > 0, { message: "Title must not be whitespace-only" }),
  description: z.string(),
  createdBy: z
    .string()
    .min(1)
    .refine((s) => s.trim().length > 0, { message: "createdBy must not be whitespace-only" }),
  status: TaskStatus.optional(),
  assignee: z.string().optional(),
  dependencies: z.array(z.string()).optional(),
  subtasks: z.array(z.string()).optional(),
  parentTask: z.string().optional(),
  plan: z.string().optional(),
  result: z.string().optional(),
  priority: TaskPriority.optional(),
  teamId: z.string().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

// ── Task Events (discriminated union) ────────────────────────────────────────

export type TaskCreatedEvent = {
  type: "created";
  task: Task;
  timestamp: Date;
};

export type TaskAssignedEvent = {
  type: "assigned";
  taskId: string;
  agentId: string;
  timestamp: Date;
};

export type TaskStatusChangedEvent = {
  type: "status_changed";
  taskId: string;
  from: TaskStatus;
  to: TaskStatus;
  timestamp: Date;
};

export type TaskPlanSubmittedEvent = {
  type: "plan_submitted";
  taskId: string;
  plan: string;
  timestamp: Date;
};

export type TaskApprovedEvent = {
  type: "approved";
  taskId: string;
  timestamp: Date;
};

export type TaskRejectedEvent = {
  type: "rejected";
  taskId: string;
  reason: string;
  timestamp: Date;
};

export type TaskCompletedEvent = {
  type: "completed";
  taskId: string;
  result: string;
  timestamp: Date;
};

export type TaskUpdatedEvent = {
  type: "updated";
  taskId: string;
  updates: Partial<Task>;
  timestamp: Date;
};

export type TaskEvent =
  | TaskCreatedEvent
  | TaskAssignedEvent
  | TaskStatusChangedEvent
  | TaskPlanSubmittedEvent
  | TaskApprovedEvent
  | TaskRejectedEvent
  | TaskCompletedEvent
  | TaskUpdatedEvent;
