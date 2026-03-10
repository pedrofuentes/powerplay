# Manual Testing Guide — powerplay

This guide walks you through testing every feature of the CLI and web dashboard.
Run commands from the project root: `s:\Pedro\Projects\powerplay`

**Shorthand used throughout:** `powerplay` (or `pp`) means:

```
node packages\cli\dist\index.js
```

You can create a shell alias for convenience:

```powershell
function powerplay { node "s:\Pedro\Projects\powerplay\packages\cli\dist\index.js" @args }
```

---

## Prerequisites

- [x] Node.js >= 22 installed
- [x] pnpm >= 9 installed
- [x] Project dependencies installed (`pnpm install`)
- [x] Project built (`pnpm build`)
- [ ] Anthropic API key ready (required for AI features in Section 4+)

---

## 1. Build & Test Smoke Check

**Goal:** Verify the project compiles and all automated tests pass.

```bash
# 1a. Build all packages
pnpm build

# Expected: "3 successful, 3 total" — core, cli, and web all build

# 1b. Run all automated tests
pnpm test

# Expected: 2958 tests pass (2014 core + 855 cli + 89 web)

# 1c. Verify CLI binary works
powerplay --version
# Expected: 0.1.0

powerplay --help
# Expected: Shows all 9 commands (config, team, plan, approve, reject, status, chat, run, init)
```

**Pass criteria:** All 3 steps succeed with no errors.

---

## 2. Configuration Management

**Goal:** Test the config system (no API key needed).

```bash
# 2a. Show config directory
powerplay config path
# Expected: C:\Users\<you>\.powerplay

# 2b. List config (should be empty or minimal)
powerplay config list
# Expected: Shows anthropic-key, default-team, active-team-id, provider,
#   cloudflare-account-id, cloudflare-gateway-id, cloudflare-api-token (may be "not set")

# 2c. Set a dummy value
powerplay config set default-team "my-team"

# 2d. Verify it persisted
powerplay config get default-team
# Expected: my-team

# 2e. Set the API key (inline)
powerplay config set anthropic-key sk-ant-YOUR-KEY-HERE

# 2f. Verify key is masked in output
powerplay config list
# Expected: anthropic-key shows "sk-ant-***...***" (masked)

# 2g. Set a sensitive key interactively (no value on command line)
powerplay config set anthropic-key
# Expected: Prompts "Enter value for anthropic-key: ", then saves and masks output
# This keeps secrets out of shell history

# 2h. Clean up the dummy team value
powerplay config set default-team ""
```

**Pass criteria:** Config values persist and sensitive keys (anthropic-key, cloudflare-api-token) are masked.

---

## 3. Team Management (No API Key Needed)

**Goal:** Full CRUD lifecycle for teams using presets.

### 3a. Create teams from presets

```bash
# Create a solo team
powerplay team create --preset solo --name "solo-squad"
# Expected: Team created with 2 agents (Manager + Developer)

# Create a startup team
powerplay team create --preset startup --name "startup-crew"
# Expected: Team created with 4 agents (Manager + Architect + 2 Developers)

# Create an enterprise team
powerplay team create --preset enterprise --name "enterprise-force"
# Expected: Team created with 8 agents (Manager + Architect + 3 Devs + Tester + Reviewer + DevOps)
```

### 3b. List teams

```bash
powerplay team list
# Expected: Table with 3 teams, showing name, member count, date, and active marker (*)
```

### 3c. Show team details

```bash
powerplay team show "startup-crew"
# Expected: Team header, description, agent table with names/roles/status
```

### 3d. Set active team

```bash
powerplay team use "solo-squad"
powerplay config list
# Expected: default-team = solo-squad, active-team-id = <some-id>
```

### 3e. Show active team (no name argument)

```bash
powerplay team show
# Expected: Shows "solo-squad" details (uses active team)
```

### 3f. Status command

```bash
powerplay status
# Expected: Shows team overview, agent table, and "No active tasks" message
```

### 3g. Delete a team

```bash
powerplay team delete "enterprise-force"
powerplay team list
# Expected: Only 2 teams remain (solo-squad, startup-crew)
```

### 3h. Error handling

