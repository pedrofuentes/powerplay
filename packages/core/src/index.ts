// @powerplay/core — shared domain logic
// This barrel export will grow as we add agents, teams, tasks, messages, and engine modules.

export const VERSION = "0.1.0";

export * from "./errors.js";

export {
  Logger,
  logger,
  consoleSink,
  LogLevel,
  type LogLevelName,
  type LogEntry,
  type LogSink,
} from "./logger.js";

export * from "./agents/types.js";
export { AgentRegistry } from "./agents/registry.js";
export { generateAgentName, PHONETIC_NAMES, CELESTIAL_NAMES } from "./agents/name-generators.js";

export * from "./tasks/types.js";
export { TaskBoard } from "./tasks/board.js";

export * from "./messages/types.js";
export { MessageBus } from "./messages/bus.js";
export { ConversationHistory } from "./messages/history.js";

export { Scratchpad } from "./collaboration/scratchpad.js";
export type {
  ScratchpadSection,
  ScratchpadMeta,
  ScratchpadOptions,
} from "./collaboration/types.js";
export { ConversationManager } from "./collaboration/conversation-manager.js";
export { ConversationExecutor } from "./collaboration/conversation-executor.js";
export type { ConversationUsageResult } from "./collaboration/conversation-executor.js";
export {
  ConversationSchema,
  ConversationTurnSchema,
  ConversationStatus,
} from "./collaboration/conversation-types.js";
export type {
  Conversation,
  ConversationTurn,
  ConversationManagerOptions,
  StartConversationInput,
} from "./collaboration/conversation-types.js";

export * from "./team/types.js";
export { TeamBuilder } from "./team/builder.js";
export { TeamManager } from "./team/manager.js";

export {
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadTeamPreset,
  loadAllTeamPresets,
  loadRolesForCategory,
  loadPresetsForCategory,
  verifyTemplateIntegrity,
  SAFE_YAML_OPTIONS,
} from "./agents/templates/loader.js";

export {
  hashFile,
  computeHashes,
  checkIntegrity,
  saveHashes,
  loadHashes,
  type TemplateHashMap,
  type IntegrityCheckResult,
} from "./agents/templates/integrity.js";

export { JsonStore } from "./persistence/store.js";
export {
  createMigrationRegistry,
  registerMigration,
  migrateData,
  needsMigration,
  stampVersion,
  type MigrationFn,
  type MigrationRegistry,
} from "./persistence/migration.js";
export { TeamStore } from "./persistence/teams.js";
export { TaskStore } from "./persistence/tasks.js";
export { SessionStore } from "./persistence/sessions.js";
export type { SessionPurpose, PersistedSession } from "./persistence/sessions.js";
export { KnowledgeStore } from "./persistence/knowledge.js";
export type {
  KnowledgeEntry,
  KnowledgeType,
  RelevanceQuery,
  ScoredEntry,
} from "./persistence/knowledge.js";
export { DirectiveStore } from "./persistence/directives.js";
export type { Directive } from "./persistence/directives.js";
export { QuestionStore, QuestionSchema, QuestionStatus } from "./persistence/questions.js";
export type { Question } from "./persistence/questions.js";

export * from "./engine/types.js";
export { AgentExecutor, SUPPORTED_MODELS, type ModelInfo } from "./engine/executor.js";
export { ManagerAgent, type ManagerLimits } from "./engine/manager.js";
export {
  Orchestrator,
  type OrchestratorEvent,
  type OrchestratorOptions,
  type UserQuestion,
} from "./engine/orchestrator.js";
export { CircuitBreaker } from "./engine/circuit-breaker.js";
export type { CircuitBreakerOptions } from "./engine/circuit-breaker.js";
export { streamToSSE, formatSSEData, collectStream } from "./engine/streaming.js";
export { MemoryManager, SUMMARY_MARKER } from "./engine/memory.js";
export { TokenTracker, type TokenUsage, type UsageSummary } from "./engine/token-tracker.js";
export {
  DEFAULT_PRICING,
  calculateCost,
  resolveModelPricing,
  parsePricingResponse,
  buildPricingPrompt,
  type ModelPricing,
  type CostEstimate,
} from "./engine/model-pricing.js";
export {
  estimateExecutionCost,
  computeHistoricalAverages,
  DEFAULT_TOKENS_PER_TASK,
  DEFAULT_INPUT_OUTPUT_RATIO,
  HIGH_CONFIDENCE_THRESHOLD,
  MEDIUM_CONFIDENCE_THRESHOLD,
  type CostEstimationOptions,
  type ExecutionCostEstimate,
  type TaskCostEstimate,
  type HistoricalAverages,
} from "./engine/cost-estimator.js";

export {
  PluginRegistry,
  type PowerplayPlugin,
  type PluginMeta,
  type PluginContext,
  type ProviderFactory,
  type ToolHandler,
} from "./plugins.js";

export type {
  AIProvider,
  ModelInfo as ProviderModelInfo,
  ProviderConfig,
  ProviderChatParams,
  ProviderChatResult,
} from "./engine/providers/types.js";
export { AnthropicProvider, type AnthropicProviderOptions } from "./engine/providers/anthropic.js";
export {
  CloudflareGatewayProvider,
  CF_UPSTREAM_PROVIDERS,
  type CloudflareGatewayOptions,
  type UpstreamProviderInfo,
} from "./engine/providers/cloudflare.js";
export {
  OpenAICompatibleProvider,
  type OpenAICompatibleProviderOptions,
} from "./engine/providers/openai-compatible.js";
export {
  GitHubModelsProvider,
  type GitHubModelsProviderOptions,
} from "./engine/providers/github-models.js";
export {
  CopilotProvider,
  type CopilotProviderOptions,
  type DeviceFlowResult,
} from "./engine/providers/copilot.js";
export {
  OpenAIDirectProvider,
  type OpenAIDirectProviderOptions,
} from "./engine/providers/openai-direct.js";
export { OllamaProvider, type OllamaProviderOptions } from "./engine/providers/ollama.js";
export { createProvider } from "./engine/providers/factory.js";

// Built-in tools
export {
  BuiltinToolExecutor,
  BUILTIN_TOOL_DEFINITIONS,
  FILE_TOOL_DEFINITIONS,
  READ_ONLY_TOOL_DEFINITIONS,
  TERMINAL_TOOL_DEFINITIONS,
  type BuiltinToolExecutorOptions,
  type ToolResult,
} from "./engine/tools/index.js";

// Security module
export * from "./security/index.js";

// Constants
export {
  ORCHESTRATOR_DEFAULTS,
  EXECUTOR_DEFAULTS,
  BUILTIN_TOOL_DEFAULTS,
  CONVERSATION_DEFAULTS,
  MESSAGE_DEFAULTS,
} from "./constants.js";

// Tool input schemas
export {
  SendMessageInputSchema,
  ScratchpadWriteInputSchema,
  ScratchpadReadInputSchema,
  ScratchpadAppendInputSchema,
  StartConversationInputSchema,
  GetConversationInputSchema,
  EndConversationInputSchema,
  AskUserInputSchema,
  CreateTaskInputSchema,
  AssignTaskInputSchema,
  CheckStatusInputSchema,
  ManagerSendMessageInputSchema,
  RequestApprovalInputSchema,
  SetDependencyInputSchema,
  CheckMessagesInputSchema,
  MarkCompleteInputSchema,
  zodFirstIssue,
} from "./engine/tool-schemas.js";

// Persistence types
export type { JsonStoreOptions } from "./persistence/store.js";
