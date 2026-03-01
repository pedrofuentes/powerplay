# API Reference

Complete reference for the `@powerplay/core` public API.

---

## Agents

### `AgentDefinition`

The core identity of an AI agent.

```typescript
interface AgentDefinition {
  id: string;
  name: string;
  role: RoleDefinition;
  systemPrompt: string;
}

interface RoleDefinition {
  title: string;
  domain: string;
  capabilities: string[];
}
```

### `AgentRegistry`

In-memory registry for agent definitions.

```typescript
class AgentRegistry {
  register(agent: AgentDefinition): void;
  get(id: string): AgentDefinition | undefined;
  getOrThrow(id: string): AgentDefinition;
  list(): AgentDefinition[];
  findByRole(title: string): AgentDefinition[];
  remove(id: string): boolean;
  clear(): void;
}
```

### Template Loading

Templates are cached in memory after first load for performance. Subsequent calls return cached instances.

```typescript
// Load a single role template by name (cached)
function loadRoleTemplate(name: string): RoleTemplate;

// Load all available role templates (cached)
function loadAllRoleTemplates(): RoleTemplate[];

// Load roles for a specific category
function loadRolesForCategory(category: string): RoleTemplate[];

// Create an AgentDefinition from a role template
function createAgentFromRole(
  role: RoleTemplate,
  options?: { id?: string; name?: string },
): AgentDefinition;

// Load a team preset by name (cached)
function loadTeamPreset(name: string): TeamPreset;

// Load all team presets (cached)
function loadAllTeamPresets(): TeamPreset[];

// Load presets for a specific category
function loadPresetsForCategory(category: string): TeamPreset[];
```

---

## Tasks

### `Task`

```typescript
interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  assignee?: string; // Agent ID
  priority?: "low" | "medium" | "high" | "critical";
  dependencies: string[]; // Task IDs this task depends on
  result?: string; // Output from execution
  createdAt: Date;
  updatedAt: Date;
}

type TaskStatus =
  | "pending"
  | "planned"
  | "approved"
  | "in_progress"
  | "review"
  | "completed"
  | "rejected";
```

### `TaskBoard`

Manages tasks and enforces lifecycle transitions.

```typescript
class TaskBoard {
  // Create a new task
  createTask(input: CreateTaskInput): Task;

  // Get a task by ID
  getTask(id: string): Task | undefined;
  getTaskOrThrow(id: string): Task;

  // List tasks, optionally filtered
  listTasks(filter?: { status?: TaskStatus; assignee?: string }): Task[];

  // Lifecycle transitions
  submitPlan(id: string, plan: string): void; // pending → planned
  approve(id: string): void; // planned → approved
  reject(id: string, reason: string): void; // any → rejected
  transition(id: string, status: TaskStatus): void;
  complete(id: string, result: string): void; // → completed

  // Dependency-aware task selection
  getReadyTasks(): Task[]; // Approved tasks with all dependencies met
  getBlockedTasks(): Task[]; // Approved tasks with unmet dependencies

  // Import tasks from persistence
  importTask(task: Task): void;

  // Event subscription
  subscribe(listener: (event: TaskEvent) => void): () => void;

  clear(): void;
}
```

---

## Messages

### `MessageBus`

Pub/sub messaging system for inter-agent communication.

```typescript
class MessageBus {
  send(envelope: MessageEnvelope): void;
  subscribe(agentId: string, handler: (msg: MessageEnvelope) => void): () => void;
  broadcast(from: string, content: string): void;
  getMessages(agentId: string): MessageEnvelope[];
  clear(): void;
}

interface MessageEnvelope {
  id: string;
  from: string;
  to: string;
  content: string;
  timestamp: Date;
  type: "direct" | "broadcast" | "system";
}
```

### `ConversationHistory`

```typescript
class ConversationHistory {
  add(message: ConversationMessage): void;
  getHistory(sessionId: string): ConversationMessage[];
  getRecentHistory(sessionId: string, limit: number): ConversationMessage[];
  clear(sessionId?: string): void;
}
```

---

## Team

### `TeamConfig`

```typescript
interface TeamConfig {
  id: string;
  name: string;
  description: string;
  manager: AgentDefinition;
  members: TeamMember[];
  createdAt: Date;
  updatedAt: Date;
}

interface TeamMember {
  agent: AgentDefinition;
  status: MemberStatus;
  currentTask?: string;
  waitingOn?: string; // Agent ID, "user", or block reason
}

type MemberStatus =
  | "active"
  | "idle"
  | "busy"
  | "offline"
  | "waiting-on-user"
  | "waiting-on-agent"
  | "blocked";
```

