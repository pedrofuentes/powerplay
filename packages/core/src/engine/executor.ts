import { nanoid } from "nanoid";
import type { AgentDefinition } from "../agents/types.js";
import type {
  AgentExecutorOptions,
  AgentRunResult,
  AgentSession,
  ConversationMessage,
  StreamEvent,
  ToolDefinition,
} from "./types.js";
import type { AIProvider } from "./providers/types.js";
import type { ModelInfo } from "./providers/types.js";
import type { SessionStore } from "../persistence/sessions.js";
import type { PersistedSession } from "../persistence/sessions.js";
import { AnthropicProvider } from "./providers/anthropic.js";
import { MemoryManager, SUMMARY_MARKER } from "./memory.js";

// ── Model Metadata (backward-compatible export) ────────────────────────────

export type { ModelInfo };

export const SUPPORTED_MODELS: ModelInfo[] = AnthropicProvider.MODEL_CATALOG;

// ── AgentExecutor ───────────────────────────────────────────────────────────

export class AgentExecutor {
  private provider: AIProvider;
  private sessions: Map<string, AgentSession> = new Map();
  private defaultModel: string;
  private maxTokens: number;
  private memoryManager: MemoryManager;
  private sessionStore?: SessionStore;
  private teamId?: string;

  constructor(options: AgentExecutorOptions) {
    if (options.provider) {
      this.provider = options.provider;
    } else if (options.apiKey) {
      this.provider = new AnthropicProvider({ apiKey: options.apiKey });
    } else {
      throw new Error(
        "Either 'provider' or 'apiKey' must be specified in AgentExecutorOptions",
      );
    }
    this.defaultModel = options.defaultModel ?? "claude-sonnet";
    this.maxTokens = options.maxTokens ?? 4096;
    this.memoryManager = new MemoryManager(options.memoryOptions);
    this.sessionStore = options.sessionStore;
    this.teamId = options.teamId;
  }

  // ── Session Management ──────────────────────────────────────────────────

  createSession(agent: AgentDefinition): AgentSession {
    // Check for resumable persisted session
    if (this.sessionStore && this.teamId) {
      const persisted = this.findResumableSession(agent.id);
      if (persisted) {
        const session: AgentSession = {
          id: persisted.id,
          agentId: agent.id,
          agentDefinition: agent,
          history: persisted.messages,
          createdAt: persisted.createdAt,
          updatedAt: persisted.updatedAt,
        };
        this.sessions.set(session.id, session);

        if (persisted.totalTokensEstimate) {
          this.memoryManager.updateActualUsage(persisted.totalTokensEstimate);
        }

        // Mark as active
        this.sessionStore.save({ ...persisted, status: "active" });
        return session;
      }
    }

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

  getMemoryManager(): MemoryManager {
    return this.memoryManager;
  }

  // ── Session Persistence ────────────────────────────────────────────────

  private findResumableSession(agentId: string): PersistedSession | null {
    if (!this.sessionStore || !this.teamId) return null;
    const sessions = this.sessionStore.listByAgent(agentId);
    return (
      sessions.find(
        (s) =>
          s.teamId === this.teamId &&
          (s.status === "active" || s.status === "paused"),
      ) ?? null
    );
  }

  private persistSession(session: AgentSession): void {
    if (!this.sessionStore || !this.teamId) return;
    const persisted: PersistedSession = {
      id: session.id,
      agentId: session.agentId,
      teamId: this.teamId,
      messages: session.history,
      summary: this.extractSummary(session.history),
      totalTokensEstimate: this.memoryManager.getLastKnownInputTokens(),
      status: "active",
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
    this.sessionStore.save(persisted);
  }

  private extractSummary(
    history: ConversationMessage[],
  ): string | undefined {
    if (
      history.length > 0 &&
      history[0].content.startsWith(SUMMARY_MARKER)
    ) {
      return history[0].content;
    }
    return undefined;
  }

  /**
   * Marks all active sessions as "paused" in the store.
   * Call on CLI shutdown to enable resume on next invocation.
   */
  pauseAllSessions(): void {
    if (!this.sessionStore || !this.teamId) return;
    for (const session of this.sessions.values()) {
      const persisted: PersistedSession = {
        id: session.id,
        agentId: session.agentId,
        teamId: this.teamId,
        messages: session.history,
        summary: this.extractSummary(session.history),
        totalTokensEstimate: this.memoryManager.getLastKnownInputTokens(),
        status: "paused",
        createdAt: session.createdAt,
        updatedAt: new Date(),
      };
      this.sessionStore.save(persisted);
    }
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

  mapModelId(model: string): string {
    // Look up the friendly alias in the provider's model catalog
    const found = this.provider.models.find((m) => m.id === model);
    if (found) return found.apiId;

    // Allow raw API model IDs to pass through (e.g. "claude-sonnet-4-20250514")
    if (model.includes("-") && model.length > 15) return model;

    throw new Error(
      `Unknown model "${model}" for provider "${this.provider.name}". ` +
        `Available: ${this.provider.models.map((m) => m.id).join(", ")}`,
    );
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

    // Memory compression: check and compress if needed
    await this.memoryManager.maybeCompress(
      session.history,
      systemPrompt,
      agent.model ?? this.defaultModel,
      this.provider,
      this.maxTokens,
    );

    const messages = session.history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const result = await this.provider.chat({
      model,
      maxTokens: this.maxTokens,
      system: systemPrompt,
      messages,
      tools,
    });

    // Update hybrid token tracking
    this.memoryManager.updateActualUsage(result.usage.inputTokens);

    // Add assistant response to history
    if (result.text) {
      session.history.push({ role: "assistant", content: result.text });
      session.updatedAt = new Date();
    }

    // Persist session
    this.persistSession(session);

    return {
      sessionId,
      response: result.text,
      toolCalls: result.toolCalls,
      stopReason: result.stopReason,
      usage: result.usage,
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

    // Memory compression: check and compress if needed
    await this.memoryManager.maybeCompress(
      session.history,
      systemPrompt,
      agent.model ?? this.defaultModel,
      this.provider,
      this.maxTokens,
    );

    const messages = session.history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    let fullText = "";

    try {
      const eventStream = this.provider.stream({
        model,
        maxTokens: this.maxTokens,
        system: systemPrompt,
        messages,
        tools,
      });

      for await (const event of eventStream) {
        if (event.type === "text_delta") {
          fullText += event.text;
        }
        yield event;
      }

      // Add accumulated text to history
      if (fullText) {
        session.history.push({ role: "assistant", content: fullText });
        session.updatedAt = new Date();
      }

      // Persist session
      this.persistSession(session);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      yield { type: "error", error: message };
    }
  }
}
