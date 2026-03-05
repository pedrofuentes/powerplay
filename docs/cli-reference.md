# CLI Reference

Complete reference for all `powerplay` CLI commands.

---

## Global Options

```
powerplay --version    Show version number
powerplay --help       Show help
powerplay -v           Enable verbose/debug logging
```

The `--verbose` / `-v` flag can be added to any command to enable debug-level logging output. Equivalent to setting `POWERPLAY_LOG_LEVEL=DEBUG`.

---

## `powerplay init`

Interactive onboarding wizard. Configures your AI provider, selects a model, and creates a team.

```bash
powerplay init
```

The wizard walks through:

1. **Provider selection** — Anthropic, Cloudflare AI Gateway, GitHub Models, or GitHub Copilot
2. **API key / authentication** — configures credentials for the selected provider
3. **Model selection** — pick from the provider's available models
4. **Team creation** — choose a domain (Engineering, Research, Content, Design, Marketing, or Custom), select a preset, and name your team
5. **Project directives** — describe your project type and tools/platforms. Examples shown are tailored to your team's domain (e.g., Marketing teams see "product launch, ad campaign" instead of "web app, API")

### `init model`

Configure or change the default AI model. Optionally change provider first.

```bash
powerplay init model
```

Shows current provider, offers to change it, then lists available models for selection.

### `init team`

Create or reconfigure your AI agent team.

```bash
powerplay init team
```

Walks through domain selection, preset choice, and team naming. Available domains: Engineering, Research, Content, Design, Marketing, and Custom (pick individual roles).

### `init project`

Initialize project-local configuration (`.powerplay.json`) in the current directory.

```bash
powerplay init project
```

Select an existing team or create a new one, optionally override provider/model, and set project directives with domain-aware prompts.

### `init copilot`

Authenticate with GitHub Copilot for premium model access.

```bash
powerplay init copilot
```

Starts a device code authentication flow:

1. Displays a verification code
2. Opens GitHub authorization URL
3. Polls for authorization completion
4. Fetches and displays your available models
5. Saves authentication token

---

## `powerplay config`

Manage CLI configuration stored in `~/.powerplay/config.json`.

### `config set <key> <value>`

```bash
powerplay config set anthropic-key sk-ant-...
powerplay config set provider cloudflare-gateway
powerplay config set cloudflare-account-id <id>
powerplay config set cloudflare-gateway-id <id>
powerplay config set github-token ghp-...
powerplay config set model claude-sonnet-4-20250514
```

### `config get <key>`

```bash
powerplay config get provider
# anthropic
```

### `config list`

```bash
powerplay config list
# Shows all configuration key-value pairs
```

### `config path`

```bash
powerplay config path
# ~/.powerplay/config.json
```

### `config update-pricing`

Use the configured AI model to fetch current model pricing and save to config.

```bash
powerplay config update-pricing
```

Queries the AI for current pricing of all known models, parses the response, and updates the `modelPricing` field in your config. Shows a before/after comparison of changed prices.

> **Note:** This uses a small API call (typically ~100-200 tokens). Prices reported by AI may not be perfectly accurate — verify important costs with official provider pricing pages.

---

## `powerplay team`

Manage teams of AI agents.

### `team create`

```bash
powerplay team create --preset startup
powerplay team create --preset enterprise
powerplay team create --preset fullstack
```

Available presets:

| Preset           | Agents                                                                        |
| ---------------- | ----------------------------------------------------------------------------- |
| `solo`           | Manager + Developer                                                           |
| `startup`        | Manager + Architect + 2 Developers                                            |
| `enterprise`     | Manager + Architect + 3 Developers + Tester + Reviewer + DevOps               |
| `fullstack`      | Manager + PM + Architect + 2 Devs + Frontend + UX + Graphic Designer + Tester |
| `research-team`  | Research Lead + Analyst + Data Scientist                                      |
| `design-team`    | Creative Director + UX Designer + Graphic Designer                            |
| `content-team`   | Content Strategist + Copywriter                                               |
| `marketing-team` | Marketing Strategist + Growth Analyst + Product Manager                       |

### `team list`

```bash
powerplay team list
```

### `team show <name>`