### `TeamBuilder`

Fluent API for constructing teams.

```typescript
class TeamBuilder {
  setName(name: string): this;
  setDescription(description: string): this;
  setManager(agent: AgentDefinition): this;
  addMember(agent: AgentDefinition, status?: MemberStatus): this;
  build(): TeamConfig;
}
```

### `TeamManager`

CRUD operations on teams.

```typescript
class TeamManager {
  createTeam(input: CreateTeamInput): TeamConfig;
  getTeam(id: string): TeamConfig | undefined;
  getTeamOrThrow(id: string): TeamConfig;
  listTeams(): TeamConfig[];
  updateTeam(id: string, updates: Partial<TeamConfig>): TeamConfig;
  deleteTeam(id: string): void;
  addMember(teamId: string, agent: AgentDefinition): TeamConfig;
  removeMember(teamId: string, agentId: string): TeamConfig;
  setMemberStatus(teamId: string, agentId: string, status: MemberStatus): TeamConfig;
  setMemberTask(teamId: string, agentId: string, taskId?: string): TeamConfig;
}
```

---

## Engine

### `Orchestrator`

Central coordination class for the full agent workflow.

```typescript
class Orchestrator {
  constructor(options: OrchestratorOptions);

  // Planning
  plan(objective: string): Promise<Task[]>;
  streamPlan(objective: string): AsyncGenerator<StreamEvent>;

  // Approval
  approvePlan(): Promise<void>;
  rejectPlan(reason: string): Promise<void>;
  approveTask(taskId: string): Task;
  rejectTask(taskId: string, reason: string): Task;

  // Execution
  execute(): Promise<string>; // Run all approved tasks
  runTask(taskId: string): Promise<AgentRunResult>;
  streamRunTask(taskId: string): AsyncGenerator<StreamEvent>;

  // Chat
  chatWithManager(message: string): Promise<AgentRunResult>;
  chatWithAgent(agentId: string, message: string): Promise<AgentRunResult>;
  streamChatWithManager(message: string): AsyncGenerator<StreamEvent>;
  streamChatWithAgent(agentId: string, message: string): AsyncGenerator<StreamEvent>;

  // Status
  getAgentStatuses(): Map<string, { status: string; waitingOn?: string; currentTask?: string }>;

  // Correlation
  get traceId(): string; // Unique ID for logging correlation across a run

  // Events
  subscribe(listener: (event: OrchestratorEvent) => void): () => void;
}

interface OrchestratorOptions {
  team: TeamConfig;
  apiKey?: string;
  provider?: AIProvider;
  defaultModel?: string;
  taskStore?: TaskStore;
  sessionStore?: SessionStore;
  knowledgeStore?: KnowledgeStore;
  memoryOptions?: MemoryManagerOptions;
  securityManager?: SecurityManager;
  workingDirectory?: string;
  tokenTracker?: TokenTracker;

  // Cost safeguard limits (0 = unlimited, logs a warning at startup)
  maxManagerIterations?: number; // Default: 20
  maxTasksPerPlan?: number; // Default: 25
  maxTokensPerTask?: number; // Default: 100000
  maxConcurrentTasks?: number; // Default: 5
  maxMessagesPerAgentPerTask?: number; // Default: 10
  maxSessionResumeTokens?: number; // Default: 50000
  circuitBreakerThreshold?: number; // Default: 5 (0 = disabled)
  maxDiskUsageMB?: number; // Default: 500
}
```

### `OrchestratorEvent`

Events emitted during orchestration:

```typescript
type OrchestratorEvent =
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
```

The `task_retry` event fires when a task fails with a transient error and the orchestrator schedules an automatic retry with exponential backoff.

### `AgentExecutor`

Executes AI prompts with tool loop support.

```typescript
class AgentExecutor {
  constructor(options: AgentExecutorOptions);

  createSession(agent: AgentDefinition): Session;
  run(sessionId: string, prompt: string): Promise<AgentRunResult>;
  stream(sessionId: string, prompt: string): AsyncGenerator<StreamEvent>;
}

interface AgentRunResult {
  response: string;
  tokensUsed?: number;
}
```

### `ManagerAgent`

AI-powered manager that decomposes objectives and coordinates work.