```bash
powerplay team show "nonexistent"
# Expected: Error "Team nonexistent not found"

powerplay team use "nonexistent"
# Expected: Error "Team nonexistent not found"

powerplay team delete "nonexistent"
# Expected: Error "Team nonexistent not found"
```

**Pass criteria:** All CRUD operations work, errors display properly.

---

## 4. API Key & Provider Setup (Required for Sections 5-7)

Before testing AI features, you need a valid Anthropic API key.

```bash
# Option A: Set via environment variable
set ANTHROPIC_API_KEY=sk-ant-...

# Option B: Set via CLI config (persists across sessions)
powerplay config set anthropic-key sk-ant-...

# Verify
powerplay config list
# Expected: anthropic-key shows masked value, provider = (not set) which defaults to "anthropic"
```

### 4a. Provider configuration (optional)

The CLI supports multiple AI providers. By default it uses Anthropic directly.

```bash
# Check current provider
powerplay config get provider
# Expected: "not set" (defaults to "anthropic")

# To use Cloudflare AI Gateway (proxies to Anthropic):
powerplay config set provider cloudflare-gateway
powerplay config set cloudflare-account-id YOUR_ACCOUNT_ID
powerplay config set cloudflare-gateway-id YOUR_GATEWAY_ID

# Verify
powerplay config list
# Expected: provider = cloudflare-gateway, cloudflare-account-id and gateway-id shown

# To switch back to direct Anthropic:
powerplay config set provider anthropic
```

### 4b. Authenticated gateway (optional)

If your Cloudflare AI Gateway has authentication enabled, set the gateway
API token:

```bash
# Via CLI config (token is masked in output, like anthropic-key)
powerplay config set cloudflare-api-token YOUR_CF_TOKEN

# Verify it is masked
powerplay config list
# Expected: cloudflare-api-token shows masked value (e.g. "YOUR…OKEN")

# Or via environment variable
set CLOUDFLARE_API_TOKEN=your-token
```

The token is sent as the `cf-aig-authorization: Bearer <token>` header.

### 4c. Gateway modes

There are three ways to use the Cloudflare AI Gateway:

| Mode            | Anthropic API Key | CF Gateway Token | Use case                         |
| --------------- | ----------------- | ---------------- | -------------------------------- |
| Unauthenticated | Required          | Not needed       | Basic gateway (caching, logging) |
| Authenticated   | Required          | Required         | Gateway with auth enabled        |
| Unified billing | Not needed        | Required         | Cloudflare handles billing       |

For **unified billing**, you only need the gateway token — no Anthropic key:

```bash
powerplay config set provider cloudflare-gateway
powerplay config set cloudflare-account-id YOUR_ACCOUNT_ID
powerplay config set cloudflare-gateway-id YOUR_GATEWAY_ID
powerplay config set cloudflare-api-token YOUR_CF_TOKEN
# No anthropic-key needed — Cloudflare handles billing
powerplay init
# Expected: Shows "Provider configuration found." and skips API key prompt
```

Provider can also be set via environment variables:

```bash
set POWERPLAY_PROVIDER=cloudflare-gateway
set CLOUDFLARE_ACCOUNT_ID=your-account-id
set CLOUDFLARE_GATEWAY_ID=your-gateway-id
set CLOUDFLARE_API_TOKEN=your-token       # required for unified billing
```

**Pass criteria:** Provider config values persist, sensitive values are masked, unified billing works without an Anthropic key, error is shown if cloudflare-gateway is selected without account/gateway IDs and without any auth.

---

## 5. Planning & Approval Workflow

**Goal:** Test the full plan → approve/reject workflow.

### 5a. Set active team

```bash
powerplay team use "startup-crew"
```

### 5b. Create a plan

```bash
powerplay plan "Build a REST API for user authentication with JWT tokens"
# Expected:
#   - Shows "Planning: Build a REST API..." header
#   - Manager agent decomposes into tasks (takes a few seconds — live API call)
#   - Displays a task table with columns: #, Task, Assignee, Status, Priority
#   - Tasks should be in "planned" status
```

### 5c. Check status after planning

```bash
powerplay status
# Expected: Tasks section now shows the planned tasks with progress bar
```

### 5d. Approve all tasks