```bash
powerplay team show "My Team"
```

### `team use <name>`

Set the active team for subsequent commands.

```bash
powerplay team use "My Team"
```

### `team delete <name>`

```bash
powerplay team delete "My Team"
```

### `team export <name> [file]`

Export a team configuration to a JSON file for sharing or backup.

```bash
powerplay team export "My Team"                    # Export to my-team.json
powerplay team export "My Team" team-backup.json   # Export to specific file
```

The exported JSON includes the full team configuration: agents, roles, and settings.

### `team import <file>`

Import a team configuration from a JSON file.

```bash
powerplay team import team-backup.json
powerplay team import shared-team.json
```

Imports the team and makes it available for `team use`. If a team with the same name already exists, you'll be prompted to overwrite or rename.

### `team edit <name>`

Edit team composition by adding or removing agents.

```bash
powerplay team edit "My Team" --add-role developer
powerplay team edit "My Team" --remove-agent "Frontend Lead"
powerplay team edit "My Team" --remove-agent frontend-lead
powerplay team edit "My Team" --remove-agent agent-123
```

### Options

| Option                   | Description                                               |
| ------------------------ | --------------------------------------------------------- |
| `--add-role <roleId>`    | Add an agent from a role template                         |
| `--remove-agent <query>` | Remove an agent by name, role title, role ID, or agent ID |

---

## `powerplay plan`

Tell the manager agent to decompose an objective into tasks and assign them to team members.

```bash
# Inline objective (quick one-liners)
powerplay plan "Build a REST API for user management"

# Interactive multi-line input (press Enter twice to submit)
powerplay plan

# Open text editor for long/structured objectives
powerplay plan --editor
powerplay plan -e
```

The manager agent:

1. Analyzes the objective
2. Creates tasks with titles, descriptions, and priorities
3. Assigns each task to the appropriate specialist agent
4. Sets task dependencies where applicable

Tasks start in `pending` status after planning.

### Options

```
--no-stream    Disable streaming (wait for full response)
-e, --editor   Open $EDITOR for objective input
--fresh        Clear existing tasks before planning
--delegate     Run in background and exit immediately
```

### Interactive Input

When no objective is provided on the command line, powerplay prompts you to type it in the terminal. You can type multiple lines and press **Enter twice** (empty line) to submit.

With `--editor`, your system's `$EDITOR` (or `notepad`/`vi` if unset) opens a temporary file. Write your objective, save, and close — the content is used as the objective.

---

## `powerplay approve`

Approve planned tasks so agents can execute them.

```bash
powerplay approve              # Approve all pending/planned tasks
powerplay approve <taskId>     # Approve a specific task
powerplay approve -t my-team   # Approve tasks for a specific team
```

### Options

```
-t, --team <name>          Use a specific team instead of the active team
```

Moves tasks from `pending`/`planned` → `approved`.

After approval, shows next steps:

- `powerplay run` to start execution
- `powerplay run --dry-run` to preview
- `--budget <tokens>` to set a spending limit

> **Tip:** Task IDs can be abbreviated — if `powerplay status` shows a truncated ID like `7lej6cgh`, you can use it directly. The CLI resolves partial IDs as long as they're unambiguous.

---

## `powerplay reject`

Reject tasks with a reason.

```bash
powerplay reject <taskId> -r "Not in scope"
powerplay reject -r "Needs redesign"    # Reject all
```

### Options

```
-r, --reason <reason>    Reason for rejection
--replan                 Auto-trigger replanning with the rejection feedback
-t, --team <name>        Use a specific team instead of the active team
```

After rejection, shows next steps:

- `powerplay reject --replan -r '<feedback>'` to create a revised plan
- `powerplay plan` to start fresh

---

## `powerplay run`

Execute approved tasks. **Runs in the background by default** — the terminal is freed immediately while agents work. Use `powerplay status --watch` to monitor progress.

```bash
powerplay run              # Execute in background (default)
powerplay run <taskId>     # Execute a specific task in background
powerplay run --foreground # Live output in terminal
powerplay run --dry-run    # Preview without making AI calls
```

### Options

