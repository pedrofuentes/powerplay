# AGENTS.md — powerplay

## Quick Reference

```bash
pnpm install          # Install dependencies
pnpm build            # Build all packages (must pass)
pnpm test             # Run all tests (must pass — 1622+ tests)
pnpm lint             # Lint all packages
pnpm format           # Format all files

# Run live tests (requires ANTHROPIC_API_KEY)
POWERPLAY_LIVE_TESTS=true pnpm test:live

# Single package
pnpm --filter @powerplay/core test
pnpm --filter @powerplay/cli test
pnpm --filter @powerplay/web test
```

## Project Overview

Powerplay is a monorepo managing a team of AI agents from the terminal and web. A manager agent coordinates specialist agents while the human acts as VP/director.

**Read [docs/design-philosophy.md](docs/design-philosophy.md)** for the reasoning behind key decisions, design principles, and project vision.

**Tech stack:** TypeScript (strict), Node.js >= 22, pnpm workspaces, Turborepo, Vitest, ESLint 9, Prettier, Zod.

## Architecture

```
powerplay/
├── packages/
│   ├── core/    ← Shared domain logic (ZERO deps on cli/web) — see packages/core/AGENTS.md
│   ├── cli/     ← Terminal interface — see packages/cli/AGENTS.md
│   └── web/     ← Web dashboard — see packages/web/AGENTS.md
├── templates/
│   ├── roles/   ← YAML agent role definitions (19 roles)
│   └── teams/   ← Team preset configurations (8 presets)
└── turbo.json
```

**Dependency rule:** `core` must NEVER import from `cli` or `web`. Both `cli` and `web` depend on `core` only.

## Rules

### Tests

- Every change must pass `pnpm test`. Every new feature must include tests.
- All tests use mocks — no real API calls. The suite runs fully offline.
- Test files live in `packages/<pkg>/tests/` mirroring `src/`.
- Use `vi.mock()` for modules, `vi.fn()` for functions.

### Code Style

- **No `any`** — use `unknown` and narrow, or define proper types.
- **Naming:** kebab-case files, PascalCase classes/types, camelCase functions/variables.
- **Unused variables:** prefix with `_` (ESLint enforced).
- **Functions:** keep under ~50 lines. Split if larger.
- **Errors:** throw typed errors from `core/src/errors.ts`, never plain strings.
- **Async:** use `async/await` over raw Promises.
- **Exports:** all public APIs through barrel `index.ts` files.
- **Zod schemas:** `const FooSchema = z.object({...}); type Foo = z.infer<typeof FooSchema>;`

### Commits

- Conventional commits: `feat(core):`, `fix(cli):`, `test(web):`, `docs:`, `chore:`.
- Subjects must be **lowercase** (commitlint enforced). Scopes: `core`, `cli`, `web`, `ci`, `docs`, `deps`.
- Commit atomically — one logical change per commit. Run `pnpm test` before every commit.
- **Push to GitHub** after committing: `git push origin master`.

### Documentation

**Every change must include documentation updates.** Do not consider work complete until docs are updated, committed, and pushed.

| Change | Update |
|--------|--------|
| New CLI command | [README.md](README.md) command table + [docs/cli-reference.md](docs/cli-reference.md) |
| New feature | [README.md](README.md) relevant section |
| Completed roadmap item | [ROADMAP.md](ROADMAP.md) |
| Test count changed | [README.md](README.md) test coverage table + [TESTING.md](TESTING.md) + this file |
| New role/preset | [README.md](README.md) roles/presets table + `templates/` |
| New debug/test tooling | [TESTING.md](TESTING.md) + [CONTRIBUTING.md](CONTRIBUTING.md) + this file |
| Changed package structure | Package-level `AGENTS.md` (`packages/*/AGENTS.md`) |

**Completion checklist — every task must end with:**
1. All tests pass (`pnpm test`)
2. Lint passes (`pnpm lint`)
3. Documentation updated in all relevant files
4. Changes committed (`git add -A && git commit`)
5. Pushed to GitHub (`git push origin master`)

## Orchestrator Capabilities

