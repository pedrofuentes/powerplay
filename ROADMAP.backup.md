# Powerplay Roadmap

## Completed

### Phase 1: Core Domain (MVP)

- Agent registry with role-based identity (name, domain, capabilities, system prompt)
- Team builder with manager/member hierarchy
- Task board with state machine lifecycle (pending -> planned -> approved -> in_progress -> review -> completed)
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
- 9 new tests covering all safeguards

### Infrastructure

- Test coverage expanded from 653 to 2378 tests
- Background job system with worker process
- `TESTING.md` documentation
- CI pipeline with GitHub Actions (build, lint, test, coverage)
- Conventional commits with commitlint + husky
- `CONTRIBUTING.md` guide
- `CHANGELOG.md` (Keep a Changelog format)
- Typed error taxonomy (`PowerplayError` base class + specific error types)
- Zod-based config schema validation
- Data migration system for JSON store versioning
- Coverage reporting with thresholds (core: 70%, CLI: 50%)
- Structured logging (Logger class with levels, sinks, child loggers)
- Token usage tracking (`TokenTracker`) with budget enforcement
- `--dry-run` flag for `powerplay run`
- `--budget` flag for per-run token limits
- Plugin architecture interfaces (`PowerplayPlugin`, `PluginRegistry`)
- API stability markers (`@public`, `@internal` JSDoc tags)
- Security warnings for API key file permissions
- Built-in tool executor (`BuiltinToolExecutor`) for file operations and terminal commands
- `--verbose` / `-v` global CLI flag for debug-level logging
- VS Code debug configurations (`.vscode/launch.json`)
- Shared test helpers and mock factories
- Automated E2E smoke tests and agent-driven tool tests
- Live integration tests with multi-provider support and verbose mode
- Atomic `AGENTS.md` documentation (root + package-level)
- `CLAUDE.md` and `.github/copilot-instructions.md` for cross-tool agent support
- Web error boundaries, Tailwind CSS migration, WCAG 2.1 AA accessibility
- `eslint-plugin-jsx-a11y` for web accessibility linting
- Dry-run output shows task dependencies (`Depends on: <taskIds>`)
- Next-step hints after `approve` and `reject` commands (guides to `run`, `--dry-run`, `--budget`)
- Model pricing system (`model-pricing.ts`) with built-in pricing for major models and user override support
- Background-first `powerplay run` — delegates to detached worker by default, `--foreground` for live output
- Graceful shutdown in foreground mode — SIGINT resets in-progress tasks to approved
- Auto-recovery on startup — detects orphaned in_progress tasks from crashes and resets them
- Stale job detection — `powerplay jobs list` checks worker PIDs and marks dead jobs as failed
- `in_progress → approved` state transition for task recovery
- Atomic config writes — `saveConfig()` and `saveProjectConfig()` use temp-file + rename pattern
- Duplicate worker prevention — `powerplay run` warns and aborts if worker already running for same team
- Concurrent plan warning — `powerplay plan` warns if another job is active for same team
- Cross-process task refresh — `JsonStore.get({ forceRefresh })` bypasses cache; Orchestrator re-reads from disk before task execution

### Phase 11: VP/Director UX & Multi-Team Experience

_Goal: The human acts as VP/Director managing multiple teams across disciplines with proper oversight._

#### Task Team-Scoping

- [x] `teamId` field on Task schema (optional for backward compat)
- [x] Team-scoped task queries: `TaskStore.listByTeam()`, `TaskStore.clearByTeam()`
- [x] `TaskBoard.listTasks()` supports `teamId` filter
- [x] `TaskBoard.clearByTeam()` for team-specific task clearing
- [x] Orchestrator loads only team-scoped tasks from store
- [x] Orchestrator stamps `teamId` on all created tasks
- [x] `powerplay status` scoped to active team — uses `listByTeam()` instead of `list()`
- [x] `powerplay status -t <name>` — explicit team override (same pattern as `chat --team`)
- [x] `powerplay status` respects `.powerplay.json` project config for team resolution
- [x] `powerplay run --dry-run` scoped to active team