```
--foreground             Run in foreground with live output (default: background)
--no-stream              Disable streaming output (foreground only)
--dry-run                Preview what would execute without making AI calls
--budget <tokens>        Maximum token budget for this run
--trust                  Trust current directory for this session
--trust-always           Permanently trust current directory
```

### Background Execution (default)

When you run `powerplay run`, a background worker is spawned and the terminal is freed immediately. Monitor progress with:

```bash
powerplay status --watch      # Live dashboard
powerplay jobs list           # Check job status
powerplay jobs watch <id>     # Follow specific job output
```

### Resilience

- **Graceful shutdown (foreground):** Ctrl+C resets in-progress tasks back to `approved` so they can be re-run
- **Auto-recovery:** On startup, detects orphaned `in_progress` tasks from previous interrupted runs and resets them automatically
- **Stale detection:** `powerplay jobs list` detects dead background workers and marks them as failed

### Dry Run

Preview the execution plan without making any AI calls:

```bash
powerplay run --dry-run
```

Shows approved tasks with assignees and dependencies:

```
Approved tasks ready to execute: 3
  • Setup project scaffolding (abc12345)
    Assignee: Architect
  • Build API endpoints (def67890)
    Assignee: Backend Dev
    Depends on: abc12345
```

### Execution Flow

1. Manager assigns tasks to agents
2. Ready tasks (approved, dependencies met) start executing
3. Each agent receives the task prompt and produces a result
4. Completed tasks unlock dependent tasks
5. Manager synthesizes a summary when all tasks finish

### Budget Levels

Budgets can be set at two levels:

1. **Per-run** via `--budget <tokens>` flag or global `tokenBudget` config
2. **Per-project** via `tokenBudget` in `.powerplay.json`

When both are set, the effective budget is `min(runBudget, projectRemaining)`. After each run, cumulative usage is saved to `.powerplay.json`:

```json
{
  "team": "my-team",
  "tokenBudget": 500000,
  "tokenUsage": 125000
}
```

If no budget is set at any level, token usage is unlimited. Budget must be a positive integer — omit the field entirely to disable.

---

Show team and task dashboard.

```bash
powerplay status               # One-shot status display
powerplay status --watch       # Live dashboard (auto-refreshes)
powerplay status -w -i 5       # Live dashboard, 5-second refresh
powerplay status -t my-team    # Show status for a specific team
```

### Options

```
-w, --watch                Live dashboard mode
-i, --interval <seconds>   Refresh interval (default: 3)
-t, --team <name>          Use a specific team instead of the active team
```

### Team Resolution

The status command resolves the active team using this priority:

1. `--team <name>` flag (explicit override)
2. `.powerplay.json` `team` field (project-level)
3. Global `defaultTeam` from `~/.powerplay/config.json`

### Status Display

Shows:

- **Team overview:** name, agent count, creation date
- **Agent table:** name, role, computed status, details
- **Task table:** ID, title, status, assignee, priority
- **Progress bar:** completed tasks / total

### Agent Statuses

| Status                | Indicator | Meaning                         |
| --------------------- | --------- | ------------------------------- |
| `idle`                | dim       | No active tasks                 |
| `active`              | green     | Ready                           |
| `busy`                | yellow    | Executing a task                |
| `⏳ waiting on you`   | magenta   | Needs your approval or review   |
| `⏳ waiting on agent` | cyan      | Blocked by another agent's task |
| `⛔ blocked`          | red       | Task failed                     |

---

## `powerplay chat`

Interactive chat with agents.

```bash
powerplay chat               # Chat with the manager
powerplay chat architect     # Chat with the architect
powerplay chat developer     # Chat with a developer by role
powerplay chat <agentId>     # Chat with a specific agent by ID
powerplay chat --team myteam # Chat using a specific team
```

### Options

```
--no-stream        Disable streaming responses
-t, --team <name>  Use a specific team instead of the active team
```

### Slash Commands

Inside the chat loop:

```
/exit     — End chat session
/switch   — Switch to another agent
/team     — Hint: use --team flag to start with a different team
/status   — Show current chat status
/help     — Show available commands
```

---

## `powerplay models`

List available AI models for the currently configured provider.

```bash
powerplay models
```

---

## `powerplay jobs`