```typescript
class ManagerAgent {
  constructor(agent: AgentDefinition, context: ExecutionContext, executor: AgentExecutor);

  decompose(objective: string): Promise<Task[]>;
  streamDecompose(objective: string): AsyncGenerator<StreamEvent>;
  assignTasks(tasks: Task[]): Promise<void>;
  synthesize(completedTasks: Task[]): Promise<string>;
}
```

### `MemoryManager`

Cross-session context retention for agents.

```typescript
class MemoryManager {
  summarizeIfNeeded(messages: Message[]): Promise<string | null>;
  getMemoryContext(agentId: string): string;
}
```

### `TokenTracker`

Tracks cumulative token usage across tasks and sessions, and enforces budget limits when configured. Throws `BudgetExceededError` before any operation that would exceed the budget.

```typescript
class TokenTracker {
  constructor(budgetTokens?: number);

  // Record usage (throws BudgetExceededError if over budget)
  record(usage: TokenUsage): void;

  // Budget checks
  isOverBudget(): boolean;
  getBudget(): number | undefined;
  get remainingBudget(): number | undefined;
  get budgetUtilization(): number | undefined; // percentage
  setBudget(tokens: number | undefined): void;

  // Usage queries
  get totalTokens(): number;
  get totalInputTokens(): number;
  get totalOutputTokens(): number;
  getSummary(): UsageSummary; // aggregated by agent and task
  getRecords(): readonly TokenUsage[];

  reset(): void;
}

interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  timestamp: Date;
  taskId?: string;
  agentId?: string;
  sessionId?: string;
}

interface UsageSummary {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  operationCount: number;
  byAgent: Map<string, { inputTokens: number; outputTokens: number }>;
  byTask: Map<string, { inputTokens: number; outputTokens: number }>;
}
```

### `BuiltinToolExecutor`

Executes file and terminal operations on behalf of agents. Every operation is validated through the `SecurityManager` (if provided) before execution, and file writes are tracked against a disk budget.

```typescript
class BuiltinToolExecutor {
  constructor(options: BuiltinToolExecutorOptions);

  getToolDefinitions(): ToolDefinition[];
  isBuiltinTool(name: string): boolean;
  execute(agentId: string, toolName: string, input: Record<string, unknown>): Promise<ToolResult>;
  getAndClearArtifacts(): Artifact[];
}

interface BuiltinToolExecutorOptions {
  workingDirectory: string;
  securityManager?: SecurityManager;
  maxOutputSize?: number; // Default: 100KB
  maxDiskUsageMB?: number; // Default: 500 (0 = unlimited)
}

interface ToolResult {
  success: boolean;
  output: string;
  error?: string;
}

interface Artifact {
  type: "file_created" | "file_modified" | "file_deleted" | "command_output";
  path?: string;
  content?: string;
}
```

**Available tools:**

| Tool             | Description                                           |
| ---------------- | ----------------------------------------------------- |
| `read_file`      | Read a file's contents (truncated to `maxOutputSize`) |
| `write_file`     | Create or overwrite a file (enforces disk budget)     |
| `delete_file`    | Delete a file                                         |
| `list_directory` | List files and directories at a path                  |
| `run_command`    | Execute a shell command with timeout (default 10s)    |

All paths are resolved relative to `workingDirectory` and must not escape it (symlink-aware).

### `SecurityManager`

Defense-in-depth security coordinator. Validates commands, file operations, and tool calls against configurable policies, with audit logging and rate limiting.

```typescript
class SecurityManager {
  constructor(options?: SecurityManagerOptions);

  // Core checks
  checkCommand(agentId: string, command: string): Promise<{ allowed: boolean; reason: string }>;
  checkFileOp(
    agentId: string,
    path: string,
    operation: FileOperation,
  ): Promise<{ allowed: boolean; reason: string }>;
  checkToolCall(
    agentId: string,
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<{ allowed: boolean; reason: string }>;

  // Synchronous variants (no user prompting)
  checkCommandSync(agentId: string, command: string): ValidationResult;
  checkFileOpSync(path: string, operation: FileOperation): ValidationResult;

  // Policy management
  getPolicy(): SecurityPolicy;
  updatePolicy(policy: Partial<SecurityPolicy>): void;

  // Allowlist/denylist
  allowCommand(command: string): void;
  denyCommand(command: string): void;
  blockPath(pattern: string): void;
  setReadOnly(pattern: string): void;

  // Audit
  getAuditLog(count?: number): AuditEntry[];
  getAuditSummary(since?: Date): AuditSummary;
  exportAuditLog(format: "json" | "csv"): string;

  // Mode
  isUnsafeMode(): boolean;
  setUnsafeMode(enabled: boolean): void;
}

interface SecurityManagerOptions {
  policy?: SecurityPolicy;
  permissionHandler?: PermissionHandler;
  unsafeMode?: boolean; // Bypasses all checks (use with caution)
}

type FileOperation = "read" | "write" | "delete" | "list";
```