#### Plan Management

- [x] `powerplay plan --fresh` — clear existing team tasks before planning
- [x] `powerplay tasks clear` — manual team-scoped task wipe with confirmation
- [x] `powerplay tasks list` — show tasks for active team only
- [x] `powerplay tasks show <taskId>` — detailed task view (description, deps, assignee, timestamps)

#### Execution Control

- [x] `powerplay stop [taskId]` — stop specific or all in-progress tasks (sets back to approved)
- [x] `powerplay reject --replan -r <reason>` — reject plan and auto-trigger replanning with feedback

#### Cross-Team Experience

- [x] `powerplay overview` — all teams at a glance with member counts and task stats
- [x] `powerplay chat --team <name>` — chat with agents from any team
- [x] `/team` hint in chat for cross-team switching
- [x] `-t, --team <name>` flag on all team-scoped commands (`status`, `approve`, `reject`, `stop`, `history`, `agents stats`, `directive`)
- [x] All team-scoped commands respect `.powerplay.json` project config via `loadEffectiveConfig()`

#### Team Directives

- [x] `DirectiveStore` persistence for team-wide standing instructions
- [x] `powerplay directive add <text>` — set persistent team directive
- [x] `powerplay directive list` — show active directives
- [x] `powerplay directive remove <id>` — remove a directive
- [x] Directives auto-injected into manager planning prompts

#### Reporting & Visibility

- [x] `powerplay history` — recent completed/rejected tasks with `--limit` option
- [x] `powerplay agents stats` — per-agent task completion and failure counts
- [x] `powerplay jobs watch <id>` — poll job until completion with live feedback
- [x] Budget and token usage display in `powerplay status` — shows remaining budget, progress percentage
- [x] Estimated dollar cost display in `powerplay status` — approximate cost based on model pricing
- [x] `powerplay config update-pricing` — AI-assisted pricing update for model cost tracking

#### Team Management

- [x] `powerplay team edit <name> --add-role <roleId>` — add agent from role template
- [x] `powerplay team edit <name> --remove-agent <agentId>` — remove agent by ID
- [x] `powerplay reset` — wipe all data with double confirmation

## Planned

> Phases are ordered for logical implementation — each builds on the previous.

### Phase 12: Three-Layer Learning & Memory Architecture

_Goal: Agents and teams get better over time, like real employees. Memory is structured, relevance-driven, and sustainable at scale._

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

### Phase 13: Agent Collaboration & Awareness ✅

_Goal: Agents work together like real teammates — consulting, waiting, unblocking each other._

