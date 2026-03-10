# Powerplay Roadmap

> **Powerplay** is the secure, cost-conscious AI team orchestrator for professionals across disciplines — from developers to marketers — who want human-governed agent teams that work across any AI provider.

## Completed

### Phase 1: Core Domain (MVP)

- Agent registry with role-based identity (name, domain, capabilities, system prompt)
- Team builder with manager/member hierarchy
- Task board with state machine lifecycle (pending → planned → approved → in_progress → review → completed)
- AI engine: executor (tool loop), manager (task decomposition), orchestrator (multi-agent coordination)
- JSON file persistence for teams, tasks, and sessions
- Message bus for inter-agent communication
- CLI commands: init, config, team, plan, approve/reject, run, status, chat
- Web dashboard: team overview, agent list, task kanban board, approvals page
- 653 tests with full mocking (no real API calls)

### Phase 2: Domain Rename

- Renamed from "copilot-leader" to "powerplay" across all packages
- Renamed "leader" role to "manager" in domain model, templates, and tests

### Phase 3: Multi-Provider AI Engine

- Extracted `OpenAICompatibleProvider` base class for reuse across OpenAI-format APIs
- Refactored `GitHubModelsProvider` to extend `OpenAICompatibleProvider`
- Refactored `CloudflareGatewayProvider` from inheritance to inner provider delegation
- Added 7 upstream providers for Cloudflare AI Gateway: Anthropic, OpenAI, Groq, Mistral, DeepSeek, xAI (Grok), Google AI Studio
- Each upstream has its own model catalog and correct gateway URL routing
- Support for both pass-through API keys and Cloudflare unified billing (cfApiToken)
- Provider factory with exhaustive type checking
- Full streaming support for both Anthropic and OpenAI-compatible formats

### Phase 4: Role & Team Expansion

- 19 role templates across 5 categories (Engineering, Research, Design, Content, Marketing) plus General
- 8 team presets covering all categories
- Full Stack Team preset: 9 agents spanning engineering, design, and product management
- Category-based filtering for presets and roles

### Phase 5: Init Wizard & CLI Enhancements

- Interactive provider selection (Anthropic, Cloudflare AI Gateway, GitHub Models)
- Upstream provider picker for Cloudflare with auth method choice
- Model selection from provider's catalog
- Domain-based team building with all presets shown upfront
- Simplified init flow — removed duplicate "project type" and "tools" questions from team setup
- Domain-aware directive examples — init prompts show relevant examples per team category (e.g., Marketing sees "product launch, ad campaign")
- `powerplay models` command to list available models
- `powerplay jobs` command for background job management
- Streaming output renderer for real-time agent responses

### Phase 6: Memory & Knowledge

- Agent memory system for cross-session context retention
- Knowledge persistence layer
- Memory-aware workflow integration

### Phase 7: Directory Trust & Security Enhancements

- Directory trust system with prompt-based workflow (y/a/n)
- Trust modes: `full` (read/write/delete) and `read-only`
- Time-limited trust with `--expires <hours>` option
- Automatic trust cleanup for expired entries
- Protected file patterns (`.env`, `*.pem`, SSH keys, cloud credentials)
- Override mechanism for protected files (`unprotect`/`protect`)
- Automatic trust for system temp directories (`$TEMP`, `/tmp`)
- ~~Automatic trust for directories with `.powerplay.json` config~~ Removed — directories must be explicitly trusted
- Git-tracked file protection toggle
- Per-project configuration via `.powerplay.json`
- `init project` command for project-level config
- Security commands: `trust`, `untrust`, `list-trusted`, `protected-files`, `unprotect`, `protect`, `git-protect`

### Phase 8: Secure Credential Storage

- System keychain integration via `keytar` (Windows Credential Manager, macOS Keychain, Linux libsecret)
- `credentials` command: `status`, `set`, `get`, `delete`, `list`, `migrate`
- Async credential resolution with priority: environment > keychain > config file
- Migration utility to move plaintext credentials from config.json to keychain
- Security warnings when credentials stored in plaintext
- Graceful fallback when keychain unavailable