```bash
powerplay approve
# Expected: "All planned tasks approved."
```

### 5e. Check status after approval

```bash
powerplay status
# Expected: Tasks show "approved" status
```

### 5f. Test rejection flow (create a new plan first)

```bash
powerplay plan "Add dark mode to the web dashboard"
# Expected: New tasks created

powerplay reject -r "Not a priority right now"
# Expected: "All planned tasks rejected."

powerplay status
# Expected: Rejected tasks show "rejected" status
```

### 5g. Individual task approval

```bash
powerplay plan "Implement pagination for the API"
# Expected: Multiple tasks displayed

# Note the task IDs from the status output
powerplay status
# Copy one of the 8-char task IDs shown

# Approve just one task
powerplay approve <task-id>
# Expected: "Task <task-id> approved."

# Reject another with reason
powerplay reject <other-task-id> -r "Out of scope"
# Expected: "Task <other-task-id> rejected."
```

**Pass criteria:** Plans generate reasonable task breakdowns, approve/reject operations change task status correctly.

---

## 6. Task Execution

**Goal:** Test running approved tasks.

```bash
# Make sure you have approved tasks from Section 5
powerplay status
# Verify there are tasks in "approved" status

# Run all approved tasks
powerplay run
# Expected:
#   - Shows "Executing Tasks" header
#   - Live progress: "Starting: <taskId>", "Completed: <taskId>"
#   - Each agent works on assigned tasks
#   - "Execution complete." at the end

# Check final status
powerplay status
# Expected: Tasks show "completed" status, progress bar reflects completion
```

### 6a. Run a specific task

```bash
# If you have multiple approved tasks, run just one
powerplay run <task-id>
# Expected: Only that task executes
```

**Pass criteria:** Tasks execute with live progress updates, status reflects completion.

---

## 7. Agent Chat

**Goal:** Test interactive conversations with agents.

### 7a. Chat with the manager

```bash
powerplay chat
# Expected: Opens interactive chat with "Engineering Manager"
# Type a message and press Enter:
#   > What is the team's current status?
# Expected: Leader responds with awareness of team composition and tasks
# Type: /help
# Expected: Shows available commands (/exit, /switch, /status, /help)
# Type: /status
# Expected: Shows current chat target and team name
# Type: /exit
# Expected: Returns to shell
```

### 7b. Chat with a specific agent

```bash
powerplay chat architect
# Expected: Opens chat with "Senior Software Architect"
# Type: How would you design a microservices architecture for an e-commerce platform?
# Expected: Architect responds with architecture-focused advice
# Type: /exit
```

### 7c. Switch agents mid-conversation

```bash
powerplay chat
# Start chatting with manager
# Type: /switch developer
# Expected: "Switched to Staff Software Developer."
# Type: Write a function to validate email addresses in TypeScript
# Expected: Developer responds with code
# Type: /switch nonexistent
# Expected: Error + list of available agents
# Type: /exit
```

### 7d. Error handling

```bash
powerplay chat nonexistent-agent
# Expected: Error "Agent nonexistent-agent not found" + list of available agents
```

**Pass criteria:** Chat works with all agents, personalities match roles, slash commands function correctly. Chat sessions persist across invocations (re-running `powerplay chat <agent>` resumes the previous conversation). Agents are aware of their current tasks and recent execution activity.

---

## 8. Init Wizard

**Goal:** Test the AI-assisted onboarding flow.

```bash
# Delete existing teams first for a clean test
powerplay team delete "solo-squad"
powerplay team delete "startup-crew"

powerplay init
# Expected interactive flow:
#   1. Checks for API key (should find it from Section 4)
#   2. Asks: "What type of project?" → type "web app"
#   3. Asks: "Tech stack?" → type "React + Node.js"
#   4. Asks: "Team size preference?" → type "medium"
#   5. Shows recommended preset (should suggest "startup")
#   6. Asks to confirm → type "yes"
#   7. Asks for team name → type "my-project-team"
#   8. Creates team and shows "Setup Complete"
#   9. Shows next steps

# Verify the team was created
powerplay team show "my-project-team"
# Expected: Shows team with agents matching the preset
```

**Pass criteria:** Wizard completes end-to-end, creates a valid team.