- [x] **Inject pending messages into task context** — before `runTask()`, check MessageBus for unread messages and prepend them to the agent's prompt
- [x] **Worker agent communication tools** — agents get `send_message`, `check_messages`, `list_team` tools during task execution (rate-limited)
- [x] **Mid-task help requests** — agent sends `help_request` to another agent, orchestrator routes the question, runs the recipient agent, returns the answer, and lets the original agent continue
- [x] **Waiting awareness** — agents know who is waiting on them:
  - Agent statuses already support `waiting-on-agent` and `waiting-on-user`
  - When agent A requests input from agent B, set A to `waiting-on-agent` (waitingOn: B's id) and notify B: "Agent A is blocked waiting for your input on: ..."
  - When a task needs VP approval, the agent sees: "Waiting on VP approval for task #X"
- [x] **Multi-agent waiting** — multiple agents can wait on the same agent (e.g., developer and tester both waiting on architect's design decision)
- [x] **Unblock notifications** — when a waited-on agent responds or VP approves, waiting agents are automatically resumed with the response in their context
- [x] **Manager as meeting facilitator** — manager can query multiple agents on the same question, synthesize answers, and make a decision via `facilitateDiscussion()`
- [x] **Shared scratchpad** — agents can write/read from a shared document (beyond messages) for collaborative drafting via `scratchpad_write`, `scratchpad_read`, `scratchpad_append`, `scratchpad_list` tools
- [x] **Parallel conversations** — agents can start multi-turn conversations via `start_conversation` that run in parallel with isolated sessions. Multiple agent pairs (A↔B, C↔D) can converse simultaneously, bounded by `maxConcurrentTasks`. New tools: `start_conversation`, `check_conversations`, `get_conversation`, `end_conversation`
- [x] **Help request session isolation** — help requests use ephemeral sessions instead of reusing the agent's main task session, preventing history corruption during concurrent execution
- [x] **Chat session isolation** — `chatWithAgent` / `streamChatWithAgent` use dedicated chat sessions with `purpose: "chat"` separate from task execution sessions, preventing task monologue in chat responses. Chat sessions persist across CLI invocations and include task execution awareness (recent activity summary).
- [x] **Per-agent execution guard** — prevents same agent from running two tasks concurrently in the same batch
- [x] **Configurable concurrency** — `maxConcurrentTasks` is now user-configurable via `powerplay config set max-concurrent-tasks N` or `--concurrent` flag on `powerplay run`

### Phase 14: VP Directives & Quality Gates

_Goal: The human has real leadership power, and output quality is enforced._

- [x] **`powerplay directive`** command — VP sets standing instructions all agents receive ("We follow TDD", "All functions need docstrings")
- [x] Directives persist in project config and inject into all agent system prompts
- [ ] **Automatic review routing** — completed tasks route to reviewer agent before marking done (uses existing `review` task state)
- [ ] **Approval with feedback** — approve tasks with notes the agent should incorporate (not just approve/reject)
- [ ] Partial approval — approve some planned tasks, send others back for replanning
- [ ] Delegation — "Let the architect decide on this one" (route approval to another agent)
- [ ] **VP as unblock authority** — when agents are stuck waiting on each other, VP can intervene and provide direction
- [x] **Agent-to-human clarification** — agents can ask the VP/Director clarification questions mid-task via `ask_user` tool. Foreground mode: CLI prompts user immediately. Background mode: questions queued and answered via `powerplay answer`. Configurable rate limit (`max-questions-per-task`) and timeout (`question-timeout`).

### Phase 15: Agent Specialization & Growth

_Goal: Agents develop unique strengths based on track record._

- [ ] Track agent performance per skill domain (success rate, revision count, reviewer feedback)
- [ ] Agent skill specialization — agents get better at tasks they've succeeded at before
- [ ] Manager uses performance data for smarter task assignment
- [ ] Custom role creation from CLI/web (not just preset templates)
- [ ] Agent profiles — view an agent's history, strengths, and learnings

### Phase 15: Real-Time Web Dashboard

_Goal: Watch your team work live — the "wow" moment._

- [ ] SSE/WebSocket endpoint streaming orchestrator events in real-time
- [ ] Live task kanban board — cards move as agents work
- [ ] Live agent activity feed — see what each agent is doing right now
- [ ] Chat interface with streaming responses
- [ ] Provider configuration page
- [ ] Model selection UI
- [ ] Team creation wizard matching CLI init flow

### Phase 16: Advanced Task System

_Goal: Tasks behave like real project management._

- [ ] Sub-task decomposition — agents break large tasks into smaller ones
- [ ] Task templates for common workflows (e.g., "implement feature" = design → code → test → review)
- [ ] Task history and audit log — full timeline of every state change, assignment, and result
- [ ] Export to markdown reports (sprint summaries, task completion reports)
- [x] Multi-project portfolio view — "What are all my teams working on?" (`powerplay overview`)

### Phase 17: CLI & UX Polish

_Goal: Professional-grade developer experience._

- [x] Agent identification UX — resolve raw agent IDs to human-readable names across all CLI output
- [x] Configurable naming strategies (role-title, phonetic, celestial, numbered, custom)
- [x] Numbered references for tasks (#1, #2) and questions (Q1, Q2) instead of truncated IDs
- [x] Flexible agent lookup by name, role, or ID in `team edit`, `security audit`, `chat`, `answer`
- [x] Contextual action hints in `powerplay status` pending questions section
- [ ] Rich terminal UI with Ink components (spinners, progress bars, live task tracker)
- [ ] Agent output streaming in chat with markdown rendering
- [ ] `config set` subcommands for all provider fields
- [ ] `powerplay.yaml` per-project configuration (alternative to `.powerplay.json`)
- [ ] Git safety patterns in command validator (block `push --force`, `reset --hard`)

### Phase 18: Provider & Infrastructure

_Goal: Run anywhere, with any model._

- [ ] Add remaining Cloudflare upstream providers (Cohere, HuggingFace, etc.)
- [x] Direct OpenAI provider
- [x] Ollama provider for local models
- [ ] Provider health checks and fallback chains
- [ ] SQLite backend option for better query performance
- [ ] Team/task versioning and rollback

### Phase 19: Developer Ecosystem

_Goal: Powerplay becomes extensible and integratable._

- [ ] VS Code extension — manage teams, view tasks, chat with agents from the editor
- [ ] Git integration as agent tool — agents use git via terminal access, safety patterns in command validator
- [ ] Webhook/API for external integrations (Slack notifications, CI triggers)
- [ ] Plugin marketplace — community-contributed roles, tools, and providers

### Security Enhancements (ongoing)

- [x] Project boundary detection (auto-detect project root)
- [x] Remove `.powerplay.json` implicit trust — require explicit trust
- [x] Add trust check to `chat` and `plan` commands
- [x] Make SecurityManager required in BuiltinToolExecutor
- [x] Extract shared `checkDirectoryTrust()` utility for all commands
- [x] Sanitize environment variables before spawning agent commands (strip API keys, tokens, secrets)
- [x] Block shell operators in command validator (`&&`, `||`, `;`, `&`, `>`, `>>`, `$()`, backticks)
- [x] Remove `setUnsafeMode()` and `setPermissionHandler()` as public APIs — constructor-only
- [x] Protect `clearAuditLog()` — log the clear operation before clearing
- [x] Null byte filtering in path validation (BuiltinToolExecutor + FileSystemValidator)
- [x] Log all file operations including reads/lists in audit trail
- [x] Case-insensitive path comparison on Windows (NTFS bypass prevention)
- [x] Block UNC paths (`\\server\share`) in filesystem validator
- [x] Add `.powerplay.json` to `readOnlyPatterns` in default security policy
- [x] Move protected file patterns (SSH keys, GPG, service accounts) to core `blockedPaths`
- [x] Set restrictive file permissions (`chmod 600`) on stored data, `chmod 700` on log directories
- [x] Redact secrets (Bearer tokens, `sk-*` keys, Authorization headers) in audit logs
- [x] Filter tools by agent role definition — agents only receive configured tools
- [x] Change default command policy from `interactive` to `strict` (allowlist-only)
- [x] Integrate protected file checks into file system validator
- [ ] Suggest trusting entire project when running from subdirectory
- [ ] Trust inheritance visualization in `security status`
- [ ] Integrate git-tracked protection into file operations
- [ ] **Add authorization checks on task operations** — only manager can reassign tasks; only assignee/manager can update status
- [ ] **Web dashboard auth hardening** — require `POWERPLAY_API_TOKEN` or reject non-localhost requests by default
- [ ] **Web dashboard CSRF/CORS** — add CSRF tokens, restrict CORS to same-origin
- [ ] **Web dashboard rate limiting** — add rate limiting middleware; add max length to Zod schemas
- [ ] **Web dashboard CSP header** — add Content-Security-Policy in Next.js middleware
- [ ] **Store read validation** — accept optional Zod schema in JsonStore; validate on read, reject corrupted data
- [ ] **CLI Zod input validation** — add Zod schemas for all CLI command options (budget, taskId, team name, etc.); validate before passing to core
- [ ] **Sandbox path validation** — validate that resolved `sandboxPath` is within or below the project root; reject `"/"`, `"../.."`, `"~"` etc.
- [ ] **Plaintext API key fallback warning** — warn user when keychain is unavailable and keys fall back to plaintext `config.json`; consider encryption or explicit opt-in

### Technical Debt & Hardening (ongoing)

_Issues identified during code audit — fix as encountered or before v1.0._

#### Data Integrity

- [x] Atomic JSON writes (temp file + rename pattern) — prevents data corruption
- [x] Atomic config writes — `saveConfig()` and `saveProjectConfig()` use temp-file + rename
- [x] Dependency cycle detection — prevents silent infinite hangs
- [x] Idempotency tracking — prevent duplicate task execution on crash/retry
- [x] Transactional task transitions — validate dependencies before state changes
- [x] Duplicate worker prevention — warn and abort if background worker already running for same team
- [x] Concurrent plan detection — warn if another plan/run job is active for same team
- [x] Cross-process cache refresh — `forceRefresh` option on `JsonStore.get()` for critical reads
- [x] Auto-recovery with live worker check — only reset orphaned tasks if no live worker found
- [ ] **Cross-process file locking** — add advisory file locks (`proper-lockfile` or equivalent) before persistence writes to prevent silent data loss when two CLI processes race on `save()`

#### Performance & Scale

- [ ] Manager bottleneck — decompose tasks in bulk (JSON output) instead of sequential tool calls
- [ ] System prompt optimization — summarize skills/responsibilities to reduce per-call token waste
- [x] Knowledge context summarization — query result caching with 30-second TTL
- [x] Manager team description caching — don't rebuild member list on every decompose call
- [x] Persistence layer caching — in-memory cache in JsonStore eliminates N+1 read pattern
- [x] Async I/O — `saveAsync`, `getAsync`, `listAsync` methods on JsonStore for non-blocking operations
- [ ] **Conversation history hard cap** — add maximum history length with proactive compression; current threshold-only approach allows unbounded growth for large context windows

#### Error Handling

- [x] Actionable error messages — include fix instructions (e.g., "run `pp run --budget 20000`")
- [x] Transient error user feedback — show retry progress ("Rate limited. Retrying in 30s — attempt 2/3")
- [x] Provider-specific error wrapping — catch and contextualize per-provider errors
- [x] Shared provider error utilities — extracted `handleProviderApiError()` used by all providers
- [x] Typed errors — replaced generic `Error` throws with typed errors (ValidationError, WorkerError)
- [ ] **Remaining generic `Error` throws** — replace `throw new Error()` in `executor.ts` (lines ~59, 98, 120, 305) and `scratchpad.ts` (lines ~26–35, 66–67) with typed errors from `errors.ts`
- [ ] **Unsafe type assertions** — fix `as unknown as` cast in `cloudflare.ts` (use DI/factory pattern) and `as any` in `security.ts` (add missing `expired` field to `AuditEntry` type)

#### Model Compatibility

- [ ] Provider-aware tool handling — account for Claude vs GPT tool calling differences
- [ ] Tool definition validation per provider — skip unsupported tools
- [ ] Streaming behavior normalization — consistent events across providers

#### Security Hardening

- [x] Defense-in-depth documentation — clarify builtin tool security flow
- [x] Review state wired — completed tasks route to reviewer agent when available
- [x] Rate limiting on tool calls — prevent agent tool spam
- [x] Symlink resolution in path validation — prevent symlink escape from sandbox
- [x] Zod input validation on builtin tool handlers — replace unsafe type casts
- [x] `spawnSync` replaces `execSync` — proper child process cleanup on timeout
- [x] Web API authentication — `POWERPLAY_API_TOKEN` Bearer token middleware
- [x] Web API input validation — Zod schemas on all POST endpoints
- [x] Env var sanitization — strip sensitive vars before agent command spawning
- [x] Shell operator blocking — reject command chaining, pipes, redirects, subshells
- [x] SecurityManager API lockdown — remove mutable setters, constructor-only config
- [x] Null byte path filtering — prevent path traversal via `\0` injection
- [x] Audit log completeness — log all file ops (including reads) + redact secrets
- [x] Windows path hardening — case-insensitive checks + UNC path blocking
- [x] Tool RBAC — filter builtin tools per agent role definition
- [x] Strict default command policy — allowlist-only by default

#### Scale & Concurrency

_What breaks at 20 agents, 500 tasks, or large projects — address before production use._

- [ ] **Session partitioning** — start fresh task execution sessions per task batch instead of unbounded history growth; carry forward only core + consolidated memories (chat sessions already use separate persistent sessions)
- [ ] **Batch task creation** — manager outputs a structured JSON plan in one LLM call instead of calling `create_task` 50 times sequentially (quadratic cost reduction)
- [x] **Pre-execution cost estimation** — estimate total cost before `execute()` based on average tokens-per-task from history; prompt user "Estimated cost: $12.50 for 200 tasks. Proceed?"
- [ ] **Decentralized task claiming** — agents claim tasks from a skill-matched queue instead of manager assigning each one; manager sets priorities and reviews, team self-organizes
- [ ] **Worker process execution** — run agents in separate worker processes (`worker.ts`) for true parallel execution; current `execSync` blocks the event loop for all agents
- [ ] **Single-file persistence** — intermediate step before SQLite: store all tasks in one `tasks.json` instead of 1000 individual files; eliminates `readdir` + `readFile` × N on every `list()` call
- [ ] **Context window budgeting** — track total tokens per agent across system prompt + history + knowledge + tools; warn/compress proactively before hitting model limits
- [ ] **Web dashboard as control center** — web API layer that can trigger actions (approve, reject, run, chat), not just read data; becomes primary interface at scale

#### Concurrency & Correctness

_Race conditions and data integrity issues in the parallel execution engine — fix before production use._

- [x] **Token/cost tracking race condition** — non-atomic read-modify-write on `taskCosts` Map during `Promise.all()` batch execution; concurrent tasks can lose cost updates. Fix: accumulate costs locally per task, merge after batch completes
- [x] **Session history corruption during help requests** — ~~help requests mutate the same `session.history` array concurrently with the main task; memory compression also mutates in-place. Fix: clone history for help request sessions~~ Fixed: help requests now use ephemeral isolated sessions, cleaned up after response
- [ ] **Circuit breaker failure count not reset** — when circuit reopens after cooldown, failure counter isn't cleared; a single new failure immediately re-opens. Sub-threshold failures never decay. Fix: reset count on open→half-open→closed transition; add time-based decay
- [ ] **Per-task token isolation** — global `TokenTracker` doesn't tag tokens by taskId; no per-task `TokenTracker` exists. `maxTokensPerTask` cannot be reliably enforced during parallel execution. Fix: create per-task trackers that roll up to global

#### Test Coverage

_Gaps identified during codebase analysis — address before v1.0._

- [ ] **Untested provider implementations** — `OllamaProvider`, `OpenAIDirectProvider`, and `CopilotProvider` have zero dedicated unit tests; add tests for chat completion, streaming, and error handling (auth, rate limits, timeouts)
- [ ] **Untested security modules** — `project-boundary.ts` has no corresponding test file; add tests for boundary detection edge cases and concurrent writes
- [ ] **Expand test factories** — `makeAgent()`, `makeTask()` in `packages/core/tests/helpers/factories.ts` lack optional fields (`systemPrompt`, `retryPolicy`, `priority`, `plan`, `result`); many test files duplicate local helpers instead of using shared ones
- [ ] **Error scenario provider mocks** — `makeMockProvider()` returns only hardcoded success; add support for streaming failures, partial responses, connection timeouts, rate limit errors, and tool call errors

#### Documentation & Observability

- [ ] **Plugin development guide** — `plugins.ts` has a clean `PluginRegistry` API but no documentation; create `docs/extending-powerplay.md` with a complete example (custom provider, tool, and role)
- [ ] **Troubleshooting guide** — common errors (auth failures, budget exhaustion, provider timeouts, circuit breaker trips) not addressed; create `docs/troubleshooting.md`
- [ ] **Web dashboard documentation** — no guide for web UI usage, setup, or limitations; create `docs/web-dashboard.md`
- [ ] **Orchestrator observability** — wire structured `Logger` into orchestrator for every AI call (`model`, `tokens`, `latency`); add agent execution tracing (tool calls, reasoning steps, context window usage)
