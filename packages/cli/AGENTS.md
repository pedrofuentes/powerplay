# AGENTS.md — @powerplay/cli

Terminal interface for powerplay using Commander.js.

## Commands

```bash
pnpm --filter @powerplay/cli build    # Compile TypeScript
pnpm --filter @powerplay/cli test     # Run 306+ tests
pnpm --filter @powerplay/cli lint     # Lint source
```

## Structure

```
src/
├── index.ts              # Entry point — registers all commands
├── worker.ts             # Background job worker process
├── commands/
│   ├── approve.ts        # Approve/reject planned tasks
│   ├── chat.ts           # Interactive agent chat
│   ├── config.ts         # Config get/set/list
│   ├── credentials.ts    # Keychain credential management
│   ├── init/             # Onboarding wizard (split into provider, model, team)
│   ├── jobs.ts           # Background job management
│   ├── models.ts         # List available AI models
│   ├── plan.ts           # Plan decomposition
│   ├── run.ts            # Task execution
│   ├── security.ts       # Trust and security commands
│   ├── status.ts         # Team/task dashboard
│   ├── team.ts           # Team CRUD
│   └── update.ts         # Self-update
└── utils/
    ├── config/           # Config loading, schema, providers, security (split modules)
    ├── credentials.ts    # Keychain abstraction (keytar)
    ├── jobs.ts           # Job metadata persistence
    ├── output.ts         # Terminal formatting helpers
    ├── resolve.ts        # Shared helpers: resolveActiveTeam(), resolveProviderOrWarn()
    └── stream-renderer.ts # SSE stream rendering
```

## Key Patterns

- Each command exports `createXxxCommand()` returning a `Commander.Command`
- Use `resolveActiveTeam()` and `resolveProviderOrWarn()` from `utils/resolve.ts` — don't inline team/provider resolution
- Config lives at `~/.powerplay/config.json`, validated with Zod schema in `utils/config/schema.ts`
- Sensitive values (API keys) are masked in output and optionally stored in system keychain

## Testing

- Tests in `tests/commands/` and `tests/utils/`
- Mock `@powerplay/core` modules (Orchestrator, TeamStore, etc.)
- Mock filesystem and process operations
- Test both success and error paths for every command
- `--verbose` / `-v` flag enables debug logging in tests and CLI commands
- E2E smoke tests in `tests/e2e/cli-smoke.test.ts` (spawns real CLI binary)
- Shared test helpers in `tests/helpers/`