Manage background jobs. Jobs are created automatically when `powerplay run` delegates to a background worker.

```bash
powerplay jobs               # List background jobs (auto-detects stale workers)
powerplay jobs show <jobId>  # Show job details/output
powerplay jobs watch <jobId> # Watch a job until it completes or fails
powerplay jobs clean         # Remove completed/failed jobs
```

The `list` command automatically detects stale jobs (dead worker processes) and marks them as failed.

---

## `powerplay update`

Check for updates and upgrade to the latest version.

```bash
powerplay update                # Update to latest in current channel
powerplay update --check        # Check for updates without installing
powerplay update --channel beta # Update to a specific channel
```

### Options

```
-c, --check              Check for updates without installing
-C, --channel <channel>  Update to a specific channel (stable, beta, edge)
```

### Release Channels

| Channel  | npm Tag   | Stability                  |
| -------- | --------- | -------------------------- |
| `stable` | `@latest` | Production-ready releases  |
| `beta`   | `@beta`   | Release candidates         |
| `edge`   | `@next`   | Nightly development builds |

### `update channel`

Get or set the default release channel.

```bash
powerplay update channel         # Show current channel
powerplay update channel edge    # Set channel to edge
```

When you set a channel, subsequent `powerplay update` commands will update within that channel.

### Example Workflow

```bash
# Check what's available
powerplay update --check
# Currently on v1.0.0, v1.1.0 available on stable channel

# Update to latest stable
powerplay update

# Try beta features
powerplay update channel beta
powerplay update

# Go back to stable
powerplay update --channel stable
```

---

## `powerplay security`

Manage security policy and agent guardrails.

### `security status`

Show current security configuration.

```bash
powerplay security status
```

Displays:

- Command policy mode and rule counts
- File system sandbox settings
- Tool/plugin policy
- Audit log configuration

### `security permissions`

List all permission rules.

```bash
powerplay security permissions           # All rules
powerplay security permissions -t command # Command rules only
powerplay security permissions -t file    # File rules only
```

### `security allow <command>`

Add a command to the permanent allowlist.

```bash
powerplay security allow "npm install"
powerplay security allow "pnpm add"
```

### `security deny <command>`

Add a command to the denylist (blocked permanently).

```bash
powerplay security deny "rm -rf"
powerplay security deny "git push --force"
```

### `security remove <rule>`

Remove a rule from allowlist or denylist.

```bash
powerplay security remove "npm install"
```

### `security mode [mode]`

Get or set the command policy mode.

```bash
powerplay security mode              # Show current mode
powerplay security mode strict       # Only allowlisted commands
powerplay security mode permissive   # All except denylisted
powerplay security mode interactive  # Prompt for unknown (default)
powerplay security mode disabled     # No commands allowed
```

### `security audit`

View audit log entries. Agent IDs are automatically resolved to human-readable names when a team is active.

```bash
powerplay security audit                          # Recent entries
powerplay security audit -n 50                    # Last 50 entries
powerplay security audit --agent "Frontend Lead"  # Filter by agent name
powerplay security audit --agent frontend-lead    # Filter by role ID
powerplay security audit --denied                 # Only blocked actions
powerplay security audit --format json            # JSON output
```

### Options

```
-n, --count <n>     Number of entries (default: 20)
-a, --agent <id>    Filter by agent name, role, or ID
--action <action>   Filter by action type
--denied            Show only denied actions
--format <format>   Output: table, json, csv (default: table)
```

### `security summary`

Show audit log summary statistics.

```bash
powerplay security summary
powerplay security summary --since 2026-02-01
```

### `security reset`

Reset security policy to defaults.

```bash
powerplay security reset --yes
```

### `security preset <name>`

Apply a security preset.

```bash
powerplay security preset dev     # Permissive for development
powerplay security preset strict  # Locked down for production
```

### `security block-path <pattern>`

Add a path pattern to the blocked list.

```bash
powerplay security block-path "*.secret"
powerplay security block-path "config/production/*"
```

### `security read-only <pattern>`

Mark files matching pattern as read-only.

```bash
powerplay security read-only "*.lock"
powerplay security read-only "pnpm-workspace.yaml"
```

