# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **Fix chat session contamination when agent is working on a task** — `chatWithAgent` and `streamChatWithAgent` now use dedicated chat sessions separate from task execution sessions. Previously, chat reused the agent's task session (via `agentSessions`), causing the AI to respond with internal task monologue instead of conversational replies when the agent was busy. Chat sessions are now created fresh via `createFreshSession()` to avoid resuming persisted task history, while still injecting task awareness (current tasks, messages, teammates) on the first message. Chat guidance enhanced with `[Chat mode]` prefix for clearer mode signaling.
- **Add chat session persistence across CLI invocations** — Chat sessions now persist to disk and resume when `pp chat` is run again, giving agents conversational continuity for long-running teams. Added `purpose` field (`"chat"` | `"task"`) to `PersistedSession` to distinguish session types. Task session resume logic explicitly excludes chat sessions (and vice versa) to prevent cross-contamination. Backward compatible — old sessions without `purpose` default to `"task"`.
- **Add task execution awareness in chat** — When chatting with an agent that has an active task session, the agent now sees a summary of its recent task execution activity (last 5 assistant messages from the persisted task session). This gives the agent awareness of what it's been doing in the background worker without leaking raw task execution history into the chat conversation.

### Security

- **Prompt injection hardening** — Comprehensive defense-in-depth against prompt injection across all agent communication paths:
  - All agent system prompts now include a security preamble instructing agents to treat tool outputs, file contents, and inter-agent messages as data, not instructions
  - Untrusted content (file reads, command output, task descriptions, agent messages) wrapped with `[BOUNDARY:...]` structural delimiters before injection into prompts
  - Content escaping neutralizes closing XML tags (`</directives>`, `</tool_result>`), role markers (`Human:`, `Assistant:`), and ChatML tokens at 6 orchestrator injection points
  - Session history sanitized on replay to prevent persisted injection across sessions
  - Pattern-based injection detector integrated at 4 input points (task descriptions, messages, scratchpad writes, help requests) — advisory logging, non-blocking
  - Directive content validated on save: 10K character limit and injection pattern rejection
  - Template integrity checking via SHA-256 hash verification on role YAML files
  - Safe YAML parsing with explicit `maxAliasCount: 100` to prevent billion-laughs DoS
  - Optional agent communication policy (`allowedPairs`, `requireManagerRelay`) for restricting inter-agent messaging
