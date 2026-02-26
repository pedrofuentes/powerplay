# Agent Guidelines — powerplay

This file contains instructions for AI coding agents working on this project. Read this first before making any changes.

## Project Overview

Powerplay is a monorepo that manages a team of AI agents from the terminal and web browser. A manager agent coordinates specialist agents (architects, developers, testers, reviewers) while the human user acts as VP/director — reviewing plans, approving roadmaps, and chatting with any agent.

## Architecture

```
powerplay/
├── packages/
│   ├── core/          # Shared domain logic, AI engine, persistence
│   ├── cli/           # Terminal interface (Commander.js)
│   └── web/           # Web dashboard (Next.js 15)
├── templates/
│   ├── roles/         # YAML agent role definitions
│   └── teams/         # Team preset configurations
├── turbo.json         # Monorepo build pipeline
└── pnpm-workspace.yaml
```

### Package Dependency Rules

```
@powerplay/core    ← Shared domain logic (ZERO dependencies on cli or web)
@powerplay/cli     ← Depends on core only
@powerplay/web     ← Depends on core only
```

**Never** add a dependency from `core` to `cli` or `web`. Core must remain independent.

## Tech Stack

- **Language:** TypeScript (strict mode), ES2022 target, NodeNext module resolution
- **Runtime:** Node.js >= 22.0.0
- **Package manager:** pnpm >= 9.0.0 (workspaces)
- **Build:** Turborepo (`turbo run build`)
- **Testing:** Vitest
- **Linting:** ESLint 9 (flat config) + TypeScript ESLint
- **Formatting:** Prettier (double quotes, semicolons, trailing commas, 100 char width)
- **AI providers:** Anthropic, Cloudflare AI Gateway, GitHub Models
- **CLI framework:** Commander.js
- **Web framework:** Next.js 15 (App Router)
- **Schema validation:** Zod
- **Persistence:** JSON files under `~/.powerplay/`

## Mandatory Rules

### 1. Tests Are Non-Negotiable

- **Every change must pass all existing tests.** Run `pnpm test` before considering any change complete.
- **Every new feature or bug fix must include tests.** No exceptions.
- **All tests must use mocks** — never make real API calls. The test suite must run offline with zero network dependencies.
- **Current baseline:** 1213+ tests (897 core, 298 CLI, 18 web). This number must only go up.
- Test files live in `packages/<pkg>/tests/` mirroring the `src/` directory structure.
- Use `vi.mock()` for module mocking, `vi.fn()` for function mocks.

### 2. Build Must Pass

- Run `pnpm build` to verify all three packages compile. TypeScript strict mode catches real bugs — do not suppress errors with `any` or `@ts-ignore`.

### 3. Keep Documentation in Sync

When you make changes, update the relevant documentation:

| Change | Update |
|--------|--------|
| New CLI command or option | [README.md](README.md) command reference table |
| New feature or capability | [README.md](README.md) relevant section |
| Completed roadmap item | [ROADMAP.md](ROADMAP.md) — move from Planned to Completed |
| New roadmap idea | [ROADMAP.md](ROADMAP.md) — add to Planned section |
| Test count changed | [README.md](README.md) test coverage table |
| New role template | [README.md](README.md) agent roles table + `templates/roles/` |
| New team preset | [README.md](README.md) team presets table + `templates/teams/` |

### 4. Follow Existing Patterns

- **Exports:** All public APIs go through barrel exports (`index.ts`). If you add a new class or type to core, export it from `packages/core/src/index.ts`.
- **Naming:** Use kebab-case for files, PascalCase for classes/types, camelCase for functions/variables.
- **Zod schemas:** Domain types are defined as Zod schemas with inferred TypeScript types (e.g., `const FooSchema = z.object({...}); type Foo = z.infer<typeof FooSchema>`).
- **Section comments:** Use `// ── Section Name ───...` style for file-level section separators.
- **Task lifecycle:** `pending → planned → approved → in_progress → review → completed` (with `rejected` as a side state). Respect the state machine — don't skip transitions.
- **Agent statuses:** `idle`, `active`, `busy`, `waiting-on-user`, `waiting-on-agent`, `blocked`, `offline`.

### 5. Commit As You Go

- **Commit every completed unit of work immediately.** Do not accumulate uncommitted changes across multiple features.
- Each commit should be atomic — one logical change per commit.
- Use [conventional commits](https://www.conventionalcommits.org/): `feat(scope):`, `fix(scope):`, `test(scope):`, `docs:`, `chore:`.
- Subjects must be lowercase (enforced by commitlint).
- Run `pnpm test` before every commit to ensure nothing is broken.

### 6. Code Quality

- No `any` types — use `unknown` and narrow, or define proper types.
- Unused variables: prefix with `_` (e.g., `_unused`). The ESLint config enforces this.
- Keep functions focused and small. If a function grows beyond ~50 lines, consider splitting it.
- Use `async/await` over raw Promises.
- Error handling: throw typed errors with descriptive messages.

## Development Workflow

```bash
# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run all tests
pnpm test

# Run tests for a single package
pnpm --filter @powerplay/core test
pnpm --filter @powerplay/cli test

# Development mode (web)
pnpm --filter @powerplay/web dev

# Lint
pnpm lint

# Format
pnpm format
```

## Core Domain Modules

| Module | Path | Responsibility |
|--------|------|----------------|
| Agents | `core/src/agents/` | Agent registry, role definitions, YAML template loading |
| Tasks | `core/src/tasks/` | Task board, state machine, lifecycle transitions |
| Messages | `core/src/messages/` | Message bus for inter-agent communication, conversation history |
| Team | `core/src/team/` | Team builder, team manager, member status tracking |
| Engine | `core/src/engine/` | AI executor, manager agent, orchestrator, streaming, memory |
| Providers | `core/src/engine/providers/` | AI provider abstraction (Anthropic, Cloudflare, GitHub Models, OpenAI-compatible) |
| Persistence | `core/src/persistence/` | JSON store, team/task/session/knowledge persistence |

## CLI Commands

Commands live in `packages/cli/src/commands/`. Each command is a separate file exporting a `createXxxCommand()` function that returns a `Commander.Command`.

## Web Dashboard

The web app lives in `packages/web/` using Next.js 15 App Router. Pages are in `src/app/`, components in `src/components/`, and shared utilities in `src/lib/`.

## Common Pitfalls

1. **Cross-session state:** The CLI creates a new `Orchestrator` instance per command invocation. In-memory state (like `plannedTasks`) does not persist between commands. Always use the `TaskStore` for state that must survive across CLI calls.
2. **Provider is optional for reads:** The `Orchestrator` constructor works without a provider/API key for read-only operations (e.g., `getAgentStatuses()`, listing tasks). Only AI-calling operations need a configured provider.
3. **Zod parsing on persistence load:** When loading data from JSON files, Zod schemas re-validate the data. If you add a new required field to a schema, add a `.default()` or make it `.optional()` to avoid breaking existing persisted data.
4. **Template files:** Role templates (`templates/roles/*.yaml`) and team presets (`templates/teams/*.yaml`) are loaded at runtime. Changes to template schemas need backward compatibility.

## Before Submitting Changes

Checklist:

- [ ] `pnpm build` passes (all 3 packages)
- [ ] `pnpm test` passes (all tests, no skipped tests)
- [ ] New code has corresponding tests
- [ ] Documentation updated (README, ROADMAP, or this file as needed)
- [ ] No `any` types introduced
- [ ] Exports added to `index.ts` if new public APIs were created
- [ ] Existing tests were not weakened (no `.skip`, no reduced assertions)
