import type { AgentDefinition, AgentModel } from "../agents/types.js";
import type { Task } from "../tasks/types.js";
import type { TaskBoard } from "../tasks/board.js";
import type { MessageBus } from "../messages/bus.js";

// ── Conversation ────────────────────────────────────────────────────────────

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
}

// ── Agent Session ───────────────────────────────────────────────────────────

export interface AgentSession {
  id: string;
  agentId: string;
  agentDefinition: AgentDefinition;
  history: ConversationMessage[];
  createdAt: Date;
  updatedAt: Date;
}

// ── Execution Context ───────────────────────────────────────────────────────

export interface ExecutionContext {
  taskBoard: TaskBoard;
  messageBus: MessageBus;
  teamId: string;
  members: AgentDefinition[];
}

// ── Stream Events ───────────────────────────────────────────────────────────

export type StreamEvent =
  | { type: "text_delta"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "message_start"; messageId: string }
  | { type: "message_stop" }
  | { type: "content_block_start"; index: number }
  | { type: "content_block_stop"; index: number }
  | { type: "error"; error: string };

// ── Tool Definition ─────────────────────────────────────────────────────────

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

// ── Agent Executor Options ──────────────────────────────────────────────────

export interface AgentExecutorOptions {
  apiKey: string;
  defaultModel?: AgentModel;
  maxTokens?: number;
}

// ── Agent Run Result ────────────────────────────────────────────────────────

export interface AgentRunResult {
  sessionId: string;
  response: string;
  toolCalls: Array<{
    id: string;
    name: string;
    input: Record<string, unknown>;
  }>;
  stopReason: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}