- **Enable rate limiting by default** — Default `maxCallsPerWindow` changed from `0` (unlimited) to `100` per minute in security policy. Prevents unbounded tool call spam from compromised agents.
- **Fix cross-drive trust bypass on Windows** — `path.relative()` across different Windows drives (e.g., C: → S:) returns an absolute path instead of a `..`-prefixed one, causing `findTrustEntry()` and `isWithinTempDir()` to falsely match directories on different drives as trusted. Any trusted entry on one drive would implicitly trust ALL directories on other drives. Added `isAbsolute()` guard to all three affected path comparisons.
- **Remove `.powerplay.json` implicit trust** — directories containing `.powerplay.json` no longer receive automatic full trust. Trust must now be granted explicitly via `powerplay security trust <path>` or by answering "yes" during `powerplay init`. This is a **breaking change** for users who relied on implicit trust.
- **Add trust check to `chat` command** — `powerplay chat` now verifies directory trust before starting, matching the same behavior as `powerplay run`. Previously, chat sessions granted agents full file access without a trust prompt.
- **Add security to `plan` command** — `powerplay plan` now creates a SecurityManager with workingDirectory and checks directory trust. Previously, planning had no security guardrails.
- **Make SecurityManager required in BuiltinToolExecutor** — `securityManager` is now a mandatory field. All security checks run unconditionally instead of being silently skipped when SecurityManager was undefined. The Orchestrator auto-creates a default restrictive SecurityManager as a fallback.
- **Extract shared trust utility** — `checkDirectoryTrust()` is now a shared utility (`cli/src/utils/trust.ts`) reused by `run`, `chat`, and `plan` commands for consistent trust enforcement.
- **Sanitize environment variables in agent commands** — `run_command` now strips sensitive env vars (`API_KEY`, `SECRET`, `TOKEN`, `AWS_*`, `ANTHROPIC*`, etc.) before spawning child processes. Previously, agents could exfiltrate API keys via `echo $ANTHROPIC_API_KEY`.
- **Block shell operators in command validator** — Commands containing `&&`, `||`, `;`, `&`, `>`, `>>`, `$(`, backticks are now rejected. Previously, agents could chain malicious commands after legitimate ones.
- **Lock down SecurityManager API** — `setUnsafeMode()` and `setPermissionHandler()` removed as public methods. Both are now constructor-only to prevent runtime security bypasses. `clearAuditLog()` now logs the clear operation before clearing.
- **Null byte path filtering** — File paths containing null bytes (`\0`) are now rejected in both `BuiltinToolExecutor` and `FileSystemValidator` to prevent path traversal attacks.
- **Log all file operations** — Read and list operations are now included in the audit log. Previously only writes/deletes were logged, allowing silent data exfiltration.
- **Case-insensitive path checks on Windows** — Path boundary validation now uses case-insensitive comparison on Windows to prevent NTFS case sensitivity bypass.
- **Block UNC paths** — `\\server\share` and `//server/share` paths are rejected in both `BuiltinToolExecutor` and `FileSystemValidator` to prevent network path escape.
- **Protect config files from agents** — `.powerplay.json` added to `readOnlyPatterns`; SSH keys, GPG keys, service account files added to `blockedPaths` in the default security policy.
- **Filter tools by agent role** — Agents now only receive the tools specified in their `tools` config array. Previously all agents got all tools regardless of role.
- **Restrictive file permissions** — Stored data files are now `chmod 600` on Unix; audit log directory is `chmod 700`.
- **Redact secrets in audit logs** — Bearer tokens, API keys (`sk-*`), and Authorization headers are redacted before logging.
- **Default command policy changed to strict** — Only explicitly allowlisted commands are allowed by default. Expanded default allowlist with common dev tools.

### Features

- **Injection detection stats in CLI** — `powerplay status --verbose` now shows a `🛡️ Injection Detection` section with total checks, detection count, and per-source breakdown.
- **Read-only trust mode** — directory trust now supports a `read-only` mode where agents can read files and list directories but cannot write, delete, or run commands. The `BuiltinToolExecutor` enforces this at both the tool-definition level (only `read_file` and `list_directory` are offered) and the execution level (write tools are rejected as defense-in-depth). The Orchestrator accepts a `trustMode` option (`"full" | "read-only"`) which is passed through from CLI commands.
- **Two-step trust flow in init** — `powerplay init` and `powerplay init project` now use a two-step trust prompt: first asking for full trust, then offering read-only as a fallback if declined. Declining both shows a clear warning about consequences.
- **Interactive read-only trust option** — `checkDirectoryTrust()` now offers `[r]ead-only` alongside `[y]es / [a]lways / [n]o`. It returns a `TrustCheckResult` with the trust mode so CLI commands can pass it to the Orchestrator.
- **Chat task context injection** — `chatWithAgent()` and `streamChatWithAgent()` now inject the agent's currently assigned tasks (in-progress, approved, planned, pending, review) into the first chat message. Previously, agents had no awareness of their work during chat sessions, making it impossible to discuss in-progress tasks. Unread teammate messages are also injected alongside task context.
- **Agent tool access in chat mode** — `chatWithAgent()` and `streamChatWithAgent()` now provide full tool access (read_file, write_file, delete_file, list_directory, run_command) and communication tools (send_message, check_messages, ask_user, etc.) with a tool execution loop. Previously, chat agents had zero tool capability and could only respond with text.
- **Background worker tool access** — `worker.ts` now configures the Orchestrator with workingDirectory, securityManager, sessionStore, knowledgeStore, questionStore, and all configuration limits. Previously, background workers created a bare Orchestrator without file/terminal tools, causing agents to produce no output.
- **Streaming task execution tools** — `streamRunTask()` now injects all contexts (knowledge, messages, collaboration, waiting, user interaction), passes tools, and implements a full streaming tool execution loop. Previously, it was a minimal stub with no tool access.
- **Review task tools** — `runReviewTask()` now provides reviewers with read_file, list_directory, and run_command tools so they can inspect actual files and run tests to verify work. Previously, reviewers could only see what the executing agent included in its text output.
- **CLI agent identification UX** — agents are now displayed by human-readable names instead of raw IDs
  - Configurable naming strategies: `role-title` (default), `phonetic` (NATO alphabet), `celestial` (planets/stars), `numbered`, `custom`
  - Naming strategy chosen during `powerplay init` team setup
  - `NamingStrategy` field added to `TeamConfig` (backward-compatible, defaults to `role-title`)
  - Agent name generators for each strategy (`generateAgentName()`)
