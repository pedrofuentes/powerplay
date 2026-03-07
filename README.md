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

**Tech stack:** TypeScript, pnpm workspaces, Turborepo, multi-provider AI engine (Anthropic, Cloudflare AI Gateway, GitHub Models, GitHub Copilot), Commander.js, Next.js 15 (App Router), JSON file persistence, Vitest.

## Prerequisites

- Node.js >= 22.0.0
- pnpm >= 9.0.0 (used to install dependencies and build; not needed at runtime)
- An API key for one of the supported providers (Anthropic, Cloudflare AI Gateway, GitHub Models, or a GitHub Copilot subscription)

## Installation

Requires [Git](https://git-scm.com/) to clone the repository:

```bash
git clone <repo-url> powerplay
cd powerplay
pnpm install
pnpm build
```

## How It Works

You act as VP/director — the manager agent runs the team for you. Here's the chain of command:

| Role                  | Who                                     | Responsibility                                                                     |
| --------------------- | --------------------------------------- | ---------------------------------------------------------------------------------- |
| **VP/Director**       | You                                     | Review plans, approve/reject tasks, chat with any agent                            |
| **Manager agent**     | AI                                      | Coordinates the team, decomposes objectives into tasks, assigns work               |
| **Specialist agents** | AI (architect, developer, tester, etc.) | Execute assigned tasks                                                             |
| **Orchestrator**      | Core engine                             | Handles multi-agent coordination and the message bus for inter-agent communication |

Tasks flow through a lifecycle managed by the orchestrator:

```
pending → planned → approved → in_progress → review → completed
                 ↘ rejected
```

You intervene at the **approve/reject** gate. Everything else is handled by the agents.

## Quick Start

### 1. Set up your provider & team

The fastest way is the interactive wizard — it configures your AI provider, picks a model, and builds a team in one step:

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

# Option D: GitHub Copilot (premium models via your subscription)
powerplay init copilot
```

> **Windows (PowerShell):** Use `$env:VAR = "value"` instead of `export VAR=value`:
>
> ```powershell
> $env:ANTHROPIC_API_KEY = "sk-ant-..."
> ```
>
> If you get "running scripts is disabled on this system", run:
>
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
> ```

Then create and activate a team:

```bash
powerplay team create --preset startup   # Manager + Architect + 2 Developers
powerplay team use "My Team"
```

### 2. Tell the manager to plan the project

Give the manager a high-level objective and it will decompose it into tasks, assign each task to the right specialist agent, and set priorities:

```bash
powerplay plan "Build a REST API for user management"
# Or just type it interactively:
powerplay plan
# Or use your text editor for long objectives:
powerplay plan --editor
```

### 3. Review & approve the plan

Check what the manager planned, then approve or reject:

```bash
powerplay status                    # See all tasks and their states
powerplay approve                   # Approve all planned tasks
powerplay approve <id>              # Approve a specific task
powerplay reject <id> -r "Needs more detail on auth"
```

### 4. Execute — let agents work

Once tasks are approved, kick off execution. The orchestrator coordinates the agents, routes messages between them, and moves tasks through the lifecycle:

```bash
powerplay run                       # Execute all approved tasks
powerplay run <id>                  # Execute a specific task
```

### 5. Monitor progress

```bash
powerplay status                    # Terminal dashboard with task states
```

Or use the web dashboard for a visual kanban board:

```bash
pnpm --filter @powerplay/web dev
# Open http://localhost:3000
```

### 6. Chat with agents

Talk to the manager to ask questions, adjust priorities, or get a status update. You can also chat directly with any specialist:

```bash
powerplay chat                      # Chat with the manager
powerplay chat architect            # Chat with the architect
powerplay chat developer            # Chat with a developer
powerplay chat --team myteam        # Chat using a specific team
```

Chat sessions are **persistent** — the agent remembers your previous conversation when you run `pp chat` again. Chat sessions are also **isolated** from task execution, so chatting with a busy agent won't contaminate its work. When chatting, agents are aware of their current tasks and recent task execution activity.

### 7. Guide the team with directives

Directives are persistent instructions that shape how agents plan and execute. Use them to enforce standards, encourage collaboration, or set project constraints:

```bash
# Collaboration directives — encourage agents to work together
powerplay directive add "When facing design decisions, use send_message with type help_request to consult a teammate with relevant expertise before proceeding."
powerplay directive add "Use the shared scratchpad to document decisions and findings for other team members."

# Technical directives
powerplay directive add "Use TypeScript strict mode for all code."
powerplay directive add "All API endpoints must include input validation with Zod."

# Process directives
powerplay directive add "Write tests before implementation."

# Manage directives
powerplay directive list             # See active directives
powerplay directive remove <id>      # Remove a directive
```

> **Tip:** Collaboration directives are especially useful because agents see their teammates and have tools to communicate (`send_message`, `check_messages`, `scratchpad_write`), but they need explicit guidance to use them proactively.

### TL;DR — the 5 commands

```bash
powerplay init                      # 1. Configure provider + create team
powerplay plan "Your objective"     # 2. Manager decomposes into tasks
powerplay approve                   # 3. You approve the plan
powerplay run                       # 4. Agents execute
powerplay status                    # 5. Monitor progress
```

## CLI Command Reference

| Command                                 | Description                                                              |
| --------------------------------------- | ------------------------------------------------------------------------ |
| `powerplay init`                        | AI-assisted team onboarding wizard                                       |
| `powerplay init model`                  | Configure or change the default AI model                                 |
| `powerplay init team`                   | Create or reconfigure your AI agent team                                 |
| `powerplay init copilot`                | Authenticate with GitHub Copilot (premium models)                        |
| `powerplay init project`                | Initialize per-project configuration (`.powerplay.json`)                 |
| `powerplay config set <key> <value>`    | Set configuration value                                                  |
| `powerplay config get <key>`            | Get configuration value                                                  |
| `powerplay config list`                 | List all configuration                                                   |
| `powerplay config path`                 | Show config file path                                                    |
| `powerplay config update-pricing`       | Use AI to fetch current model pricing and save to config                 |
| `powerplay team create`                 | Create a new team                                                        |
| `powerplay team list`                   | List saved teams                                                         |
| `powerplay team show <name>`            | Show team details                                                        |
| `powerplay team use <name>`             | Set active team                                                          |
| `powerplay team delete <name>`          | Delete a team                                                            |
| `powerplay team export <name> [file]`   | Export team configuration to JSON file                                   |
| `powerplay team import <file>`          | Import team configuration from JSON file                                 |
| `powerplay team edit <name>`            | Edit team composition (`--add-role`, `--remove-agent`)                   |
| `powerplay plan [objective]`            | Decompose objective into tasks (prompts if omitted)                      |
| `powerplay plan --editor`               | Open text editor for objective input                                     |
| `powerplay plan --fresh`                | Clear existing tasks before planning                                     |
| `powerplay approve [taskId]`            | Approve planned tasks                                                    |
| `powerplay reject [taskId] -r <reason>` | Reject with feedback (`--replan` to auto-trigger replanning)             |
| `powerplay run [taskId]`                | Execute approved tasks (background by default, `--foreground` for live)  |
| `powerplay run --estimate`              | Show pre-execution cost estimate and exit                                |
| `powerplay run --dry-run`               | Preview tasks + cost estimate without making AI calls                    |
| `powerplay run --cost-limit <$>`        | Abort if estimated cost exceeds dollar amount                            |
| `powerplay run -y`                      | Skip pre-execution cost confirmation prompt                              |
| `powerplay tasks list`                  | List tasks for the active team                                           |
| `powerplay tasks show <taskId>`         | Show detailed task view (description, deps, assignee); accepts `#N` refs |
| `powerplay tasks clear`                 | Clear all tasks for the active team                                      |
| `powerplay stop [taskId]`               | Stop in-progress tasks (resets to approved)                              |
| `powerplay status`                      | Show team and task dashboard (`-t <team>`, `-w`, `-i <sec>`)             |
| `powerplay overview`                    | Cross-team overview with member counts and task stats                    |
| `powerplay history`                     | Show execution history (`--limit <n>`)                                   |
| `powerplay agents stats`                | Show per-agent performance stats                                         |
| `powerplay chat [agent]`                | Interactive chat with an agent (`--team <name>` for cross-team)          |
| `powerplay models`                      | List available AI models for the current provider                        |
| `powerplay directive add <text>`        | Add a persistent team directive                                          |
| `powerplay directive list`              | List active team directives                                              |
| `powerplay directive remove <id>`       | Remove a team directive                                                  |
| `powerplay answer`                      | Answer pending questions from agents (interactive)                       |
| `powerplay answer <ref> "<response>"`   | Answer a specific question (Q1, Q2... or ID prefix)                      |
| `powerplay jobs`                        | Manage background jobs                                                   |
| `powerplay jobs watch <id>`             | Watch a job until it completes or fails                                  |
| `powerplay security status`             | Show security configuration                                              |
| `powerplay security trust [dir]`        | Permanently trust a directory                                            |
| `powerplay security untrust <dir>`      | Remove trust from a directory                                            |
| `powerplay security list-trusted`       | List all trusted directories                                             |
| `powerplay security protected-files`    | List protected file patterns                                             |
| `powerplay security git-protect`        | Toggle git-tracked file protection                                       |
| `powerplay credentials status`          | Show credential storage status                                           |
| `powerplay credentials set <key>`       | Store credential in system keychain                                      |
| `powerplay credentials migrate`         | Migrate plaintext credentials to keychain                                |
| `powerplay reset`                       | Wipe all data (teams, tasks, sessions, knowledge)                        |
| `powerplay reset --yes`                 | Reset without confirmation prompts                                       |
| `powerplay update`                      | Check for and install updates                                            |
| `powerplay update --check`              | Check for updates without installing                                     |
| `powerplay update channel <name>`       | Set update channel (stable, beta, edge)                                  |

> **Tip:** Task IDs shown by `powerplay status` are truncated to 8 characters. You can use these short IDs with any command that accepts a task ID (`tasks show`, `stop`, `approve`, etc.) — the CLI resolves partial IDs as long as they're unambiguous. You can also use `#N` numbered references (e.g., `powerplay tasks show #3`) based on the task's position in the list.

## Directory Trust

When you first run `powerplay run` in a directory, you'll be prompted to trust it:

```
⚠️  Directory not trusted: /home/user/projects/my-app
Trusting allows agents to read/write files and run commands in this directory.

Trust this directory? [y]es / [a]lways / [r]ead-only / [n]o:
```

- **y (yes)**: Full trust for this session only
- **a (always)**: Permanently trust this directory (full access)
- **r (read-only)**: Agents can read files but not write or run commands (session only)
- **n (no)**: Abort the command

During `powerplay init`, a two-step flow guides you:

1. First, you're asked to grant full trust (write + terminal access)
2. If you decline, you're offered read-only access as a fallback
3. If you decline both, a warning explains that agents won't be able to interact with your files

**Why trust matters:**
Agents use file and terminal tools to do their work. Full trust enables `read_file`, `write_file`, `delete_file`, `list_directory`, and `run_command`. Read-only trust restricts agents to `read_file` and `list_directory` only — they cannot modify files or execute commands.

**Trust modes:**

- **Full** (default): Read, write, delete, and terminal access
- **Read-only**: Agents can read files and list directories but cannot write, delete, or run commands

**Automatic trust:**
Some directories are automatically trusted:

- System temp directories (`$TEMP`, `/tmp`)
- Sandbox directories (when dev mode is enabled)

**Manage trusted directories:**

```bash
# Trust current directory (full access)
powerplay security trust

# Trust with read-only access
powerplay security trust --read-only

# Trust for 24 hours only
powerplay security trust --expires 24

# Trust a specific directory
powerplay security trust /path/to/project

# Remove trust
powerplay security untrust /path/to/project

# List all trusted directories
powerplay security list-trusted

# Clean up expired trust entries
powerplay security list-trusted --cleanup

# Check current trust status
powerplay security status
```

**Protected files:**
Certain sensitive files (`.env`, `*.pem`, SSH keys) are protected even within trusted directories. See `powerplay security protected-files` for the full list.

**Skip the prompt:**

```bash
# Trust for this session only
powerplay run --trust

# Permanently trust and run
powerplay run --trust-always
```

**Warning:** Never trust your home directory — agents would have access to all your personal files.

## Budget & Cost Tracking

### Token Budgets

Budgets control how many tokens agents can consume, preventing runaway costs.

**Per-run budget** — limits a single execution:

```bash
powerplay run --budget 200000          # Max 200K tokens for this run
```

**Per-project budget** — cumulative limit across all runs. Add to `.powerplay.json`:

```json
{
  "team": "my-team",
  "tokenBudget": 500000
}
```

Token usage is tracked across runs. When both are set, the tighter limit wins:

```
Project budget: 125,000 / 500,000 tokens used
Token budget for this run: 50,000 tokens
```

**Global default** — set a default budget for all runs:

```bash
powerplay config set token-budget 100000
```

> **Omit for unlimited:** If no budget is set at any level, token usage is unlimited. To remove a budget, delete the `tokenBudget` field from `.powerplay.json` or unset the global config.

### Concurrency

Control how many tasks and conversations run in parallel:

```bash
# Per-run override
powerplay run --concurrent 3

# Global default
powerplay config set max-concurrent-tasks 10
```

Default is 5. Set to 0 for unlimited.

### Cost Estimation

The execution summary shows estimated dollar costs based on model pricing:

```
Token usage per task:
  task-001: 1,250 input / 450 output (~$0.0105)
  Total: 2,230 input / 970 output (~$0.0212)
```

> **⚠️ Estimates only.** Dollar amounts are approximate and based on built-in or user-configured pricing rates. Actual costs may differ due to pricing changes, prompt caching, batching discounts, or provider-specific billing. Always verify costs on your provider's billing dashboard.

Built-in pricing is included for major models (Claude, GPT-4o). To update pricing using AI:

```bash
powerplay config update-pricing       # Queries AI for current model pricing
```

You can also set custom pricing manually:

```bash
powerplay config set model-pricing.claude-sonnet "3.00/15.00"   # $3/$15 per 1M tokens
```

## Web Dashboard

The web dashboard is an **optional** Next.js interface — the CLI works fully standalone without it. It reads from the same on-disk stores, so changes from either interface stay in sync.

- **Dashboard** — Team overview, agent status grid, task statistics
- **Team** — View and manage team composition
- **Agents** — Agent list with detail view and chat panel
- **Tasks** — Kanban board (Pending → Planned → Approved → In Progress → Review → Complete)
- **Approvals** — Review and approve/reject planned tasks

> **Security:** The dashboard API is unauthenticated by default (localhost only). To secure it on a network, set `POWERPLAY_API_TOKEN=<secret>`. See [docs/configuration.md](docs/configuration.md#web-dashboard).

## Core Concepts

### Agent Roles

Built-in role templates in `templates/roles/`, organized by category:

| Category    | Role                 | Domain               |
| ----------- | -------------------- | -------------------- |
| General     | Manager              | Management           |
| Engineering | Architect            | Architecture         |
| Engineering | Developer            | Implementation       |
| Engineering | Frontend             | Frontend Development |
| Engineering | Systems Engineer     | Systems Engineering  |
| Engineering | Tester               | Testing              |
| Engineering | Reviewer             | Review               |
| Engineering | DevOps               | Infrastructure       |
| Research    | Research Lead        | Research Leadership  |
| Research    | Analyst              | Analysis             |
| Research    | Data Scientist       | Data Science         |
| Design      | Creative Director    | Creative Direction   |
| Design      | UX Designer          | UX Design            |
| Design      | Graphic Designer     | Graphic Design       |
| Content     | Content Strategist   | Content Strategy     |
| Content     | Copywriter           | Copywriting          |
| Marketing   | Marketing Strategist | Marketing Strategy   |
| Marketing   | Growth Analyst       | Growth Analytics     |
| Marketing   | Product Manager      | Product Management   |

### Team Presets

| Category    | Preset           | Composition                                                                                               |
| ----------- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| Engineering | `solo`           | Manager + Developer                                                                                       |
| Engineering | `startup`        | Manager + Architect + 2 Developers                                                                        |
| Engineering | `enterprise`     | Manager + Architect + 3 Developers + Tester + Reviewer + DevOps                                           |
| Engineering | `fullstack`      | Manager + Product Manager + Architect + 2 Developers + Frontend + UX Designer + Graphic Designer + Tester |
| Research    | `research-team`  | Research Lead + Analyst + Data Scientist                                                                  |
| Design      | `design-team`    | Creative Director + UX Designer + Graphic Designer                                                        |
| Content     | `content-team`   | Content Strategist + Copywriter                                                                           |
| Marketing   | `marketing-team` | Marketing Strategist + Growth Analyst + Product Manager                                                   |

### Agent Collaboration

Agents are team players — they can communicate, ask each other for help, and share work through a shared scratchpad. The orchestrator automatically provides collaboration context:

**What agents see in every task prompt:**

- 🤝 **Teammates** — names, roles, and IDs of other team members
- 📨 **Pending messages** — unread messages from teammates (auto-injected)
- ⚠️ **Waiting awareness** — who's blocked on their work and what they're waiting for
- 🔔 **Unblock notifications** — automatic messages when a blocking task completes

**Communication tools available to every agent:**

| Tool                  | Purpose                                                       |
| --------------------- | ------------------------------------------------------------- |
| `send_message`        | Message a teammate (use type `help_request` for expert input) |
| `check_messages`      | See messages from teammates                                   |
| `list_team`           | See team members and their current status                     |
| `start_conversation`  | Start a parallel multi-turn conversation with a teammate      |
| `check_conversations` | See active conversations and their status                     |
| `get_conversation`    | Read full conversation history                                |
| `end_conversation`    | Wrap up a conversation                                        |
| `scratchpad_write`    | Write to a shared team document section                       |
| `scratchpad_read`     | Read shared document sections                                 |
| `scratchpad_append`   | Append to a shared document section                           |
| `scratchpad_list`     | List all shared document sections                             |

**Help requests:** When an agent sends a `help_request`, the orchestrator pauses the requesting agent, runs the recipient agent with the question, and returns the answer — like calling a colleague.

**Parallel conversations:** Agents can start multi-turn conversations with `start_conversation` that run in parallel — Agent A↔B and C↔D can converse simultaneously. Each conversation gets isolated sessions and respects `maxConcurrentTasks`. Use `check_conversations` to monitor progress.

**Manager facilitation:** The manager can query multiple agents on the same question via `facilitate_discussion`, collecting structured perspectives from each specialist.

**Encouraging collaboration:** Agents have the tools but benefit from explicit guidance. Use [directives](#7-guide-the-team-with-directives) to encourage proactive collaboration:

```bash
powerplay directive add "When facing design decisions, consult a teammate with relevant expertise using help_request."
powerplay directive add "Document key decisions on the shared scratchpad for other team members."
```

## Data Storage

All data is stored as JSON files under `~/.powerplay/`:

```
~/.powerplay/
├── config.json         # CLI configuration
├── teams/              # Team files (CLI format)
└── data/
    ├── teams/          # Persisted team configs
    ├── tasks/          # Task state
    └── sessions/       # Agent sessions (task and chat, distinguished by `purpose` field)
```

## Per-Project Configuration

Each project can have its own `.powerplay.json` file that specifies which team to use and optionally overrides global settings:

```json
{
  "team": "frontend-team",
  "provider": "github-models",
  "defaultModel": "claude-sonnet-4-20250514"
}
```

Create one interactively:

```bash
powerplay init project
```

**Configuration hierarchy:**

1. Project `.powerplay.json` — team (required), optional provider/model overrides, token budget
2. Global `~/.powerplay/config.json` — API keys, default provider, default model

The `init` and `init project` commands will prompt you to set an optional **project token budget** — a cumulative limit across all runs. Presets (1M, 5M, 10M tokens) include referential cost estimates based on your configured model's pricing. Run `powerplay config update-pricing` to refresh pricing data via an AI agent.

**Note:** Teams are stored globally in `~/.powerplay/data/teams/`. The project config references a team by name — you create teams once and reuse them across multiple projects.

When you run `powerplay plan` or `powerplay run`, the CLI automatically detects `.powerplay.json` in the current directory and uses the team specified there.

## Upgrading

```bash
# Check for updates
powerplay update --check

# Update to latest stable version
powerplay update
```

Your data in `~/.powerplay/` is automatically migrated when you upgrade. Schema changes are applied transparently on first use — no manual steps required.

**Update channels:**

| Channel            | Description                |
| ------------------ | -------------------------- |
| `stable` (default) | Production-ready releases  |
| `beta`             | Release candidates         |
| `edge`             | Development/nightly builds |

```bash
# Switch to beta channel
powerplay update channel beta
powerplay update

# Switch back to stable
powerplay update --channel stable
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

### Debugging

```bash
# Enable verbose/debug logging on any command
powerplay status --verbose

# Or via environment variable
POWERPLAY_LOG_LEVEL=DEBUG powerplay status

# Dry-run mode — preview task execution without AI calls
powerplay run --dry-run

# Cost estimation — preview estimated cost and exit
powerplay run --estimate

# Auto-confirm — skip cost confirmation prompt
powerplay run --foreground --yes

# Cost limit — abort if estimate exceeds threshold
powerplay run --foreground --cost-limit 5.00
```

> **Windows (PowerShell):**
>
> ```powershell
> $env:POWERPLAY_LOG_LEVEL = "DEBUG"; powerplay status
> ```

**VS Code:** Open the project and use the built-in debug configurations (`.vscode/launch.json`):

- **Debug CLI Command** — step-debug any CLI command with breakpoints
- **Debug Current Test File** — open a `*.test.ts` file and press F5
- **Debug Core/CLI Tests** — run an entire test suite with debugger attached
- **Debug Web (Next.js)** — debug the web dashboard server-side

### Testing

```bash
pnpm test              # Unit tests (2593 tests, fully offline)
pnpm test:live         # Live integration tests (requires provider credentials)
```

Live tests use your stored credentials and auto-detect the provider. Set `POWERPLAY_LIVE_VERBOSE=true` for detailed agent interaction logs. See [TESTING.md](TESTING.md) for full details.

### Dev Mode (Sandbox Isolation)

When developing Powerplay itself, enable dev mode to isolate agent file operations to a `sandbox/` directory:

```bash
# Enable dev mode
powerplay config set dev-mode true

# Optionally set a custom sandbox path
powerplay config set sandbox-path ./my-sandbox

# Check current settings
powerplay config list
```

When dev mode is enabled:

- All agent file operations are restricted to the sandbox directory
- The sandbox directory is auto-created if it doesn't exist
- A warning is shown when running tasks indicating sandbox mode is active
- The `sandbox/` directory is git-ignored by default

To disable:

```bash
powerplay config set dev-mode false
```

### Test Coverage

| Package           | Tests    | Description                                                                                         |
| ----------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `@powerplay/core` | 1649     | Domain logic, AI engine, providers, persistence, E2E workflows                                      |
| `@powerplay/cli`  | 855      | Command parsing, config management, output formatting, jobs, security, credentials, init, E2E smoke |
| `@powerplay/web`  | 89       | API routes, store utilities, integration tests (task lifecycle, auth flow)                          |
| **Total**         | **2593** | All tests use mocked APIs (no real API calls)                                                       |

### Package Dependencies

```
@powerplay/core    ← Shared domain logic (no dependencies on cli/web)
@powerplay/cli     ← Depends on core
@powerplay/web     ← Depends on core
```

## Troubleshooting

**`tsc` / `turbo` not found after install**
On Windows, `pnpm install` can occasionally produce an incomplete `node_modules/.bin/` directory. Fix by reinstalling with the force flag:

```bash
pnpm install --force
```

**PowerShell: "running scripts is disabled on this system"**
This is the default PowerShell execution policy on fresh Windows installs. Allow scripts for your user:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

**`.bin/` directory missing or empty**
This can happen on first install with pnpm on Windows. Running `pnpm install --force` rebuilds the `.bin` symlinks and resolves the issue.

## Documentation

Full documentation is available in the [`docs/`](docs/) directory:

- [Configuration Guide](docs/configuration.md) — Provider setup, authentication, model selection
- [CLI Reference](docs/cli-reference.md) — All commands, options, and usage examples
- [API Reference](docs/api-reference.md) — `@powerplay/core` public API
- [Architecture](docs/architecture.md) — Internal architecture and module map
- [AGENTS.md](AGENTS.md) — Guidelines for AI coding agents working on this project
- [TESTING.md](TESTING.md) — Manual testing guide
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contributor guide
- [CHANGELOG.md](CHANGELOG.md) — Release history
- [ROADMAP.md](ROADMAP.md) — Project roadmap

## License

Apache 2.0 — see [LICENSE](LICENSE).
