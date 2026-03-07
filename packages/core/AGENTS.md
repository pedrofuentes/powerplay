# AGENTS.md — @powerplay/core

Shared domain logic, AI engine, and persistence layer. This package has ZERO dependencies on `cli` or `web`.

## Commands

```bash
pnpm --filter @powerplay/core build    # Compile TypeScript
pnpm --filter @powerplay/core test     # Run 1077+ tests
pnpm --filter @powerplay/core lint     # Lint source
```

## Module Map

| Module      | Path                    | What it does                                                                                                                                                          |
| ----------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents      | `src/agents/`           | Agent registry, role definitions, YAML template loading                                                                                                               |
| Tasks       | `src/tasks/`            | Task board with state machine (`pending→planned→approved→in_progress→review→completed`)                                                                               |
| Messages    | `src/messages/`         | Pub/sub message bus, conversation history                                                                                                                             |
| Team        | `src/team/`             | Team builder (fluent API), team manager, member tracking                                                                                                              |
| Engine      | `src/engine/`           | AI executor, manager agent, orchestrator, circuit breaker, streaming, memory compression                                                                              |
| Providers   | `src/engine/providers/` | AI provider abstraction (Anthropic, Cloudflare, GitHub Models, Copilot, OpenAI-compatible, Ollama), shared error utilities                                            |
| Persistence | `src/persistence/`      | JSON file store with in-memory caching, migration system, team/task/session/knowledge persistence. Sessions have `purpose` field (`"chat"` \| `"task"`) for isolation |
| Security    | `src/security/`         | Command validator, filesystem validator, audit logger, trust manager                                                                                                  |
| Errors      | `src/errors.ts`         | Typed error hierarchy (`PowerplayError` base + specific classes)                                                                                                      |
| Logger      | `src/logger.ts`         | Structured logging with configurable sinks                                                                                                                            |
| Tools       | `src/engine/tools/`     | Built-in tool executor with Zod input validation (`read_file`, `write_file`, `delete_file`, `list_directory`, `run_command`)                                          |
| Plugins     | `src/plugins.ts`        | Plugin registry for custom providers, tools, roles                                                                                                                    |

## Key Patterns

- **Zod schemas define domain types:** `const FooSchema = z.object({...}); type Foo = z.infer<typeof FooSchema>;`
- **Barrel exports:** Every public API must be exported from `src/index.ts`
- **Typed errors:** Always throw from `errors.ts` — never plain `Error` or strings
- **Provider interface:** All providers implement `AIProvider` from `engine/providers/types.ts`
- **State machine:** Task transitions are validated — you cannot skip states

## Testing

- Tests in `tests/` mirror the `src/` directory structure
- Mock all AI provider calls — no real API requests
- Use `vi.mock()` for module-level mocks
- Helper factories: `makeAgent()`, `makeTask()`, etc. for test data

### Live Integration Tests

Live tests in `tests/live/` make real API calls to verify provider integrations end-to-end.
They are **skipped by default** — `pnpm test` never runs them.

```bash
# Run live tests (requires ANTHROPIC_API_KEY)
POWERPLAY_LIVE_TESTS=true pnpm --filter @powerplay/core test:live

# On Windows (PowerShell)
$env:POWERPLAY_LIVE_TESTS="true"; $env:ANTHROPIC_API_KEY="sk-ant-..."; pnpm --filter @powerplay/core test:live
```

Tests use the cheapest available model (`claude-haiku-3-5`) with low `maxTokens` to minimize cost.
A nightly CI workflow (`.github/workflows/live-tests.yml`) runs these automatically.

- Verbose mode: `POWERPLAY_LIVE_VERBOSE=true pnpm test:live` for detailed agent interaction logs
- Force a specific provider: `POWERPLAY_LIVE_PROVIDER=<provider>` (e.g., `anthropic`, `github-models`)
- Agent-driven E2E tests in `tests/live/agent-tools-e2e.test.ts`
