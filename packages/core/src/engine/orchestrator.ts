import type { TeamConfig } from "../team/types.js";
import type { Task, TokenCount } from "../tasks/types.js";
import type { AgentDefinition } from "../agents/types.js";
import type {
  AgentExecutorOptions,
  AgentRunResult,
  ExecutionContext,
  MemoryManagerOptions,
  StreamEvent,
  ToolDefinition,
} from "./types.js";
import type { AIProvider } from "./providers/types.js";
import { nanoid } from "nanoid";
import { TaskBoard } from "../tasks/board.js";
import { MessageBus } from "../messages/bus.js";
import { AgentExecutor } from "./executor.js";
import { ManagerAgent } from "./manager.js";
import type { TaskStore } from "../persistence/tasks.js";
import type { SessionStore } from "../persistence/sessions.js";
import type { KnowledgeStore, KnowledgeEntry } from "../persistence/knowledge.js";
import type { DirectiveStore } from "../persistence/directives.js";
import type { QuestionStore } from "../persistence/questions.js";
import type { Question } from "../persistence/questions.js";
import {
  TaskNotFoundError,
  AgentNotFoundError,
  InvalidTransitionError,
  ProviderRateLimitError,
  ProviderError,
  BudgetExceededError,
  ValidationError,
} from "../errors.js";
import { CircuitBreaker } from "./circuit-breaker.js";
import { SecurityManager } from "../security/manager.js";
import { getDefaultSecurityPolicy } from "../security/types.js";
import { logger } from "../logger.js";
import { BuiltinToolExecutor } from "./tools/builtin.js";
import type { TokenTracker } from "./token-tracker.js";
import { resolveModelPricing, calculateCost, type ModelPricing } from "./model-pricing.js";
import { Scratchpad } from "../collaboration/scratchpad.js";
import { ConversationManager } from "../collaboration/conversation-manager.js";
import { ConversationExecutor } from "../collaboration/conversation-executor.js";
import {
  SendMessageInputSchema,
  ScratchpadWriteInputSchema,
  ScratchpadReadInputSchema,
  ScratchpadAppendInputSchema,
  StartConversationInputSchema,
  GetConversationInputSchema,
  EndConversationInputSchema,
  zodFirstIssue,
} from "./tool-schemas.js";
import { ORCHESTRATOR_DEFAULTS, MESSAGE_DEFAULTS } from "../constants.js";
import { escapePromptContent, wrapAgentMessage } from "../security/prompt-security.js";
import { InjectionDetector } from "../security/injection-detector.js";
import type { CommunicationPolicy } from "../security/communication-policy.js";

// ── Orchestrator Events ─────────────────────────────────────────────────────