### Phase 9: Orchestration & Resilience

- Task dependencies in planning via `set_dependency` manager tool
- Agent-to-agent communication via `check_messages` tool
- Team export/import CLI commands (`powerplay team export`, `powerplay team import`) in JSON format
- Project boundary detection — auto-detect project root via `package.json`, `.git`, `Cargo.toml`, etc.
- Per-task cost estimation with token breakdown in execution summary
- Dollar cost estimation with built-in model pricing (Anthropic, OpenAI) and user overrides via `modelPricing` config
- Hard budget stop (`BudgetExceededError`) before each API call when over budget
- Retry with exponential backoff on transient API errors during task execution
- Session resume — agents remember prior context across CLI invocations
- Chat session isolation — chat uses dedicated sessions separate from task execution, with `purpose` field on `PersistedSession`
- Chat session persistence — chat sessions persist across `pp chat` invocations for conversational continuity
- Task execution awareness in chat — agents see recent task activity (last 5 actions) when chatting
- Agent output artifacts — files/commands tracked as structured artifacts
- Task ID prefix matching — `TaskStore.findByPrefix()` resolves truncated IDs shown by `status`
- Manager planning restricted to task tools only (`create_task`, `assign_task`, `set_dependency`) — prevents wasted iterations on status checks

### Phase 10: Cost Safeguards & Budget Tracking

- Bounded manager loops — `decompose`, `streamDecompose`, `assignTasks`, `chat` capped at configurable `maxManagerIterations` (default: 20)
- Budget re-check in all loops — `isOverBudget()` enforced after every API call in manager and orchestrator tool loops
- Agent message rate limiting — `send_message` capped at `maxMessagesPerAgentPerTask` (default: 10) to prevent agent conversation loops
- Max tasks per plan — `maxTasksPerPlan` (default: 25) limits task creation during decomposition
- Per-task token cap — `maxTokensPerTask` (default: 100K) prevents a single runaway task from consuming the entire budget
- Parallel execution throttle — `maxConcurrentTasks` (default: 5) semaphore for concurrent task execution
- Provider circuit breaker — `circuitBreakerThreshold` (default: 5) consecutive failures opens circuit with exponential cooldown (30s–5min)
- Earlier context compression — default threshold lowered from 70% to 50% of context window
- Project disk budget — `maxDiskUsageMB` (default: 500) per-project cumulative file write limit
- All limits configurable via `OrchestratorOptions`, support `0` = unlimited with startup warning
- Per-project token budget — `tokenBudget` and `tokenUsage` in `.powerplay.json` for cumulative cross-run budget tracking
- AI-assisted pricing update — `powerplay config update-pricing` queries the AI for current model pricing
- Budget and usage display in `powerplay status` — shows token usage, remaining budget, and estimated dollar cost

### Phase 11: VP/Director UX & Multi-Team Experience ✅

_Goal: The human acts as VP/Director managing multiple teams across disciplines with proper oversight._

- [x] Team-scoped tasks, queries, and filtering (`teamId`, `listByTeam()`, `clearByTeam()`)
- [x] Plan management: `--fresh` flag, `tasks clear`, `tasks list`, `tasks show`
- [x] Execution control: `stop` command, `reject --replan` with auto-replanning
- [x] Cross-team experience: `overview`, `chat --team`, `-t` flag on all team-scoped commands
- [x] Team directives: `DirectiveStore`, `directive add/list/remove`, auto-injection into prompts
- [x] Reporting: `history`, `agents stats`, `jobs watch`, budget/cost display
- [x] Team management: `team edit --add-role/--remove-agent`, `reset`

### Phase 12: Agent Collaboration & Awareness ✅

_Goal: Agents work together like real teammates — consulting, waiting, unblocking each other._

