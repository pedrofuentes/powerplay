/**
 * Typed error taxonomy for Powerplay.
 *
 * All errors extend {@link PowerplayError} so callers can catch the base class
 * or a specific subclass. Each error includes a machine-readable `code` for
 * programmatic handling and a human-readable `message` for display.
 *
 * @public
 */

/** Error codes for programmatic error handling. */
export const ErrorCode = {
  // Not-found errors
  TASK_NOT_FOUND: "TASK_NOT_FOUND",
  TEAM_NOT_FOUND: "TEAM_NOT_FOUND",
  AGENT_NOT_FOUND: "AGENT_NOT_FOUND",
  MEMBER_NOT_FOUND: "MEMBER_NOT_FOUND",
  TEMPLATE_NOT_FOUND: "TEMPLATE_NOT_FOUND",

  // Conflict / validation errors
  DUPLICATE_MEMBER: "DUPLICATE_MEMBER",
  DUPLICATE_TEAM_NAME: "DUPLICATE_TEAM_NAME",
  INVALID_TRANSITION: "INVALID_TRANSITION",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  INVALID_CONFIG: "INVALID_CONFIG",

  // Team structure errors
  MISSING_MANAGER: "MISSING_MANAGER",
  MISSING_TEAM_NAME: "MISSING_TEAM_NAME",

  // Provider / auth errors
  PROVIDER_AUTH_ERROR: "PROVIDER_AUTH_ERROR",
  PROVIDER_ERROR: "PROVIDER_ERROR",
  PROVIDER_RATE_LIMIT: "PROVIDER_RATE_LIMIT",

  // Budget / limit errors
  BUDGET_EXCEEDED: "BUDGET_EXCEEDED",
  MODEL_TOKEN_LIMIT: "MODEL_TOKEN_LIMIT",
  ITERATION_LIMIT: "ITERATION_LIMIT",
  TASK_LIMIT: "TASK_LIMIT",
  MESSAGE_LIMIT: "MESSAGE_LIMIT",
  DISK_BUDGET_EXCEEDED: "DISK_BUDGET_EXCEEDED",
  CIRCUIT_OPEN: "CIRCUIT_OPEN",

  // Migration errors
  MIGRATION_ERROR: "MIGRATION_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * Base error class for all Powerplay errors.
 *
 * @public
 */
export class PowerplayError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "PowerplayError";
    this.code = code;
  }
}

// ─── Not-Found Errors ─────────────────────────────────────────────────────────

/** @public */
export class TaskNotFoundError extends PowerplayError {
  readonly taskId: string;

  constructor(taskId: string) {
    super(ErrorCode.TASK_NOT_FOUND, `Task "${taskId}" not found`);
    this.name = "TaskNotFoundError";
    this.taskId = taskId;
  }
}

/** @public */
export class TeamNotFoundError extends PowerplayError {
  readonly teamId: string;

  constructor(teamId: string) {
    super(ErrorCode.TEAM_NOT_FOUND, `Team "${teamId}" not found`);
    this.name = "TeamNotFoundError";
    this.teamId = teamId;
  }
}

/** @public */
export class AgentNotFoundError extends PowerplayError {
  readonly agentId: string;

  constructor(agentId: string) {
    super(ErrorCode.AGENT_NOT_FOUND, `Agent "${agentId}" not found`);
    this.name = "AgentNotFoundError";
    this.agentId = agentId;
  }
}

/** @public */
export class MemberNotFoundError extends PowerplayError {
  readonly agentId: string;
  readonly teamId?: string;

  constructor(agentId: string, teamId?: string) {
    const msg = teamId
      ? `Member with agent id "${agentId}" not found in team "${teamId}"`
      : `Member with agent id "${agentId}" not found`;
    super(ErrorCode.MEMBER_NOT_FOUND, msg);
    this.name = "MemberNotFoundError";
    this.agentId = agentId;
    this.teamId = teamId;
  }
}

/** @public */
export class TemplateNotFoundError extends PowerplayError {
  readonly roleId: string;
  readonly filePath?: string;

  constructor(roleId: string, filePath?: string) {
    const msg = filePath
      ? `Role template "${roleId}" not found at ${filePath}`
      : `Role template "${roleId}" not found`;
    super(ErrorCode.TEMPLATE_NOT_FOUND, msg);
    this.name = "TemplateNotFoundError";
    this.roleId = roleId;
    this.filePath = filePath;
  }
}

// ─── Conflict / Validation Errors ─────────────────────────────────────────────

/** @public */
export class DuplicateMemberError extends PowerplayError {
  readonly agentId: string;
  readonly teamId?: string;
  readonly reason: "exists" | "is-manager";

  constructor(agentId: string, reason: "exists" | "is-manager", teamId?: string) {
    const msg =
      reason === "is-manager"
        ? `Agent "${agentId}" is already the team manager`
        : teamId
          ? `Member with agent id "${agentId}" already exists in team "${teamId}"`
          : `Member with agent id "${agentId}" already exists in the team`;
    super(ErrorCode.DUPLICATE_MEMBER, msg);
    this.name = "DuplicateMemberError";
    this.agentId = agentId;
    this.reason = reason;
    this.teamId = teamId;
  }
}