---

## 9. Web Dashboard

**Goal:** Test the Next.js web interface.

### 9a. Start the dev server

```bash
pnpm --filter @powerplay/web dev
# Expected: Next.js starts on http://localhost:3000
```

### 9b. Test pages (open in browser)

| URL                               | What to check                                       |
| --------------------------------- | --------------------------------------------------- |
| `http://localhost:3000`           | Dashboard loads, shows team overview and agent grid |
| `http://localhost:3000/team`      | Team page shows agent composition                   |
| `http://localhost:3000/agents`    | Agent list with cards                               |
| `http://localhost:3000/tasks`     | Task board (kanban columns)                         |
| `http://localhost:3000/approvals` | Approval queue                                      |

### 9c. API endpoints

```bash
# Test teams API (in a separate terminal)
curl http://localhost:3000/api/teams
# Expected: JSON array of teams

# Test tasks API
curl http://localhost:3000/api/tasks
# Expected: JSON array of tasks
```

### 9d. Cross-platform verification

After running CLI commands (plan, approve, run), refresh the web dashboard pages.

- [ ] Tasks created via CLI appear on the web task board
- [ ] Task status changes (approve/complete) reflect on the web
- [ ] Team data matches between CLI and web

**Pass criteria:** Web pages load correctly, API endpoints return valid data, CLI and web share the same data.

---

## 10. Edge Cases & Error Handling

```bash
# 10a. Commands without required setup
powerplay plan "test"
# Without API key → should show "No API key configured" error

powerplay approve
# Without active team → should show "No active team" warning

# 10b. Empty plan
powerplay plan ""
# Should handle gracefully (may error or produce empty result)

# 10c. Multiple teams active
powerplay team create --preset solo --name "team-a"
powerplay team create --preset solo --name "team-b"
powerplay team use "team-a"
powerplay status
# Should show team-a's data only

powerplay team use "team-b"
powerplay status
# Should show team-b's data only
```

---

## Test Results Checklist

| #   | Section                  | Result              |
| --- | ------------------------ | ------------------- |
| 1   | Build & Test Smoke Check | [ ] Pass / [ ] Fail |
| 2   | Configuration Management | [ ] Pass / [ ] Fail |
| 3   | Team Management (CRUD)   | [ ] Pass / [ ] Fail |
| 4   | API Key Setup            | [ ] Pass / [ ] Fail |
| 5   | Planning & Approval      | [ ] Pass / [ ] Fail |
| 6   | Task Execution           | [ ] Pass / [ ] Fail |
| 7   | Agent Chat               | [ ] Pass / [ ] Fail |
| 8   | Init Wizard              | [ ] Pass / [ ] Fail |
| 9   | Web Dashboard            | [ ] Pass / [ ] Fail |
| 10  | Edge Cases               | [ ] Pass / [ ] Fail |

---

## Automated E2E Smoke Tests

The CLI includes automated end-to-end tests that spawn the actual built binary as a child process. These run as part of the normal `pnpm test` suite.

**Location:** `packages/cli/tests/e2e/cli-smoke.test.ts`

**What they test:**

- `powerplay --version` — outputs version string
- `powerplay --help` — lists available commands
- `powerplay config path` — outputs config directory
- `powerplay team create/show/delete` — full team CRUD lifecycle
- Error paths (e.g., showing nonexistent team returns error)

**How they work:**

- Tests use `execFileSync("node", [CLI_PATH, ...args])` to spawn the CLI
- A temporary HOME directory isolates tests from real user data
- Cleanup runs in `afterAll` to remove temp files
- The CLI must be built first (`pnpm build`) — tests skip if `dist/index.js` doesn't exist

---

## Data Locations