### `security trust [directory]`

Trust a directory for agent file operations. Defaults to current directory.

```bash
powerplay security trust                          # Trust cwd (full access)
powerplay security trust /path/to/project         # Trust specific directory
powerplay security trust --read-only              # Trust with read-only access
powerplay security trust --expires 24             # Trust for 24 hours only
powerplay security trust --read-only --expires 8  # Combine options
```

### Options

```
--read-only      Trust with read-only access (agents can read but not modify)
--expires <hours> Time-limited trust that expires after the given hours
```

Subdirectories inherit trust from their parent. Trusting `/projects/my-app` also trusts `/projects/my-app/src`.

**Warning:** Never trust your home directory — agents would have access to all your personal files.

### `security untrust <directory>`

Remove trust from a directory.

```bash
powerplay security untrust /path/to/project
```

### `security list-trusted`

List all trusted directories with their trust mode and expiration.

```bash
powerplay security list-trusted          # Show active trusted directories
powerplay security list-trusted --all    # Include expired entries
powerplay security list-trusted --cleanup # Remove expired entries
```

### Options

```
--all      Show all entries including expired
--cleanup  Remove expired trust entries
```

### `security protected-files`

List all protected file patterns. These files are protected even within trusted directories unless explicitly unprotected.

```bash
powerplay security protected-files
```

Default protected patterns include `.env`, `*.pem`, `*.key`, SSH keys, GPG keys, cloud credential files, and more.

### `security unprotect <file>`

Allow agents to modify a protected file.

```bash
powerplay security unprotect .env.development
```

### `security protect <file>`

Re-protect a previously unprotected file.

```bash
powerplay security protect .env.development
```

### `security git-protect`

Toggle protection for git-tracked files.

```bash
powerplay security git-protect          # Show current status
powerplay security git-protect --on     # Enable git-tracked file protection
powerplay security git-protect --off    # Disable git-tracked file protection
```

---

## `powerplay credentials`

Manage secure credential storage using the system keychain (Windows Credential Manager, macOS Keychain, Linux libsecret).

### `credentials status`

Show where each credential is stored (keychain, config file, environment, or none).

```bash
powerplay credentials status
```

### `credentials set <key>`

Store a credential securely in the system keychain.

```bash
powerplay credentials set anthropic-key
powerplay credentials set github-token
powerplay credentials set copilot-access-token
powerplay credentials set cloudflare-api-token
powerplay credentials set cf-upstream-api-key
```

Prompts for the value interactively (not shown in terminal).

### `credentials get <key>`

Retrieve and display a credential from the keychain.

```bash
powerplay credentials get anthropic-key
```

### `credentials delete <key>`

Remove a credential from the keychain.

```bash
powerplay credentials delete anthropic-key
```

### `credentials list`

List all credentials stored in the keychain.

```bash
powerplay credentials list
```

### `credentials migrate`

Migrate plaintext credentials from `config.json` to the system keychain and remove them from the config file.

```bash
powerplay credentials migrate
```

---

## `powerplay reset`

Wipe all powerplay data and start fresh. Deletes all teams, tasks, sessions, knowledge, and resets configuration.

```bash
powerplay reset          # Interactive double confirmation
powerplay reset --yes    # Skip confirmation (for scripting)
```

### Confirmation Flow

Without `--yes`, two confirmations are required:

1. "Are you sure you want to reset ALL powerplay data? (yes/no)" — type `yes`
2. "This cannot be undone. Type 'RESET' to confirm:" — type `RESET` (exact, case-sensitive)

### Options

| Option      | Description               |
| ----------- | ------------------------- |
| `-y, --yes` | Skip confirmation prompts |

---

## `powerplay tasks`

Manage tasks for the active team.

### `tasks clear`

Clear all tasks for the active team.

```bash
powerplay tasks clear          # Interactive confirmation
powerplay tasks clear --yes    # Skip confirmation (for scripting)
```

### Options

| Option      | Description              |
| ----------- | ------------------------ |
| `-y, --yes` | Skip confirmation prompt |

### `tasks list`

List tasks for the active team.

```bash
powerplay tasks list
```

Shows a table of tasks with title, assignee, status, and priority.