- **Numbered task/question references** — tasks show `#1`, `#2` and questions show `Q1`, `Q2` instead of truncated 8-character IDs
  - `powerplay answer Q1 "yes"` instead of `powerplay answer a1b2c3d4 "yes"`
  - Shared `numbered-refs` utility for consistent reference generation

### Bug Fixes

- **Conversation tools blocked by SecurityManager** — `start_conversation`, `check_conversations`, `get_conversation`, `end_conversation`, and `ask_user` were not listed in `SecurityManager.isBuiltInTool()`, causing them to be blocked as "External plugin not from trusted source" when the default security policy disables external plugins. Added all five tools to the built-in tools list.

- **Failed task deadlocks dependent tasks** — When a task failed (status `rejected`), all tasks depending on it remained stuck forever because `getReadyTasks()` required all dependencies to be `completed`. Added `rejectWithCascade()` to `TaskBoard` which transitively rejects all dependent tasks with a clear "Blocked by failed dependency" message. The execution loop now retries non-transient failures once before cascading rejection.

- **Session not found during task execution** — Agent sessions could be lost mid-execution, causing `Session "..." not found` errors. Added defensive session recovery in `runTask()`: if `executor.run()` throws a "not found" error, the session is automatically recreated via `ensureAgentSession()` and the call is retried.

- **Agents send messages without receiving responses** — Agents using `send_message` (without `type: "help_request"`) would send questions to teammates and then complete their task without waiting for or receiving any response. Improved collaboration context and tool descriptions to clearly distinguish synchronous communication (`help_request` type — blocks and returns the answer) from fire-and-forget messaging (all other types — no response returned). Tool descriptions now warn that regular messages do not deliver responses during the current task.

- **Agents unaware of team directives in chat mode** — Despite directives being injected into the first user message, agents didn't reliably recognize them as authoritative standing instructions. Root cause: directives were placed in the user message text (only on the first chat turn), not in the system prompt. The system prompt (`buildSystemPrompt()`) contained only the agent's role, personality, skills, and responsibilities — never directives. Additionally, `chatWithManager()` had zero directive injection. Fixed by moving directive context into the agent's **system prompt** via `AgentExecutorOptions.directiveContext`. The Orchestrator now builds the directive text once in its constructor and passes it to the executor, which appends it to every agent's system prompt on every API call. This ensures all agents (including the manager) see directives persistently across all turns and execution paths (chat, task, stream, review, plan). Removed redundant per-call `buildDirectiveContext()` and `prependDirectives()` injections.

