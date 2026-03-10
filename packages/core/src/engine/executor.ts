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
import { logger } from "../logger.js";
import { getModelMapById, getModelLookupMap } from "./model-cache.js";
import type { TokenTracker } from "./token-tracker.js";
import { EXECUTOR_DEFAULTS, ORCHESTRATOR_DEFAULTS } from "../constants.js";
import { SECURITY_PREAMBLE, escapePromptContent } from "../security/prompt-security.js";

// ── Known Model Alias Patterns (compiled once) ─────────────────────────────
// These patterns match provider-specific aliases that should fall back to default
// rather than being treated as custom model IDs
const KNOWN_ALIAS_PATTERNS: RegExp[] = [/^claude-(opus|sonnet|haiku)$/, /^gpt-4o?$/, /^gpt-3\\.5$/];

// Re-export getModelLookupMap for external use
export { getModelLookupMap };

// ── Model Metadata (backward-compatible export) ────────────────────────────

export type { ModelInfo };

export const SUPPORTED_MODELS: ModelInfo[] = AnthropicProvider.MODEL_CATALOG;

// ── AgentExecutor ───────────────────────────────────────────────────────────

/**
 * Runs individual agent tasks against an AI provider.
 * Manages sessions, model mapping, memory compression, and token budget enforcement.
 * @public
 */
export class AgentExecutor {
  private provider: AIProvider;
  private sessions: Map<string, AgentSession> = new Map();
  private defaultModel: string;
  private maxTokens: number;
  private memoryManager: MemoryManager;
  private sessionStore?: SessionStore;
  private teamId?: string;
  private tokenTracker?: TokenTracker;
  private maxSessionResumeTokens: number;
  private directiveContext?: string;

  constructor(options: AgentExecutorOptions) {
    if (options.provider) {
      this.provider = options.provider;
    } else if (options.apiKey) {
      this.provider = new AnthropicProvider({ apiKey: options.apiKey });
    } else {
      throw new Error("Either 'provider' or 'apiKey' must be specified in AgentExecutorOptions");
    }
    this.defaultModel = options.defaultModel ?? EXECUTOR_DEFAULTS.DEFAULT_MODEL;
    this.maxTokens = options.maxTokens ?? EXECUTOR_DEFAULTS.MAX_TOKENS_PER_RESPONSE;
    this.memoryManager = new MemoryManager(options.memoryOptions);
    this.sessionStore = options.sessionStore;
    this.teamId = options.teamId;
    this.tokenTracker = options.tokenTracker;
    this.maxSessionResumeTokens =
      options.maxSessionResumeTokens ?? ORCHESTRATOR_DEFAULTS.MAX_SESSION_RESUME_TOKENS;
    this.directiveContext = options.directiveContext;
  }

  // ── Session Management ──────────────────────────────────────────────────

