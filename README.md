# copilot-leader-cli

Manage a team of AI agents from your terminal and web browser. A leader agent coordinates specialist agents — architects, developers, testers, and reviewers — while you act as VP/director: reviewing plans, approving roadmaps, and chatting directly with any agent.

## Architecture

```
copilot-leader-cli/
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

**Tech stack:** TypeScript, pnpm workspaces, Turborepo, Anthropic Claude API, Commander.js, Next.js 15 (App Router), JSON file persistence, Vitest.

## Prerequisites

- Node.js >= 22.0.0
- pnpm >= 9.0.0
- An [Anthropic API key](https://console.anthropic.com/)

## Installation

```bash
git clone <repo-url> copilot-leader-cli
cd copilot-leader-cli
pnpm install
pnpm build
```

## Quick Start

### 1. Configure your API key

```bash
# Option A: Environment variable
export ANTHROPIC_API_KEY=sk-ant-...

# Option B: CLI config
./packages/cli/dist/index.js config set anthropic-key sk-ant-...
```

### 2. Create a team

```bash
leader team create --preset startup
leader team use "My Team"
```

Or use AI-assisted onboarding:

```bash
leader init
```

### 3. Plan work

```bash
leader plan "Build a REST API for user management"
```

The leader agent decomposes the objective into tasks and assigns them to team members.

### 4. Review and approve

```bash
leader approve          # Approve all planned tasks
leader approve <id>     # Approve a specific task
leader reject <id> -r "Not in scope"
```

### 5. Execute

```bash
leader run              # Execute all approved tasks
leader run <id>         # Execute a specific task
```

### 6. Monitor

```bash
leader status           # Terminal dashboard
```

Or open the web dashboard:

```bash
pnpm --filter @copilot-leader/web dev
# Open http://localhost:3000
```

### 7. Chat with agents

```bash
leader chat             # Chat with the leader
leader chat architect   # Chat with a specific agent
```

## CLI Command Reference

| Command | Description |
|---------|-------------|
| `leader init` | AI-assisted team onboarding wizard |
| `leader config set <key> <value>` | Set configuration value |
| `leader config get <key>` | Get configuration value |
| `leader config list` | List all configuration |
| `leader config path` | Show config file path |
| `leader team create` | Create a new team |
| `leader team list` | List saved teams |
| `leader team show <name>` | Show team details |
| `leader team use <name>` | Set active team |
| `leader team delete <name>` | Delete a team |
| `leader plan "<objective>"` | Decompose objective into tasks |
| `leader approve [taskId]` | Approve planned tasks |
| `leader reject [taskId] -r <reason>` | Reject with feedback |
| `leader run [taskId]` | Execute approved tasks |
| `leader status` | Show team and task dashboard |
| `leader chat [agent]` | Interactive chat with an agent |

## Web Dashboard

The web dashboard provides:

- **Dashboard** — Team overview, agent status grid, task statistics
- **Team** — View and manage team composition
- **Agents** — Agent list with detail view and chat panel
- **Tasks** — Kanban board (Pending → Planned → Approved → In Progress → Review → Complete)
- **Approvals** — Review and approve/reject planned tasks

## Core Concepts

### Agent Roles

Built-in role templates in `templates/roles/`:

| Role | Domain | Description |
|------|--------|-------------|
| Leader | Management | Decomposes objectives, delegates, synthesizes results |
| Architect | Architecture | System design, API contracts, data modeling |
| Developer | Implementation | Code implementation, debugging, refactoring |
| Tester | Testing | Test strategy, test writing, quality assurance |
| Reviewer | Review | Code review, best practices, security analysis |
| DevOps | Infrastructure | CI/CD, deployment, monitoring |

### Team Presets

| Preset | Composition |
|--------|-------------|
| `solo` | Leader + 1 Developer |
| `startup` | Leader + Architect + 2 Developers |
| `enterprise` | Leader + Architect + 3 Developers + Tester + Reviewer + DevOps |

### Task Lifecycle

```
pending → planned → approved → in_progress → review → completed
                 ↘ rejected
```

Tasks follow a state machine with enforced valid transitions. The leader agent manages the workflow, and you approve/reject at decision points.

## Data Storage

All data is stored as JSON files under `~/.copilot-leader/`:

```
~/.copilot-leader/
├── config.json         # CLI configuration
├── teams/              # Team files (CLI format)
└── data/
    ├── teams/          # Persisted team configs
    ├── tasks/          # Task state
    └── sessions/       # Agent conversation sessions
```

## Development

```bash
# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run all tests
pnpm test

# Development mode (web)
pnpm --filter @copilot-leader/web dev

# Lint
pnpm lint

# Format
pnpm format
```

### Test Coverage

| Package | Tests | Description |
|---------|-------|-------------|
| `@copilot-leader/core` | 529 | Domain logic, AI engine, persistence, E2E workflows |
| `@copilot-leader/cli` | 58 | Command parsing, config management, output formatting |
| **Total** | **587** | All tests use mocked Anthropic API (no real API calls) |

### Package Dependencies

```
@copilot-leader/core    ← Shared domain logic (no dependencies on cli/web)
@copilot-leader/cli     ← Depends on core
@copilot-leader/web     ← Depends on core
```

## License

Apache 2.0 — see [LICENSE](LICENSE).
