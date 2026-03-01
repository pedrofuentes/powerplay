# Architecture

This document describes the internal architecture of powerplay for contributors and integrators.

## System Overview

Powerplay is a monorepo with three packages that coordinate to provide AI team management through both CLI and web interfaces.

```
┌─────────────────────────────────────────────────────┐
│                     User (VP/Director)              │
│           Reviews plans, approves tasks,            │
│           chats with agents                         │
└──────────┬──────────────────────┬───────────────────┘
           │                      │
    ┌──────▼──────┐       ┌───────▼──────┐
    │  CLI (cli)  │       │  Web (web)   │
    │ Commander.js│       │  Next.js 15  │
    └──────┬──────┘       └───────┬──────┘
           │                      │
           └──────────┬───────────┘
                      │
              ┌───────▼───────┐
              │   Core (core) │
              │ Domain logic  │
              └───────────────┘
                      │
              ┌───────▼───────┐
              │  AI Providers  │
              │ Anthropic, CF, │
              │ GitHub Models  │
              └───────────────┘
```

## Core Package (`@powerplay/core`)

The core package contains all domain logic and is shared by both CLI and web. It has zero dependencies on the other packages.

### Module Map

```
core/src/
├── agents/          # Agent identity and templates
│   ├── types.ts     # AgentDefinition, RoleDefinition schemas
│   ├── registry.ts  # AgentRegistry — stores and retrieves agent definitions
│   └── templates/   # YAML role template loader
├── tasks/           # Task management
│   ├── types.ts     # Task, TaskStatus, TaskEvent schemas
│   └── board.ts     # TaskBoard — state machine, lifecycle transitions
├── messages/        # Communication
│   ├── types.ts     # Message, MessageEnvelope schemas
│   ├── bus.ts       # MessageBus — pub/sub inter-agent messaging
│   └── history.ts   # ConversationHistory — message log
├── team/            # Team composition
│   ├── types.ts     # TeamConfig, TeamMember, MemberStatus schemas
│   ├── builder.ts   # TeamBuilder — fluent API for team construction
│   └── manager.ts   # TeamManager — CRUD operations on teams
├── engine/          # AI execution engine
│   ├── types.ts     # ExecutionContext, AgentRunResult, StreamEvent
│   ├── executor.ts  # AgentExecutor — runs AI prompts with tool loop
│   ├── manager.ts   # ManagerAgent — task decomposition, assignment, synthesis
│   ├── orchestrator.ts  # Orchestrator — full lifecycle coordination
│   ├── memory.ts    # MemoryManager — cross-session context retention
│   ├── model-cache.ts # Cached model lookups (O(1) via WeakMap)
│   ├── streaming.ts # SSE streaming utilities
│   └── providers/   # AI provider abstraction layer
│       ├── types.ts         # AIProvider interface, ProviderConfig
│       ├── factory.ts       # createProvider() factory
│       ├── anthropic.ts     # Anthropic native API
│       ├── openai-compatible.ts  # Base class for OpenAI-format APIs
│       ├── github-models.ts # GitHub Models provider
│       ├── copilot.ts       # GitHub Copilot provider (device code OAuth)
│       └── cloudflare.ts    # Cloudflare AI Gateway (delegates to upstream)
├── persistence/     # Data storage
│   ├── store.ts     # JsonStore — generic JSON file persistence
│   ├── teams.ts     # TeamStore
│   ├── tasks.ts     # TaskStore
│   ├── sessions.ts  # SessionStore
│   └── knowledge.ts # KnowledgeStore — semantic knowledge entries
└── index.ts         # Barrel exports
```

### Task Lifecycle

Tasks follow a strict state machine. The `TaskBoard` enforces valid transitions:

```
                    ┌──────────┐
                    │ pending  │  Created by plan
                    └────┬─────┘
                         │ submitPlan()
                    ┌────▼─────┐
                    │ planned  │  Has a plan/description
                    └────┬─────┘
                    ┌────▼─────┐
          ┌─────── │ approved │  User approved
          │        └────┬─────┘
          │             │ transition("in_progress")
          │        ┌────▼─────────┐
          │        │ in_progress  │  Agent is executing
          │        └────┬─────────┘
          │             │ submit for review
          │        ┌────▼─────┐
          │        │  review  │  Awaiting review
          │        └────┬─────┘
          │             │ complete()
          │        ┌────▼──────┐
          │        │ completed │  Done
          │        └───────────┘
          │
          │ reject()
     ┌────▼─────┐
     │ rejected │  Can happen from planned, approved, or in_progress
     └──────────┘
```

### Agent Status Model

Agents have a computed status derived from their task assignments:

| Status             | Meaning                         | Action                          |
| ------------------ | ------------------------------- | ------------------------------- |
| `idle`             | No active tasks                 | Available for work              |
| `active`           | Ready and available             | —                               |
| `busy`             | Executing a task right now      | Wait for completion             |
| `waiting-on-user`  | Needs user approval or review   | User should `approve` or review |
| `waiting-on-agent` | Blocked by another agent's task | Check dependency chain          |
| `blocked`          | Task failed, needs intervention | Investigate the error           |
| `offline`          | Agent unavailable               | —                               |

### Orchestrator

The `Orchestrator` is the central coordination class. It ties together:

- **TaskBoard** — task state management
- **MessageBus** — inter-agent communication
- **ManagerAgent** — AI-powered task decomposition and assignment
- **AgentExecutor** — running AI prompts
- **Persistence** — TaskStore, SessionStore, KnowledgeStore

Key methods:

| Method                   | Description                                     |
| ------------------------ | ----------------------------------------------- |
| `plan(objective)`        | Manager decomposes objective into tasks         |
| `approvePlan()`          | Approve all pending/planned tasks               |
| `rejectPlan(reason)`     | Reject all pending/planned tasks                |
| `approveTask(id)`        | Approve a single task                           |
| `rejectTask(id, reason)` | Reject a single task                            |
| `execute()`              | Run all approved tasks, respecting dependencies |
| `runTask(id)`            | Run a single task                               |
| `getAgentStatuses()`     | Compute agent statuses from task state          |
| `subscribe(listener)`    | Listen for orchestrator events                  |

### AI Provider System

All providers implement the `AIProvider` interface:

```typescript
interface AIProvider {
  readonly name: string;
  readonly models: ModelInfo[];
  chat(params: ProviderChatParams): Promise<ProviderChatResult>;
  stream(params: ProviderChatParams): AsyncGenerator<StreamEvent>;
  fetchAvailableModels?(): Promise<ModelInfo[]>;
  validateModel?(modelId: string): Promise<{ valid: boolean; error?: string }>;
}
```

The provider factory (`createProvider()`) routes based on `ProviderConfig.type`:

| Type                 | Provider                    | Description                                                     |
| -------------------- | --------------------------- | --------------------------------------------------------------- |
| `anthropic`          | `AnthropicProvider`         | Anthropic Messages API (native)                                 |
| `cloudflare-gateway` | `CloudflareGatewayProvider` | Routes through Cloudflare AI Gateway to any upstream            |
| `github-models`      | `GitHubModelsProvider`      | GitHub Models marketplace                                       |
| `copilot`            | `CopilotProvider`           | GitHub Copilot subscription (device code OAuth, premium models) |

Cloudflare Gateway supports 7 upstream providers: Anthropic, OpenAI, Groq, Mistral, DeepSeek, xAI (Grok), Google AI Studio.

### Performance Optimizations

The engine layer implements several caching strategies to minimize overhead:

| Cache                 | Location          | Strategy                                                            |
| --------------------- | ----------------- | ------------------------------------------------------------------- |
| **Model Maps**        | `model-cache.ts`  | WeakMap keyed by provider instance. O(1) lookups for model aliases. |
| **Regex Patterns**    | `executor.ts`     | Known alias patterns compiled once at module load.                  |
| **Role Templates**    | `loader.ts`       | In-memory Map caches parsed YAML templates after first load.        |
| **Team Presets**      | `loader.ts`       | Same caching strategy as role templates.                            |
| **Provider Instance** | `config.ts` (CLI) | Reused within CLI command lifecycle.                                |

The WeakMap-based caches allow provider instances to be garbage collected when no longer referenced, preventing memory leaks in long-running processes.

## CLI Package (`@powerplay/cli`)

### Command Structure

Each command is a separate file in `packages/cli/src/commands/`:

| File         | Command                    | Description                          |
| ------------ | -------------------------- | ------------------------------------ |
| `init.ts`    | `powerplay init`           | Interactive onboarding wizard        |
| `config.ts`  | `powerplay config`         | Configuration management             |
| `team.ts`    | `powerplay team`           | Team CRUD operations                 |
| `plan.ts`    | `powerplay plan`           | Task decomposition                   |
| `approve.ts` | `powerplay approve/reject` | Approval workflow                    |
| `run.ts`     | `powerplay run`            | Task execution                       |
| `status.ts`  | `powerplay status`         | Dashboard (static + live watch mode) |
| `chat.ts`    | `powerplay chat`           | Agent chat interface                 |
| `models.ts`  | `powerplay models`         | List available AI models             |
| `jobs.ts`    | `powerplay jobs`           | Background job management            |

### Utilities

| File                       | Purpose                                                   |
| -------------------------- | --------------------------------------------------------- |
| `utils/config.ts`          | Config loading, team store access, provider resolution    |
| `utils/output.ts`          | Formatted terminal output (colors, tables, progress bars) |
| `utils/stream-renderer.ts` | Real-time streaming output for AI responses               |
| `utils/jobs.ts`            | Background worker delegation                              |

## Web Package (`@powerplay/web`)

Next.js 15 App Router application.

### Routes

| Route          | Description                                       |
| -------------- | ------------------------------------------------- |
| `/`            | Dashboard — team overview, agent grid, task stats |
| `/team`        | Team composition view                             |
| `/agents`      | Agent list with detail panels                     |
| `/agents/[id]` | Individual agent detail + chat                    |
| `/tasks`       | Kanban board (task lifecycle columns)             |
| `/approvals`   | Review and approve/reject planned tasks           |

### API Routes

| Route                     | Method | Description    |
| ------------------------- | ------ | -------------- |
| `/api/teams`              | GET    | List teams     |
| `/api/tasks`              | GET    | List tasks     |
| `/api/tasks/[id]/approve` | POST   | Approve a task |
| `/api/tasks/[id]/reject`  | POST   | Reject a task  |

## Data Storage

All persistent data is stored as JSON files:

```
~/.powerplay/
├── config.json         # CLI configuration (provider, keys, active team)
├── teams/              # Team files (CLI-managed)
└── data/
    ├── teams/          # Persisted team configurations
    ├── tasks/          # Task state (one file per task)
    ├── sessions/       # Agent conversation sessions
    └── knowledge/      # Knowledge entries from completed tasks
```

## Templates

### Role Templates (`templates/roles/`)

YAML files defining agent roles. Each role has:

- `title`, `domain`, `category`
- `capabilities` — what the agent can do
- `systemPrompt` — the system message sent to the AI

### Team Presets (`templates/teams/`)

YAML files defining team compositions. Each preset lists:

- `name`, `description`, `category`
- `roles` — list of role template names to include
- `manager` — which role serves as manager