All persisted data lives at `C:\Users\pedro\.powerplay\`:

## Live Integration Tests

Live tests in `packages/core/tests/live/` make **real API calls** to verify that provider
integrations work end-to-end. They are completely separate from the main test suite.

### Why they exist

Unit tests mock all AI provider calls, which is fast and reliable but cannot catch
real-world issues like API changes, authentication problems, or response format drift.
Live tests fill that gap by calling actual AI endpoints.

### Running live tests

Live tests are **skipped by default** — `pnpm test` never runs them. To run them,
set `POWERPLAY_LIVE_TESTS=true`. Credentials are resolved automatically from:

1. **Environment variables** (highest priority)
2. **Stored config** (`~/.powerplay/config.json` — set via `powerplay config set`)

If you've already configured powerplay with `powerplay config set` or `powerplay init`,
just run:

```bash
# Use stored credentials (simplest — no keys on command line)
POWERPLAY_LIVE_TESTS=true pnpm test:live

# Windows (PowerShell)
$env:POWERPLAY_LIVE_TESTS="true"
pnpm test:live
```

Or pass credentials explicitly via environment variables:

```bash
# Option A: Anthropic direct
POWERPLAY_LIVE_TESTS=true ANTHROPIC_API_KEY=sk-ant-... pnpm test:live

# Option B: Cloudflare Gateway (unified billing — no Anthropic key needed)
POWERPLAY_LIVE_TESTS=true \
  CLOUDFLARE_ACCOUNT_ID=your-account-id \
  CLOUDFLARE_GATEWAY_ID=your-gateway-id \
  CLOUDFLARE_API_TOKEN=your-cf-token \
  pnpm test:live
```

The tests use the same credential resolution as the CLI (env → config file) and
auto-try providers until one connects. You can force a specific provider:

```bash
# Force a specific provider
POWERPLAY_LIVE_PROVIDER=github-models pnpm test:live
POWERPLAY_LIVE_PROVIDER=anthropic pnpm test:live
POWERPLAY_LIVE_PROVIDER=cloudflare-gateway pnpm test:live

# Windows (PowerShell)
$env:POWERPLAY_LIVE_PROVIDER = "github-models"
pnpm test:live
```

Without `POWERPLAY_LIVE_PROVIDER`, the tests try providers in this order:

1. Configured provider (from `~/.powerplay/config.json`)
2. Cloudflare Gateway
3. Anthropic direct
4. GitHub Models

The first provider that connects successfully is used for all tests.

**Verbose mode** — see agent inputs, outputs, and timing:

```bash
# Linux/macOS
POWERPLAY_LIVE_VERBOSE=true pnpm test:live

# Windows (PowerShell)
$env:POWERPLAY_LIVE_VERBOSE = "true"
pnpm test:live
```

This shows the actual prompts sent, AI responses received, task plans created,
agent statuses, and token usage for each test.

You can also run them for just the core package:

```bash
POWERPLAY_LIVE_TESTS=true pnpm --filter @powerplay/core test:live
```

### What is tested

| File                      | Providers / features covered                      |
| ------------------------- | ------------------------------------------------- |
| `provider.test.ts`        | Chat, streaming, model validation, error handling |
| `streaming.test.ts`       | Incremental chunk delivery, lifecycle events      |
| `workflow-live.test.ts`   | Full E2E: plan → approve → chat with real AI      |
| `terminal.test.ts`        | Terminal tool validation + real execution         |
| `filesystem.test.ts`      | Filesystem tool validation + real I/O             |
| `agent-tools-e2e.test.ts` | Agent-driven file and terminal operations         |

### Cost considerations

- All tests use **claude-haiku-3-5** (the cheapest model) with low `maxTokens`.
- A full run typically costs less than $0.01.
- Cloudflare unified billing uses your Cloudflare account — no separate Anthropic bill.
- The nightly CI workflow (`.github/workflows/live-tests.yml`) runs these once per day.

### CI integration

A dedicated GitHub Actions workflow runs live tests nightly at 3 AM UTC and on manual
dispatch. It requires provider credentials as repository secrets (either `ANTHROPIC_API_KEY`
or `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_GATEWAY_ID` + `CLOUDFLARE_API_TOKEN`).

---

## Data Locations

All persisted data lives at `C:\Users\pedro\.powerplay\`:

```
~\.powerplay\
├── config.json          ← CLI settings (API key, active team)
├── teams\               ← Team JSON files
└── data\
    ├── teams\           ← Persisted team configs
    ├── tasks\           ← Task state files
    └── sessions\        ← Agent sessions (task + chat, with `purpose` field)
```

To reset everything for a clean test:

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.powerplay"
```