- **Team directives not passed to agents** — directives added via `powerplay directive add` were only injected during planning (the manager's objective) but never reached agents during task execution, chat, or review. Fixed by: (1) passing `DirectiveStore` from all CLI entry points (`plan`, `run`, `chat`, `worker`) to the Orchestrator, and (2) injecting directive context into `runTask()`, `streamRunTask()`, `chatWithAgent()`, `streamChatWithAgent()`, and `runReviewTask()` prompts via a new `buildDirectiveContext()` method. Agents now see a "Team Directives (always follow these)" section in every interaction.

- **Streaming chat tool_call XML leak** — `streamChatWithAgent()` and `streamChatWithManager()` now filter `<tool_call>` and `<tool_result>` XML tags from `text_delta` events. Previously, if a model emitted XML tags as plain text during streaming, they would appear in the user's terminal. Non-streaming paths already had this protection; streaming paths now use `filterStreamToolCallXml()` with cross-chunk buffering for tags that span multiple text_delta events.

- **Session resume across CLI invocations** — chatting with an agent after a rebuild or new CLI invocation would throw `Session "X" not found`. The orchestrator cached session IDs via `resumeAgentSessions()` at startup, but the lazily-created executor never loaded them into memory. Added `ensureAgentSession()` helper that detects stale session IDs and reloads sessions from the SessionStore. Applied to all 6 session-get-or-create call sites (chat, task execution, review, discussion).

- **Manager always plans during chat** — `chatWithManager()` passed messages directly to `manager.chat()` with all planning tools (create_task, assign_task, etc.) but no guidance to converse naturally. The model would always try to plan and assign tasks. Added `[Chat mode]` guidance prefix telling the manager to respond conversationally and only use tools when explicitly asked.

- **Background worker token tracking** — `powerplay run` (background mode) never created a `TokenTracker` or persisted token usage to `.powerplay.json`, so `powerplay status` always showed stale token counts. The worker now initializes a `TokenTracker` with the project budget, passes it to the orchestrator, and persists cumulative usage after execution (including partial usage on failure).

- **Pricing display clarity** — `powerplay config update-pricing` now shows a descriptive header `"Pricing Update ($/1M tokens: input/output)"` and adds `$` signs to prices (e.g., `$3.00/$15.00` instead of `3.00/15.00`)

- **Consistent task ordering** — tasks are now sorted by `createdAt` ascending in both `TaskStore.listByTeam()` and `TaskBoard.listTasks()`, ensuring `powerplay plan`, `powerplay status`, and `powerplay tasks list` all show tasks in the same order
- **Task ID visibility** — all task table displays (plan, status, tasks list, approve/reject --replan) now include a truncated 8-character ID column so users can identify and reference tasks
- **`#N` ref support in `tasks show`** — `powerplay tasks show #3` now resolves numbered references, in addition to raw IDs and prefix matches
- **Agent names in plan/approve tables** — `displayPlan()` and `displayRevisedPlan()` now resolve agent IDs to human-readable names using `resolveAgentDisplay()`, consistent with `status` and `tasks list`
- **Agent communication visibility in foreground mode** — `powerplay run --foreground` now shows:
  - Agent-to-agent messages: `💬 Developer → Architect: Can you review the schema?`
  - Agent status changes: `◉ Developer is now busy` / `◑ Architect is now waiting-on-agent`
  - Task lifecycle events with task titles and agent names instead of raw IDs: `Starting: "Design Architecture" [Architect]`
- **Agent team awareness** — agents now know their team name, their own identity within the team, their manager, and all teammates when executing tasks or chatting via `powerplay chat`
- **Chat tool call handling** — `chatWithAgent()` now passes communication tools and executes a tool loop so agents can use `list_team`, `send_message`, etc. properly during chat; residual `<tool_call>` XML tags are stripped from responses
- **Flexible agent lookup** — `team edit --remove-agent`, `security audit --agent`, and `chat` now accept agent name, role title, role ID, or raw ID
- **Contextual action hints** — `powerplay status` pending questions section now shows copy-pasteable commands
- **Agent-to-human clarification (`ask_user` tool)** — agents can now ask the VP/Director clarification questions during task execution
  - Foreground mode: CLI prompts the user immediately and returns their answer to the agent
  - Background mode: questions queued in `QuestionStore`, answered via new `powerplay answer` command
  - Configurable rate limit (`max-questions-per-task`, default: 3) and timeout (`question-timeout`, default: 300s)
  - System prompt injection makes all agents aware of the capability
  - New orchestrator events: `user_question`, `user_answer`, `question_timeout`
  - Pending questions shown in `powerplay status`
  - `QuestionStore` persistence with status transitions (pending → answered/timed_out/skipped)

### Security

- Replace `execSync` with `spawnSync` for safer command execution in builtin tools
- Add Zod input validation to all builtin tool handlers (replaces unsafe type casts)
- Add token-based API authentication to all web API routes (`POWERPLAY_API_TOKEN`)
- Add Zod request body validation to web API POST endpoints
- Add TOCTOU-safe file path validation improvements

### Reliability

- Add jitter to exponential backoff retry logic (prevents thundering herd)
- Atomic task execution state transitions (prevents double execution)
- Message bus now caps messages at 10,000 (prevents unbounded memory growth)
- Message bus listener errors now logged instead of silently swallowed
- Extract CircuitBreaker into standalone reusable class
- Add graceful shutdown handlers (SIGINT/SIGTERM) to CLI
- Add async I/O methods to JsonStore (`saveAsync`, `getAsync`, `listAsync`)
- Atomic config writes — `saveConfig()` and `saveProjectConfig()` now use temp-file + rename pattern (prevents partial reads)
- Duplicate worker prevention — `powerplay run` warns and aborts if a background worker is already running for the same team
- Concurrent plan warning — `powerplay plan` warns if another plan or run job is active for the same team
- Cross-process task refresh — Orchestrator re-reads task state from disk before execution (prevents stale cache)
- `JsonStore.get()` supports `forceRefresh` option to bypass in-memory cache

### Performance

- Add in-memory cache to JsonStore persistence layer (eliminates N+1 reads)
- Add query result caching to KnowledgeStore (30-second TTL)

### Observability

- Migrate all `console.warn`/`console.error` in core to structured Logger
- Add correlation IDs (traceId) to Orchestrator for operation tracing
- Add per-task timing metrics (duration, token usage) logged at DEBUG level
- Log message bus listener errors with channel context

### Code Quality

- Extract shared provider error handling into `error-utils.ts` (~200 LOC deduplication)
- Replace generic `Error` throws with typed errors (ValidationError, WorkerError)
- Add JSDoc documentation to top 20 exported functions/classes
- Update API reference with TokenTracker, BuiltinToolExecutor, SecurityManager docs

### Testing

- Web package: 18 → 89 tests (component tests, auth tests, integration tests)
- Core package: 1010 → 1320 tests (circuit breaker, error utils, store integration, planning tools, prefix matching, model pricing, recovery transitions, cost estimation)
- CLI package: 621 → 765 tests (worker error messages, approve/reject hints, dry-run dependencies, update-pricing, project budget, team-scoped commands, background-first run, cost estimation)
- Total: 1649 → 2174 tests
- Add cross-package integration tests with real store behavior
- Add integration-style web tests with in-memory backed stores

### Fixed

- `powerplay status` now correctly scopes tasks to the active team (was showing all tasks from all teams)
- `powerplay status` now respects `.powerplay.json` project config for team resolution (was only reading global config)
- `powerplay run --dry-run` now correctly scopes tasks to the active team
- Add `-t, --team <name>` flag to `powerplay status` for explicit team override
- `powerplay agents stats`, `history`, `approve`, `reject`, `stop`, `directive` now respect `.powerplay.json` project config (was only reading global config)
- Add `-t, --team <name>` flag to `agents stats`, `history`, `approve`, `reject`, `stop`, `directive` for explicit team override
- Simplified `powerplay init` flow — removed duplicate "project type" and "tools" questions
- Fix: `taskCosts` Map race condition — each task now gets its own cost object before concurrent execution

### Changed

- **`powerplay run` now delegates to background worker by default** — terminal is freed immediately; use `powerplay status --watch` to monitor progress
- Add `--foreground` flag to `powerplay run` for live output mode (previous default behavior)
- Remove `--delegate` flag (now the default behavior)
- Foreground run (`--foreground`) now gracefully resets in-progress tasks on Ctrl+C / SIGINT
- Auto-recovery: `powerplay run` detects orphaned `in_progress` tasks from previous interrupted runs and resets them to `approved` automatically
- Stale job detection: `powerplay jobs list` auto-detects dead worker processes and marks them as failed
- Allow `in_progress → approved` state transition for task recovery (used by graceful shutdown and auto-recovery)
- `powerplay init` directive prompts now show domain-appropriate examples (e.g., Marketing teams see "product launch, ad campaign" instead of "web app, API")

### Added

- **Pre-execution cost estimation** — estimates total cost before `execute()` based on historical tokens-per-task averages
- `--estimate` flag for `powerplay run` — show cost preview and exit
- `--cost-limit <dollars>` flag — abort if estimated cost exceeds threshold
- `-y, --yes` flag — skip pre-execution cost confirmation prompt
- `--dry-run` now includes cost estimation alongside task preview
- Per-task `tokenUsage` field persisted on completed tasks (enables historical cost analysis)
- `estimateExecutionCost()` and `computeHistoricalAverages()` exported from `@powerplay/core`
- Confidence levels (low/medium/high) based on historical task count
- Team name normalization: case-insensitive lookup, unique name enforcement, and auto-trim whitespace
- `DuplicateTeamNameError` for clear error messages when team name conflicts are detected
- Task dependencies in planning via `set_dependency` manager tool
- Agent-to-agent communication via `check_messages` tool
- Per-task cost estimation with token breakdown in execution summary
- Hard budget stop (`BudgetExceededError`) thrown before each API call when over budget
- Team export/import CLI commands (`powerplay team export`, `powerplay team import`) in JSON format
- Project boundary detection — auto-detect project root via `package.json`, `.git`, etc.
- Retry with exponential backoff on transient API errors during task execution
- Session resume — agents remember prior context across CLI invocations
- Agent output artifacts — files created/deleted and command outputs tracked as structured artifacts
- Live auto-updating dashboard with `powerplay status --watch` and configurable `--interval`
- Rich agent statuses: `waiting-on-user`, `waiting-on-agent`, `blocked` in addition to existing statuses
- Comprehensive documentation: `AGENTS.md`, `docs/architecture.md`, `docs/api-reference.md`, `docs/cli-reference.md`, `docs/configuration.md`
- CI pipeline with GitHub Actions (build, lint, format check, test with coverage)
- Conventional commits with commitlint and husky
- `CONTRIBUTING.md` guide for contributors
- Typed error taxonomy (`PowerplayError`, `TaskNotFoundError`, `ProviderAuthError`, etc.)
- Zod-based config schema validation for `powerplay.json`
- Data migration system for JSON store versioning
- Coverage reporting with thresholds (core: 70%, cli: 80%, web: 40%)
- CLI test coverage expanded from 306 to 621 tests (86% statement coverage)
- Structured logging via `pino`
- Token usage tracking and cost controls with budget limits
- `--dry-run` flag for `powerplay run` to preview plans without AI calls
- `--verbose` / `-v` global CLI flag for debug-level logging
- API stability markers (`@public`, `@internal`, `@experimental`) in JSDoc
- Plugin architecture interfaces for custom providers and tools
- Security warnings for API key file permissions
- Web error boundaries (`error.tsx`, `global-error.tsx`) for crash recovery
- Tailwind CSS migration for web dashboard (replacing inline styles)
- WCAG 2.1 AA accessibility improvements (color contrast, aria-labels, heading hierarchy)
- `eslint-plugin-jsx-a11y` for web accessibility linting
- VS Code debug configurations (`.vscode/launch.json`) for CLI, tests, and web
- Shared test helpers: `makeAgent()`, `makeTask()`, `makeMockProvider()`, `mockConfig()`
- Automated E2E smoke tests for CLI (spawn binary in isolated temp dir)
- Live integration tests for providers, filesystem, and terminal (opt-in via `POWERPLAY_LIVE_TESTS`)
- Nightly CI workflow for live tests (`.github/workflows/live-tests.yml`)
- Atomic `AGENTS.md` documentation (root + package-level files)
- `CLAUDE.md` and `.github/copilot-instructions.md` for cross-tool agent support
- `powerplay update` command with channels (stable, beta, edge)
- Symlink resolution in sandbox path validation — prevents symlink escape attacks
- Per-agent tool call rate limiting — configurable `maxCallsPerWindow` and `rateLimitWindowMs` in `ToolPolicy`
- Retry feedback events — `task_retry` orchestrator event emitted during transient error retries
- Provider-specific error wrapping — all provider errors now wrapped in typed `ProviderError`/`ProviderAuthError`
- Actionable error messages — `BudgetExceededError`, `InvalidTransitionError`, `ProviderAuthError` include fix suggestions
- Transactional task transitions — dependency validation before task execution (prevents starting tasks with unfinished deps)
- Idempotency tracking — `executionId` on tasks prevents duplicate execution on crash/retry
- Manager team description caching — `formatMemberDescriptions()` result cached per session
- Task ID prefix matching — `TaskStore.findByPrefix()` resolves truncated IDs (like git short hashes)
- Dry-run output now shows task dependencies (`Depends on: <taskIds>`)
- Next-step hints after `approve` and `reject` commands (guides to `run`, `--dry-run`, `--budget`)
- Dollar cost estimation in execution summary — built-in pricing for major models (Anthropic, OpenAI), user overrides via `modelPricing` config
- AI-assisted pricing update — `powerplay config update-pricing` queries the AI for current model pricing and saves to config
- Per-project token budget — `tokenBudget` and `tokenUsage` fields in `.powerplay.json` for cumulative cross-run budget tracking; effective budget is `min(runBudget, projectRemaining)`
- Budget and usage display in `powerplay status` — shows token usage, remaining budget, progress percentage, and estimated dollar cost
- Token usage and estimated cost display in status (even without budget set) — shows cumulative tokens and approximate dollar value

### Fixed

- `approvePlan()` and `rejectPlan()` now work across CLI sessions by falling back to TaskBoard persistence
- Manager planning now uses restricted tool set (`create_task`, `assign_task`, `set_dependency` only) — prevents wasted iterations on status checks and unanswerable user questions
- `streamDecompose()` now includes actual tool results in feedback (matching `decompose()` behavior) — prevents manager from calling `check_status` to find task IDs it just created

## [0.1.0] - 2024-12-01

### Added

- Initial release
- Agent registry with role-based identity
- Team builder with manager/member hierarchy
- Task board with state machine lifecycle
- AI engine: executor, manager, orchestrator
- JSON file persistence for teams, tasks, and sessions
- Message bus for inter-agent communication
- CLI commands: `init`, `config`, `team`, `plan`, `approve`, `reject`, `run`, `status`, `chat`
- Web dashboard: team overview, agent list, task kanban board, approvals page
- Multi-provider AI engine (Anthropic, Cloudflare AI Gateway, GitHub Models)
- 19 role templates across 5 categories
- 8 team presets
- Interactive init wizard
- Agent memory system
- Background job system
- 1264 tests with full mocking

[Unreleased]: https://github.com/your-org/powerplay/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/your-org/powerplay/releases/tag/v0.1.0
