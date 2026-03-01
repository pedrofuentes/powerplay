# Contributing to Powerplay

Thank you for your interest in contributing! This guide will help you get started.

## Prerequisites

- **Node.js** >= 22.0.0
- **pnpm** >= 9.0.0
- Git

## Getting Started

```bash
# Clone the repository
git clone https://github.com/your-org/powerplay.git
cd powerplay

# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run tests
pnpm test
```

## Project Structure

```
packages/
├── core/   # Domain logic: agents, teams, tasks, AI engine, persistence
├── cli/    # Terminal interface using Commander.js
└── web/    # Next.js 15 web dashboard
```

See [docs/architecture.md](docs/architecture.md) for detailed internals.

## Development Workflow

### Branch Naming

Use descriptive branch names with a prefix:

- `feat/description` — New features
- `fix/description` — Bug fixes
- `docs/description` — Documentation only
- `refactor/description` — Code restructuring
- `test/description` — Test additions or fixes
- `chore/description` — Tooling, CI, dependencies

### Commit Convention

This project uses [Conventional Commits](https://www.conventionalcommits.org/). All commits must follow this format:

```
type(scope): description

[optional body]

[optional footer]
```

**Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`, `ci`, `build`, `revert`

**Scopes:** `core`, `cli`, `web`, `ci`, `docs`

**Examples:**

```
feat(core): add task dependency graph
fix(cli): handle missing config file gracefully
docs(core): update API reference for orchestrator
test(cli): add integration tests for init wizard
chore(ci): add coverage threshold checks
```

Commitlint is enforced via a Git hook — non-conforming commits will be rejected.

### Making Changes

1. Create a branch from `main`
2. Make your changes following the coding standards below
3. Write or update tests for any changed behavior
4. Ensure all checks pass:
   ```bash
   pnpm build          # TypeScript compilation
   pnpm lint           # ESLint
   pnpm format:check   # Prettier formatting
   pnpm test           # All tests
   ```
5. Submit a pull request

### Pull Request Guidelines

- Keep PRs focused — one feature or fix per PR
- Include a clear description of what changed and why
- Reference any related issues
- Ensure CI passes before requesting review
- Update documentation if behavior changes

## Coding Standards

### TypeScript

- Strict mode is enabled — no `any` unless absolutely necessary
- Use Zod schemas for all data validation
- Prefer `readonly` properties and immutable patterns
- Export types alongside implementations

### Testing

- Every new feature or bug fix must include tests
- Use Vitest for all tests (`*.test.ts` files)
- Mock all external dependencies (AI providers, file system)
- No real API calls in tests
- Aim for meaningful coverage, not 100% line coverage
- Shared test helpers are in `packages/core/tests/helpers/` and `packages/cli/tests/helpers/` — use `makeAgent()`, `makeTask()`, `makeMockProvider()`, etc. instead of writing inline mocks
- `pnpm test:live` runs live integration tests against real AI providers (requires stored credentials). See [TESTING.md](TESTING.md).

### Debugging

- Add `--verbose` (or `-v`) to any CLI command for debug-level logging
- Set `POWERPLAY_LOG_LEVEL=DEBUG` environment variable for persistent debug output
- Use `powerplay run --dry-run` to preview task execution without AI calls
- VS Code debug configurations are in `.vscode/launch.json` — press F5 to debug CLI commands or test files

### Code Style

- Prettier handles formatting (double quotes, semicolons, trailing commas, 100 char width)
- ESLint handles code quality
- Use descriptive names — avoid abbreviations
- Document public APIs with JSDoc comments

### Error Handling

- Use typed error classes from `packages/core/src/errors.ts`
- Never throw plain strings or generic `Error`
- Include context in error messages (what failed, what was expected)

### Package Boundaries

- `core` must not import from `cli` or `web`
- `cli` may import from `core`
- `web` may import from `core`
- Shared domain types live in `core`

## Reporting Issues

- Use GitHub Issues
- Include steps to reproduce
- Include expected vs actual behavior
- Include Node.js and pnpm versions
- Include relevant error messages or logs

## Code of Conduct

Be respectful and constructive. We follow the [Contributor Covenant](https://www.contributor-covenant.org/).

## License

By contributing, you agree that your contributions will be licensed under the [Apache-2.0 License](LICENSE).
