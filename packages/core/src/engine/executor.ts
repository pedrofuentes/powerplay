import Anthropic from "@anthropic-ai/sdk";
import { nanoid } from "nanoid";
import type { AgentDefinition, AgentModel } from "../agents/types.js";
import type {
  AgentExecutorOptions,
  AgentRunResult,
  AgentSession,
  ConversationMessage,
  StreamEvent,
  ToolDefinition,
} from "./types.js";

// ── Model Mapping ───────────────────────────────────────────────────────────

const MODEL_MAP: Record<AgentModel, string> = {
  "claude-sonnet": "claude-sonnet-4-20250514",
  "claude-opus": "claude-opus-4-20250514",
};

// ── AgentExecutor ───────────────────────────────────────────────────────────

export class AgentExecutor {
  private client: Anthropic;
  private sessions: Map<string, AgentSession> = new Map();
  private defaultModel: AgentModel;
  private maxTokens: number;

  constructor(options: AgentExecutorOptions) {
    this.client = new Anthropic({ apiKey: options.apiKey });
    this.defaultModel = options.defaultModel ?? "claude-sonnet";
    this.maxTokens = options.maxTokens ?? 4096;
  }

  // ── Session Management ──────────────────────────────────────────────────

  createSession(agent: AgentDefinition): AgentSession {
    const now = new Date();
    const session: AgentSession = {
      id: nanoid(),
      agentId: agent.id,
      agentDefinition: agent,
      history: [],
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  getSession(sessionId: string): AgentSession | undefined {
    return this.sessions.get(sessionId);
  }

  getSessionOrThrow(sessionId: string): AgentSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session "${sessionId}" not found`);
    }
    return session;
  }

  listSessions(): AgentSession[] {
    return Array.from(this.sessions.values());
  }

  endSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  // ── System Prompt ───────────────────────────────────────────────────────

  buildSystemPrompt(agent: AgentDefinition): string {
    const parts: string[] = [];

    // Core system prompt from role
    parts.push(agent.role.systemPrompt);

    // Personality
    if (agent.personality) {
      parts.push(`\nPersonality: ${agent.personality}`);
    }

    // Skills description
    if (agent.skills.length > 0) {
      const skillLines = agent.skills.map(
        (s) => `- ${s.name} (${s.level}): ${s.description}`,
      );
      parts.push(`\nSkills:\n${skillLines.join("\n")}`);
    }

    // Responsibilities
    if (agent.role.responsibilities.length > 0) {
      parts.push(
        `\nResponsibilities:\n${agent.role.responsibilities.map((r) => `- ${r}`).join("\n")}`,
      );
    }

    return parts.join("\n");
  }

  // ── Model Mapping ─────────────────────────────────────────────────────

  mapModelId(model: AgentModel): string {
    const mapped = MODEL_MAP[model];
    if (!mapped) {
      throw new Error(`Unknown model: ${model}`);
    }
    return mapped;
  }

  // ── Run (non-streaming) ───────────────────────────────────────────────

  async run(
    sessionId: string,
    userMessage: string,
    tools?: ToolDefinition[],
  ): Promise<AgentRunResult> {
    const session = this.getSessionOrThrow(sessionId);
    const agent = session.agentDefinition;

    // Add user message to history
    session.history.push({ role: "user", content: userMessage });
    session.updatedAt = new Date();

    const systemPrompt = this.buildSystemPrompt(agent);
    const model = this.mapModelId(agent.model ?? this.defaultModel);

    const messages = session.history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    // Build API params
    const params: Anthropic.MessageCreateParams = {
      model,
      max_tokens: this.maxTokens,
      system: systemPrompt,
      messages,
    };

    if (tools && tools.length > 0) {
      params.tools = tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema as Anthropic.Tool.InputSchema,
      }));
    }

    const response = await this.client.messages.create(params);

    // Extract text and tool calls from content blocks
    let responseText = "";
    const toolCalls: AgentRunResult["toolCalls"] = [];

    for (const block of response.content) {
      if (block.type === "text") {
        responseText += block.text;
      } else if (block.type === "tool_use") {
        toolCalls.push({
          id: block.id,
          name: block.name,
          input: block.input as Record<string, unknown>,
        });
      }
    }

    // Add assistant response to history
    if (responseText) {
      session.history.push({ role: "assistant", content: responseText });
      session.updatedAt = new Date();
    }

    return {
      sessionId,
      response: responseText,
      toolCalls,
      stopReason: response.stop_reason ?? "end_turn",
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
    };
  }

  // ── Stream ────────────────────────────────────────────────────────────

  async *stream(
    sessionId: string,
    userMessage: string,
    tools?: ToolDefinition[],
  ): AsyncGenerator<StreamEvent> {
    const session = this.getSessionOrThrow(sessionId);
    const agent = session.agentDefinition;

    // Add user message to history
    session.history.push({ role: "user", content: userMessage });
    session.updatedAt = new Date();

    const systemPrompt = this.buildSystemPrompt(agent);
    const model = this.mapModelId(agent.model ?? this.defaultModel);

    const messages = session.history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const params: Anthropic.MessageCreateParams = {
      model,
      max_tokens: this.maxTokens,
      system: systemPrompt,
      messages,
      stream: true,
    };

    if (tools && tools.length > 0) {
      params.tools = tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema as Anthropic.Tool.InputSchema,
      }));
    }

    let fullText = "";

    try {
      const stream = this.client.messages.stream(params);

      for await (const event of stream) {
        if (event.type === "message_start") {
          yield { type: "message_start", messageId: event.message.id };
        } else if (event.type === "content_block_start") {
          yield { type: "content_block_start", index: event.index };
          if (event.content_block.type === "tool_use") {
            yield {
              type: "tool_use",
              id: event.content_block.id,
              name: event.content_block.name,
              input: {},
            };
          }
        } else if (event.type === "content_block_delta") {
          if (event.delta.type === "text_delta") {
            fullText += event.delta.text;
            yield { type: "text_delta", text: event.delta.text };
          }
        } else if (event.type === "content_block_stop") {
          yield { type: "content_block_stop", index: event.index };
        } else if (event.type === "message_stop") {
          yield { type: "message_stop" };
        }
      }

      // Add accumulated text to history
      if (fullText) {
        session.history.push({ role: "assistant", content: fullText });
        session.updatedAt = new Date();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      yield { type: "error", error: message };
    }
  }
}
