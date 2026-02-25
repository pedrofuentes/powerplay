# powerplay

Manage a team of AI agents from your terminal and web browser. A manager agent coordinates specialist agents — architects, developers, testers, and reviewers — while you act as VP/director: reviewing plans, approving roadmaps, and chatting directly with any agent.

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

**Tech stack:** TypeScript, pnpm workspaces, Turborepo, multi-provider AI engine (Anthropic, Cloudflare AI Gateway, GitHub Models), Commander.js, Next.js 15 (App Router), JSON file persistence, Vitest.

## Prerequisites

- Node.js >= 22.0.0
- pnpm >= 9.0.0
- An API key for one of the supported providers (Anthropic, Cloudflare AI Gateway, GitHub Models)

## Installation

```bash
git clone <repo-url> powerplay
cd powerplay
pnpm install
pnpm build
```

## Quick Start

### 1. Configure your provider

The easiest way is the interactive wizard:

```bash
powerplay init
```

Or configure manually:

```bash
# Option A: Anthropic (default)
export ANTHROPIC_API_KEY=sk-ant-...
# or: powerplay config set anthropic-key sk-ant-...

# Option B: Cloudflare AI Gateway (routes to any upstream provider)
powerplay config set provider cloudflare-gateway
powerplay config set cloudflare-account-id <id>
powerplay config set cloudflare-gateway-id <id>

# Option C: GitHub Models
powerplay config set provider github-models
powerplay config set github-token <ghp-...>
```

### 2. Create a team

```bash
powerplay team create --preset startup
powerplay team use "My Team"
```

Or use AI-assisted onboarding:

```bash
powerplay init
```

### 3. Plan work

```bash
powerplay plan "Build a REST API for user management"
```

The manager agent decomposes the objective into tasks and assigns them to team members.

### 4. Review and approve

```bash
powerplay approve          # Approve all planned tasks
powerplay approve <id>     # Approve a specific task
powerplay reject <id> -r "Not in scope"
```

### 5. Execute

```bash
powerplay run              # Execute all approved tasks
powerplay run <id>         # Execute a specific task
```

### 6. Monitor

```bash
powerplay status           # Terminal dashboard
```

Or open the web dashboard:

```bash
pnpm --filter @powerplay/web dev
# Open http://localhost:3000
```

### 7. Chat with agents

```bash
powerplay chat             # Chat with the manager
powerplay chat architect   # Chat with a specific agent
```

## CLI Command Reference

| Command | Description |
|---------|-------------|
| `powerplay init` | AI-assisted team onboarding wizard |
| `powerplay config set <key> <value>` | Set configuration value |
| `powerplay config get <key>` | Get configuration value |
| `powerplay config list` | List all configuration |
| `powerplay config path` | Show config file path |
| `powerplay team create` | Create a new team |
| `powerplay team list` | List saved teams |
| `powerplay team show <name>` | Show team details |
| `powerplay team use <name>` | Set active team |
| `powerplay team delete <name>` | Delete a team |
| `powerplay plan "<objective>"` | Decompose objective into tasks |
| `powerplay approve [taskId]` | Approve planned tasks |
| `powerplay reject [taskId] -r <reason>` | Reject with feedback |
| `powerplay run [taskId]` | Execute approved tasks |
| `powerplay status` | Show team and task dashboard |
| `powerplay chat [agent]` | Interactive chat with an agent |
| `powerplay models` | List available AI models for the current provider |
| `powerplay jobs` | Manage background jobs |

## Web Dashboard

The web dashboard provides:

- **Dashboard** — Team overview, agent status grid, task statistics
- **Team** — View and manage team composition
- **Agents** — Agent list with detail view and chat panel
- **Tasks** — Kanban board (Pending → Planned → Approved → In Progress → Review → Complete)
- **Approvals** — Review and approve/reject planned tasks

## Core Concepts

### Agent Roles

Built-in role templates in `templates/roles/`, organized by category:

| Category | Role | Domain |
|----------|------|--------|
| General | Manager | Management |
| Engineering | Architect | Architecture |
| Engineering | Developer | Implementation |
| Engineering | Frontend | Frontend Development |
| Engineering | Systems Engineer | Systems Engineering |
| Engineering | Tester | Testing |
| Engineering | Reviewer | Review |
| Engineering | DevOps | Infrastructure |
| Research | Research Lead | Research Leadership |
| Research | Analyst | Analysis |
| Research | Data Scientist | Data Science |
| Design | Creative Director | Creative Direction |
| Design | UX Designer | UX Design |
| Design | Graphic Designer | Graphic Design |
| Content | Content Strategist | Content Strategy |
| Content | Copywriter | Copywriting |
| Marketing | Marketing Strategist | Marketing Strategy |
| Marketing | Growth Analyst | Growth Analytics |
| Marketing | Product Manager | Product Management |

### Team Presets

| Category | Preset | Composition |
|----------|--------|-------------|
| Engineering | `solo` | Manager + Developer |
| Engineering | `startup` | Manager + Architect + 2 Developers |
| Engineering | `enterprise` | Manager + Architect + 3 Developers + Tester + Reviewer + DevOps |
| Engineering | `fullstack` | Manager + Product Manager + Architect + 2 Developers + Frontend + UX Designer + Graphic Designer + Tester |
| Research | `research-team` | Research Lead + Analyst + Data Scientist |
| Design | `design-team` | Creative Director + UX Designer + Graphic Designer |
| Content | `content-team` | Content Strategist + Copywriter |
| Marketing | `marketing-team` | Marketing Strategist + Growth Analyst + Product Manager |

### Task Lifecycle

```
pending → planned → approved → in_progress → review → completed
                 ↘ rejected
```

Tasks follow a state machine with enforced valid transitions. The manager agent manages the workflow, and you approve/reject at decision points.

## Data Storage

All data is stored as JSON files under `~/.powerplay/`:

```
~/.powerplay/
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
pnpm --filter @powerplay/web dev

# Lint
pnpm lint

# Format
pnpm format
```

### Test Coverage

| Package | Tests | Description |
|---------|-------|-------------|
| `@powerplay/core` | 746 | Domain logic, AI engine, providers, persistence, E2E workflows |
| `@powerplay/cli` | 131 | Command parsing, config management, output formatting, jobs |
| **Total** | **877** | All tests use mocked APIs (no real API calls) |

### Package Dependencies

```
@powerplay/core    ← Shared domain logic (no dependencies on cli/web)
@powerplay/cli     ← Depends on core
@powerplay/web     ← Depends on core
```

## License

Apache 2.0 — see [LICENSE](LICENSE).