/** @public */
export class DuplicateTeamNameError extends PowerplayError {
  readonly attemptedName: string;
  readonly existingName: string;

  constructor(attemptedName: string, existingName: string) {
    super(
      ErrorCode.DUPLICATE_TEAM_NAME,
      `A team named "${existingName}" already exists (names are case-insensitive)`,
    );
    this.name = "DuplicateTeamNameError";
    this.attemptedName = attemptedName;
    this.existingName = existingName;
  }
}

/** @public */
export class InvalidTransitionError extends PowerplayError {
  readonly from: string;
  readonly to: string;
  readonly suggestions: string[];

  constructor(from: string, to: string) {
    const validTargets: Record<string, string[]> = {
      pending: ["planned", "rejected"],
      planned: ["approved", "rejected"],
      approved: ["in_progress", "rejected"],
      in_progress: ["review", "completed", "rejected"],
      review: ["completed", "in_progress", "rejected"],
      rejected: ["pending"],
      completed: [],
    };
    const valid = validTargets[from] ?? [];
    const suggestions =
      valid.length > 0
        ? [`Valid transitions from "${from}": ${valid.join(", ")}`]
        : [`"${from}" is a terminal state with no valid transitions`];
    super(
      ErrorCode.INVALID_TRANSITION,
      `Invalid transition from "${from}" to "${to}". ${suggestions[0]}`,
    );
    this.name = "InvalidTransitionError";
    this.from = from;
    this.to = to;
    this.suggestions = suggestions;
  }
}

/** @public */
export class ValidationError extends PowerplayError {
  readonly field?: string;

  constructor(message: string, field?: string) {
    super(ErrorCode.VALIDATION_ERROR, message);
    this.name = "ValidationError";
    this.field = field;
  }
}

/** @public */
export class InvalidConfigError extends PowerplayError {
  readonly details?: string;

  constructor(message: string, details?: string) {
    super(ErrorCode.INVALID_CONFIG, message);
    this.name = "InvalidConfigError";
    this.details = details;
  }
}

// ─── Team Structure Errors ────────────────────────────────────────────────────

/** @public */
export class MissingManagerError extends PowerplayError {
  constructor() {
    super(ErrorCode.MISSING_MANAGER, "Team must have a manager");
    this.name = "MissingManagerError";
  }
}

/** @public */
export class MissingTeamNameError extends PowerplayError {
  constructor() {
    super(ErrorCode.MISSING_TEAM_NAME, "Team must have a name");
    this.name = "MissingTeamNameError";
  }
}

// ─── Provider Errors ──────────────────────────────────────────────────────────

/** @public */
export class ProviderAuthError extends PowerplayError {
  readonly provider: string;
  readonly suggestions: string[];

  constructor(provider: string, message?: string) {
    const providerHints: Record<string, string> = {
      anthropic: "Set ANTHROPIC_API_KEY or run `powerplay init`",
      openai: "Set OPENAI_API_KEY or run `powerplay init`",
      copilot: "Run `powerplay init copilot` to authenticate",
      "github-models": "Set GITHUB_TOKEN or run `powerplay init`",
    };
    const suggestion = providerHints[provider] ?? `Check API credentials for "${provider}"`;
    super(
      ErrorCode.PROVIDER_AUTH_ERROR,
      message ?? `Authentication failed for provider "${provider}". ${suggestion}`,
    );
    this.name = "ProviderAuthError";
    this.provider = provider;
    this.suggestions = [suggestion];
  }
}

/** @public */
export class ProviderError extends PowerplayError {
  readonly provider: string;

  constructor(provider: string, message: string) {
    super(ErrorCode.PROVIDER_ERROR, message);
    this.name = "ProviderError";
    this.provider = provider;
  }
}

/** @public */
export class ProviderRateLimitError extends PowerplayError {
  readonly provider: string;
  readonly retryAfterMs?: number;

  constructor(provider: string, retryAfterMs?: number) {
    super(
      ErrorCode.PROVIDER_RATE_LIMIT,
      `Rate limit exceeded for provider "${provider}"${retryAfterMs ? ` — retry after ${retryAfterMs}ms` : ""}`,
    );
    this.name = "ProviderRateLimitError";
    this.provider = provider;
    this.retryAfterMs = retryAfterMs;
  }
}

// ─── Budget / Limit Errors ────────────────────────────────────────────────────

/** @public */
export class BudgetExceededError extends PowerplayError {
  readonly budgetTokens: number;
  readonly usedTokens: number;
  readonly suggestions: string[];