### `tasks show <taskId>`

Show detailed information about a specific task.

```bash
powerplay tasks show <taskId>
```

Displays the task description, dependencies, assigned agent, timestamps, and current status.

> **Tip:** Task IDs can be abbreviated. The `status` command shows truncated 8-character IDs — you can use these directly. The CLI resolves partial IDs as long as they're unambiguous.

---

## `powerplay init project`

Initialize per-project configuration by creating a `.powerplay.json` file in the current directory.

```bash
powerplay init project
```

Interactively selects a team and optionally overrides the global provider and model settings.

---

## `powerplay stop`

Stop in-progress tasks. Resets stopped tasks back to `approved` status so they can be re-executed.

```bash
powerplay stop              # Stop all in-progress tasks
powerplay stop <taskId>     # Stop a specific task
powerplay stop -t my-team   # Stop tasks for a specific team
```

### Options

```
-t, --team <name>          Use a specific team instead of the active team
```

---

## `powerplay overview`

Cross-team overview showing all teams at a glance with member counts and task statistics.

```bash
powerplay overview
```

Displays a summary table of all teams with agent counts and task status breakdowns (pending, in-progress, completed).

---

## `powerplay directive`

Manage persistent team directives — standing instructions that are automatically injected into manager planning prompts.

All subcommands support `-t, --team <name>` to target a specific team instead of the active team.

### `directive add <text>`

Add a new directive for the active team.

```bash
powerplay directive add "We follow TDD — write tests before implementation"
powerplay directive add "All functions need docstrings"
```

### `directive list`

List active directives for the current team.

```bash
powerplay directive list
```

### `directive remove <id>`

Remove a directive by its ID.

```bash
powerplay directive remove <directiveId>
```

---

## `powerplay history`

Show execution history for the active team — recently completed and rejected tasks.

```bash
powerplay history
powerplay history --limit 20
powerplay history -t my-team    # Show history for a specific team
```

### Options

| Option              | Description                                    |
| ------------------- | ---------------------------------------------- |
| `--limit <n>`       | Number of history entries to show              |
| `-t, --team <name>` | Use a specific team instead of the active team |

---

## `powerplay agents stats`

Show per-agent performance statistics including task completion counts and failure rates.

```bash
powerplay agents stats
powerplay agents stats -t my-team   # Show stats for a specific team
```

### Options

```
-t, --team <name>          Use a specific team instead of the active team
```

Displays a table of agents with completed tasks, failed tasks, and success rate.

---

## `powerplay answer`

Answer pending questions from agents. Questions arise when agents need clarification during task execution.

### Interactive mode

```bash
powerplay answer                        # List and answer all pending questions
powerplay answer -t my-team             # Filter to a specific team's questions
```

Lists all pending questions and prompts you to answer each one. Type `s` to skip a question (the agent will proceed with best judgment).

### Direct answer mode

```bash
powerplay answer Q1 "use redis"         # Answer question Q1 directly
powerplay answer Q2 "yes"               # Answer question Q2 directly
powerplay answer a1b2c3d4 "proceed"     # Answer by ID prefix (legacy)
```

Questions are referenced by `Q1`, `Q2`, etc. — these numbers correspond to the order shown in `powerplay status` and `powerplay answer`.

### Single question mode

```bash
powerplay answer Q1                     # Show question Q1 and prompt for answer
```

### Options

```
-t, --team <name>   Filter to a specific team's questions
```

### Notes

- Questions are queued when agents run in background mode (`powerplay run`)
- In foreground mode (`powerplay run --foreground`), questions prompt immediately
- Pending questions are shown in `powerplay status` output
- Question references (Q1, Q2) are based on display order

---

## Environment Variables

| Variable            | Description                                     |
| ------------------- | ----------------------------------------------- |
| `ANTHROPIC_API_KEY` | Anthropic API key (alternative to `config set`) |
| `GITHUB_TOKEN`      | GitHub token for GitHub Models provider         |

---

## Exit Codes

| Code | Meaning                                                   |
| ---- | --------------------------------------------------------- |
| 0    | Success                                                   |
| 1    | Error (missing config, team not found, execution failure) |
