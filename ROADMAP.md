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
- Automatic trust for directories with `.powerplay.json` config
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
- Hard budget stop (`BudgetExceededError`) before each API call when over budget
- Retry with exponential backoff on transient API errors during task execution
- Session resume — agents remember prior context across CLI invocations
- Agent output artifacts — files/commands tracked as structured artifacts

### Infrastructure
- Test coverage expanded from 653 to 1264 tests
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

## Planned

### Provider Expansion
- [ ] Add remaining Cloudflare upstream providers (Cohere, HuggingFace, etc.)
- [ ] Direct OpenAI provider (without Cloudflare gateway)
- [ ] Ollama provider for local models
- [ ] Provider health checks and fallback chains

### CLI Polish
- [ ] `config set` subcommands for all new fields (cf-upstream, cf-upstream-api-key, etc.)
- [x] `powerplay team export` / `powerplay team import` for team configurations
- [ ] Rich terminal UI with Ink components (spinners, progress bars)
- [ ] Agent output streaming in chat with markdown rendering

### Web Dashboard
- [ ] Provider configuration page
- [ ] Model selection UI
- [ ] Real-time task execution monitoring (WebSocket/SSE)
- [ ] Chat interface with streaming responses
- [ ] Team creation wizard matching CLI init flow

### Agent Capabilities
- [x] Tool definitions per role (file read/write, shell via BuiltinToolExecutor)
- [x] Agent-to-agent direct communication via `check_messages` tool
- [x] Parallel task execution across multiple agents
- [ ] Agent skill specialization based on project context
- [ ] Custom role creation from CLI/web

### Task System
- [x] Task dependencies and ordering (via `set_dependency` manager tool)
- [ ] Sub-task decomposition
- [ ] Task templates for common workflows
- [x] Time tracking and cost estimation per task (token breakdown in execution summary)
- [ ] Task history and audit log

### Persistence & Data
- [ ] SQLite backend option for better query performance
- [ ] Team/task versioning and rollback
- [ ] Export to markdown reports
- [x] Usage analytics and token tracking per agent/task
- [x] Data migration system for store versioning

### Developer Experience
- [x] Plugin system for custom providers and tools
- [ ] Configuration file (powerplay.yaml) per project
- [ ] Git integration (auto-commit agent outputs, PR creation)
- [ ] VS Code extension

### Resilience & Cost Control
- [x] Retry/recovery on task failure with exponential backoff
- [x] Hard budget stop (BudgetExceededError) before each API call
- [x] Session resume for CLI (agents remember prior context)
- [x] Agent output artifacts (structured files/code separate from conversation)

### Security Enhancements
- [x] Project boundary detection (auto-detect project root via package.json, .git, Cargo.toml, etc.)
- [ ] Suggest trusting entire project when running from subdirectory
- [ ] Trust inheritance visualization in `security status`
- [ ] Integrate protected file checks into file system validator
- [ ] Integrate git-tracked protection into file operations
