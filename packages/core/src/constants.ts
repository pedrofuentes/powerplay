// Centralized magic numbers and hardcoded defaults.
// Source modules still own their own defaults until migrated to import from here.

/** Default limits for the orchestrator and manager planning/execution loops. */
export const ORCHESTRATOR_DEFAULTS = {
  /** Maximum iterations the manager loop can run before stopping. */
  MAX_MANAGER_ITERATIONS: 20,
  /** Maximum tasks the manager can create in a single plan. */
  MAX_TASKS_PER_PLAN: 25,
  /** Maximum tokens an agent may consume per task execution. */
  MAX_TOKENS_PER_TASK: 100_000,
  /** Maximum tasks that can execute in parallel. */
  MAX_CONCURRENT_TASKS: 5,
  /** Maximum messages an agent can send per task. */
  MAX_MESSAGES_PER_AGENT_PER_TASK: 10,
  /** Maximum tokens used when resuming a prior session's context. */
  MAX_SESSION_RESUME_TOKENS: 50_000,
  /** Consecutive provider failures before the circuit breaker opens. */
  CIRCUIT_BREAKER_THRESHOLD: 5,
  /** Default disk usage budget in megabytes. */
  MAX_DISK_USAGE_MB: 500,
  /** Maximum clarification questions an agent may ask the user per task. */
  MAX_QUESTIONS_PER_AGENT_PER_TASK: 3,
  /** Timeout (ms) waiting for a user to answer a clarification question. */
  USER_QUESTION_TIMEOUT_MS: 300_000,
} as const;

/** Defaults for the agent executor (per-response parameters). */
export const EXECUTOR_DEFAULTS = {
  /** Default AI model identifier when none is configured. */
  DEFAULT_MODEL: "claude-sonnet",
  /** Maximum tokens the model may produce in a single response. */
  MAX_TOKENS_PER_RESPONSE: 4096,
} as const;

/** Defaults for built-in tool execution (run_command, file tools). */
export const BUILTIN_TOOL_DEFAULTS = {
  /** Timeout (ms) for a single run_command invocation. */
  RUN_COMMAND_TIMEOUT_MS: 10_000,
  /** Maximum bytes of command output captured. */
  MAX_OUTPUT_SIZE_BYTES: 102_400,
  /** Default disk usage budget in megabytes (mirrors orchestrator value). */
  MAX_DISK_USAGE_MB: 500,
} as const;

/** Defaults for the conversation system (multi-turn agent dialogues). */
export const CONVERSATION_DEFAULTS = {
  /** Maximum concurrent active conversations (0 = unlimited). */
  MAX_ACTIVE_CONVERSATIONS: 0,
  /** Default maximum turns in a single conversation. */
  DEFAULT_MAX_TURNS: 10,
} as const;

/** Limits on injected context and activity messages. */
export const MESSAGE_DEFAULTS = {
  /** Maximum prior messages injected into an agent's context window. */
  MAX_INJECTED_MESSAGES: 20,
  /** Maximum recent activity entries shown to an agent. */
  MAX_RECENT_ACTIVITY_MESSAGES: 5,
} as const;
