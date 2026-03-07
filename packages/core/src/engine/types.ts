import type { AgentDefinition } from "../agents/types.js";
import type { TaskBoard } from "../tasks/board.js";
import type { MessageBus } from "../messages/bus.js";
import type { Scratchpad } from "../collaboration/scratchpad.js";
import type { AIProvider } from "./providers/types.js";
import type { SessionStore } from "../persistence/sessions.js";
import type { TokenTracker } from "./token-tracker.js";

import type { SessionPurpose } from "../persistence/sessions.js";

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
  /** Distinguishes chat sessions from task execution sessions. */
  purpose?: SessionPurpose;
  createdAt: Date;
  updatedAt: Date;
}

// ── Execution Context ───────────────────────────────────────────────────────

export interface ExecutionContext {
  taskBoard: TaskBoard;
  messageBus: MessageBus;
  scratchpad: Scratchpad;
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
  provider?: AIProvider;
  apiKey?: string;
  defaultModel?: string;
  maxTokens?: number;
  sessionStore?: SessionStore;
  teamId?: string;
  memoryOptions?: MemoryManagerOptions;
  /** Token tracker for budget enforcement */
  tokenTracker?: TokenTracker;
  /** Max tokens for a resumed session's context before trimming (0 = unlimited) */
  maxSessionResumeTokens?: number;
  /** Pre-built directive context string to include in every agent's system prompt */
  directiveContext?: string;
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
  artifacts?: Array<{
    type: "file_created" | "file_modified" | "file_deleted" | "command_output";
    path?: string;
    content?: string;
  }>;
}

// ── Memory Management ───────────────────────────────────────────────────────

export interface MemoryManagerOptions {
  /** Fraction of context window that triggers compression (default: 0.5) */
  compressionThreshold?: number;
  /** Number of recent messages to keep verbatim after compression (default: 10) */
  keepRecentMessages?: number;
  /** Default context window size for unknown models (default: 200000) */
  defaultContextWindow?: number;
}

export interface MemoryCompressionResult {
  /** Whether compression was performed */
  compressed: boolean;
  /** Estimated tokens before compression */
  tokensBefore: number;
  /** Estimated tokens after compression (if compressed) */
  tokensAfter?: number;
  /** The summary text (if compression occurred) */
  summary?: string;
}