  createSession(agent: AgentDefinition): AgentSession {
    // Check for resumable persisted session (task sessions only)
    if (this.sessionStore && this.teamId) {
      const persisted = this.findResumableSession(agent.id);
      if (persisted) {
        let history = persisted.messages;

        // Enforce maxSessionResumeTokens: trim history if it exceeds the limit
        if (this.maxSessionResumeTokens > 0 && history.length > 0) {
          const systemPrompt = this.buildSystemPrompt(agent);
          const estimatedTokens = this.memoryManager.estimateHistoryTokens(history, systemPrompt);
          if (estimatedTokens > this.maxSessionResumeTokens) {
            // Keep only the most recent messages that fit within the budget
            const trimmed: typeof history = [];
            let tokenCount = this.memoryManager.estimateTokens(systemPrompt);
            for (let i = history.length - 1; i >= 0; i--) {
              const msgTokens = this.memoryManager.estimateTokens(history[i].content) + 4;
              if (tokenCount + msgTokens > this.maxSessionResumeTokens) break;
              tokenCount += msgTokens;
              trimmed.unshift(history[i]);
            }
            history = trimmed;
          }
        }

        // Sanitize historical messages to prevent persisted injection
        history = history.map((msg) => ({
          ...msg,
          content: escapePromptContent(msg.content),
        }));

        const session: AgentSession = {
          id: persisted.id,
          agentId: agent.id,
          agentDefinition: agent,
          history,
          purpose: persisted.purpose ?? "task",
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
      purpose: "task",
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  /**
   * Creates a session, optionally resuming from a persisted session matching the given purpose.
   * Falls back to a fresh session if no persisted session is found.
   */
  createSessionWithPurpose(agent: AgentDefinition, purpose: "chat" | "task"): AgentSession {
    if (this.sessionStore && this.teamId) {
      const persisted = this.findResumableSession(agent.id, purpose);
      if (persisted) {
        let history = persisted.messages;

        if (this.maxSessionResumeTokens > 0 && history.length > 0) {
          const systemPrompt = this.buildSystemPrompt(agent);
          const estimatedTokens = this.memoryManager.estimateHistoryTokens(history, systemPrompt);
          if (estimatedTokens > this.maxSessionResumeTokens) {
            const trimmed: typeof history = [];
            let tokenCount = this.memoryManager.estimateTokens(systemPrompt);
            for (let i = history.length - 1; i >= 0; i--) {
              const msgTokens = this.memoryManager.estimateTokens(history[i].content) + 4;
              if (tokenCount + msgTokens > this.maxSessionResumeTokens) break;
              tokenCount += msgTokens;
              trimmed.unshift(history[i]);
            }
            history = trimmed;
          }
        }

        // Sanitize historical messages to prevent persisted injection
        history = history.map((msg) => ({
          ...msg,
          content: escapePromptContent(msg.content),
        }));

        const session: AgentSession = {
          id: persisted.id,
          agentId: agent.id,
          agentDefinition: agent,
          history,
          purpose,
          createdAt: persisted.createdAt,
          updatedAt: persisted.updatedAt,
        };
        this.sessions.set(session.id, session);

        if (persisted.totalTokensEstimate) {
          this.memoryManager.updateActualUsage(persisted.totalTokensEstimate);
        }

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
      purpose,
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  /**
   * Creates a guaranteed-fresh session with no persisted history.
   * Used when a fresh start is needed regardless of persisted state.
   */
  createFreshSession(agent: AgentDefinition, purpose?: "chat" | "task"): AgentSession {
    const now = new Date();
    const session: AgentSession = {
      id: nanoid(),
      agentId: agent.id,
      agentDefinition: agent,
      history: [],
      purpose,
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

  /**
   * Force compression on a session's history regardless of threshold.
   * Used before re-planning to prevent context accumulation.
   */
  async forceCompressSession(sessionId: string, agent: AgentDefinition): Promise<void> {
    const session = this.getSession(sessionId);
    if (!session || session.history.length <= 2) return;

    const systemPrompt = this.buildSystemPrompt(agent);
    const model = this.defaultModel;
    await this.memoryManager.compress(
      session.history,
      systemPrompt,
      model,
      this.provider,
      this.maxTokens,
      this.tokenTracker,
    );
  }

  // ── Session Persistence ────────────────────────────────────────────────

  private findResumableSession(
    agentId: string,
    purpose?: "chat" | "task",
  ): PersistedSession | null {
    if (!this.sessionStore || !this.teamId) return null;
    const sessions = this.sessionStore.listByAgent(agentId);
    return (
      sessions.find((s) => {
        if (s.teamId !== this.teamId) return false;
        if (s.status !== "active" && s.status !== "paused") return false;
        if (purpose) {
          return s.purpose === purpose;
        }
        // No purpose filter: match sessions without purpose or with "task" purpose (backward compat)
        return s.purpose === undefined || s.purpose === "task";
      }) ?? null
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
      purpose: session.purpose,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
    this.sessionStore.save(persisted);
  }

  private extractSummary(history: ConversationMessage[]): string | undefined {
    if (history.length > 0 && history[0].content.startsWith(SUMMARY_MARKER)) {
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
        purpose: session.purpose,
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
      const skillLines = agent.skills.map((s) => `- ${s.name} (${s.level}): ${s.description}`);
      parts.push(`\nSkills:\n${skillLines.join("\n")}`);
    }

    // Responsibilities
    if (agent.role.responsibilities.length > 0) {
      parts.push(
        `\nResponsibilities:\n${agent.role.responsibilities.map((r) => `- ${r}`).join("\n")}`,
      );
    }

    // Team directives (injected via orchestrator)
    if (this.directiveContext) {
      parts.push(`\n<directives>\n${this.directiveContext}\n</directives>`);
    }

    // Prompt injection defense preamble
    parts.push(`\n${SECURITY_PREAMBLE}`);

    return parts.join("\n");
  }

  // ── Model Mapping ─────────────────────────────────────────────────────

  /**
   * Map a model alias to the provider's API model ID.
   * If the model isn't found in the provider's catalog, it's passed through
   * as a custom model ID (validated at runtime by the provider).
   */
  mapModelId(model: string): string {
    // Look up the friendly alias in the provider's model catalog (O(1) via cached Map)
    const modelMap = getModelMapById(this.provider);
    const found = modelMap.get(model);
    if (found) return found.apiId;

    // Check if this looks like a provider-specific alias that should fall back
    const isKnownAlias = KNOWN_ALIAS_PATTERNS.some((pat) => pat.test(model));

    // Allow custom model IDs to pass through directly (but not known aliases)
    // This supports models not in the catalog (e.g. new models, fine-tunes)
    // Custom models typically have longer names with dates: gpt-4o-2024-08-06, claude-sonnet-4-20250514
    if (!isKnownAlias && (model.includes("-") || model.includes("/") || model.includes(":"))) {
      return model;
    }

    // Cross-provider fallback: if model isn't in catalog, use provider's default
    // This allows teams created with one provider to work with another
    const fallback = this.provider.models[0];
    if (fallback) {
      logger.warn("Model not available for provider, using fallback", {
        model,
        provider: this.provider.name,
        fallback: fallback.id,
        available: this.provider.models.map((m) => m.id),
      });
      return fallback.apiId;
    }

    throw new Error(
      `Unknown model "${model}" for provider "${this.provider.name}". ` +
        `Available: ${this.provider.models.map((m) => m.id).join(", ")}`,
    );
  }

  // ── Run (non-streaming) ───────────────────────────────────────────────

  /**
   * Executes a non-streaming agent interaction with tool support.
   * @param sessionId - Active session ID
   * @param userMessage - Message to send to the agent
   * @param tools - Optional tool definitions available to the agent
   * @returns Agent response with tool calls and token usage
   * @public
   */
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
    logger.debug("Agent model selected", {
      agent: agent.name,
      requestedModel: agent.model,
      resolvedModel: model,
    });

    // Memory compression: check and compress if needed
    await this.memoryManager.maybeCompress(
      session.history,
      systemPrompt,
      this.defaultModel,
      this.provider,
      this.maxTokens,
      this.tokenTracker,
    );

    const messages = session.history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    // Budget check: abort before making API call if over budget
    if (this.tokenTracker?.isOverBudget()) {
      const used = this.tokenTracker.totalTokens;
      const budget = this.tokenTracker.getBudget()!;
      throw new Error(`Token budget exceeded. Used ${used} of ${budget} tokens.`);
    }

    const result = await this.provider.chat({
      model,
      maxTokens: this.maxTokens,
      system: systemPrompt,
      messages,
      tools,
    });

    // Update hybrid token tracking
    this.memoryManager.updateActualUsage(result.usage.inputTokens);

    // Record usage in token tracker for budget enforcement
    if (this.tokenTracker) {
      this.tokenTracker.record({
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        timestamp: new Date(),
      });
    }

    // Add assistant response to history
    if (result.text) {
      session.history.push({ role: "assistant", content: result.text });
      session.updatedAt = new Date();
    } else if (result.toolCalls.length > 0) {
      // Store a description of tool calls so history alternates properly
      const toolDesc = result.toolCalls
        .map((tc) => `${tc.name}(${JSON.stringify(tc.input)})`)
        .join(", ");
      session.history.push({
        role: "assistant",
        content: `[Calling tools: ${toolDesc}]`,
      });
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

  /**
   * Executes a streaming agent interaction, yielding events as they arrive.
   * @param sessionId - Active session ID
   * @param userMessage - Message to send to the agent
   * @param tools - Optional tool definitions available to the agent
   * @public
   */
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
    logger.debug("Agent model selected (stream)", {
      agent: agent.name,
      requestedModel: agent.model,
      resolvedModel: model,
    });

    // Memory compression: check and compress if needed
    await this.memoryManager.maybeCompress(
      session.history,
      systemPrompt,
      this.defaultModel,
      this.provider,
      this.maxTokens,
      this.tokenTracker,
    );

    const messages = session.history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    // Budget check: abort before making API call if over budget
    if (this.tokenTracker?.isOverBudget()) {
      const used = this.tokenTracker.totalTokens;
      const budget = this.tokenTracker.getBudget()!;
      yield { type: "error", error: `Token budget exceeded. Used ${used} of ${budget} tokens.` };
      return;
    }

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

      // Estimate and record token usage for streaming (providers may not return exact counts)
      if (this.tokenTracker) {
        const estimatedInput = this.memoryManager.estimateHistoryTokens(
          messages as ConversationMessage[],
          systemPrompt,
        );
        const estimatedOutput = this.memoryManager.estimateTokens(fullText);
        this.tokenTracker.record({
          inputTokens: estimatedInput,
          outputTokens: estimatedOutput,
          timestamp: new Date(),
        });
      }

      // Persist session
      this.persistSession(session);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      yield { type: "error", error: message };
    }
  }
}
