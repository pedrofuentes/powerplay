# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Live auto-updating dashboard with `powerplay status --watch` and configurable `--interval`
- Rich agent statuses: `waiting-on-user`, `waiting-on-agent`, `blocked` in addition to existing statuses
- Comprehensive documentation: `AGENTS.md`, `docs/architecture.md`, `docs/api-reference.md`, `docs/cli-reference.md`, `docs/configuration.md`
- CI pipeline with GitHub Actions (build, lint, format check, test with coverage)
- Conventional commits with commitlint and husky
- `CONTRIBUTING.md` guide for contributors
- Typed error taxonomy (`PowerplayError`, `TaskNotFoundError`, `ProviderAuthError`, etc.)
- Zod-based config schema validation for `powerplay.json`
- Data migration system for JSON store versioning
- Coverage reporting with thresholds (core: 70%, cli: 50%)
- Structured logging via `pino`
- Token usage tracking and cost controls with budget limits
- `--dry-run` flag for `powerplay run` to preview plans without AI calls
- API stability markers (`@public`, `@internal`, `@experimental`) in JSDoc
- Plugin architecture interfaces for custom providers and tools
- Security warnings for API key file permissions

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
- 1213 tests with full mocking

[Unreleased]: https://github.com/your-org/powerplay/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/your-org/powerplay/releases/tag/v0.1.0