  constructor(budgetTokens: number, usedTokens: number) {
    const remaining = budgetTokens - usedTokens;
    const suggestBudget = Math.ceil(usedTokens * 1.5);
    const suggestions = [
      `Increase budget: run \`powerplay run --budget ${suggestBudget}\``,
      "Reduce task scope or split into smaller tasks",
      "Use a more efficient model (e.g., claude-haiku)",
    ];
    super(
      ErrorCode.BUDGET_EXCEEDED,
      `Token budget exceeded: used ${usedTokens} of ${budgetTokens} tokens (${remaining} remaining).\nTry: ${suggestions[0]}`,
    );
    this.name = "BudgetExceededError";
    this.budgetTokens = budgetTokens;
    this.usedTokens = usedTokens;
    this.suggestions = suggestions;
  }
}

/**
 * Thrown when a model's per-request token limit is exceeded.
 * Common with free-tier API limits (e.g., GitHub Models gpt-4o-mini: 8K tokens).
 * @public
 */
export class ModelTokenLimitError extends PowerplayError {
  readonly model: string;
  readonly provider: string;
  readonly maxTokens?: number;
  readonly suggestions: string[];

  constructor(
    model: string,
    provider: string,
    options?: { maxTokens?: number; suggestions?: string[] },
  ) {
    const maxStr = options?.maxTokens ? ` (max ${options.maxTokens.toLocaleString()} tokens)` : "";
    const suggestStr = options?.suggestions?.length
      ? `\nTry a model with higher limits: ${options.suggestions.join(", ")}`
      : "";
    super(ErrorCode.MODEL_TOKEN_LIMIT, `Request too large for ${model}${maxStr}.${suggestStr}`);
    this.name = "ModelTokenLimitError";
    this.model = model;
    this.provider = provider;
    this.maxTokens = options?.maxTokens;
    this.suggestions = options?.suggestions ?? [];
  }
}

// ─── Migration Errors ─────────────────────────────────────────────────────────

/** @public */
export class MigrationError extends PowerplayError {
  readonly fromVersion: number;
  readonly toVersion: number;

  constructor(fromVersion: number, toVersion: number, detail?: string) {
    super(
      ErrorCode.MIGRATION_ERROR,
      `Failed to migrate data from version ${fromVersion} to ${toVersion}${detail ? `: ${detail}` : ""}`,
    );
    this.name = "MigrationError";
    this.fromVersion = fromVersion;
    this.toVersion = toVersion;
  }
}

// ─── Safety Limit Errors ──────────────────────────────────────────────────────

/** Thrown when a loop iteration limit is reached. @public */
export class IterationLimitError extends PowerplayError {
  readonly limit: number;
  readonly context: string;

  constructor(limit: number, context: string) {
    super(
      ErrorCode.ITERATION_LIMIT,
      `Iteration limit (${limit}) reached in ${context}. This prevents runaway API calls. Increase maxManagerIterations if needed.`,
    );
    this.name = "IterationLimitError";
    this.limit = limit;
    this.context = context;
  }
}

/** Thrown when the max tasks per plan limit is reached. @public */
export class TaskLimitError extends PowerplayError {
  readonly limit: number;

  constructor(limit: number) {
    super(
      ErrorCode.TASK_LIMIT,
      `Task creation limit (${limit}) reached. This prevents runaway task creation. Increase maxTasksPerPlan if needed.`,
    );
    this.name = "TaskLimitError";
    this.limit = limit;
  }
}

/** Thrown when an agent exceeds its message rate limit. @public */
export class MessageLimitError extends PowerplayError {
  readonly limit: number;
  readonly agentId: string;

  constructor(limit: number, agentId: string) {
    super(
      ErrorCode.MESSAGE_LIMIT,
      `Agent "${agentId}" exceeded message limit (${limit}) for this task. This prevents agent conversation loops.`,
    );
    this.name = "MessageLimitError";
    this.limit = limit;
    this.agentId = agentId;
  }
}

/** Thrown when the project disk usage budget is exceeded. @public */
export class DiskBudgetExceededError extends PowerplayError {
  readonly budgetMB: number;
  readonly usedMB: number;

  constructor(budgetMB: number, usedMB: number) {
    super(
      ErrorCode.DISK_BUDGET_EXCEEDED,
      `Project disk budget exceeded: ${usedMB.toFixed(1)}MB used of ${budgetMB}MB allowed.`,
    );
    this.name = "DiskBudgetExceededError";
    this.budgetMB = budgetMB;
    this.usedMB = usedMB;
  }
}

/** Thrown when a circuit breaker is open for a provider. @public */
export class CircuitOpenError extends PowerplayError {
  readonly provider: string;
  readonly cooldownMs: number;

  constructor(provider: string, cooldownMs: number) {
    super(
      ErrorCode.CIRCUIT_OPEN,
      `Circuit breaker open for provider "${provider}". Too many consecutive failures. Retry after ${Math.ceil(cooldownMs / 1000)}s.`,
    );
    this.name = "CircuitOpenError";
    this.provider = provider;
    this.cooldownMs = cooldownMs;
  }
}
