# AGENTS.md — powerplay

## Quick Reference

```bash
pnpm install          # Install dependencies
pnpm build            # Build all packages (must pass)
pnpm test             # Run all tests (must pass — 2593+ tests)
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

### Test-Driven Development (Mandatory)

Every change must follow this TDD workflow. No exceptions.

**Project conventions:**

- All tests use mocks — no real API calls. The suite runs fully offline.
- Test files live in `packages/<pkg>/tests/` mirroring `src/`.
- Use `vi.mock()` for modules, `vi.fn()` for functions.
- Use test factories: `makeAgent()`, `makeTask()`, `makeTeam()`, `makeMember()` from `packages/core/tests/helpers/`.
- Use provider mocks: `makeMockProvider()`, `mockAnthropicResponse()` from test helpers.

#### Step 1: Analyze Before Anything

- Before writing ANY code, list every behavior the change must exhibit
- Define the contract for each function/module:
  - Preconditions: what must be true of inputs
  - Postconditions: what will be true of outputs
  - Error conditions: what can go wrong and how it should be handled
- Identify edge cases, boundary values, error paths, and failure modes
- If any requirement is ambiguous, ask for clarification — do not assume

#### Step 2: Write Tests FIRST

- Write tests BEFORE any implementation code exists
- Tests must be runnable and must FAIL before implementation (red phase)
- Run `pnpm test` to confirm they fail for the right reasons

Cover all of the following categories:

- **Happy path**: expected inputs produce expected outputs
- **Edge cases**: empty inputs, nulls, zero values, single-element collections, boundary values, max/min limits
- **Error handling**: invalid inputs, malformed data, timeouts — throw typed errors from `core/src/errors.ts`
- **State and side effects**: state transitions, concurrent access, resource cleanup
- **Type boundaries**: wrong types, `undefined`, `NaN`, overflow, underflow
- **Zod schemas**: invalid data against schemas, missing required fields, backward compatibility with persisted data

**Critical — Write Adversarial Tests:**
Write tests that CHALLENGE the implementation, not tests that CONFIRM it. For every function, ask: "How could this break?" — then write a test for each answer. Tests exist to find bugs, not to prove correctness. If every test passes on the first try, your tests are too weak.

#### Step 3: Implement Minimally

- Write the MINIMUM code to make all tests pass (green phase)
- Do NOT add behavior that isn't covered by a test
- If you need new behavior, go back to Step 2 and add a test first
- Run `pnpm test` — every test must pass

#### Step 4: Mandatory Self-Review

After implementation, assume the code is broken and try to prove it:

- Are there any input combinations not tested?
- Are there error/exception paths without test coverage?
- Are there assumptions in the code not validated by a test?
- Could any `null`, `undefined`, or unexpected value reach unguarded code?
- Are there race conditions or concurrency issues?
- Does the code handle resource cleanup in all paths (including error paths)?
- Are return types and API contracts fully tested?
- Mentally mutate the code: if you changed an operator, deleted a line, or swapped a condition — would a test catch it? If not, there is a gap.

If ANY of the above reveals a gap: write the missing test FIRST, confirm it fails, then fix the implementation.

#### TDD Rules

- When modifying existing code, run `pnpm test` FIRST to establish a passing baseline before making any changes.
- NEVER write implementation and tests simultaneously
- NEVER write implementation first and backfill tests
- NEVER modify an existing test to make it pass. If an existing test fails after your change, your implementation is wrong — fix the code, not the test. The only exception is when a test is genuinely outdated or incorrect (document why in the commit message).
- When refactoring (no new behavior), ALL existing tests must pass WITHOUT modification. If a test breaks, your refactoring changed behavior — fix the refactoring, not the test.
- NEVER consider a task complete until this entire workflow is followed
- If you realize mid-implementation you are missing a test, STOP, write the test, confirm it fails, then continue
- Break large features into the smallest possible increments. For each: test → implement → run → verify. Do not move on until the current increment is fully tested and passing.

### Code Style

- **No `any`** — use `unknown` and narrow, or define proper types.
- **Naming:** kebab-case files, PascalCase classes/types, camelCase functions/variables.
- **Unused variables:** prefix with `_` (ESLint enforced).
- **Functions:** keep under ~50 lines. Split if larger.
- **Errors:** throw typed errors from `core/src/errors.ts`, never plain strings.
- **Async:** use `async/await` over raw Promises.
- **Exports:** all public APIs through barrel `index.ts` files.
- **Zod schemas:** `const FooSchema = z.object({...}); type Foo = z.infer<typeof FooSchema>;`

### Agent Tool Parity (Mandatory)

**Every new or modified agent tool MUST be verified across ALL registration points.** Failing to register a tool in any one of these locations causes silent breakage — tools get blocked by security, never reach agents, or are handled but invisible.

When adding or modifying an agent/manager tool, check **every** location below:

| Registration Point           | File                                                                                           | Purpose                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Tool definition** (schema) | `orchestrator.ts` → `getAgentCommunicationTools()` or `manager.ts` → `getManagerTools()`       | Defines the tool schema exposed to the AI model                                     |
| **Tool handler** (execution) | `orchestrator.ts` → `handleAgentCommTool()` switch or `manager.ts` → `handleToolCall()` switch | Executes the tool when the AI calls it                                              |
| **COMM_TOOL_NAMES set**      | `orchestrator.ts` → `static COMM_TOOL_NAMES`                                                   | Identifies communication tools (always included regardless of agent `tools` config) |
| **isBuiltInTool()**          | `security/manager.ts` → `isBuiltInTool()`                                                      | Prevents the tool from being blocked as an "external plugin" by the security policy |
| **Parity tests**             | `tests/engine/orchestrator-tool-access.test.ts` → `COMMUNICATION_TOOL_NAMES`                   | Test hardcoded list — must match source of truth                                    |

**Automated guard:** The test `"isBuiltInTool covers all communication and manager tools"` in `tests/security/security-manager.test.ts` will fail if any tool is missing from `isBuiltInTool()`. Run `pnpm test` to catch omissions.

### Branching

- **Always work on a feature branch** — never commit directly to `master`.
- Create a descriptive branch before starting work: `git checkout -b feat/short-description` (or `fix/`, `chore/`, etc.).
- Push the branch to GitHub: `git push origin <branch-name>`.
- **Before requesting merge approval**, review and update all relevant documentation (see the Documentation table below). This includes `README.md`, `ROADMAP.md`, `TESTING.md`, `CHANGELOG.md`, `SECURITY-REVIEW.md`, and any other affected files. Documentation updates must be committed to the feature branch before merging.
- **Do NOT merge back to `master` until the user explicitly confirms.** After pushing (with docs updated), ask the user whether they want to merge the branch into `master`. Wait for their approval before proceeding with the merge.
- To merge after approval: `git checkout master && git merge <branch-name> && git push origin master`.

### Commits

- Conventional commits: `feat(core):`, `fix(cli):`, `test(web):`, `docs:`, `chore:`.
- Subjects must be **lowercase** (commitlint enforced). Scopes: `core`, `cli`, `web`, `ci`, `docs`, `deps`.
- Commit atomically — one logical change per commit. Run `pnpm test` before every commit.
- **Push to GitHub** after committing: `git push origin <branch-name>`.

### Documentation

**Every change must include documentation updates.** Do not consider work complete until docs are updated, committed, and pushed.

| Change                    | Update                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------- |
| New CLI command           | [README.md](README.md) command table + [docs/cli-reference.md](docs/cli-reference.md) |
| New feature               | [README.md](README.md) relevant section                                               |
| Completed roadmap item    | [ROADMAP.md](ROADMAP.md)                                                              |
| Test count changed        | [README.md](README.md) test coverage table + [TESTING.md](TESTING.md) + this file     |
| New role/preset           | [README.md](README.md) roles/presets table + `templates/`                             |
| New debug/test tooling    | [TESTING.md](TESTING.md) + [CONTRIBUTING.md](CONTRIBUTING.md) + this file             |
| Changed package structure | Package-level `AGENTS.md` (`packages/*/AGENTS.md`)                                    |
| Security-sensitive change | [SECURITY-REVIEW.md](SECURITY-REVIEW.md)                                              |
| New/modified agent tool   | Verify all 5 registration points (see **Agent Tool Parity** rule above)               |

**Completion checklist — every task must end with:**

1. TDD workflow completed (Steps 1–4 above)
2. `pnpm build` passes
3. `pnpm test` passes (no skipped tests)
4. `pnpm lint` passes
5. `pnpm format:check` passes (or run `pnpm format` to fix)
6. No `any` types introduced
7. Exports added to `index.ts` for new public APIs
8. Documentation updated in all relevant files
9. Changes committed on a feature branch (`git add -A && git commit`)
10. Pushed branch to GitHub (`git push origin <branch-name>`) — do NOT merge to `master` without user approval

## Common Pitfalls

1. **Cross-session state:** CLI creates a new `Orchestrator` per command. Use `TaskStore` for persistence across CLI calls. Chat sessions are persisted with `purpose: "chat"` and resumed automatically; task sessions use `purpose: "task"` (or `undefined` for legacy).
2. **Provider is optional for reads:** `Orchestrator` works without an API key for read-only operations (status, listing).
3. **Zod on load:** Adding a required field to a schema? Add `.default()` or `.optional()` to avoid breaking persisted data.
4. **Template backward compat:** Role/team YAML templates load at runtime. Schema changes need backward compatibility.
5. **Cross-package imports:** `core` must never import from `cli` or `web`. After changes to core, verify no imports from `@powerplay/cli` or `@powerplay/web` were introduced. The build will catch this, but check proactively.
6. **Tool access parity:** When adding or modifying agent tools, verify they are available in **all** execution modes: `runTask()`, `streamRunTask()`, `chatWithAgent()`, `streamChatWithAgent()`, `runReviewTask()`, and the background `worker.ts`. The Orchestrator requires `workingDirectory` for builtin tools (read_file, write_file, run_command, etc.) — without it, agents get only communication tools. Every CLI command that creates an Orchestrator for agent execution must pass `workingDirectory` and `securityManager`.
7. **Tool registration parity:** Every agent/manager tool MUST be registered in all 5 locations: tool definition (schema), tool handler (switch case), `COMM_TOOL_NAMES` set, `isBuiltInTool()`, and test hardcoded lists. Missing any one causes silent breakage (tools blocked by security, invisible to agents, or unhandled). See the **Agent Tool Parity** rule above. The parity test `"isBuiltInTool covers all communication and manager tools"` catches omissions automatically.

## Domain Concepts

- **Task lifecycle:** `pending → planned → approved → in_progress → review → completed` (`rejected` as side state)
- **Agent statuses:** `idle`, `active`, `busy`, `waiting-on-user`, `waiting-on-agent`, `blocked`, `offline`

## Orchestrator Capabilities

- **Task dependencies:** The manager can set inter-task dependencies via the `set_dependency` tool during planning. The orchestrator respects these when scheduling execution.
- **Agent-to-agent communication:** Agents can exchange messages directly via the `check_messages` tool, not just through the manager.
- **Agent-to-human clarification:** All agents have an `ask_user` tool to ask the VP/Director clarification questions. In foreground mode, the CLI prompts immediately. In background mode, questions are queued for `powerplay answer`. Configurable rate limit and timeout.
- **Parallel conversations:** Agents can start multi-turn conversations via `start_conversation` that run in parallel with isolated sessions. Multiple agent pairs (A↔B, C↔D) can converse simultaneously, bounded by `maxConcurrentTasks`. Help requests use ephemeral sessions to prevent corruption.
- **Cost estimation:** Each task execution reports a per-task token breakdown (input/output tokens and estimated cost) in the execution summary.
- **Hard budget stop:** A `BudgetExceededError` is thrown before any API call that would exceed the configured budget, preventing cost overruns. Budget is re-checked after every API call in all loops.
- **Retry/recovery:** Transient API errors (rate limits, network timeouts) are retried automatically with exponential backoff.
- **Circuit breaker:** After consecutive provider failures (default: 5), the circuit breaker opens with exponential cooldown to prevent wasting tokens on degraded providers.
- **Session resume:** Agents remember prior context across CLI invocations, enabling continuity between `powerplay run` calls.
- **Chat session isolation:** `chatWithAgent` / `streamChatWithAgent` use dedicated chat sessions (stored with `purpose: "chat"`) separate from task execution sessions. Chat sessions persist across CLI invocations. When chatting, agents see current tasks, team info, unread messages, and recent task execution activity (last 5 actions from the persisted task session).
- **Output artifacts:** Files created/deleted and command outputs are tracked as structured artifacts on each task result.
- **Project boundary detection:** The orchestrator auto-detects the project root (via `package.json`, `.git`, etc.) for security trust and file scoping.
- **Cost safeguards:** All manager loops are bounded (`maxManagerIterations`), task creation is capped (`maxTasksPerPlan`), per-task tokens are limited (`maxTokensPerTask`), parallel execution is throttled (`maxConcurrentTasks`), agent messages are rate-limited (`maxMessagesPerAgentPerTask`), agent questions are rate-limited (`maxQuestionsPerAgentPerTask`), and disk usage is budgeted (`maxDiskUsageMB`). All limits support `0` = unlimited with a startup warning.
- **Background-first execution:** `powerplay run` delegates to a background worker by default. Use `--foreground` for live output. Workers survive terminal close.
- **Graceful shutdown:** Foreground runs (`--foreground`) reset in-progress tasks to approved on Ctrl+C. Auto-recovery detects orphaned tasks on startup.
- **Concurrency safety:** Duplicate worker prevention (same team), concurrent plan warnings, atomic config writes, cross-process task cache refresh before execution.

## Debugging

```bash
# Enable debug logging (verbose output)
powerplay status --verbose            # Per-command
POWERPLAY_LOG_LEVEL=DEBUG powerplay status  # Via environment

# Dry-run mode — preview execution without AI calls
powerplay run --dry-run

# Foreground mode — live output in terminal
powerplay run --foreground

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
