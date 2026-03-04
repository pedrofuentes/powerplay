import type { TeamConfig } from "../team/types.js";
import type { Task } from "../tasks/types.js";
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
import type { SecurityManager } from "../security/manager.js";
import { logger } from "../logger.js";
import { BuiltinToolExecutor } from "./tools/builtin.js";
import type { TokenTracker } from "./token-tracker.js";
import { resolveModelPricing, calculateCost, type ModelPricing } from "./model-pricing.js";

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
  | { type: "agent_status_changed"; agentId: string; status: string; waitingOn?: string };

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
  private context: ExecutionContext;
  private listeners: Set<(event: OrchestratorEvent) => void> = new Set();
  private plannedTasks: Task[] = [];
  private agentSessions: Map<string, string> = new Map(); // agentId -> sessionId
  private taskStore?: TaskStore;
  private knowledgeStore?: KnowledgeStore;
  private directiveStore?: DirectiveStore;
  private securityManager?: SecurityManager;
  private toolExecutor?: BuiltinToolExecutor;
  private taskCosts: Map<string, { inputTokens: number; outputTokens: number }> = new Map();
  private executingTasks: Set<string> = new Set();
  private tokenTracker?: TokenTracker;
  private defaultModel?: string;
  private modelPricing?: Record<string, ModelPricing>;
  private correlationId: string = nanoid();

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
      this.maxManagerIterations = 20;
      this.maxTasksPerPlan = 25;
      this.maxTokensPerTask = 100_000;
      this.maxConcurrentTasks = 5;
      this.maxMessagesPerAgentPerTask = 10;
      this.maxSessionResumeTokens = 50_000;
      this.circuitBreakerThreshold = 5;
      this.maxDiskUsageMB = 500;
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
      this.maxManagerIterations = options.maxManagerIterations ?? 20;
      this.maxTasksPerPlan = options.maxTasksPerPlan ?? 25;
      this.maxTokensPerTask = options.maxTokensPerTask ?? 100_000;
      this.maxConcurrentTasks = options.maxConcurrentTasks ?? 5;
      this.maxMessagesPerAgentPerTask = options.maxMessagesPerAgentPerTask ?? 10;
      this.maxSessionResumeTokens = options.maxSessionResumeTokens ?? 50_000;
      this.circuitBreakerThreshold = options.circuitBreakerThreshold ?? 5;
      this.maxDiskUsageMB = options.maxDiskUsageMB ?? 500;
      this.circuitBreaker = new CircuitBreaker({ threshold: this.circuitBreakerThreshold });

      // Initialize builtin tool executor if working directory is provided
      if (options.workingDirectory) {
        this.toolExecutor = new BuiltinToolExecutor({
          workingDirectory: options.workingDirectory,
          securityManager: options.securityManager,
          maxDiskUsageMB: this.maxDiskUsageMB,
        });
      }
    }

    this.team = team;
    this.tokenTracker = resolvedTokenTracker;
    this.taskBoard = new TaskBoard();
    this.messageBus = new MessageBus();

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

      this._executorOptions = executorOptions;
    }

    this.context = {
      taskBoard: this.taskBoard,
      messageBus: this.messageBus,
      teamId: team.id,
      members: team.members.map((m) => m.agent),
    };

    // If a task store is provided, load existing tasks into the board
    if (this.taskStore) {
      this.loadTasksFromStore();
    }

    // Resume existing sessions for team agents
    if (sessionStore) {
      this.resumeAgentSessions(sessionStore);
    }

    // Warn about any unlimited caps
    this.warnUnlimitedCaps();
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
        // Use the most recent active session
        const latest = sessions.sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        )[0];
        if (latest.status === "active" || latest.status === "paused") {
          this.agentSessions.set(agent.id, latest.id);
        }
      }
    }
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

  // ── Plan ──────────────────────────────────────────────────────────────

  /** Prepends team directives to the objective when any exist. */
  private prependDirectives(objective: string): string {
    const directives = this.directiveStore?.listByTeam(this.team.id) ?? [];
    if (directives.length > 0) {
      const directiveText = directives.map((d) => `- ${d.content}`).join("\n");
      return `Team Directives (always follow these):\n${directiveText}\n\nObjective: ${objective}`;
    }
    return objective;
  }

  /**
   * Decomposes an objective into tasks via the manager agent.
   * @param objective - High-level goal to break down into actionable tasks
   * @returns Created tasks in pending status
   * @public
   */
  async plan(objective: string): Promise<Task[]> {
    this.log("Planning started", { objective });
    objective = this.prependDirectives(objective);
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
    objective = this.prependDirectives(objective);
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
            this.executingTasks.add(task.id);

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

            // Accumulate per-task token costs
            if (result.usage) {
              const existing = this.taskCosts.get(task.id) ?? { inputTokens: 0, outputTokens: 0 };
              existing.inputTokens += result.usage.inputTokens;
              existing.outputTokens += result.usage.outputTokens;
              this.taskCosts.set(task.id, existing);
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

              // Complete after review
              this.taskBoard.complete(
                task.id,
                reviewResult.response || result.response || "Task completed",
              );
            } else {
              this.taskBoard.complete(task.id, result.response || "Task completed");
            }
            this.persistTask(task.id);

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
          } catch (err) {
            const errorMsg = err instanceof Error ? err.message : String(err);
            this.taskBoard.reject(task.id, errorMsg);
            this.persistTask(task.id);

            // Set agent to blocked on failure
            this.setAgentStatus(task.assignee, "blocked", errorMsg);

            this.emit({
              type: "task_failed",
              taskId: task.id,
              error: errorMsg,
            });
            this.executingTasks.delete(task.id);
          }
        });

        await Promise.all(results);
      }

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
    let sessionId = this.agentSessions.get(agentDef.id);
    if (!sessionId) {
      const session = this.executor.createSession(agentDef);
      sessionId = session.id;
      this.agentSessions.set(agentDef.id, sessionId);
    }

    // Inject knowledge context
    const knowledgeContext = this.buildKnowledgeContext(task);

    const prompt = `Execute the following task:

Title: ${task.title}
Description: ${task.description}
Priority: ${task.priority ?? "medium"}
${knowledgeContext}
Provide a detailed result of your work.`;

    // Audit the agent interaction
    this.auditAgentInteraction(agentDef.id, "runTask", {
      taskId,
      taskTitle: task.title,
    });

    // Get tool definitions if executor is configured
    const tools = this.toolExecutor?.getToolDefinitions();

    // Track per-task token usage for cap enforcement
    const taskTokensBefore = this.tokenTracker?.totalTokens ?? 0;

    // Execute with tool loop
    let result = await this.executor.run(sessionId, prompt, tools);
    result = await this.validateToolCalls(result, agentDef.id);

    // Tool execution loop: if the AI returned tool calls, execute them and continue
    let iterations = 0;
    while (result.toolCalls.length > 0 && this.toolExecutor && iterations < 10) {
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
        if (this.toolExecutor.isBuiltinTool(call.name)) {
          const toolResult = await this.toolExecutor.execute(agentDef.id, call.name, call.input);
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${toolResult.success ? toolResult.output : `Error: ${toolResult.error}`}`,
          );
        }
      }

      if (toolResults.length === 0) break;

      // Send tool results back to the agent
      result = await this.executor.run(sessionId, toolResults.join("\n\n"), tools);
      result = await this.validateToolCalls(result, agentDef.id);
    }

    // Attach artifacts from tool executor
    if (this.toolExecutor) {
      result.artifacts = this.toolExecutor.getAndClearArtifacts();
    }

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
    let sessionId = this.agentSessions.get(agentDef.id);
    if (!sessionId) {
      const session = this.executor.createSession(agentDef);
      sessionId = session.id;
      this.agentSessions.set(agentDef.id, sessionId);
    }

    // Inject knowledge context
    const knowledgeContext = this.buildKnowledgeContext(task);

    const prompt = `Execute the following task:

Title: ${task.title}
Description: ${task.description}
Priority: ${task.priority ?? "medium"}
${knowledgeContext}
Provide a detailed result of your work.`;

    yield* this.executor.stream(sessionId, prompt);
  }

  // ── Chat with Agent ───────────────────────────────────────────────────

  async chatWithAgent(agentId: string, message: string): Promise<string> {
    const member = this.team.members.find((m) => m.agent.id === agentId);
    if (!member) {
      throw new AgentNotFoundError(agentId);
    }

    let sessionId = this.agentSessions.get(agentId);
    if (!sessionId) {
      const session = this.executor.createSession(member.agent);
      sessionId = session.id;
      this.agentSessions.set(agentId, sessionId);
    }

    // Audit the agent interaction
    this.auditAgentInteraction(agentId, "chat", {
      messageLength: message.length,
    });

    const result = await this.executor.run(sessionId, message);

    // Validate any tool calls in the response
    const validatedResult = await this.validateToolCalls(result, agentId);

    return validatedResult.response;
  }

  async *streamChatWithAgent(agentId: string, message: string): AsyncGenerator<StreamEvent> {
    const member = this.team.members.find((m) => m.agent.id === agentId);
    if (!member) {
      throw new AgentNotFoundError(agentId);
    }

    let sessionId = this.agentSessions.get(agentId);
    if (!sessionId) {
      const session = this.executor.createSession(member.agent);
      sessionId = session.id;
      this.agentSessions.set(agentId, sessionId);
    }

    yield* this.executor.stream(sessionId, message);
  }

  // ── Chat with Manager ──────────────────────────────────────────────────

  /**
   * Sends a message to the manager agent for interactive conversation.
   * @param message - User message to send
   * @returns The manager's response
   * @public
   */
  async chatWithManager(message: string): Promise<string> {
    return this.manager.chat(message);
  }

  async *streamChatWithManager(message: string): AsyncGenerator<StreamEvent> {
    yield* this.manager.streamChat(message);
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

    let sessionId = this.agentSessions.get(reviewerAgent.id);
    if (!sessionId) {
      const session = this.executor.createSession(reviewerAgent);
      sessionId = session.id;
      this.agentSessions.set(reviewerAgent.id, sessionId);
    }

    const task = this.taskBoard.getTaskOrThrow(taskId);
    const prompt = `Review the following completed work:

Task: ${task.title}
Description: ${task.description}

Work output:
${workOutput}

Provide your review: note any issues, suggest improvements, and give an overall assessment.`;

    return this.executor.run(sessionId, prompt);
  }

  // ── Accessors ─────────────────────────────────────────────────────────

  getTaskBoard(): TaskBoard {
    return this.taskBoard;
  }

  getMessageBus(): MessageBus {
    return this.messageBus;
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

  /** Get per-task token usage costs accumulated during execute(). */
  getTaskCosts(): Map<string, { inputTokens: number; outputTokens: number }> {
    return this.taskCosts;
  }
}