- [x] Inject pending messages into task context
- [x] Agent communication tools: `send_message`, `check_messages`, `list_team`, `help_request`
- [x] Waiting awareness with multi-agent waiting and unblock notifications
- [x] Manager as meeting facilitator via `facilitateDiscussion()`
- [x] Shared scratchpad tools: `scratchpad_write`, `scratchpad_read`, `scratchpad_append`, `scratchpad_list`
- [x] Parallel conversations: `start_conversation`, `check_conversations`, `get_conversation`, `end_conversation`
- [x] Help request session isolation, chat session isolation, per-agent execution guard
- [x] Configurable concurrency via `max-concurrent-tasks` config and `--concurrent` flag

### Phase 13: VP Directives & Agent Clarification (Partial) ✅

- [x] `powerplay directive` command with persistence and system prompt injection
- [x] Agent-to-human clarification via `ask_user` tool (foreground prompts, background queue via `powerplay answer`)

### Infrastructure ✅

- Test coverage expanded from 653 to 2593+ tests
- Background job system with worker process, graceful shutdown, auto-recovery
- CI/CD pipeline, conventional commits, release channels (stable/beta/edge)
- Typed error taxonomy, Zod validation, data migrations, structured logging
- Plugin architecture interfaces, API stability markers
- VS Code debug configs, shared test helpers, E2E smoke tests, live integration tests
- Web accessibility (WCAG 2.1 AA), atomic writes, cross-process safety
- Model pricing system, background-first execution, stale job detection

### Security Hardening ✅

- Directory trust system with explicit consent, read-only mode, time-limited trust
- Protected file patterns, credential keychain storage
- Command sandboxing: shell operator blocking, strict allowlist-only default
- Path security: null byte filtering, symlink resolution, UNC blocking, case-insensitive Windows checks
- Environment variable sanitization, audit logging with secret redaction
- SecurityManager API lockdown, tool RBAC per agent role
- Web API auth middleware, input validation on all endpoints

### Prompt Injection Hardening ✅

- Security preamble appended to all agent system prompts (injection-awareness instructions)
- Boundary wrapping utilities for untrusted content (`wrapToolOutput`, `wrapFileContent`, `wrapAgentMessage`, `wrapUserInput`, `wrapDirective`, `wrapTaskDescription`)
- Content escaping at 6 orchestrator injection points (directives, messages, tasks, help requests, scratchpad, check_messages)
- `read_file` and `run_command` tool output wrapped with boundary delimiters
- Manager objective prompts wrapped with boundary delimiters
- Session history sanitized on replay to prevent persistent injection across sessions
- Injection detector with 3 severity levels (low/medium/high), integrated at 4 input points (advisory, non-blocking)
- Injection detection stats exposed via `status --verbose`
- Default tool rate limiting changed from unlimited to 100 calls/minute
- Directive content validation on save (length limit + injection pattern rejection)
- Template integrity checking via SHA-256 hash verification
- Safe YAML parsing with explicit alias count limits
- Optional agent communication policy (`allowedPairs`, `requireManagerRelay`)

---

## Planned