**Factory functions:**

```typescript
createSecurityManager(options?: SecurityManagerOptions): SecurityManager; // default
createDevSecurityManager(): SecurityManager;    // permissive (for development)
createStrictSecurityManager(): SecurityManager; // locked-down (for production)
```

---

## Providers

### `AIProvider` Interface

```typescript
interface AIProvider {
  readonly name: string;
  readonly models: ModelInfo[];
  chat(params: ProviderChatParams): Promise<ProviderChatResult>;
  stream(params: ProviderChatParams): AsyncGenerator<StreamEvent>;
  fetchAvailableModels?(): Promise<ModelInfo[]>;
  validateModel?(modelId: string): Promise<{ valid: boolean; error?: string }>;
}

interface ProviderChatParams {
  model: string;
  messages: Array<{ role: string; content: string }>;
  system: string;
  maxTokens: number;
  tools?: ToolDefinition[];
}

interface ProviderChatResult {
  id: string;
  text: string;
  toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }>;
  stopReason: string;
  usage: { inputTokens: number; outputTokens: number };
}
```

### Provider Factory

```typescript
function createProvider(config: ProviderConfig): AIProvider;

type ProviderConfig =
  | { type: "anthropic"; apiKey: string }
  | { type: "cloudflare-gateway"; accountId: string; gatewayId: string; upstream?: string; ... }
  | { type: "github-models"; token: string }
  | { type: "copilot"; accessToken: string; sessionToken?: string };
```

### Provider Error Utilities

Shared helpers for converting raw API errors into typed Powerplay errors. Used internally by all provider implementations.

```typescript
// Convert any provider API error into a typed error (ProviderError, ProviderAuthError,
// ProviderRateLimitError, or ModelTokenLimitError) based on status code and message.
function handleProviderApiError(
  err: unknown,
  model: string,
  providerName: string,
  options?: {
    suggestions?: string[];
    onAuth?: () => void;
    authMessage?: string;
  },
): never;

// Helpers
function extractErrorMessage(err: unknown): string;
function extractStatusCode(err: unknown): number | undefined;
function extractRetryAfter(message: string): number | undefined;
function extractTokenLimit(message: string): number | undefined;
```

---

## Persistence

All store classes follow the same pattern:

```typescript
class TaskStore {
  constructor(basePath?: string);
  save(task: Task): void;
  get(id: string): Task | null;
  list(): Task[];
  delete(id: string): boolean;
  exists(id: string): boolean;
  clear(): void;
}

// Similarly: TeamStore, SessionStore, KnowledgeStore
```

### `KnowledgeStore`

Stores knowledge entries extracted from completed tasks for future context.

```typescript
class KnowledgeStore {
  save(entry: KnowledgeEntry): void;
  get(id: string): KnowledgeEntry | null;
  list(): KnowledgeEntry[];
  query(params: RelevanceQuery): ScoredEntry[];
  delete(id: string): boolean;
}

interface KnowledgeEntry {
  id: string;
  teamId: string;
  scope: "team" | "agent";
  scopeId: string;
  type: KnowledgeType;
  content: string;
  source: string;
  tags: string[];
  importance: number;
  createdAt: Date;
}
```

---

## Streaming

```typescript
// Convert an async generator of StreamEvents to SSE format
function streamToSSE(stream: AsyncGenerator<StreamEvent>): ReadableStream;

// Format a single event as SSE data
function formatSSEData(event: StreamEvent): string;

// Collect all events from a stream into a single response
function collectStream(stream: AsyncGenerator<StreamEvent>): Promise<string>;

type StreamEvent =
  | { type: "text_delta"; content: string }
  | { type: "tool_use"; name: string; input: unknown }
  | { type: "tool_result"; content: string }
  | { type: "message_complete"; response: string }
  | { type: "error"; error: string };
```
