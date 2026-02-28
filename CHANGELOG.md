# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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

### Fixed

- `approvePlan()` and `rejectPlan()` now work across CLI sessions by falling back to TaskBoard persistence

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