> **Focused roadmap:** 5 phases ordered by impact. Each phase builds on the previous. Detailed items from the prior roadmap are preserved in the [Technical Backlog](#technical-backlog) section below.

### Phase A: Stabilization & Dogfooding

_Goal: Make the core workflow reliable enough for daily use. Ship v0.2.0._

#### Critical Bug Fixes

- [ ] **Circuit breaker failure count not reset** — reset on open→half-open→closed transition; add time-based decay
- [ ] **Per-task token isolation** — create per-task `TokenTracker` that rolls up to global; enforce `maxTokensPerTask` during parallel execution
- [ ] **Cross-process file locking** — add advisory locks before persistence writes to prevent data loss from racing CLI processes
- [ ] **Remaining generic `Error` throws** — replace `throw new Error()` in `executor.ts` and `scratchpad.ts` with typed errors
- [ ] **Conversation history hard cap** — add maximum history length with proactive compression

#### Workflow Quality

- [ ] **Automatic review routing** — completed tasks route to reviewer agent before marking done
- [ ] **Approval with feedback** — approve tasks with notes the agent should incorporate
- [ ] **VP as unblock authority** — when agents are stuck, VP can intervene and provide direction
- [ ] **Batch task creation** — manager outputs structured JSON plan in one LLM call instead of sequential `create_task` calls

#### Release

- [ ] Update `CHANGELOG.md` for v0.2.0
- [ ] Tag and publish v0.2.0 to npm
- [ ] Dogfood: complete at least 3 real projects end-to-end using Powerplay
- [ ] Document friction points discovered during dogfooding

### Phase A.5: Documentation & Website

_Goal: Powerplay is discoverable, understandable, and welcoming to non-developers. A polished docs site replaces raw markdown for public-facing documentation._

#### Documentation Overhaul

- [ ] **Rewrite `docs/README.md`** — real index with user-type navigation ("For Developers", "For Teams", "For Security")
- [ ] **Getting Started tutorial** — full walkthrough from `powerplay init` to completed project, with real CLI output
- [ ] **Troubleshooting guide** (`docs/troubleshooting.md`) — common errors and solutions
- [ ] **Non-developer use-case guides** — marketing campaign example, research project example, content workflow example
- [ ] **Web dashboard guide** (`docs/web-dashboard.md`) — setup, usage, screenshots
- [ ] **Plugin development guide** (`docs/extending-powerplay.md`) — custom provider, tool, and role examples
- [ ] **Add code examples to `api-reference.md`** — at least one working example per major class
- [ ] **Provider decision guide** in `configuration.md` — "Which provider should I choose?" with comparison matrix
- [ ] **Add sample CLI output** to `cli-reference.md` — show what commands actually print

#### Project Website (Starlight on GitHub Pages)

- [ ] **Landing page** — positioning statement, key differentiators, "Get Started in 5 Minutes" CTA
- [ ] **Docs site** — migrate markdown docs to Starlight (Astro-based static site generator)
- [ ] **Built-in search** — Starlight's built-in search across all documentation
- [ ] **Screenshots & visuals** — CLI output examples, web dashboard screenshots, architecture diagrams
- [ ] **Use-case showcase** — real examples of what teams have built with Powerplay
- [ ] Deploy to GitHub Pages at `powerplay.dev` or `<username>.github.io/powerplay`

### Phase B: Learning & Memory Architecture

_Goal: Agents and teams get better over time, like real employees. The core differentiator._

#### Learning Scopes

- [ ] **Agent-level learning** — each agent retains personal learnings across tasks ("I learned this codebase uses async/await")
- [ ] **Project-level learning** — team knowledge about a specific codebase ("The auth module was refactored in task #47")
- [ ] **Organization-level learning** — cross-project standards and patterns ("We always use conventional commits")
- [ ] Scoped knowledge store: `scope: "agent" | "project" | "organization"` with `scopeId`
- [ ] `save_learning` tool — agents write learnings during task execution: `save_learning(scope, content, memoryType)`
- [ ] Manager learns which agents excel at what (informs future task assignment)

#### Four-Tier Memory Model

Inspired by human memory — not a flat database, but a relevance engine with forgetting.

- [ ] **Tier 1: Core Memory** (permanent, small — max ~20 items per agent)
  - Agent identity, fundamental principles, defining learnings
  - Examples: "I always validate inputs before processing", "I follow TDD"
  - Never automatically pruned — new core memories must explicitly replace old ones
  - Agents can promote consolidated memories to core ("this is fundamental to how I work")
- [ ] **Tier 2: Working Memory** (ephemeral, current session)
  - Current task context, messages from other agents, active goals
  - Managed by existing `MemoryManager` compression
  - Cleared between sessions — compressed summaries move to Tier 3
- [ ] **Tier 3: Consolidated Memory** (medium-term, compressed — max ~200 items)
  - Summaries of past tasks, lessons learned, compressed insights
  - Stored with keywords/tags for relevance retrieval
  - Decay function: memories accessed recently stay strong, unused memories fade
  - Periodic reflection: agent consolidates multiple related memories into fewer, more general insights
- [ ] **Tier 4: Archive** (long-term, queryable but not loaded by default)
  - Full task history, conversation logs, all artifacts
  - Only loaded on explicit query ("What did I do on the auth module 3 months ago?")
  - Backed by `SessionStore` and `KnowledgeStore`

#### Relevance-Based Memory Loading

When starting a task, don't load all memories — load what's relevant (like a human brain):

- [ ] Relevance scoring: keyword match + recency + frequency + impact weight
- [ ] Knowledge compilation: merge relevant entries from core + consolidated + project + org into agent context
- [ ] Context budget: total memory injected must fit within a token budget (not overflow the context window)
- [ ] Forgetting curve: unused memories decay over time (Ebbinghaus-inspired)
  - Frequency: memories accessed often are stronger
  - Recency: recent memories are stronger
  - Impact: memories from critical events (production bugs, major decisions) decay slower
  - Connections: memories linked to many other memories are harder to forget

#### Memory Lifecycle

- [ ] Post-task retrospective: agent writes brief learnings after each task
- [ ] Consolidation job: after N tasks, agent "reflects" — compresses multiple entries into fewer, more general ones
- [ ] Promotion: agent or manager can promote consolidated memory to core tier
- [ ] Demotion: core memories that no longer apply can be demoted or archived
- [ ] Memory pruning: when a tier exceeds its size limit, lowest-relevance entries are archived or forgotten

### Phase C: Web Dashboard as First-Class Interface

_Goal: Non-developers can use Powerplay entirely through the web. The web becomes the primary interface for non-technical users._

#### Core Dashboard Upgrade

- [ ] SSE/WebSocket endpoint streaming orchestrator events in real-time
- [ ] Live task kanban board — cards move as agents work
- [ ] Live agent activity feed — see what each agent is doing right now
- [ ] Chat interface with streaming responses

#### Self-Service Management (No CLI Required)

- [ ] Team creation wizard matching CLI init flow
- [ ] Provider and model configuration page
- [ ] Directive management UI (add/edit/remove standing instructions)
- [ ] Plan approval/rejection workflow with inline feedback
- [ ] Task details view with execution history and cost breakdown
- [ ] Budget configuration and usage visualization

#### Security & Production Readiness

- [ ] Require `POWERPLAY_API_TOKEN` or reject non-localhost requests by default
- [ ] CSRF tokens and same-origin CORS
- [ ] Rate limiting middleware with Zod max-length schemas
- [ ] Content-Security-Policy header in Next.js middleware

### Phase D: Agent Quality & Performance

_Goal: Measure, track, and improve agent quality. You can't improve what you can't measure._

#### Metrics Foundation

- [ ] Track agent performance per skill domain (success rate, revision count, token efficiency)
- [ ] Task completion quality score — did VP approve without edits? How many revision cycles?
- [ ] Per-agent execution tracing: tool calls, reasoning steps, context window usage
- [ ] Wire structured `Logger` into orchestrator for every AI call (`model`, `tokens`, `latency`)

#### Specialization & Smart Assignment

- [ ] Agent skill specialization — agents get better at tasks they've succeeded at before
- [ ] Manager uses performance data for smarter task assignment
- [ ] Agent profiles — view an agent's history, strengths, and learnings from CLI and web

#### Quality Gates

- [ ] Partial approval — approve some planned tasks, send others back for replanning
- [ ] Delegation — route approval to another agent ("Let the architect decide")
- [ ] Custom role creation from CLI and web (not just preset templates)

### Phase E: Ecosystem & Scale

_Goal: Powerplay works at scale and integrates with the broader tool ecosystem._

#### Scale & Performance

- [ ] SQLite backend option (or single-file JSON) for better query performance
- [ ] Session partitioning — fresh sessions per batch, carry forward only core + consolidated memories
- [ ] Context window budgeting — proactive compression before hitting model limits
- [ ] Provider-aware tool handling — account for Claude vs GPT tool calling differences

#### Ecosystem Integrations

- [ ] Provider health checks and fallback chains
- [ ] Add remaining Cloudflare upstream providers (Cohere, HuggingFace, etc.)
- [ ] Webhook/API for external integrations (Slack notifications, CI triggers)
- [ ] VS Code extension — manage teams, view tasks, chat with agents from the editor
- [ ] Plugin development guide with complete examples
- [ ] Plugin marketplace — community-contributed roles, tools, and providers

#### Advanced Task System

- [ ] Sub-task decomposition — agents break large tasks into smaller ones
- [ ] Task templates for common workflows (e.g., "implement feature" = design → code → test → review)
- [ ] Task history and audit log — full timeline of every state change, assignment, and result
- [ ] Export to markdown reports (sprint summaries, task completion reports)

#### CLI & UX Polish

- [ ] Rich terminal UI with Ink components (spinners, progress bars, live task tracker)
- [ ] Agent output streaming in chat with markdown rendering
- [ ] `config set` subcommands for all provider fields
- [ ] `powerplay.yaml` per-project configuration (alternative to `.powerplay.json`)
- [ ] Git safety patterns in command validator (block `push --force`, `reset --hard`)

#### Infrastructure

- [ ] Team/task versioning and rollback

---

## Technical Backlog

_Ongoing work to address as encountered or before each major release._

### Data Integrity

- [x] Atomic JSON writes, config writes, dependency cycle detection
- [x] Idempotency tracking, transactional transitions, duplicate worker prevention
- [x] Cross-process cache refresh, auto-recovery with live worker check
- [ ] Cross-process file locking (tracked in Phase A)

### Performance & Scale

- [x] Knowledge caching, team description caching, persistence caching, async I/O
- [ ] Manager bottleneck — bulk task decomposition (tracked in Phase A)
- [ ] System prompt optimization — summarize to reduce per-call tokens
- [ ] Conversation history hard cap (tracked in Phase A)

### Error Handling

- [x] Actionable errors, transient feedback, provider wrapping, typed errors
- [ ] Remaining generic `Error` throws (tracked in Phase A)
- [ ] Unsafe type assertions in `cloudflare.ts` and `security.ts`

### Security (Remaining)

- [ ] Suggest trusting project from subdirectory
- [ ] Trust inheritance visualization in `security status`
- [ ] Git-tracked protection in file operations
- [ ] Authorization checks on task operations (manager/assignee only)
- [ ] Store read validation with optional Zod schema
- [ ] CLI Zod input validation for all command options
- [ ] Sandbox path validation (reject `/`, `../..`, `~`)
- [ ] Plaintext API key fallback warning with opt-in
- [ ] Persist injection detection stats across CLI invocations
- [ ] Template hash storage in `.powerplay/template-hashes.json`

### Test Coverage Gaps

- [ ] Untested providers: `OllamaProvider`, `OpenAIDirectProvider`, `CopilotProvider`
- [ ] Untested modules: `project-boundary.ts`
- [ ] Expand test factories with optional fields
- [ ] Error scenario provider mocks (streaming failures, timeouts, rate limits)

### Documentation

- [ ] Plugin development guide (`docs/extending-powerplay.md`)
- [ ] Troubleshooting guide (`docs/troubleshooting.md`)
- [ ] Web dashboard guide (`docs/web-dashboard.md`)

### Model Compatibility

- [ ] Provider-aware tool handling (tracked in Phase E)
- [ ] Tool definition validation per provider
- [ ] Streaming behavior normalization

### UX Polish

- [ ] Rich terminal UI with Ink components
- [ ] Agent output streaming in chat with markdown rendering
- [ ] Git safety patterns in command validator

---

## Future Vision

_Ideas for long-term exploration — not committed._

- Plugin marketplace for community-contributed roles, tools, and providers
- Desktop app (Electron/Tauri) wrapping the web dashboard
- Decentralized task claiming — agents self-organize from skill-matched queue
- Project-portable agent memory (`.powerplay/` directory tracked in git)
- `powerplay.yaml` per-project config alternative
- Agent evaluation benchmarks — dataset-based quality testing across models
- Mobile-responsive web dashboard