- **Task dependencies:** The manager can set inter-task dependencies via the `set_dependency` tool during planning. The orchestrator respects these when scheduling execution.
- **Agent-to-agent communication:** Agents can exchange messages directly via the `check_messages` tool, not just through the manager.
- **Cost estimation:** Each task execution reports a per-task token breakdown (input/output tokens and estimated cost) in the execution summary.
- **Hard budget stop:** A `BudgetExceededError` is thrown before any API call that would exceed the configured budget, preventing cost overruns. Budget is re-checked after every API call in all loops.
- **Retry/recovery:** Transient API errors (rate limits, network timeouts) are retried automatically with exponential backoff.
- **Circuit breaker:** After consecutive provider failures (default: 5), the circuit breaker opens with exponential cooldown to prevent wasting tokens on degraded providers.
- **Session resume:** Agents remember prior context across CLI invocations, enabling continuity between `powerplay run` calls.
- **Output artifacts:** Files created/deleted and command outputs are tracked as structured artifacts on each task result.
- **Project boundary detection:** The orchestrator auto-detects the project root (via `package.json`, `.git`, etc.) for security trust and file scoping.
- **Cost safeguards:** All manager loops are bounded (`maxManagerIterations`), task creation is capped (`maxTasksPerPlan`), per-task tokens are limited (`maxTokensPerTask`), parallel execution is throttled (`maxConcurrentTasks`), agent messages are rate-limited (`maxMessagesPerAgentPerTask`), and disk usage is budgeted (`maxDiskUsageMB`). All limits support `0` = unlimited with a startup warning.

## Domain Concepts

- **Task lifecycle:** `pending → planned → approved → in_progress → review → completed` (`rejected` as side state)
- **Agent statuses:** `idle`, `active`, `busy`, `waiting-on-user`, `waiting-on-agent`, `blocked`, `offline`

## Debugging

```bash
# Enable debug logging (verbose output)
powerplay status --verbose            # Per-command
POWERPLAY_LOG_LEVEL=DEBUG powerplay status  # Via environment

# Dry-run mode — preview execution without AI calls
powerplay run --dry-run

# Dev mode — isolate agent file operations to sandbox/
powerplay config set dev-mode true
powerplay config set sandbox-path ./sandbox
```

**VS Code:** Debug configurations are in `.vscode/launch.json`:
- "Debug CLI Command" / "Debug CLI Command (Custom)" — F5 to step-debug any CLI command
- "Debug Current Test File" — open a test file and F5
- "Debug Core Tests" / "Debug CLI Tests" — run full test suite with debugger
- "Debug Web (Next.js)" — debug the web dashboard server-side

**Live integration tests** hit real AI APIs and are skipped by default:
```bash
# Requires ANTHROPIC_API_KEY environment variable
POWERPLAY_LIVE_TESTS=true pnpm test:live
```

**Shared test helpers** are in `packages/core/tests/helpers/` and `packages/cli/tests/helpers/`:
- `makeAgent()`, `makeTask()`, `makeTeam()`, `makeMember()` — test data factories
- `makeMockProvider()`, `mockAnthropicResponse()` — AI provider mocks
- `mockConfig()`, `mockTeamStore()` — CLI mock utilities
- `BuiltinToolExecutor` (`read_file`, `write_file`, `delete_file`, `list_directory`, `run_command`) in `engine/tools/`

**E2E tests:** CLI smoke tests in `cli/tests/e2e/`, agent-driven tool tests in `core/tests/live/agent-tools-e2e.test.ts`.

## Common Pitfalls

1. **Cross-session state:** CLI creates a new `Orchestrator` per command. Use `TaskStore` for persistence across CLI calls.
2. **Provider is optional for reads:** `Orchestrator` works without an API key for read-only operations (status, listing).
3. **Zod on load:** Adding a required field to a schema? Add `.default()` or `.optional()` to avoid breaking persisted data.
4. **Template backward compat:** Role/team YAML templates load at runtime. Schema changes need backward compatibility.

## Checklist

- [ ] `pnpm build` passes
- [ ] `pnpm test` passes (no skipped tests)
- [ ] New code has tests
- [ ] No `any` types introduced
- [ ] Exports added to `index.ts` for new public APIs
- [ ] Documentation updated