export type OrchestratorEvent =
  | { type: "plan_created"; tasks: Task[] }
  | { type: "plan_approved" }
  | { type: "plan_rejected"; reason: string }
  | { type: "task_approved"; taskId: string }
  | { type: "task_rejected"; taskId: string; reason: string }
  | { type: "task_started"; taskId: string }
  | { type: "task_completed"; taskId: string; result: AgentRunResult }
  | { type: "task_failed"; taskId: string; error: string }
  | {
      type: "task_retry";
      taskId: string;
      attempt: number;
      maxRetries: number;
      delayMs: number;
      error: string;
    }
  | { type: "execution_complete"; summary: string }
  | { type: "message"; from: string; to: string; content: string }
  | { type: "agent_status_changed"; agentId: string; status: string; waitingOn?: string }
  | {
      type: "user_question";
      agentId: string;
      taskId: string;
      question: string;
      questionId: string;
    }
  | { type: "user_answer"; questionId: string; answer: string }
  | { type: "question_timeout"; questionId: string; agentId: string };

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Strip <tool_call>...</tool_call> and <tool_result>...</tool_result> XML tags from text. */
function stripToolCallTags(text: string): string {
  return text
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/g, "")
    .replace(/<tool_result>[\s\S]*?<\/tool_result>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Wraps a stream to filter <tool_call>/<tool_result> XML tags from text_delta events.
 * Buffers text to handle tags that may span multiple chunks.
 */
async function* filterStreamToolCallXml(
  events: AsyncIterable<StreamEvent>,
): AsyncGenerator<StreamEvent> {
  let buffer = "";

  for await (const event of events) {
    if (event.type !== "text_delta") {
      // Flush buffer before yielding non-text events
      if (buffer) {
        yield { type: "text_delta", text: buffer };
        buffer = "";
      }
      yield event;
      continue;
    }

    buffer += event.text;

    // Strip complete <tool_call>...</tool_call> and <tool_result>...</tool_result>
    buffer = buffer
      .replace(/<tool_call>[\s\S]*?<\/tool_call>/g, "")
      .replace(/<tool_result>[\s\S]*?<\/tool_result>/g, "");

    // Determine safe boundary — hold back potential partial tags
    const safeEnd = findToolCallSafeEmitEnd(buffer);
    if (safeEnd > 0) {
      yield { type: "text_delta", text: buffer.slice(0, safeEnd) };
      buffer = buffer.slice(safeEnd);
    }
  }

  // Flush remaining buffer (partial tags that never completed are just text)
  if (buffer) {
    yield { type: "text_delta", text: buffer };
  }
}

/**
 * Finds the safe boundary in text up to which we can emit without
 * risking splitting an incomplete <tool_call> or <tool_result> tag.
 */
function findToolCallSafeEmitEnd(text: string): number {
  // Check for unmatched opening tags (opened but not yet closed)
  const openCallIdx = text.lastIndexOf("<tool_call>");
  if (openCallIdx !== -1 && text.indexOf("</tool_call>", openCallIdx) === -1) {
    return openCallIdx;
  }

  const openResultIdx = text.lastIndexOf("<tool_result>");
  if (openResultIdx !== -1 && text.indexOf("</tool_result>", openResultIdx) === -1) {
    return openResultIdx;
  }

  // Check for partial tag name at the very end (e.g., "<tool_c" or "</tool_r")
  const lastLt = text.lastIndexOf("<");
  if (lastLt !== -1) {
    const tail = text.slice(lastLt);
    const tagPrefixes = ["<tool_call>", "</tool_call>", "<tool_result>", "</tool_result>"];
    for (const prefix of tagPrefixes) {
      if (prefix.startsWith(tail) && tail.length < prefix.length) {
        return lastLt;
      }
    }
  }

  return text.length;
}

// ── Orchestrator Options ────────────────────────────────────────────────────

export interface OrchestratorOptions {
  team: TeamConfig;
  apiKey?: string;
  provider?: AIProvider;
  /** Default model to use for AI operations */
  defaultModel?: string;
  taskStore?: TaskStore;
  sessionStore?: SessionStore;
  knowledgeStore?: KnowledgeStore;
  directiveStore?: DirectiveStore;
  memoryOptions?: MemoryManagerOptions;
  /** Security manager for enforcing security policies on agent actions */
  securityManager?: SecurityManager;
  /** Working directory for builtin file/terminal tools (enables agent tool use) */
  workingDirectory?: string;
  /** Trust mode for the working directory. "full" = all tools, "read-only" = read_file + list_directory only. Default: "full" */
  trustMode?: "full" | "read-only";
  /** Token tracker for budget enforcement and usage tracking */
  tokenTracker?: TokenTracker;

  // ── Cost Safeguard Limits ─────────────────────────────────────────────
  // All limits support 0 = unlimited (with a warning logged at startup)

  /** Max iterations for manager tool-call loops (decompose, assign, chat). 0 = unlimited. Default: 20 */
  maxManagerIterations?: number;
  /** Max tasks the manager can create during a single decomposition. 0 = unlimited. Default: 25 */
  maxTasksPerPlan?: number;
  /** Max tokens a single task can consume before being stopped. 0 = unlimited. Default: 100000 */
  maxTokensPerTask?: number;
  /** Max tasks that can execute concurrently. 0 = unlimited. Default: 5 */
  maxConcurrentTasks?: number;
  /** Max messages an agent can send per task via send_message. 0 = unlimited. Default: 10 */
  maxMessagesPerAgentPerTask?: number;
  /** Max tokens for a resumed session's context before compression. 0 = unlimited. Default: 50000 */
  maxSessionResumeTokens?: number;
  /** Consecutive failures before circuit breaker opens for a provider. 0 = disabled. Default: 5 */
  circuitBreakerThreshold?: number;
  /** Max disk usage in MB for all agent file writes in the project. 0 = unlimited. Default: 500 */
  maxDiskUsageMB?: number;
  /** User-configured model pricing overrides (model ID → pricing). */
  modelPricing?: Record<string, ModelPricing>;

  // ── User Interaction ──────────────────────────────────────────────────
  /** Callback for handling agent questions to the user (foreground mode). Return null to skip. */
  userInputCallback?: (question: UserQuestion) => Promise<string | null>;
  /** Question store for persisting agent questions (enables background mode). */
  questionStore?: QuestionStore;
  /** Max questions an agent can ask per task. 0 = unlimited. Default: 3 */
  maxQuestionsPerAgentPerTask?: number;
  /** Timeout in ms for waiting on user answers in foreground mode. 0 = no timeout. Default: 300000 (5 min) */
  userQuestionTimeoutMs?: number;

  // ── Communication Policy ────────────────────────────────────────────────
  /** Optional policy to restrict agent-to-agent communication. No policy = allow all (default). */
  communicationPolicy?: CommunicationPolicy;
}

/** Data passed to the user input callback when an agent asks a question. */
export interface UserQuestion {
  id: string;
  teamId: string;
  taskId: string;
  agentId: string;
  agentName: string;
  agentRole: string;
  question: string;
  context?: string;
  options?: string[];
}

// ── Orchestrator ────────────────────────────────────────────────────────────

/**
 * Central coordinator for AI agent team operations.
 * Manages planning, approval workflows, task execution with retries/circuit breaking,
 * budget enforcement, and result synthesis across a team of specialist agents.
 * @public
 */
export class Orchestrator {
  private team: TeamConfig;
  private _executor?: AgentExecutor;
  private _manager?: ManagerAgent;
  private _executorOptions?: AgentExecutorOptions;
  private taskBoard: TaskBoard;
  private messageBus: MessageBus;
  private scratchpad: Scratchpad;
  private conversationManager: ConversationManager;
  private conversationExecutor?: ConversationExecutor;
  private context: ExecutionContext;
  private listeners: Set<(event: OrchestratorEvent) => void> = new Set();
  private plannedTasks: Task[] = [];
  private agentSessions: Map<string, string> = new Map(); // agentId -> sessionId
  private chatSessions: Map<string, string> = new Map(); // agentId -> chat sessionId
  private taskStore?: TaskStore;
  private knowledgeStore?: KnowledgeStore;
  private directiveStore?: DirectiveStore;
  private sessionStore?: SessionStore;
  private securityManager?: SecurityManager;
  private toolExecutor?: BuiltinToolExecutor;
  private taskCosts: Map<string, TokenCount> = new Map();
  private executingTasks: Set<string> = new Set();
  private executingAgents: Set<string> = new Set();
  /** Maps agent ID → current task ID during execution (for tool handlers). */
  private currentAgentTask: Map<string, string> = new Map();
  private pendingConversations: Array<{
    conversationId: string;
    initiator: AgentDefinition;
    participant: AgentDefinition;
  }> = [];
  private tokenTracker?: TokenTracker;
  private defaultModel?: string;
  private modelPricing?: Record<string, ModelPricing>;
  private correlationId: string = nanoid();
  private userInputCallback?: (question: UserQuestion) => Promise<string | null>;
  private questionStore?: QuestionStore;
  private maxQuestionsPerAgentPerTask: number;
  private userQuestionTimeoutMs: number;

  // Cost safeguard limits (0 = unlimited)
  private maxManagerIterations: number;
  private maxTasksPerPlan: number;
  private maxTokensPerTask: number;
  private maxConcurrentTasks: number;
  private maxMessagesPerAgentPerTask: number;
  private maxSessionResumeTokens: number;
  private circuitBreakerThreshold: number;
  private maxDiskUsageMB: number;
  private circuitBreaker: CircuitBreaker;
  private injectionDetector: InjectionDetector;
  private communicationPolicy?: CommunicationPolicy;

  constructor(teamOrOptions: TeamConfig | OrchestratorOptions, apiKey?: string) {
    // Support both old (team, apiKey) and new (options) signatures
    let team: TeamConfig;
    let resolvedApiKey: string | undefined;
    let resolvedProvider: AIProvider | undefined;
    let resolvedDefaultModel: string | undefined;
    let sessionStore: SessionStore | undefined;
    let memoryOptions: MemoryManagerOptions | undefined;
    let resolvedTokenTracker: TokenTracker | undefined;

    if (apiKey !== undefined) {
      // Old signature: constructor(team, apiKey)
      team = teamOrOptions as TeamConfig;
      resolvedApiKey = apiKey;
      // Use defaults for all safeguard limits
      this.maxManagerIterations = ORCHESTRATOR_DEFAULTS.MAX_MANAGER_ITERATIONS;
      this.maxTasksPerPlan = ORCHESTRATOR_DEFAULTS.MAX_TASKS_PER_PLAN;
      this.maxTokensPerTask = ORCHESTRATOR_DEFAULTS.MAX_TOKENS_PER_TASK;
      this.maxConcurrentTasks = ORCHESTRATOR_DEFAULTS.MAX_CONCURRENT_TASKS;
      this.maxMessagesPerAgentPerTask = ORCHESTRATOR_DEFAULTS.MAX_MESSAGES_PER_AGENT_PER_TASK;
      this.maxSessionResumeTokens = ORCHESTRATOR_DEFAULTS.MAX_SESSION_RESUME_TOKENS;
      this.circuitBreakerThreshold = ORCHESTRATOR_DEFAULTS.CIRCUIT_BREAKER_THRESHOLD;
      this.maxDiskUsageMB = ORCHESTRATOR_DEFAULTS.MAX_DISK_USAGE_MB;
      this.maxQuestionsPerAgentPerTask = ORCHESTRATOR_DEFAULTS.MAX_QUESTIONS_PER_AGENT_PER_TASK;
      this.userQuestionTimeoutMs = ORCHESTRATOR_DEFAULTS.USER_QUESTION_TIMEOUT_MS;
      this.circuitBreaker = new CircuitBreaker({ threshold: this.circuitBreakerThreshold });
    } else {
      // New signature: constructor(options)
      const options = teamOrOptions as OrchestratorOptions;
      team = options.team;
      resolvedApiKey = options.apiKey;
      resolvedProvider = options.provider;
      resolvedDefaultModel = options.defaultModel;
      this.taskStore = options.taskStore;
      sessionStore = options.sessionStore;
      this.knowledgeStore = options.knowledgeStore;
      this.directiveStore = options.directiveStore;
      memoryOptions = options.memoryOptions;
      this.securityManager = options.securityManager;
      resolvedTokenTracker = options.tokenTracker;
      this.defaultModel = options.defaultModel;
      this.modelPricing = options.modelPricing;

      // Store cost safeguard limits
      this.maxManagerIterations =
        options.maxManagerIterations ?? ORCHESTRATOR_DEFAULTS.MAX_MANAGER_ITERATIONS;
      this.maxTasksPerPlan = options.maxTasksPerPlan ?? ORCHESTRATOR_DEFAULTS.MAX_TASKS_PER_PLAN;
      this.maxTokensPerTask = options.maxTokensPerTask ?? ORCHESTRATOR_DEFAULTS.MAX_TOKENS_PER_TASK;
      this.maxConcurrentTasks =
        options.maxConcurrentTasks ?? ORCHESTRATOR_DEFAULTS.MAX_CONCURRENT_TASKS;
      this.maxMessagesPerAgentPerTask =
        options.maxMessagesPerAgentPerTask ?? ORCHESTRATOR_DEFAULTS.MAX_MESSAGES_PER_AGENT_PER_TASK;
      this.maxSessionResumeTokens =
        options.maxSessionResumeTokens ?? ORCHESTRATOR_DEFAULTS.MAX_SESSION_RESUME_TOKENS;
      this.circuitBreakerThreshold =
        options.circuitBreakerThreshold ?? ORCHESTRATOR_DEFAULTS.CIRCUIT_BREAKER_THRESHOLD;
      this.maxDiskUsageMB = options.maxDiskUsageMB ?? ORCHESTRATOR_DEFAULTS.MAX_DISK_USAGE_MB;
      this.circuitBreaker = new CircuitBreaker({ threshold: this.circuitBreakerThreshold });

      // User interaction options
      this.userInputCallback = options.userInputCallback;
      this.questionStore = options.questionStore;
      this.maxQuestionsPerAgentPerTask =
        options.maxQuestionsPerAgentPerTask ??
        ORCHESTRATOR_DEFAULTS.MAX_QUESTIONS_PER_AGENT_PER_TASK;
      this.userQuestionTimeoutMs =
        options.userQuestionTimeoutMs ?? ORCHESTRATOR_DEFAULTS.USER_QUESTION_TIMEOUT_MS;

      // Communication policy
      this.communicationPolicy = options.communicationPolicy;

      // Initialize builtin tool executor if working directory is provided
      if (options.workingDirectory) {
        const security =
          options.securityManager ??
          new SecurityManager({
            policy: {
              ...getDefaultSecurityPolicy(),
              fileSystemPolicy: {
                ...getDefaultSecurityPolicy().fileSystemPolicy,
                workingDirectory: options.workingDirectory,
              },
            },
          });
        this.toolExecutor = new BuiltinToolExecutor({
          workingDirectory: options.workingDirectory,
          securityManager: security,
          maxDiskUsageMB: this.maxDiskUsageMB,
          readOnly: options.trustMode === "read-only",
        });
      }
    }

    this.team = team;
    this.tokenTracker = resolvedTokenTracker;
    this.taskBoard = new TaskBoard();
    this.messageBus = new MessageBus();
    this.scratchpad = new Scratchpad();
    this.conversationManager = new ConversationManager({
      maxActiveConversations: this.maxConcurrentTasks > 0 ? this.maxConcurrentTasks : undefined,
    });

    // Build executor options - only if provider or apiKey is provided
    // This allows read-only operations (like getAgentStatuses) without a provider
    if (resolvedProvider || resolvedApiKey) {
      const executorOptions: AgentExecutorOptions = resolvedProvider
        ? { provider: resolvedProvider }
        : { apiKey: resolvedApiKey };

      if (resolvedDefaultModel) {
        executorOptions.defaultModel = resolvedDefaultModel;
      }
      if (sessionStore) {
        executorOptions.sessionStore = sessionStore;
        executorOptions.teamId = team.id;
      }
      if (memoryOptions) {
        executorOptions.memoryOptions = memoryOptions;
      }
      if (resolvedTokenTracker) {
        executorOptions.tokenTracker = resolvedTokenTracker;
      }
      executorOptions.maxSessionResumeTokens = this.maxSessionResumeTokens;

      // Build directive context once and pass to executor for system prompt injection
      const directives = this.directiveStore?.listByTeam(team.id) ?? [];
      if (directives.length > 0) {
        const directiveText = directives
          .map((d) => `- ${escapePromptContent(d.content)}`)
          .join("\n");
        executorOptions.directiveContext = `\nTeam Directives (always follow these):\n${directiveText}`;
      }

      this._executorOptions = executorOptions;
    }

    this.context = {
      taskBoard: this.taskBoard,
      messageBus: this.messageBus,
      scratchpad: this.scratchpad,
      teamId: team.id,
      members: team.members.map((m) => m.agent),
    };

    // If a task store is provided, load existing tasks into the board
    if (this.taskStore) {
      this.loadTasksFromStore();
    }

    // Store sessionStore reference for task execution context in chat
    this.sessionStore = sessionStore;

    // Resume existing sessions for team agents
    if (sessionStore) {
      this.resumeAgentSessions(sessionStore);
      this.resumeChatSessions(sessionStore);
    }

    // Warn about any unlimited caps
    this.warnUnlimitedCaps();

    // Initialize injection detector (detection-only, no blocking)
    this.injectionDetector = new InjectionDetector();
  }

  // ── Unlimited Cap Warnings ─────────────────────────────────────────

  private warnUnlimitedCaps(): void {
    const caps: Array<{ key: string; value: number; description: string }> = [
      {
        key: "maxManagerIterations",
        value: this.maxManagerIterations,
        description: "runaway manager loops",
      },
      {
        key: "maxTasksPerPlan",
        value: this.maxTasksPerPlan,
        description: "unbounded task creation",
      },
      {
        key: "maxTokensPerTask",
        value: this.maxTokensPerTask,
        description: "runaway per-task token usage",
      },
      {
        key: "maxConcurrentTasks",
        value: this.maxConcurrentTasks,
        description: "unthrottled parallel execution",
      },
      {
        key: "maxMessagesPerAgentPerTask",
        value: this.maxMessagesPerAgentPerTask,
        description: "agent conversation loops",
      },
      {
        key: "maxSessionResumeTokens",
        value: this.maxSessionResumeTokens,
        description: "large resumed session context",
      },
      {
        key: "circuitBreakerThreshold",
        value: this.circuitBreakerThreshold,
        description: "retries to degraded providers",
      },
      { key: "maxDiskUsageMB", value: this.maxDiskUsageMB, description: "unbounded disk usage" },
      {
        key: "maxQuestionsPerAgentPerTask",
        value: this.maxQuestionsPerAgentPerTask,
        description: "unbounded user questions",
      },
    ];

    for (const cap of caps) {
      if (cap.value === 0) {
        logger.warn(
          `${cap.key} is set to unlimited — removes protection against ${cap.description}`,
          {
            key: cap.key,
            description: cap.description,
          },
        );
      }
    }
  }

  // ── Correlation Logging ──────────────────────────────────────────────

  get traceId(): string {
    return this.correlationId;
  }

  private log(msg: string, ctx?: Record<string, unknown>): void {
    logger.info(msg, { correlationId: this.correlationId, ...ctx });
  }

  private logDebug(msg: string, ctx?: Record<string, unknown>): void {
    logger.debug(msg, { correlationId: this.correlationId, ...ctx });
  }

  // ── Retry / Recovery ───────────────────────────────────────────────

  private async runTaskWithRetry(taskId: string, maxRetries = 3): Promise<AgentRunResult> {
    // Circuit breaker: check if provider is in open state
    this.circuitBreaker.check("default");

    let lastError: Error | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await this.runTask(taskId);
        // Success: reset circuit breaker
        this.circuitBreaker.reset("default");
        return result;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const isTransient = this.isTransientError(lastError);

        // Record failure for circuit breaker
        if (isTransient) {
          this.circuitBreaker.recordFailure("default");
          this.circuitBreaker.check("default");
        }

        if (!isTransient || attempt === maxRetries) throw lastError;

        // Use provider-specified retry delay if available, otherwise exponential backoff
        const providerDelay = (lastError as { retryAfterMs?: number }).retryAfterMs;
        const baseDelay = Math.min(1000 * Math.pow(2, attempt), 30000);
        const jitter = baseDelay * 0.2 * Math.random(); // ±20% jitter
        const delay = providerDelay ?? baseDelay + jitter;

        this.emit({
          type: "task_retry",
          taskId,
          attempt: attempt + 1,
          maxRetries,
          delayMs: delay,
          error: lastError.message,
        });

        this.logDebug("Retrying task", {
          taskId,
          attempt: attempt + 1,
          maxRetries,
          delayMs: delay,
        });

        await new Promise((r) => setTimeout(r, delay));
      }
    }
    throw lastError!;
  }

  private isTransientError(err: Error): boolean {
    // Typed provider errors
    if (err instanceof ProviderRateLimitError) return true;
    if (err instanceof ProviderError) {
      const msg = err.message;
      return (
        msg.includes("500") ||
        msg.includes("502") ||
        msg.includes("503") ||
        msg.includes("overloaded") ||
        msg.includes("timeout")
      );
    }
    // Fallback: check raw error properties
    const msg = err.message;
    const status = (err as { status?: number }).status;
    return (
      status === 429 ||
      status === 500 ||
      status === 502 ||
      status === 503 ||
      msg.includes("rate limit") ||
      msg.includes("overloaded") ||
      msg.includes("timeout")
    );
  }

  // ── Session Resume ────────────────────────────────────────────────

  private resumeAgentSessions(sessionStore: SessionStore): void {
    const allAgents = [this.team.manager, ...this.team.members.map((m) => m.agent)];
    for (const agent of allAgents) {
      const sessions = sessionStore.listByAgent(agent.id);
      if (sessions.length > 0) {
        // Use the most recent active task session (exclude chat sessions)
        const taskSessions = sessions.filter(
          (s) => s.purpose === undefined || s.purpose === "task",
        );
        const latest = taskSessions.sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        )[0];
        if (latest && (latest.status === "active" || latest.status === "paused")) {
          this.agentSessions.set(agent.id, latest.id);
        }
      }
    }
  }

  /**
   * Resume persisted chat sessions for team agents.
   * Chat sessions are stored with purpose: "chat" and resumed into the chatSessions map.
   */
  private resumeChatSessions(sessionStore: SessionStore): void {
    const allAgents = [this.team.manager, ...this.team.members.map((m) => m.agent)];
    for (const agent of allAgents) {
      const sessions = sessionStore.listByAgent(agent.id);
      const chatSessions = sessions.filter((s) => s.purpose === "chat");
      if (chatSessions.length > 0) {
        const latest = chatSessions.sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        )[0];
        if (latest.status === "active" || latest.status === "paused") {
          this.chatSessions.set(agent.id, latest.id);
        }
      }
    }
  }

  /**
   * Ensures an agent has a session loaded in the executor.
   * If a session ID was cached by resumeAgentSessions() but the executor
   * was lazily created afterwards, the session won't be in executor memory.
   * This method detects that case and calls createSession() to reload from disk.
   */
  private ensureAgentSession(agent: AgentDefinition): string {
    let sessionId = this.agentSessions.get(agent.id);
    if (!sessionId) {
      const session = this.executor.createSession(agent);
      sessionId = session.id;
      this.agentSessions.set(agent.id, sessionId);
    } else if (!this.executor.getSession(sessionId)) {
      // Session ID was cached but executor doesn't have it in memory — reload
      const session = this.executor.createSession(agent);
      sessionId = session.id;
      this.agentSessions.set(agent.id, sessionId);
    }
    return sessionId;
  }

  /**
   * Ensures an agent has a dedicated chat session, separate from the task execution session.
   * Resumes a persisted chat session if available, otherwise creates a fresh one.
   */
  private ensureChatSession(agent: AgentDefinition): string {
    let sessionId = this.chatSessions.get(agent.id);
    if (!sessionId) {
      const session = this.executor.createSessionWithPurpose(agent, "chat");
      sessionId = session.id;
      this.chatSessions.set(agent.id, sessionId);
    } else if (!this.executor.getSession(sessionId)) {
      // Session ID was cached but executor doesn't have it in memory — reload
      const session = this.executor.createSessionWithPurpose(agent, "chat");
      sessionId = session.id;
      this.chatSessions.set(agent.id, sessionId);
    }
    return sessionId;
  }

  // ── Lazy Executor & Manager ──────────────────────────────────────────

  /**
   * Get the executor, creating it lazily if needed.
   * Throws if no provider was configured.
   */
  private get executor(): AgentExecutor {
    if (!this._executor) {
      if (!this._executorOptions) {
        throw new ValidationError(
          "No AI provider configured. Pass 'provider' or 'apiKey' to Orchestrator options for AI operations.",
        );
      }
      this._executor = new AgentExecutor(this._executorOptions);
      this.conversationExecutor = new ConversationExecutor(
        this._executor,
        this.conversationManager,
      );
    }
    return this._executor;
  }

  /**
   * Get the manager agent, creating it lazily if needed.
   */
  private get manager(): ManagerAgent {
    if (!this._manager) {
      this._manager = new ManagerAgent(this.team.manager, this.context, this.executor, {
        maxIterations: this.maxManagerIterations,
        maxTasksPerPlan: this.maxTasksPerPlan,
        maxMessagesPerAgentPerTask: this.maxMessagesPerAgentPerTask,
        tokenTracker: this.tokenTracker,
      });
    }
    return this._manager;
  }

  // ── Security Helpers ─────────────────────────────────────────────────

  /**
   * Get the security manager if configured.
   */
  getSecurityManager(): SecurityManager | undefined {
    return this.securityManager;
  }

  /**
   * Filter tool definitions through the security manager.
   * Returns only tools that are allowed by the security policy.
   */
  private async filterToolsBySecurityPolicy(
    tools: ToolDefinition[],
    agentId: string,
  ): Promise<ToolDefinition[]> {
    if (!this.securityManager) {
      return tools;
    }

    const allowedTools: ToolDefinition[] = [];
    for (const tool of tools) {
      const result = await this.securityManager.checkToolCall(agentId, tool.name, {});
      if (result.allowed) {
        allowedTools.push(tool);
      }
    }
    return allowedTools;
  }

  /**
   * Audit an agent interaction for security logging.
   */
  private auditAgentInteraction(
    agentId: string,
    action: string,
    details?: Record<string, unknown>,
  ): void {
    if (!this.securityManager) return;

    // Use a generic tool call audit for agent interactions
    // This logs the interaction without blocking it
    void this.securityManager.checkToolCall(agentId, `agent:${action}`, details ?? {});
  }

  /**
   * Validate tool calls from an agent response against security policy.
   * Returns the result with any blocked tool calls removed and errors logged.
   */
  private async validateToolCalls(
    result: AgentRunResult,
    agentId: string,
  ): Promise<AgentRunResult> {
    if (!this.securityManager || result.toolCalls.length === 0) {
      return result;
    }

    const validatedToolCalls: typeof result.toolCalls = [];
    for (const toolCall of result.toolCalls) {
      // Builtin tools (file ops, terminal) bypass checkToolCall() because their
      // security validation happens inside BuiltinToolExecutor.execute(), which
      // calls SecurityManager.checkCommand() and checkFileOp() with full input
      // validation. This is defense-in-depth: the executor validates the actual
      // command/path, not just the tool name.
      if (this.toolExecutor?.isBuiltinTool(toolCall.name)) {
        validatedToolCalls.push(toolCall);
        continue;
      }

      const checkResult = await this.securityManager.checkToolCall(
        agentId,
        toolCall.name,
        toolCall.input,
      );

      if (checkResult.allowed) {
        validatedToolCalls.push(toolCall);
      } else {
        logger.warn("Blocked tool call from agent", {
          tool: toolCall.name,
          agentId,
          reason: checkResult.reason,
        });
      }
    }

    return {
      ...result,
      toolCalls: validatedToolCalls,
    };
  }

  // ── Persistence Helpers ──────────────────────────────────────────────

  private loadTasksFromStore(): void {
    if (!this.taskStore) return;
    const tasks = this.taskStore.list();
    for (const task of tasks) {
      // Only load tasks belonging to this team
      if (task.teamId && task.teamId !== this.team.id) continue;
      this.taskBoard.importTask(task);
    }
  }

  private persistTask(taskId: string): void {
    if (!this.taskStore) return;
    const task = this.taskBoard.getTask(taskId);
    if (task) {
      this.taskStore.save(task);
    }
  }

  /**
   * Reset all currently executing tasks back to approved status.
   * Clears executionId so tasks can be re-executed.
   * Used for graceful shutdown and crash recovery.
   * Returns the IDs of reset tasks.
   */
  resetExecutingTasks(): string[] {
    const resetIds: string[] = [];
    for (const taskId of this.executingTasks) {
      const task = this.taskBoard.getTask(taskId);
      if (task && task.status === "in_progress") {
        this.taskBoard.updateTask(taskId, {
          status: "approved",
          executionId: undefined,
          updatedAt: new Date(),
        });
        this.persistTask(taskId);
        resetIds.push(taskId);
      }
    }
    this.executingTasks.clear();
    return resetIds;
  }

  private persistAllPlannedTasks(): void {
    if (!this.taskStore) return;
    for (const task of this.plannedTasks) {
      const current = this.taskBoard.getTask(task.id);
      if (current) {
        // Ensure teamId is set before persisting
        const toSave = current.teamId ? current : { ...current, teamId: this.team.id };
        this.taskStore.save(toSave);
      }
    }
  }

  // ── Knowledge Helpers ──────────────────────────────────────────────────

  private extractKnowledge(task: Task, response: string): void {
    if (!this.knowledgeStore) return;

    const entry: KnowledgeEntry = {
      id: nanoid(),
      teamId: this.team.id,
      scope: "team",
      scopeId: this.team.id,
      type: "task_result",
      content: response.slice(0, 2000),
      source: `task:${task.id}`,
      tags: this.extractTags(task.title, task.description),
      importance: this.inferImportance(task),
      createdAt: new Date(),
    };

    this.knowledgeStore.save(entry);
  }

  private extractTags(title: string, description: string): string[] {
    const text = `${title} ${description}`;
    const words = text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3);
    return [...new Set(words)].slice(0, 10);
  }

  private inferImportance(task: Task): number {
    switch (task.priority) {
      case "critical":
        return 0.9;
      case "high":
        return 0.7;
      case "medium":
        return 0.5;
      case "low":
        return 0.3;
      default:
        return 0.5;
    }
  }

  private buildKnowledgeContext(task: Task): string {
    if (!this.knowledgeStore) return "";

    const results = this.knowledgeStore.query({
      text: `${task.title} ${task.description}`,
      teamId: this.team.id,
      limit: 5,
    });

    if (results.length === 0) return "";

    const context = results
      .map((r) => `- [${r.entry.type}] ${r.entry.content.slice(0, 500)}`)
      .join("\n");

    return `\nRelevant context from previous work:\n${context}\n`;
  }

  private static readonly MAX_INJECTED_MESSAGES = MESSAGE_DEFAULTS.MAX_INJECTED_MESSAGES;

  /**
   * Build message context for an agent by fetching unread messages and marking them as read.
   */
  private buildMessageContext(agentId: string): string {
    const unread = this.messageBus.getUnreadFor(agentId, Orchestrator.MAX_INJECTED_MESSAGES);
    if (unread.length === 0) return "";

    const lines = unread.map(
      (m) => `- [${m.type}] from ${m.from}: ${escapePromptContent(m.content)}`,
    );

    // Mark all as read
    for (const msg of unread) {
      this.messageBus.markAsRead(msg.id, agentId);
    }

    return `\n📨 Pending messages from your team:\n${lines.join("\n")}\n`;
  }

  /**
   * Build waiting awareness context for an agent.
   * Shows who is waiting on the agent's current task and what the agent is blocked on.
   */
  private buildWaitingContext(agentId: string, currentTask: Task): string {
    const allTasks = this.taskBoard.listTasks();
    const lines: string[] = [];

    // Find tasks that depend on the current task and are not yet completed
    const waitingTasks = allTasks.filter(
      (t) =>
        t.dependencies.includes(currentTask.id) &&
        t.status !== "completed" &&
        t.status !== "rejected" &&
        t.assignee &&
        t.assignee !== agentId,
    );

    if (waitingTasks.length > 0) {
      lines.push("⚠️ Team members waiting on YOUR current task:");
      for (const wt of waitingTasks) {
        const member = this.team.members.find((m) => m.agent.id === wt.assignee);
        const name = member?.agent.name ?? wt.assignee;
        lines.push(`- ${name} (${wt.assignee}) is waiting to start "${wt.title}"`);
      }
    }

    // Find uncompleted dependencies of the current task (what this agent is blocked on)
    const blockedOn = currentTask.dependencies
      .map((depId) => this.taskBoard.getTask(depId))
      .filter((dep) => dep && dep.status !== "completed") as Task[];

    if (blockedOn.length > 0) {
      lines.push("ℹ️ You are waiting on:");
      for (const dep of blockedOn) {
        const member = this.team.members.find((m) => m.agent.id === dep.assignee);
        const name = member?.agent.name ?? dep.assignee ?? "unassigned";
        lines.push(
          `- Task "${dep.title}" (assigned to ${name}, status: ${dep.status}) must complete first`,
        );
      }
    }

    if (lines.length === 0) return "";
    return `\n${lines.join("\n")}\n`;
  }

  /**
   * Build collaboration context that tells the agent about their teammates and how to collaborate.
   * Only injected when the team has more than one member (besides the executing agent).
   */
  private buildCollaborationContext(agentId: string): string {
    const agent = this.team.members.find((m) => m.agent.id === agentId)?.agent;
    const agentName = agent?.name ?? agentId;
    const agentRole = agent?.role.title ?? "team member";

    // All possible teammates: other members + manager
    const teammates = [
      ...this.team.members.filter((m) => m.agent.id !== agentId).map((m) => m.agent),
      ...(this.team.manager.id !== agentId ? [this.team.manager] : []),
    ];

    if (teammates.length === 0) return "";

    const memberLines = teammates.map(
      (t) => `- ${t.name} (${t.role?.title ?? "team member"}, id: ${t.id})`,
    );

    return `
🏢 You are ${agentName} (${agentRole}) on team "${this.team.name}".

🤝 Your teammates:
${memberLines.join("\n")}

You can collaborate using these tools:

**When you need an immediate answer from a teammate:**
- send_message with type "help_request": Ask a teammate a question and get their response RIGHT NOW. Use this when you need information to continue your task.

**For non-blocking communication (fire-and-forget):**
- send_message (without help_request): Send an informational update. The recipient will see it when they start their next task. WARNING: You will NOT get a response back — do NOT use this if you need an answer.
- start_conversation: Begin a background multi-turn conversation (runs after current tasks complete).

**Other collaboration tools:**
- check_messages: See messages from teammates
- list_team: See team members and their current status
- check_conversations / get_conversation / end_conversation: Manage conversations
- scratchpad_write/read/append: Share notes and decisions with the team

💡 Rule of thumb: If you're asking a question and need the answer to proceed, ALWAYS use send_message with type "help_request". Regular messages and conversations do not deliver responses during your current task.
`;
  }

  /**
   * Build user interaction context that tells the agent about the ask_user tool.
   * Injected for ALL agents, even in single-agent teams.
   */
  private buildUserInteractionContext(): string {
    return `
🧑 You can ask the VP/Director (human) for clarification:
- ask_user: Ask the human a question and wait for their response. Use this when:
  • Requirements are ambiguous and guessing could waste effort
  • You need a decision that affects the project direction
  • You're choosing between multiple valid approaches and want guidance
  • You hit a blocker that only the human can resolve
Do NOT ask for clarification on things you can reasonably decide yourself. The human trusts you to make good decisions — only escalate when it truly matters.
`;
  }

  private static readonly ACTIVE_TASK_STATUSES = new Set([
    "pending",
    "planned",
    "approved",
    "in_progress",
    "review",
  ]);

  /**
   * Build task context for an agent showing their currently assigned tasks.
   * Includes all non-terminal tasks (everything except completed/rejected).
   */
  private buildTaskContext(agentId: string): string {
    const tasks = this.taskBoard
      .listTasks({ assignee: agentId })
      .filter((t) => Orchestrator.ACTIVE_TASK_STATUSES.has(t.status));

    if (tasks.length === 0) return "";

    const lines = tasks.map((t) => {
      const priority = t.priority ?? "medium";
      const desc = t.description ? ` — ${t.description.slice(0, 200)}` : "";
      return `- [${t.status.toUpperCase()}] ${t.title} (priority: ${priority})${desc}`;
    });

    return `\n📋 Your current tasks:\n${lines.join("\n")}\n`;
  }

  private static readonly MAX_RECENT_ACTIVITY_MESSAGES =
    MESSAGE_DEFAULTS.MAX_RECENT_ACTIVITY_MESSAGES;

  /**
   * Build task execution context for chat by reading the agent's persisted task session.
   * Shows recent activity so the agent knows what it's been doing in the background worker.
   */
  private buildTaskExecutionContext(agentId: string): string {
    if (!this.sessionStore) return "";

    // Find the agent's task session ID
    const taskSessionId = this.agentSessions.get(agentId);
    if (!taskSessionId) return "";

    // Read the persisted task session from disk
    const persisted = this.sessionStore.get(taskSessionId);
    if (!persisted || persisted.messages.length === 0) return "";

    // Extract recent assistant messages (what the agent has been doing)
    const recentActivity = persisted.messages
      .filter((m) => m.role === "assistant")
      .slice(-Orchestrator.MAX_RECENT_ACTIVITY_MESSAGES)
      .map((m) => `- ${m.content.slice(0, 300)}`)
      .join("\n");

    if (!recentActivity) return "";

    return `\n🔄 Your recent task execution activity:\n${recentActivity}\n`;
  }

  // ── Agent Tool Assembly ──────────────────────────────────────────────

  /** Map YAML role tool aliases to actual builtin tool names. */
  private static readonly TOOL_ALIAS_MAP: Record<string, string[]> = {
    read: ["read_file", "list_directory"],
    write: ["write_file"],
    edit: ["write_file"],
    bash: ["run_command"],
    delete: ["delete_file"],
  };

  /** Expand YAML tool aliases to builtin tool names. */
  private expandToolAliases(configuredTools: string[]): string[] {
    const expanded = new Set<string>();
    for (const tool of configuredTools) {
      const aliases = Orchestrator.TOOL_ALIAS_MAP[tool];
      if (aliases) {
        for (const alias of aliases) expanded.add(alias);
      } else {
        // Pass through exact names (e.g., "read_file") for direct matches
        expanded.add(tool);
      }
    }
    return [...expanded];
  }

  /**
   * Assemble tools for an agent, filtering builtin tools by the agent's configured tool list.
   * Communication tools are always included regardless of agent config.
   * If agent.tools is empty, all builtin tools are provided (backward compatibility).
   */
  private getToolsForAgent(agentDef: AgentDefinition): ToolDefinition[] {
    const builtinTools = this.toolExecutor?.getToolDefinitions() ?? [];
    const commTools = this.getAgentCommunicationTools();

    const configuredTools = agentDef.tools;
    if (!configuredTools.length) {
      return [...builtinTools, ...commTools];
    }

    const expandedTools = this.expandToolAliases(configuredTools);
    const filteredBuiltin = builtinTools.filter((t) => expandedTools.includes(t.name));

    return [...filteredBuiltin, ...commTools];
  }

  // ── Agent Communication Tools ─────────────────────────────────────────

  /** Tool definitions available to worker agents for inter-agent communication. */
  private getAgentCommunicationTools(): ToolDefinition[] {
    return [
      {
        name: "send_message",
        description:
          'Send a message to another team member. Use type "help_request" to ask a question and get an IMMEDIATE synchronous response. Other message types (chat, status_update, result) are fire-and-forget — you will NOT receive a reply.',
        input_schema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Recipient agent ID or 'user'" },
            content: { type: "string", description: "Message content" },
            type: {
              type: "string",
              enum: ["chat", "status_update", "result", "help_request"],
              description:
                'Message type. Use "help_request" when you need an answer back immediately. Other types are one-way notifications.',
            },
          },
          required: ["to", "content"],
        },
      },
      {
        name: "check_messages",
        description: "Check for messages from other agents addressed to you.",
        input_schema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "list_team",
        description:
          "List all team members with their IDs, names, roles, skills, and current status.",
        input_schema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "scratchpad_write",
        description:
          "Write content to a named section of the shared team scratchpad (creates or overwrites).",
        input_schema: {
          type: "object",
          properties: {
            section: { type: "string", description: "Name of the scratchpad section" },
            content: { type: "string", description: "Content to write" },
          },
          required: ["section", "content"],
        },
      },
      {
        name: "scratchpad_read",
        description: "Read a section (or all sections) from the shared team scratchpad.",
        input_schema: {
          type: "object",
          properties: {
            section: { type: "string", description: "Section name. Omit to read all sections." },
          },
        },
      },
      {
        name: "scratchpad_append",
        description: "Append content to an existing section of the shared team scratchpad.",
        input_schema: {
          type: "object",
          properties: {
            section: { type: "string", description: "Name of the scratchpad section" },
            content: { type: "string", description: "Content to append" },
          },
          required: ["section", "content"],
        },
      },
      {
        name: "scratchpad_list",
        description: "List all sections in the shared team scratchpad with their metadata.",
        input_schema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "start_conversation",
        description:
          "Start a background multi-turn conversation with another agent. NOTE: The conversation runs AFTER current task execution completes — you will NOT see results during your current task. For immediate answers, use send_message with type 'help_request' instead.",
        input_schema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Recipient agent ID to converse with" },
            topic: { type: "string", description: "Topic or purpose of the conversation" },
            message: { type: "string", description: "Your opening message" },
            maxTurns: {
              type: "number",
              description: "Max turns for this conversation (default: 10)",
            },
          },
          required: ["to", "topic", "message"],
        },
      },
      {
        name: "check_conversations",
        description:
          "Check your active conversations — shows status, other agent, topic, and latest message.",
        input_schema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_conversation",
        description: "Get the full details and turn history of a specific conversation.",
        input_schema: {
          type: "object",
          properties: {
            conversationId: { type: "string", description: "Conversation ID" },
          },
          required: ["conversationId"],
        },
      },
      {
        name: "end_conversation",
        description: "End a conversation, marking it as completed.",
        input_schema: {
          type: "object",
          properties: {
            conversationId: { type: "string", description: "Conversation ID to end" },
          },
          required: ["conversationId"],
        },
      },
      {
        name: "ask_user",
        description:
          "Ask the VP/Director (human) a clarification question and wait for their response. Use when requirements are ambiguous, you need a decision on direction, or you hit a blocker only the human can resolve. Do NOT ask for things you can reasonably decide yourself.",
        input_schema: {
          type: "object",
          properties: {
            question: {
              type: "string",
              description: "The question to ask the human",
            },
            context: {
              type: "string",
              description:
                "Why you need this clarification — what you're working on and why you can't decide alone",
            },
            options: {
              type: "array",
              items: { type: "string" },
              description:
                "Optional suggested answers for the human to choose from (they can also give a custom answer)",
            },
          },
          required: ["question"],
        },
      },
    ];
  }

  /** Per-agent message counters for rate limiting within a task execution. */
  private agentMessageCounts: Map<string, number> = new Map();
  /** Per-agent question counters for rate limiting within a task execution. */
  private agentQuestionCounts: Map<string, number> = new Map();

  /**
   * Check whether communication from one agent to another is allowed
   * by the configured communication policy. No policy = allow all.
   */
  private isCommAllowed(fromId: string, toId: string): boolean {
    if (!this.communicationPolicy) return true;

    // When allowedPairs is set, it takes precedence (explicit allowlist)
    if (this.communicationPolicy.allowedPairs) {
      return this.communicationPolicy.allowedPairs.includes(`${fromId}:${toId}`);
    }

    // When only requireManagerRelay is set, at least one side must be the manager
    if (this.communicationPolicy.requireManagerRelay) {
      const managerId = this.team.manager?.id;
      if (fromId !== managerId && toId !== managerId) return false;
    }

    return true;
  }

  /**
   * Handle a communication tool call from a worker agent.
   * Returns the tool result string, or null if the tool is not a communication tool.
   */
  private async handleAgentCommTool(
    agentId: string,
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<string | null> {
    switch (toolName) {
      case "send_message": {
        const maxMsgs = this.maxMessagesPerAgentPerTask;
        const currentCount = this.agentMessageCounts.get(agentId) ?? 0;
        if (maxMsgs > 0 && currentCount >= maxMsgs) {
          return JSON.stringify({
            success: false,
            error: `Message limit (${maxMsgs}) reached. Cannot send more messages in this task.`,
          });
        }

        const parsed = SendMessageInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const { to: recipientId, content, type: msgType } = parsed.data;

        // Enforce communication policy before publishing
        if (!this.isCommAllowed(agentId, recipientId)) {
          return JSON.stringify({
            success: false,
            error: `Communication not allowed: ${agentId} cannot send messages to ${recipientId}.`,
          });
        }

        // Check message content for prompt injection (detection only, non-blocking)
        this.injectionDetector.checkMessage(content, agentId);

        // Publish the message to the bus
        const message = this.messageBus.publish({
          from: agentId,
          to: recipientId,
          channel: `${this.team.id}-comms`,
          content,
          type: msgType,
        });
        this.agentMessageCounts.set(agentId, currentCount + 1);
        this.emit({ type: "message", from: agentId, to: recipientId, content });

        // Handle help_request: run the recipient agent and return their response
        if (msgType === "help_request") {
          return this.handleHelpRequest(agentId, recipientId, content, message.id);
        }

        return JSON.stringify({ success: true, messageId: message.id });
      }

      case "check_messages": {
        const messages = this.messageBus.getMessagesFor(agentId);
        return JSON.stringify({
          success: true,
          messages: messages.map((m) => ({
            id: m.id,
            from: m.from,
            content: escapePromptContent(m.content),
            type: m.type,
            timestamp: m.timestamp,
          })),
        });
      }

      case "list_team": {
        const statuses = this.computeAgentStatuses();
        const members = this.team.members.map((m) => {
          const status = statuses.get(m.agent.id);
          return {
            id: m.agent.id,
            name: m.agent.name,
            role: m.agent.role.title,
            skills: m.agent.skills.map((s) => s.name),
            status: status?.status ?? m.status,
            currentTask: status?.currentTask,
          };
        });
        return JSON.stringify({ success: true, members });
      }

      case "scratchpad_write": {
        const parsed = ScratchpadWriteInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        // Check scratchpad content for prompt injection (detection only, non-blocking)
        this.injectionDetector.checkMessage(parsed.data.content, agentId);
        try {
          const section = this.scratchpad.write(parsed.data.section, parsed.data.content, agentId);
          return JSON.stringify({ success: true, section: section.name, version: section.version });
        } catch (err) {
          return JSON.stringify({ success: false, error: (err as Error).message });
        }
      }

      case "scratchpad_read": {
        const parsed = ScratchpadReadInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const sectionName = parsed.data.section;
        if (sectionName) {
          const section = this.scratchpad.read(sectionName);
          if (!section) {
            return JSON.stringify({ success: true, section: null });
          }
          return JSON.stringify({
            success: true,
            section: {
              name: section.name,
              content: escapePromptContent(section.content),
              author: section.author,
              version: section.version,
            },
          });
        }
        const all = this.scratchpad.readAll();
        return JSON.stringify({
          success: true,
          sections: all.map((s) => ({
            name: s.name,
            content: escapePromptContent(s.content),
            author: s.author,
            version: s.version,
          })),
        });
      }

      case "scratchpad_append": {
        const parsed = ScratchpadAppendInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        try {
          const section = this.scratchpad.append(parsed.data.section, parsed.data.content, agentId);
          return JSON.stringify({ success: true, section: section.name, version: section.version });
        } catch (err) {
          return JSON.stringify({ success: false, error: (err as Error).message });
        }
      }

      case "scratchpad_list": {
        const list = this.scratchpad.list();
        return JSON.stringify({ success: true, sections: list });
      }

      case "start_conversation": {
        const parsed = StartConversationInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const { to: recipientId, topic, message, maxTurns } = parsed.data;

        // Enforce communication policy before starting conversation
        if (!this.isCommAllowed(agentId, recipientId)) {
          return JSON.stringify({
            success: false,
            error: `Communication not allowed: ${agentId} cannot start a conversation with ${recipientId}.`,
          });
        }

        // Validate recipient exists
        const recipient = this.team.members.find((m) => m.agent.id === recipientId);
        if (!recipient) {
          return JSON.stringify({
            success: false,
            error: `Agent "${recipientId}" not found on this team.`,
          });
        }

        try {
          const conv = this.conversationManager.startConversation({
            initiator: agentId,
            participant: recipientId,
            topic,
            message,
            maxTurns,
          });

          // Schedule background execution if executor available
          const initiatorDef = this.team.members.find((m) => m.agent.id === agentId)?.agent;
          if (initiatorDef && this.conversationExecutor) {
            this.pendingConversations.push({
              conversationId: conv.id,
              initiator: initiatorDef,
              participant: recipient.agent,
            });
          }

          return JSON.stringify({
            success: true,
            conversationId: conv.id,
            status: "started",
            topic: conv.topic,
          });
        } catch (err) {
          return JSON.stringify({ success: false, error: (err as Error).message });
        }
      }

      case "check_conversations": {
        const agentConversations = this.conversationManager.getConversationsForAgent(agentId);
        return JSON.stringify({
          success: true,
          conversations: agentConversations.map((c) => ({
            id: c.id,
            otherAgent: c.initiator === agentId ? c.participant : c.initiator,
            topic: c.topic,
            status: c.status,
            turnCount: c.turns.length,
            latestMessage:
              c.turns.length > 0
                ? {
                    from: c.turns[c.turns.length - 1].from,
                    content: c.turns[c.turns.length - 1].content.slice(0, 200),
                  }
                : null,
          })),
        });
      }

      case "get_conversation": {
        const parsed = GetConversationInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const convId = parsed.data.conversationId;
        const conv = this.conversationManager.getConversation(convId);
        if (!conv) {
          return JSON.stringify({
            success: false,
            error: `Conversation "${convId}" not found.`,
          });
        }
        return JSON.stringify({
          success: true,
          conversation: {
            id: conv.id,
            initiator: conv.initiator,
            participant: conv.participant,
            topic: conv.topic,
            status: conv.status,
            turns: conv.turns.map((t) => ({
              from: t.from,
              content: t.content,
              timestamp: t.timestamp,
            })),
            maxTurns: conv.maxTurns,
          },
        });
      }

      case "end_conversation": {
        const parsed = EndConversationInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const endConvId = parsed.data.conversationId;
        try {
          const ended = this.conversationManager.endConversation(endConvId);
          return JSON.stringify({
            success: true,
            conversationId: ended.id,
            status: ended.status,
          });
        } catch (err) {
          return JSON.stringify({ success: false, error: (err as Error).message });
        }
      }

      case "ask_user": {
        return this.handleAskUser(agentId, input);
      }

      default:
        return null;
    }
  }

  private static readonly COMM_TOOL_NAMES = new Set([
    "send_message",
    "check_messages",
    "list_team",
    "scratchpad_write",
    "scratchpad_read",
    "scratchpad_append",
    "scratchpad_list",
    "start_conversation",
    "check_conversations",
    "get_conversation",
    "end_conversation",
    "ask_user",
  ]);

  /**
   * Send unblock notifications to agents whose tasks depend on the completed task.
   * Skips self-notifications (same assignee on both tasks).
   * @param completedTaskId - The ID of the task that just completed
   * @public
   */
  sendUnblockNotifications(completedTaskId: string): void {
    const completedTask = this.taskBoard.getTask(completedTaskId);
    if (!completedTask || completedTask.status !== "completed") return;

    const allTasks = this.taskBoard.listTasks();
    const dependentTasks = allTasks.filter(
      (t) =>
        t.dependencies.includes(completedTaskId) &&
        t.assignee &&
        t.assignee !== completedTask.assignee &&
        t.status !== "completed" &&
        t.status !== "rejected",
    );

    for (const depTask of dependentTasks) {
      const resultSummary = completedTask.result
        ? ` Result: ${completedTask.result.slice(0, 500)}`
        : "";
      this.messageBus.publish({
        from: completedTask.assignee ?? "system",
        to: depTask.assignee!,
        channel: `${this.team.id}-comms`,
        content: `Task "${completedTask.title}" has been completed.${resultSummary} Your task "${depTask.title}" is now unblocked.`,
        type: "unblock",
      });
    }
  }

  /**
   * Facilitate a discussion by querying multiple agents with the same question and collecting responses.
   * @param question - The question to ask all agents
   * @param agentIds - Array of agent IDs to consult
   * @param context - Optional background context for the question
   * @returns Structured responses from each agent
   * @public
   */
  async facilitateDiscussion(
    question: string,
    agentIds: string[],
    context?: string,
  ): Promise<{
    question: string;
    responses: Array<{
      agentId: string;
      agentName: string;
      role: string;
      response?: string;
      error?: string;
    }>;
  }> {
    if (agentIds.length === 0) {
      throw new ValidationError("facilitateDiscussion requires at least one agent ID.");
    }

    const responses: Array<{
      agentId: string;
      agentName: string;
      role: string;
      response?: string;
      error?: string;
    }> = [];

    for (const agentId of agentIds) {
      const member = this.team.members.find((m) => m.agent.id === agentId);
      if (!member) {
        responses.push({
          agentId,
          agentName: agentId,
          role: "unknown",
          error: `Agent "${agentId}" not found on this team.`,
        });
        continue;
      }

      // Create or reuse session
      const sessionId = this.ensureAgentSession(member.agent);

      const contextLine = context ? `\nContext: ${context}` : "";
      const discussionPrompt = `The team manager is facilitating a discussion and wants your perspective.

Question: ${question}${contextLine}

Please share your expert opinion concisely.`;

      // Publish the question to MessageBus for audit
      this.messageBus.publish({
        from: this.team.manager.id,
        to: agentId,
        channel: `${this.team.id}-discussions`,
        content: question,
        type: "chat",
        metadata: { discussionType: "facilitate" },
      });

      const result = await this.executor.run(sessionId, discussionPrompt);
      const response = result.response || "";

      // Publish the response for audit
      this.messageBus.publish({
        from: agentId,
        to: this.team.manager.id,
        channel: `${this.team.id}-discussions`,
        content: response,
        type: "result",
        metadata: { discussionType: "facilitate" },
      });

      responses.push({
        agentId,
        agentName: member.agent.name,
        role: member.agent.role.title,
        response,
      });
    }

    return { question, responses };
  }
  private async handleHelpRequest(
    fromAgentId: string,
    toAgentId: string,
    question: string,
    _requestMessageId: string,
  ): Promise<string> {
    // Find the recipient agent
    const recipientMember = this.team.members.find((m) => m.agent.id === toAgentId);
    if (!recipientMember) {
      return JSON.stringify({
        success: false,
        error: `Agent "${toAgentId}" not found on this team.`,
      });
    }

    // Check help request question for prompt injection (detection only, non-blocking)
    this.injectionDetector.checkMessage(question, fromAgentId);

    // Find requester info for context
    const requesterMember = this.team.members.find((m) => m.agent.id === fromAgentId);
    const requesterName = requesterMember?.agent.name ?? fromAgentId;
    const requesterRole = requesterMember?.agent.role.title ?? "team member";

    // Create an isolated ephemeral session for this help request
    // (not the agent's main task session) to prevent history corruption
    const helpSession = this.executor.createSession(recipientMember.agent);

    const helpPrompt = `Your teammate ${requesterName} (${requesterRole}, id: ${fromAgentId}) is asking for your help:

${wrapAgentMessage(fromAgentId, question)}

Please provide a concise, helpful answer.`;

    const result = await this.executor.run(helpSession.id, helpPrompt);
    const response = result.response || "No response provided.";

    // Clean up the ephemeral help session
    this.executor.endSession(helpSession.id);

    // Publish the help response back to the requester via MessageBus
    this.messageBus.publish({
      from: toAgentId,
      to: fromAgentId,
      channel: `${this.team.id}-comms`,
      content: response,
      type: "help_response",
    });

    return JSON.stringify({
      success: true,
      helpResponse: {
        from: toAgentId,
        fromName: recipientMember.agent.name,
        response,
      },
    });
  }

  // ── Ask User Handler ─────────────────────────────────────────────────

  /**
   * Handle an ask_user tool call from an agent.
   * In foreground mode: invokes the user input callback and waits.
   * In background mode: saves to QuestionStore and polls for answer.
   */
  private async handleAskUser(agentId: string, input: Record<string, unknown>): Promise<string> {
    // Rate limit check
    const maxQuestions = this.maxQuestionsPerAgentPerTask;
    const currentCount = this.agentQuestionCounts.get(agentId) ?? 0;
    if (maxQuestions > 0 && currentCount >= maxQuestions) {
      return JSON.stringify({
        success: false,
        error: `Question limit (${maxQuestions}) reached for this task. Proceed with your best judgment.`,
      });
    }

    const questionText = input.question as string;
    const context = input.context as string | undefined;
    const options = input.options as string[] | undefined;

    // Find agent info
    const member = this.team.members.find((m) => m.agent.id === agentId);
    const agentName = member?.agent.name ?? agentId;
    const agentRole = member?.agent.role.title ?? "team member";

    // Find the current task for this agent
    const taskId = this.currentAgentTask.get(agentId) ?? "unknown";

    const questionId = nanoid();
    this.agentQuestionCounts.set(agentId, currentCount + 1);

    // Emit the event
    this.emit({
      type: "user_question",
      agentId,
      taskId,
      question: questionText,
      questionId,
    });

    // Build the UserQuestion object
    const userQuestion: UserQuestion = {
      id: questionId,
      teamId: this.team.id,
      taskId,
      agentId,
      agentName,
      agentRole,
      question: questionText,
      context,
      options,
    };

    // Persist to QuestionStore if available
    if (this.questionStore) {
      const questionRecord: Question = {
        id: questionId,
        teamId: this.team.id,
        taskId,
        agentId,
        agentName,
        question: questionText,
        context,
        options,
        status: "pending",
        askedAt: new Date(),
        timeoutMs: this.userQuestionTimeoutMs > 0 ? this.userQuestionTimeoutMs : undefined,
      };
      this.questionStore.save(questionRecord);
    }

    // Foreground mode: invoke callback
    if (this.userInputCallback) {
      try {
        const answer = await this.withQuestionTimeout(
          this.userInputCallback(userQuestion),
          questionId,
          agentId,
        );

        if (answer !== null) {
          // Mark as answered in store
          if (this.questionStore) {
            this.questionStore.answer(questionId, answer);
          }
          this.emit({ type: "user_answer", questionId, answer });
          return JSON.stringify({
            success: true,
            answer,
            answeredBy: "user",
          });
        }
      } catch {
        // Timeout or callback error — fall through to timeout handling
      }

      // Timeout or null response
      if (this.questionStore) {
        this.questionStore.timeout(questionId);
      }
      this.emit({ type: "question_timeout", questionId, agentId });
      return JSON.stringify({
        success: true,
        answer:
          "No response from the user — proceed with your best judgment and note any assumptions you made.",
        answeredBy: "timeout",
      });
    }

    // Background mode: poll QuestionStore for answer
    if (this.questionStore) {
      const answer = await this.pollForAnswer(questionId, agentId);
      if (answer !== null) {
        this.emit({ type: "user_answer", questionId, answer });
        return JSON.stringify({
          success: true,
          answer,
          answeredBy: "user",
        });
      }

      // Poll timed out
      this.questionStore.timeout(questionId);
      this.emit({ type: "question_timeout", questionId, agentId });
      return JSON.stringify({
        success: true,
        answer:
          "No response from the user — proceed with your best judgment and note any assumptions you made.",
        answeredBy: "timeout",
      });
    }

    // No callback and no question store — agent must proceed on their own
    return JSON.stringify({
      success: true,
      answer:
        "User interaction is not available in this mode. Proceed with your best judgment and note any assumptions.",
      answeredBy: "unavailable",
    });
  }

  /**
   * Wrap a promise with optional timeout based on userQuestionTimeoutMs.
   */
  private async withQuestionTimeout(
    promise: Promise<string | null>,
    questionId: string,
    _agentId: string,
  ): Promise<string | null> {
    if (this.userQuestionTimeoutMs <= 0) {
      return promise;
    }

    return Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        setTimeout(
          () => reject(new Error(`Question ${questionId} timed out`)),
          this.userQuestionTimeoutMs,
        );
      }),
    ]);
  }

  private static readonly QUESTION_POLL_INTERVAL_MS = 2000;
  private static readonly QUESTION_MAX_POLL_INTERVAL_MS = 30000;

  /**
   * Poll the QuestionStore for an answer to a question.
   * Uses exponential backoff up to a max interval.
   */
  private async pollForAnswer(questionId: string, _agentId: string): Promise<string | null> {
    const startTime = Date.now();
    const timeoutMs = this.userQuestionTimeoutMs;
    let interval = Orchestrator.QUESTION_POLL_INTERVAL_MS;

    while (timeoutMs <= 0 || Date.now() - startTime < timeoutMs) {
      await new Promise((r) => setTimeout(r, interval));

      const question = this.questionStore?.get(questionId, { forceRefresh: true });
      if (!question) return null;

      if (question.status === "answered" && question.answer !== undefined) {
        return question.answer;
      }
      if (question.status === "skipped" || question.status === "timed_out") {
        return null;
      }

      // Exponential backoff
      interval = Math.min(interval * 1.5, Orchestrator.QUESTION_MAX_POLL_INTERVAL_MS);
    }

    return null;
  }

  // ── Plan ──────────────────────────────────────────────────────────────

  /**
   * Decomposes an objective into tasks via the manager agent.
   * @param objective - High-level goal to break down into actionable tasks
   * @returns Created tasks in pending status
   * @public
   */
  async plan(objective: string): Promise<Task[]> {
    this.log("Planning started", { objective });
    // Compress manager context if re-planning (prevents context accumulation)
    if (this.plannedTasks.length > 0) {
      await this.manager.prepareForReplan();
    }
    const tasks = await this.manager.decompose(objective);
    this.plannedTasks = tasks;
    this.persistAllPlannedTasks();
    this.emit({ type: "plan_created", tasks });
    this.log("Plan created", { taskCount: this.plannedTasks.length });
    return tasks;
  }

  async *streamPlan(objective: string): AsyncGenerator<StreamEvent> {
    // Stream the decomposition events to the caller
    yield* this.manager.streamDecompose(objective);

    // After streaming completes, persist tasks and emit event
    const tasks = this.taskBoard.listTasks().filter((t) => t.status === "pending");
    this.plannedTasks = tasks;
    this.persistAllPlannedTasks();
    this.emit({ type: "plan_created", tasks });
  }

  // ── Plan Approval / Rejection ─────────────────────────────────────────

  /** Approves all planned/pending tasks, transitioning them to approved status. @public */
  async approvePlan(): Promise<void> {
    // Use plannedTasks if available (same session as plan()),
    // otherwise fall back to all pending/planned tasks on the board (loaded from persistence)
    const tasksToApprove =
      this.plannedTasks.length > 0
        ? this.plannedTasks
        : this.taskBoard
            .listTasks()
            .filter((t) => t.status === "pending" || t.status === "planned");

    for (const task of tasksToApprove) {
      const current = this.taskBoard.getTask(task.id);
      if (current && current.status === "pending") {
        this.taskBoard.submitPlan(task.id, current.description);
        this.taskBoard.approve(task.id);
        this.persistTask(task.id);
      } else if (current && current.status === "planned") {
        this.taskBoard.approve(task.id);
        this.persistTask(task.id);
      }
    }
    this.emit({ type: "plan_approved" });
  }

  /**
   * Rejects all planned/pending tasks with the given reason.
   * @param reason - Explanation for rejecting the plan
   * @public
   */
  async rejectPlan(reason: string): Promise<void> {
    // Use plannedTasks if available, otherwise fall back to pending/planned tasks from persistence
    const tasksToReject =
      this.plannedTasks.length > 0
        ? this.plannedTasks
        : this.taskBoard
            .listTasks()
            .filter((t) => t.status === "pending" || t.status === "planned");

    for (const task of tasksToReject) {
      const current = this.taskBoard.getTask(task.id);
      if (current && (current.status === "pending" || current.status === "planned")) {
        this.taskBoard.reject(task.id, reason);
        this.persistTask(task.id);
      }
    }
    this.plannedTasks = [];
    this.emit({ type: "plan_rejected", reason });
  }

  // ── Individual Task Approval / Rejection ────────────────────────────

  /**
   * Approves a single task by ID, transitioning it from pending/planned to approved.
   * @param taskId - ID of the task to approve
   * @returns The updated task
   * @public
   */
  approveTask(taskId: string): Task {
    const task = this.taskBoard.getTask(taskId);
    if (!task) {
      throw new TaskNotFoundError(taskId);
    }
    // If pending, move through planned → approved
    if (task.status === "pending") {
      this.taskBoard.submitPlan(taskId, task.description);
      this.taskBoard.approve(taskId);
    } else if (task.status === "planned") {
      this.taskBoard.approve(taskId);
    } else {
      throw new InvalidTransitionError(task.status, "approved");
    }
    this.persistTask(taskId);
    const updated = this.taskBoard.getTaskOrThrow(taskId);
    this.emit({ type: "task_approved", taskId });
    return updated;
  }

  /**
   * Rejects a single task with a reason.
   * @param taskId - ID of the task to reject
   * @param reason - Explanation for rejection
   * @returns The updated task
   * @public
   */
  rejectTask(taskId: string, reason: string): Task {
    const task = this.taskBoard.getTask(taskId);
    if (!task) {
      throw new TaskNotFoundError(taskId);
    }
    this.taskBoard.reject(taskId, reason);
    this.persistTask(taskId);
    const updated = this.taskBoard.getTaskOrThrow(taskId);
    this.emit({ type: "task_rejected", taskId, reason });
    return updated;
  }

  // ── Execute ───────────────────────────────────────────────────────────

  /**
   * Executes all approved tasks with dependency ordering, retries, circuit breaking, and budget enforcement.
   * @returns Synthesized summary of completed work with per-task token usage breakdown
   * @public
   */
  async execute(): Promise<string> {
    this.log("Execution started", { taskCount: this.plannedTasks.length });
    // Assign tasks via the manager
    const approvedTasks = this.taskBoard.listTasks({ status: "approved" });
    if (approvedTasks.length > 0) {
      await this.manager.assignTasks(approvedTasks);
      // Persist assignment changes
      for (const task of approvedTasks) {
        this.persistTask(task.id);
      }
    }

    // Mark agents with tasks blocked by dependencies as waiting-on-agent
    this.updateAgentStatuses();

    // Run all approved tasks respecting dependencies
    let readyTasks = this.taskBoard.getReadyTasks();

    while (readyTasks.length > 0) {
      // Throttle concurrency: batch tasks if maxConcurrentTasks is set
      const maxConc = this.maxConcurrentTasks;
      const batches: Task[][] = [];
      if (maxConc > 0) {
        for (let i = 0; i < readyTasks.length; i += maxConc) {
          batches.push(readyTasks.slice(i, i + maxConc));
        }
      } else {
        batches.push(readyTasks);
      }

      for (const batch of batches) {
        const results: Promise<void>[] = batch.map(async (task) => {
          try {
            // Re-read task from disk to get latest state (cross-process safety)
            if (this.taskStore) {
              const freshTask = this.taskStore.get(task.id, { forceRefresh: true });
              if (freshTask) {
                this.taskBoard.importTask(freshTask);
              }
            }

            // Idempotency check: skip tasks with an existing executionId
            // (indicates a prior execution was in progress when interrupted)
            const current = this.taskBoard.getTaskOrThrow(task.id);
            if (current.executionId && current.status === "in_progress") {
              this.emit({
                type: "task_failed",
                taskId: task.id,
                error: `Skipped: task was already executing (executionId: ${current.executionId}). Reset to approved to retry.`,
              });
              return;
            }

            // Prevent concurrent execution of the same task
            if (this.executingTasks.has(task.id)) {
              return;
            }

            // Prevent same agent from running two tasks concurrently
            if (task.assignee && this.executingAgents.has(task.assignee)) {
              return;
            }

            this.executingTasks.add(task.id);
            if (task.assignee) {
              this.executingAgents.add(task.assignee);
            }

            // Atomically stamp executionId and transition to in_progress
            const executionId = nanoid();
            this.taskBoard.updateTask(task.id, { executionId });
            this.taskBoard.transition(task.id, "in_progress");
            this.persistTask(task.id);

            // Set agent to busy
            this.setAgentStatus(task.assignee, "busy", task.id);
            this.emit({ type: "task_started", taskId: task.id });

            const taskStartTime = Date.now();
            const result = await this.runTaskWithRetry(task.id);

            // Accumulate per-task token costs (safe: each task.id is unique in a batch)
            const taskTokenUsage = this.taskCosts.get(task.id) ?? {
              inputTokens: 0,
              outputTokens: 0,
            };
            if (result.usage) {
              taskTokenUsage.inputTokens += result.usage.inputTokens;
              taskTokenUsage.outputTokens += result.usage.outputTokens;
              this.taskCosts.set(task.id, taskTokenUsage);
            }

            const taskDurationMs = Date.now() - taskStartTime;
            this.logDebug("Task completed", {
              taskId: task.id,
              assignee: task.assignee,
              durationMs: taskDurationMs,
              inputTokens: result.usage?.inputTokens,
              outputTokens: result.usage?.outputTokens,
            });

            // Complete the task, routing through review if a reviewer agent exists
            const reviewer = this.team.members.find(
              (m) =>
                m.agent.role.title.toLowerCase().includes("reviewer") ||
                m.agent.role.domain.toLowerCase().includes("review"),
            );

            if (reviewer && task.assignee !== reviewer.agent.id) {
              // Route to review instead of completing directly
              this.taskBoard.transition(task.id, "review");
              this.persistTask(task.id);

              // Run reviewer agent on the result
              const reviewResult = await this.runReviewTask(
                task.id,
                result.response || "Task completed",
                reviewer.agent,
              );

              // Complete after review (persist token usage from execution)
              this.taskBoard.complete(
                task.id,
                reviewResult.response || result.response || "Task completed",
                taskTokenUsage,
              );
            } else {
              this.taskBoard.complete(task.id, result.response || "Task completed", taskTokenUsage);
            }
            this.persistTask(task.id);

            // Send unblock notifications to agents waiting on this task
            this.sendUnblockNotifications(task.id);

            // Set agent back to idle
            this.setAgentStatus(task.assignee, "idle");

            // Extract knowledge from completed task
            this.extractKnowledge(task, result.response || "");

            this.emit({
              type: "task_completed",
              taskId: task.id,
              result,
            });
            this.executingTasks.delete(task.id);
            if (task.assignee) {
              this.executingAgents.delete(task.assignee);
            }
          } catch (firstErr) {
            // Retry non-transient failures once at the orchestrator level
            // (runTaskWithRetry already handles transient API retries internally)
            const isTransient = firstErr instanceof Error && this.isTransientError(firstErr);
            let retrySucceeded = false;
            if (!isTransient) {
              try {
                this.logDebug("Retrying failed task (orchestrator-level retry)", {
                  taskId: task.id,
                  error: firstErr instanceof Error ? firstErr.message : String(firstErr),
                });
                // Reset task to approved so runTaskWithRetry can re-execute
                this.taskBoard.transition(task.id, "approved");
                this.taskBoard.updateTask(task.id, { executionId: undefined });
                this.taskBoard.transition(task.id, "in_progress");
                const retryExecutionId = nanoid();
                this.taskBoard.updateTask(task.id, { executionId: retryExecutionId });
                this.persistTask(task.id);

                const retryResult = await this.runTaskWithRetry(task.id);

                // Retry succeeded — complete the task
                const retryTokenUsage = this.taskCosts.get(task.id) ?? {
                  inputTokens: 0,
                  outputTokens: 0,
                };
                if (retryResult.usage) {
                  retryTokenUsage.inputTokens += retryResult.usage.inputTokens;
                  retryTokenUsage.outputTokens += retryResult.usage.outputTokens;
                  this.taskCosts.set(task.id, retryTokenUsage);
                }
                this.taskBoard.complete(
                  task.id,
                  retryResult.response || "Task completed (after retry)",
                  retryTokenUsage,
                );
                this.persistTask(task.id);
                this.sendUnblockNotifications(task.id);
                this.setAgentStatus(task.assignee, "idle");
                this.emit({ type: "task_completed", taskId: task.id, result: retryResult });
                retrySucceeded = true;
              } catch {
                // Retry also failed — fall through to cascade rejection below
              }
            }

            this.executingTasks.delete(task.id);
            if (task.assignee) {
              this.executingAgents.delete(task.assignee);
            }

            if (retrySucceeded) return;

            // Final failure — cascade-reject this task and all transitive dependents
            const errorMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
            const taskState = this.taskBoard.getTask(task.id);
            if (taskState && taskState.status !== "rejected" && taskState.status !== "completed") {
              const cascaded = this.taskBoard.rejectWithCascade(task.id, errorMsg);
              for (const rejected of cascaded) {
                this.persistTask(rejected.id);
              }
            }

            this.setAgentStatus(task.assignee, "blocked", errorMsg);

            this.emit({
              type: "task_failed",
              taskId: task.id,
              error: errorMsg,
            });
          }
        });

        await Promise.all(results);
      }

      // Execute any conversations queued during this batch
      await this.executePendingConversations();

      // Update statuses for agents waiting on dependencies
      this.updateAgentStatuses();

      // Check for newly ready tasks
      readyTasks = this.taskBoard.getReadyTasks();
    }

    // Mark agents with pending/planned tasks as waiting-on-user (needs approval)
    this.updateAgentStatuses();

    // Synthesize results
    const completedTasks = this.taskBoard.listTasks({
      status: "completed",
    });
    let summary = await this.manager.synthesize(completedTasks);

    // Append per-task cost breakdown if any costs were recorded
    if (this.taskCosts.size > 0) {
      const pricing = this.defaultModel
        ? resolveModelPricing(this.defaultModel, this.modelPricing)
        : null;

      const costLines = Array.from(this.taskCosts.entries()).map(([id, cost]) => {
        let line = `  ${id}: ${cost.inputTokens} input / ${cost.outputTokens} output`;
        if (pricing) {
          const estimate = calculateCost(cost.inputTokens, cost.outputTokens, pricing);
          line += ` (~$${estimate.totalCost.toFixed(4)})`;
        }
        return line;
      });
      const totalInput = Array.from(this.taskCosts.values()).reduce((s, c) => s + c.inputTokens, 0);
      const totalOutput = Array.from(this.taskCosts.values()).reduce(
        (s, c) => s + c.outputTokens,
        0,
      );
      let totalLine = `  Total: ${totalInput} input / ${totalOutput} output`;
      if (pricing) {
        const totalEstimate = calculateCost(totalInput, totalOutput, pricing);
        totalLine += ` (~$${totalEstimate.totalCost.toFixed(4)})`;
      }
      summary += `\n\nToken usage per task:\n${costLines.join("\n")}\n${totalLine}`;
      if (pricing) {
        summary += `\n  (Dollar estimates are approximate — verify on your provider's billing dashboard)`;
      }
    }

    this.log("Execution completed", { completedTaskCount: completedTasks.length });
    this.emit({ type: "execution_complete", summary });
    return summary;
  }

  // ── Agent Status Helpers ──────────────────────────────────────────────

  private setAgentStatus(agentId: string | undefined, status: string, waitingOn?: string): void {
    if (!agentId) return;
    this.emit({ type: "agent_status_changed", agentId, status, waitingOn });
  }

  /**
   * Compute agent statuses based on current task board state.
   * - waiting-on-user: agent has tasks in pending/planned state (needs user approval)
   * - waiting-on-agent: agent has approved tasks blocked by unfinished dependencies
   * - blocked: agent has a failed/rejected task
   * - busy: agent has an in_progress task
   * - idle: no actionable tasks
   */
  private computeAgentStatuses(): Map<
    string,
    { status: string; waitingOn?: string; currentTask?: string }
  > {
    const statuses = new Map<
      string,
      { status: string; waitingOn?: string; currentTask?: string }
    >();
    const allTasks = this.taskBoard.listTasks();

    for (const member of this.team.members) {
      const agentId = member.agent.id;
      const agentTasks = allTasks.filter((t) => t.assignee === agentId);

      if (agentTasks.length === 0) {
        statuses.set(agentId, { status: "idle" });
        continue;
      }

      // Check for in-progress tasks (busy)
      const inProgress = agentTasks.find((t) => t.status === "in_progress");
      if (inProgress) {
        statuses.set(agentId, { status: "busy", currentTask: inProgress.title });
        continue;
      }

      // Check for tasks blocked by unfinished dependencies (waiting-on-agent)
      const blockedByDep = agentTasks.find((t) => {
        if (t.status !== "approved") return false;
        if (t.dependencies.length === 0) return false;
        return t.dependencies.some((depId) => {
          const dep = this.taskBoard.getTask(depId);
          return dep && dep.status !== "completed";
        });
      });
      if (blockedByDep) {
        const blockingDepId = blockedByDep.dependencies.find((depId) => {
          const dep = this.taskBoard.getTask(depId);
          return dep && dep.status !== "completed";
        });
        const blockingTask = blockingDepId ? this.taskBoard.getTask(blockingDepId) : undefined;
        statuses.set(agentId, {
          status: "waiting-on-agent",
          waitingOn: blockingTask?.assignee ?? "unknown",
          currentTask: blockedByDep.title,
        });
        continue;
      }

      // Check for tasks needing user approval (waiting-on-user)
      const needsApproval = agentTasks.find(
        (t) => t.status === "pending" || t.status === "planned",
      );
      if (needsApproval) {
        statuses.set(agentId, {
          status: "waiting-on-user",
          waitingOn: "approval needed",
          currentTask: needsApproval.title,
        });
        continue;
      }

      // Check for tasks in review (waiting-on-user for review)
      const inReview = agentTasks.find((t) => t.status === "review");
      if (inReview) {
        statuses.set(agentId, {
          status: "waiting-on-user",
          waitingOn: "review needed",
          currentTask: inReview.title,
        });
        continue;
      }

      // Default to idle
      statuses.set(agentId, { status: "idle" });
    }

    return statuses;
  }

  /**
   * Compute and emit agent statuses based on current task board state.
   */
  private updateAgentStatuses(): void {
    const statuses = this.computeAgentStatuses();
    for (const [agentId, entry] of statuses) {
      this.setAgentStatus(agentId, entry.status, entry.waitingOn);
    }
  }

  /**
   * Computes current status of all agents based on task board state.
   * Returns idle, busy, waiting-on-user, waiting-on-agent, or blocked for each agent.
   * @returns Map of agent ID to status info
   * @public
   */
  getAgentStatuses(): Map<string, { status: string; waitingOn?: string; currentTask?: string }> {
    const statuses = this.computeAgentStatuses();

    // Manager status
    statuses.set(this.team.manager.id, { status: "active" });

    return statuses;
  }

  // ── Run Single Task ───────────────────────────────────────────────────

  async runTask(taskId: string): Promise<AgentRunResult> {
    const task = this.taskBoard.getTaskOrThrow(taskId);
    const assigneeId = task.assignee;

    // Find the agent definition for the assignee
    let agentDef = this.team.members.find((m) => m.agent.id === assigneeId)?.agent;

    // Fall back to manager if no assignee or agent not found
    if (!agentDef) {
      agentDef = this.team.manager;
    }

    // Get or create session for this agent
    let sessionId = this.ensureAgentSession(agentDef);

    // Check task description for prompt injection (detection only, non-blocking)
    this.injectionDetector.checkTaskDescription(task.description);

    // Inject knowledge context
    const knowledgeContext = this.buildKnowledgeContext(task);

    // Inject unread messages for this agent (cap at 20 most recent)
    const messageContext = this.buildMessageContext(agentDef.id);

    // Inject waiting awareness context
    const waitingContext = this.buildWaitingContext(agentDef.id, task);

    // Inject collaboration context (teammate info + tool guidance)
    const collaborationContext = this.buildCollaborationContext(agentDef.id);

    // Inject user interaction context (ask_user tool guidance)
    const userInteractionContext = this.buildUserInteractionContext();

    const prompt = `Execute the following task:

<task>
<title>${escapePromptContent(task.title)}</title>
<description>${escapePromptContent(task.description)}</description>
<priority>${task.priority ?? "medium"}</priority>
</task>
${knowledgeContext}${messageContext}${waitingContext}${collaborationContext}${userInteractionContext}
Provide a detailed result of your work.`;

    // Audit the agent interaction
    this.auditAgentInteraction(agentDef.id, "runTask", {
      taskId,
      taskTitle: task.title,
    });

    // Get tool definitions filtered by agent's configured tool list
    const tools = this.getToolsForAgent(agentDef);

    // Reset per-agent message counter for this task execution
    this.agentMessageCounts.set(agentDef.id, 0);
    // Reset per-agent question counter for this task execution
    this.agentQuestionCounts.set(agentDef.id, 0);
    // Track current task for this agent (used by ask_user handler)
    this.currentAgentTask.set(agentDef.id, taskId);

    // Track per-task token usage for cap enforcement
    const taskTokensBefore = this.tokenTracker?.totalTokens ?? 0;

    // Helper to recover session if it was lost
    const recoverSession = (): string => {
      this.agentSessions.delete(agentDef!.id);
      const newId = this.ensureAgentSession(agentDef!);
      logger.warn("Recovered lost agent session", {
        agentId: agentDef!.id,
        oldSessionId: sessionId,
        newSessionId: newId,
      });
      return newId;
    };

    // Execute with tool loop (session-resilient)
    let result: AgentRunResult;
    try {
      result = await this.executor.run(sessionId, prompt, tools.length > 0 ? tools : undefined);
    } catch (err) {
      if (err instanceof Error && err.message.includes("not found")) {
        sessionId = recoverSession();
        result = await this.executor.run(sessionId, prompt, tools.length > 0 ? tools : undefined);
      } else {
        throw err;
      }
    }
    result = await this.validateToolCalls(result, agentDef.id);

    // Tool execution loop: if the AI returned tool calls, execute them and continue
    let iterations = 0;
    while (result.toolCalls.length > 0 && iterations < 10) {
      iterations++;

      // Budget re-check after each API call
      if (this.tokenTracker?.isOverBudget()) {
        const used = this.tokenTracker.totalTokens;
        const budget = this.tokenTracker.getBudget()!;
        throw new BudgetExceededError(budget, used);
      }

      // Per-task token cap check
      if (this.maxTokensPerTask > 0 && this.tokenTracker) {
        const taskTokens = this.tokenTracker.totalTokens - taskTokensBefore;
        if (taskTokens >= this.maxTokensPerTask) {
          throw new BudgetExceededError(this.maxTokensPerTask, taskTokens);
        }
      }

      const toolResults: string[] = [];
      for (const call of result.toolCalls) {
        // Try communication tools first
        const commResult = await this.handleAgentCommTool(agentDef.id, call.name, call.input);
        if (commResult !== null) {
          toolResults.push(`Tool ${call.name} (id: ${call.id}): ${commResult}`);
        } else if (this.toolExecutor?.isBuiltinTool(call.name)) {
          const toolResult = await this.toolExecutor.execute(agentDef.id, call.name, call.input);
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${toolResult.success ? toolResult.output : `Error: ${toolResult.error}`}`,
          );
        }
      }

      if (toolResults.length === 0) break;

      // Send tool results back to the agent (session-resilient)
      try {
        result = await this.executor.run(
          sessionId,
          toolResults.join("\n\n"),
          tools.length > 0 ? tools : undefined,
        );
      } catch (err) {
        if (err instanceof Error && err.message.includes("not found")) {
          sessionId = recoverSession();
          result = await this.executor.run(
            sessionId,
            toolResults.join("\n\n"),
            tools.length > 0 ? tools : undefined,
          );
        } else {
          throw err;
        }
      }
      result = await this.validateToolCalls(result, agentDef.id);
    }

    // Attach artifacts from tool executor
    if (this.toolExecutor) {
      result.artifacts = this.toolExecutor.getAndClearArtifacts();
    }

    // Clean up current task tracking
    this.currentAgentTask.delete(agentDef.id);

    return result;
  }

  async *streamRunTask(taskId: string): AsyncGenerator<StreamEvent> {
    const task = this.taskBoard.getTaskOrThrow(taskId);
    const assigneeId = task.assignee;

    // Find the agent definition for the assignee
    let agentDef = this.team.members.find((m) => m.agent.id === assigneeId)?.agent;

    // Fall back to manager if no assignee or agent not found
    if (!agentDef) {
      agentDef = this.team.manager;
    }

    // Get or create session for this agent
    const sessionId = this.ensureAgentSession(agentDef);

    // Inject all contexts (matching runTask)
    const knowledgeContext = this.buildKnowledgeContext(task);
    const messageContext = this.buildMessageContext(agentDef.id);
    const waitingContext = this.buildWaitingContext(agentDef.id, task);
    const collaborationContext = this.buildCollaborationContext(agentDef.id);
    const userInteractionContext = this.buildUserInteractionContext();

    const prompt = `Execute the following task:

<task>
<title>${escapePromptContent(task.title)}</title>
<description>${escapePromptContent(task.description)}</description>
<priority>${task.priority ?? "medium"}</priority>
</task>
${knowledgeContext}${messageContext}${waitingContext}${collaborationContext}${userInteractionContext}
Provide a detailed result of your work.`;

    // Audit the agent interaction
    this.auditAgentInteraction(agentDef.id, "streamRunTask", {
      taskId,
      taskTitle: task.title,
    });

    // Get tools filtered by agent's configured tool list
    const tools = this.getToolsForAgent(agentDef);
    const toolsOrUndef = tools.length > 0 ? tools : undefined;

    // Reset per-agent counters for this task execution
    this.agentMessageCounts.set(agentDef.id, 0);
    this.agentQuestionCounts.set(agentDef.id, 0);
    this.currentAgentTask.set(agentDef.id, taskId);

    // Track per-task token usage
    const taskTokensBefore = this.tokenTracker?.totalTokens ?? 0;

    // Collect tool calls during streaming
    let currentToolCalls: Array<{
      id: string;
      name: string;
      input: Record<string, unknown>;
    }> = [];

    // First round — stream events and collect tool calls
    for await (const event of this.executor.stream(sessionId, prompt, toolsOrUndef)) {
      if (event.type === "tool_use") {
        currentToolCalls.push({ id: event.id, name: event.name, input: event.input });
      }
      yield event;
    }

    // Multi-turn tool execution loop (bounded, matching runTask)
    let iterations = 0;
    while (currentToolCalls.length > 0 && iterations < 10) {
      iterations++;

      // Budget re-check after each API call
      if (this.tokenTracker?.isOverBudget()) {
        const used = this.tokenTracker.totalTokens;
        const budget = this.tokenTracker.getBudget()!;
        throw new BudgetExceededError(budget, used);
      }

      // Per-task token cap check
      if (this.maxTokensPerTask > 0 && this.tokenTracker) {
        const taskTokens = this.tokenTracker.totalTokens - taskTokensBefore;
        if (taskTokens >= this.maxTokensPerTask) {
          throw new BudgetExceededError(this.maxTokensPerTask, taskTokens);
        }
      }

      const toolResults: string[] = [];
      for (const call of currentToolCalls) {
        // Try communication tools first
        const commResult = await this.handleAgentCommTool(agentDef!.id, call.name, call.input);
        if (commResult !== null) {
          toolResults.push(`Tool ${call.name} (id: ${call.id}): ${commResult}`);
        } else if (this.toolExecutor?.isBuiltinTool(call.name)) {
          const toolResult = await this.toolExecutor.execute(agentDef!.id, call.name, call.input);
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${toolResult.success ? toolResult.output : `Error: ${toolResult.error}`}`,
          );
        }
      }

      if (toolResults.length === 0) break;

      // Send tool results back and collect next round of tool calls
      currentToolCalls = [];
      for await (const event of this.executor.stream(
        sessionId,
        toolResults.join("\n\n"),
        toolsOrUndef,
      )) {
        if (event.type === "tool_use") {
          currentToolCalls.push({ id: event.id, name: event.name, input: event.input });
        }
        yield event;
      }
    }

    // Clean up current task tracking
    this.currentAgentTask.delete(agentDef.id);
  }

  // ── Chat with Agent ───────────────────────────────────────────────────

  async chatWithAgent(agentId: string, message: string): Promise<string> {
    const member = this.team.members.find((m) => m.agent.id === agentId);
    if (!member) {
      throw new AgentNotFoundError(agentId);
    }

    let sessionId = this.chatSessions.get(agentId);
    const isNewSession = !sessionId;
    sessionId = this.ensureChatSession(member.agent);

    // Audit the agent interaction
    this.auditAgentInteraction(agentId, "chat", {
      messageLength: message.length,
    });

    // Inject team + task context on first interaction so the agent knows its team and work
    let prompt = message;
    if (isNewSession) {
      const taskContext = this.buildTaskContext(agentId);
      const taskExecutionContext = this.buildTaskExecutionContext(agentId);
      const messageContext = this.buildMessageContext(agentId);
      const collaborationContext = this.buildCollaborationContext(agentId);
      const userInteractionContext = this.buildUserInteractionContext();
      const chatGuidance = `\n[Chat mode] The VP/Director is chatting with you directly. Respond conversationally and helpfully — this is a conversation, not a task assignment. You have access to file and terminal tools — use them when the user asks you to read files, write code, run commands, or perform actions. For general questions and discussion, just respond in natural language.\n`;
      const context = `${taskContext}${taskExecutionContext}${messageContext}${collaborationContext}${userInteractionContext}`;
      if (context.trim()) {
        prompt = `${context}${chatGuidance}\n${message}`;
      } else {
        prompt = `${chatGuidance}\n${message}`;
      }
    }

    // Get tools filtered by agent's configured tool list
    const tools = this.getToolsForAgent(member.agent);
    const toolsOrUndef = tools.length > 0 ? tools : undefined;

    let result = await this.executor.run(sessionId, prompt, toolsOrUndef);
    result = await this.validateToolCalls(result, agentId);

    // Tool execution loop (bounded)
    let iterations = 0;
    while (result.toolCalls.length > 0 && iterations < 10) {
      iterations++;

      if (this.tokenTracker?.isOverBudget()) {
        break;
      }

      const toolResults: string[] = [];
      for (const call of result.toolCalls) {
        const commResult = await this.handleAgentCommTool(agentId, call.name, call.input);
        if (commResult !== null) {
          toolResults.push(`Tool ${call.name} (id: ${call.id}): ${commResult}`);
        } else if (this.toolExecutor?.isBuiltinTool(call.name)) {
          const toolResult = await this.toolExecutor.execute(agentId, call.name, call.input);
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${toolResult.success ? toolResult.output : `Error: ${toolResult.error}`}`,
          );
        }
      }

      if (toolResults.length === 0) break;

      result = await this.executor.run(sessionId, toolResults.join("\n\n"), toolsOrUndef);
      result = await this.validateToolCalls(result, agentId);
    }

    // Strip any residual <tool_call> XML tags the model may have emitted as text
    return stripToolCallTags(result.response);
  }

  async *streamChatWithAgent(agentId: string, message: string): AsyncGenerator<StreamEvent> {
    const member = this.team.members.find((m) => m.agent.id === agentId);
    if (!member) {
      throw new AgentNotFoundError(agentId);
    }

    let sessionId = this.chatSessions.get(agentId);
    const isNewSession = !sessionId;
    sessionId = this.ensureChatSession(member.agent);

    // Inject team + task context on first interaction
    let prompt = message;
    if (isNewSession) {
      const taskContext = this.buildTaskContext(agentId);
      const taskExecutionContext = this.buildTaskExecutionContext(agentId);
      const messageContext = this.buildMessageContext(agentId);
      const collaborationContext = this.buildCollaborationContext(agentId);
      const userInteractionContext = this.buildUserInteractionContext();
      const chatGuidance = `\n[Chat mode] The VP/Director is chatting with you directly. Respond conversationally and helpfully — this is a conversation, not a task assignment. You have access to file and terminal tools — use them when the user asks you to read files, write code, run commands, or perform actions. For general questions and discussion, just respond in natural language.\n`;
      const context = `${taskContext}${taskExecutionContext}${messageContext}${collaborationContext}${userInteractionContext}`;
      if (context.trim()) {
        prompt = `${context}${chatGuidance}\n${message}`;
      } else {
        prompt = `${chatGuidance}\n${message}`;
      }
    }

    // Get tools filtered by agent's configured tool list
    const tools = this.getToolsForAgent(member.agent);
    const toolsOrUndef = tools.length > 0 ? tools : undefined;

    // Collect tool calls during streaming
    let currentToolCalls: Array<{
      id: string;
      name: string;
      input: Record<string, unknown>;
    }> = [];

    for await (const event of filterStreamToolCallXml(
      this.executor.stream(sessionId, prompt, toolsOrUndef),
    )) {
      if (event.type === "tool_use") {
        currentToolCalls.push({ id: event.id, name: event.name, input: event.input });
      }
      yield event;
    }

    // Multi-turn tool execution loop (bounded)
    let iterations = 0;
    while (currentToolCalls.length > 0 && iterations < 10) {
      iterations++;

      if (this.tokenTracker?.isOverBudget()) break;

      const toolResults: string[] = [];
      for (const call of currentToolCalls) {
        const commResult = await this.handleAgentCommTool(agentId, call.name, call.input);
        if (commResult !== null) {
          toolResults.push(`Tool ${call.name} (id: ${call.id}): ${commResult}`);
        } else if (this.toolExecutor?.isBuiltinTool(call.name)) {
          const toolResult = await this.toolExecutor.execute(agentId, call.name, call.input);
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${toolResult.success ? toolResult.output : `Error: ${toolResult.error}`}`,
          );
        }
      }

      if (toolResults.length === 0) break;

      currentToolCalls = [];
      for await (const event of filterStreamToolCallXml(
        this.executor.stream(sessionId, toolResults.join("\n\n"), toolsOrUndef),
      )) {
        if (event.type === "tool_use") {
          currentToolCalls.push({ id: event.id, name: event.name, input: event.input });
        }
        yield event;
      }
    }
  }

  // ── Chat with Manager ──────────────────────────────────────────────────

  /**
   * Sends a message to the manager agent for interactive conversation.
   * @param message - User message to send
   * @returns The manager's response
   * @public
   */
  async chatWithManager(message: string): Promise<string> {
    const guidedMessage = this.prependChatGuidance(message);
    return this.manager.chat(guidedMessage);
  }

  async *streamChatWithManager(message: string): AsyncGenerator<StreamEvent> {
    const guidedMessage = this.prependChatGuidance(message);
    yield* filterStreamToolCallXml(this.manager.streamChat(guidedMessage));
  }

  private prependChatGuidance(message: string): string {
    return `[Chat mode] Respond in natural language as a conversational partner. Only use tools if the user explicitly asks you to perform an action (e.g. create tasks, check status). For general questions, discussion, or advice — just respond directly without tool calls.\n\n${message}`;
  }

  // ── Event System ──────────────────────────────────────────────────────

  subscribe(listener: (event: OrchestratorEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: OrchestratorEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  // ── Review ────────────────────────────────────────────────────────────

  private static readonly REVIEW_TOOL_NAMES = new Set([
    "read_file",
    "list_directory",
    "run_command",
  ]);

  private async runReviewTask(
    taskId: string,
    workOutput: string,
    reviewerAgent: AgentDefinition,
  ): Promise<AgentRunResult> {
    // Budget check before review API call
    if (this.tokenTracker?.isOverBudget()) {
      const used = this.tokenTracker.totalTokens;
      const budget = this.tokenTracker.getBudget()!;
      throw new BudgetExceededError(budget, used);
    }

    const sessionId = this.ensureAgentSession(reviewerAgent);

    const task = this.taskBoard.getTaskOrThrow(taskId);
    const prompt = `Review the following completed work:

Task: ${task.title}
Description: ${task.description}

Work output:
${workOutput}

You have access to read_file, list_directory, and run_command tools to verify the work. Use them to inspect the actual files and run tests if appropriate. Provide your review: note any issues, suggest improvements, and give an overall assessment.`;

    // Give reviewers read-only tools + run_command for test verification,
    // also filtered by the reviewer agent's configured tool list
    const agentTools = this.getToolsForAgent(reviewerAgent);
    const reviewTools = agentTools.filter((t) => Orchestrator.REVIEW_TOOL_NAMES.has(t.name));
    const tools = reviewTools.length > 0 ? reviewTools : undefined;

    let result = await this.executor.run(sessionId, prompt, tools);

    // Tool execution loop for reviewers (bounded)
    let iterations = 0;
    while (result.toolCalls.length > 0 && iterations < 10) {
      iterations++;

      if (this.tokenTracker?.isOverBudget()) break;

      const toolResults: string[] = [];
      for (const call of result.toolCalls) {
        if (this.toolExecutor?.isBuiltinTool(call.name)) {
          const toolResult = await this.toolExecutor.execute(
            reviewerAgent.id,
            call.name,
            call.input,
          );
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${toolResult.success ? toolResult.output : `Error: ${toolResult.error}`}`,
          );
        }
      }

      if (toolResults.length === 0) break;

      result = await this.executor.run(sessionId, toolResults.join("\n\n"), tools);
    }

    return result;
  }

  // ── Accessors ─────────────────────────────────────────────────────────

  getTaskBoard(): TaskBoard {
    return this.taskBoard;
  }

  getMessageBus(): MessageBus {
    return this.messageBus;
  }

  getScratchpad(): Scratchpad {
    return this.scratchpad;
  }

  getTeam(): TeamConfig {
    return this.team;
  }

  listAllTasks(): Task[] {
    return this.taskBoard.listTasks();
  }

  getExecutor(): AgentExecutor {
    return this.executor;
  }

  getConversationManager(): ConversationManager {
    return this.conversationManager;
  }

  /** Get per-task token usage costs accumulated during execute(). */
  getTaskCosts(): Map<string, TokenCount> {
    return this.taskCosts;
  }

  /**
   * Execute any pending conversations that were queued by start_conversation tool calls.
   * Runs conversations in parallel, bounded by maxConcurrentTasks.
   * @returns Array of completed conversation IDs
   */
  async executePendingConversations(): Promise<string[]> {
    if (this.pendingConversations.length === 0 || !this.conversationExecutor) {
      return [];
    }

    const pending = [...this.pendingConversations];
    this.pendingConversations = [];

    const completedIds: string[] = [];

    // Run conversations in parallel, respecting maxConcurrentTasks
    const maxConc = this.maxConcurrentTasks > 0 ? this.maxConcurrentTasks : pending.length;
    for (let i = 0; i < pending.length; i += maxConc) {
      const batch = pending.slice(i, i + maxConc);
      await Promise.all(
        batch.map(async ({ conversationId, initiator, participant }) => {
          try {
            await this.conversationExecutor!.executeConversation(
              conversationId,
              initiator,
              participant,
            );
            completedIds.push(conversationId);
          } catch (err) {
            logger.warn("Conversation execution failed", {
              conversationId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }),
      );
    }

    return completedIds;
  }

  /** Get injection detection statistics. */
  getInjectionDetectionStats(): {
    totalChecks: number;
    detectionsCount: number;
    detectionsBySource: Record<string, number>;
  } {
    return this.injectionDetector.getStats();
  }
}
