# Configuration Guide

How to configure powerplay for different AI providers and customize your setup.

---

## Quick Setup

The easiest way to configure everything:

```bash
powerplay init
```

This interactive wizard walks you through provider selection, authentication, model choice, and team creation.

---

## Configuration File

Configuration is stored in `~/.powerplay/config.json`. You can edit it directly or use the CLI:

```bash
powerplay config set <key> <value>
powerplay config get <key>
powerplay config list
powerplay config path
powerplay config update-pricing         # AI-assisted model pricing update
```

---

## Providers

### Anthropic (Default)

The simplest setup — uses the Anthropic Messages API directly.

```bash
# Option 1: Environment variable
export ANTHROPIC_API_KEY=sk-ant-...

# Option 2: CLI config
powerplay config set anthropic-key sk-ant-...
```

Default model: `claude-sonnet-4-20250514`

Available models:

- `claude-sonnet-4-20250514` — Best balance of speed and capability
- `claude-opus-4-20250514` — Most capable
- `claude-haiku-3-20250307` — Fastest

### Cloudflare AI Gateway

Routes requests through Cloudflare's AI Gateway, which supports multiple upstream providers. This gives you logging, caching, rate limiting, and access to many model providers through a single gateway.

```bash
powerplay config set provider cloudflare-gateway
powerplay config set cloudflare-account-id <your-account-id>
powerplay config set cloudflare-gateway-id <your-gateway-id>
```

#### Upstream Providers

Cloudflare AI Gateway can route to any of these upstream providers:

| Upstream         | Models          | Auth                          |
| ---------------- | --------------- | ----------------------------- |
| Anthropic        | Claude family   | API key or Cloudflare billing |
| OpenAI           | GPT-4, GPT-3.5  | API key or Cloudflare billing |
| Groq             | Llama, Mixtral  | API key or Cloudflare billing |
| Mistral          | Mistral family  | API key or Cloudflare billing |
| DeepSeek         | DeepSeek family | API key or Cloudflare billing |
| xAI (Grok)       | Grok family     | API key or Cloudflare billing |
| Google AI Studio | Gemini family   | API key or Cloudflare billing |

#### Authentication Methods

**Pass-through API key** (use the upstream provider's key):

```bash
powerplay config set cf-upstream anthropic
powerplay config set cf-upstream-api-key sk-ant-...
```

**Cloudflare unified billing** (pay through Cloudflare):

```bash
powerplay config set cf-upstream openai
powerplay config set cf-api-token cf-...
```

### GitHub Models

Uses the GitHub Models marketplace.

```bash
powerplay config set provider github-models
powerplay config set github-token ghp-...
```

### GitHub Copilot

Uses your GitHub Copilot subscription for access to premium models (Claude Opus, Claude Sonnet, GPT-4o, o3-mini, etc.). Requires an active Copilot subscription.

```bash
powerplay init copilot
```

This starts a device code authentication flow:

1. Opens a URL to authorize Powerplay
2. You enter the displayed code on GitHub
3. Once authorized, fetches your available models
4. Saves authentication for future sessions

After authentication, your available models depend on your subscription tier. Run `powerplay init model` to see and select from your available models.

---

## Model Selection

List available models for your configured provider:

```bash
powerplay models
```

Set a specific model:

```bash
powerplay config set model claude-sonnet-4-20250514
```

---

## Data Directory

All persistent data lives under `~/.powerplay/`:

```
~/.powerplay/
├── config.json         # Configuration
├── teams/              # Team definitions
└── data/
    ├── teams/          # Team configs
    ├── tasks/          # Task state (JSON per task)
    ├── sessions/       # Conversation sessions
    └── knowledge/      # Knowledge entries
```

To reset everything:

```bash
rm -rf ~/.powerplay
```

---

## Multiple Teams

You can create and switch between multiple teams:

```bash
# Create teams
powerplay team create --preset startup
powerplay team create --preset research-team

# Switch active team
powerplay team use "My Startup Team"
powerplay team use "Research Team"

# Check which is active
powerplay config get defaultTeam
```

Each team has its own task board and agent sessions. Switching teams switches the entire context.

---

## Per-Project Configuration

Each project can have its own `.powerplay.json` file that specifies which team to use and optionally overrides global settings:

```json
{
  "team": "frontend-team",
  "provider": "github-models",
  "defaultModel": "claude-sonnet-4-20250514",
  "tokenBudget": 500000
}
```

Create one interactively:

```bash
powerplay init project
```

### Configuration Hierarchy

1. **Project `.powerplay.json`** — team (required), optional provider/model overrides
2. **Global `~/.powerplay/config.json`** — API keys, default provider, default model

### How Teams and Projects Relate

- **Teams are global.** They're stored in `~/.powerplay/data/teams/` and created once.
- **Projects reference teams by name.** The `.powerplay.json` file's `team` field is a team name.
- You create teams once and **reuse them across projects**.

When you run `powerplay plan` or `powerplay run`, the CLI automatically detects `.powerplay.json` in the current directory and uses the team specified there.

### Available Project Config Fields

| Field          | Type              | Description                                              |
| -------------- | ----------------- | -------------------------------------------------------- |
| `team`         | string (required) | Team name to use for this project                        |
| `provider`     | string            | Override global provider                                 |
| `defaultModel` | string            | Override global model                                    |
| `sandboxPath`  | string            | Custom sandbox directory                                 |
| `devMode`      | boolean           | Enable dev mode for this project                         |
| `tokenBudget`  | number            | Cumulative token limit for the project                   |
| `tokenUsage`   | number            | Cumulative tokens consumed (auto-updated after each run) |

---

## Cost Management

### Token Budgets

**Per-run:** Limit a single execution with `--budget <tokens>` or set a global default:

```bash
powerplay run --budget 200000
powerplay config set token-budget 100000    # Global default
```

**Per-project:** Set `tokenBudget` in `.powerplay.json` for cumulative limits across runs. Usage is tracked automatically:

```json
{ "team": "my-team", "tokenBudget": 500000, "tokenUsage": 125000 }
```

When both are set, the effective budget is `min(runBudget, projectRemaining)`.

> **Omit for unlimited:** If `tokenBudget` is not set, usage is unlimited. Budget must be a positive integer — set a limit or leave it out entirely.

### Model Pricing

Cost estimation in the execution summary uses built-in pricing for major models (Anthropic, OpenAI). To keep pricing up to date:

```bash
powerplay config update-pricing             # AI queries current prices
```

Or set pricing manually via `modelPricing` in `~/.powerplay/config.json`:

```json
{ "modelPricing": { "claude-sonnet": "3.00/15.00" } }
```

Format: `"inputPer1M/outputPer1M"` in USD per 1 million tokens. User overrides take precedence over built-in defaults.

> **⚠️ Estimates only.** Dollar costs shown in the execution summary are approximate. Actual billing may differ due to provider pricing changes, prompt caching, batching discounts, or other factors. Always verify costs on your provider's billing dashboard.

---

## Credential Storage

API keys and tokens can be stored securely in the system keychain instead of plaintext in `config.json`.

### Supported Keystores

| Platform | Keystore                   |
| -------- | -------------------------- |
| Windows  | Credential Manager         |
| macOS    | Keychain                   |
| Linux    | Secret Service (libsecret) |

### Migration

Move existing plaintext credentials to the keychain:

```bash
powerplay credentials migrate
```

### Credential Priority

When resolving credentials, powerplay checks in order:

1. **Environment variable** (e.g., `ANTHROPIC_API_KEY`) — highest priority
2. **System keychain** — secure storage
3. **Config file** — plaintext fallback

### Managing Credentials

```bash
# Check where credentials are stored
powerplay credentials status

# Store a credential in keychain
powerplay credentials set anthropic-key

# List stored credentials
powerplay credentials list
```

See `docs/cli-reference.md` for the full credentials command reference.

---

## Directory Trust

Before agents can operate in a directory, it must be explicitly trusted. This prevents accidental file modifications in untrusted locations.

### Trust Modes

| Mode             | Access                      |
| ---------------- | --------------------------- |
| `full` (default) | Read, write, and delete     |
| `read-only`      | Read only, no modifications |

### Automatic Trust

Some directories are automatically trusted:

- System temp directories (`$TEMP`, `/tmp`)
- Directories with a `.powerplay.json` config file
- Sandbox directories (when dev mode is enabled)

### Managing Trust

```bash
powerplay security trust                # Trust cwd (full)
powerplay security trust --read-only    # Read-only trust
powerplay security trust --expires 24   # Expires in 24 hours
powerplay security untrust /path        # Remove trust
powerplay security list-trusted         # List trusted dirs
```

Trust is hierarchical — subdirectories inherit trust from their parent. See `docs/security.md` for full details.

---

## Dev Mode

When developing powerplay itself, enable dev mode to isolate agent file operations to a `sandbox/` directory:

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

To disable:

```bash
powerplay config set dev-mode false
```

---

## Web Dashboard

The web dashboard (`packages/web`) is an optional Next.js interface for managing teams, tasks, and agents visually. It is **completely independent from the CLI** — the CLI works standalone and never requires the web server.

The dashboard is designed for **local development use**. It reads from the same on-disk stores as the CLI (`~/.powerplay/data/`), so changes in either interface are visible in the other.

### Starting the Dashboard

```bash
pnpm --filter @powerplay/web dev
# Open http://localhost:3000
```

### API Authentication

The dashboard exposes API routes (task CRUD, approvals, agent chat). These are **unauthenticated by default** since the server runs on `localhost`.

To secure it when exposing beyond localhost (e.g., on a LAN or behind a reverse proxy), set the `POWERPLAY_API_TOKEN` environment variable:

```bash
# Set a secret token (use a strong random value)
export POWERPLAY_API_TOKEN="my-secret-token-here"

# Start the web dashboard
pnpm --filter @powerplay/web dev
```

When `POWERPLAY_API_TOKEN` is set:

- All API requests must include `Authorization: Bearer <token>` in the header
- Requests without a valid token receive `401 Unauthorized` or `403 Forbidden`
- This protects task approval/rejection, task creation, and agent chat endpoints

When `POWERPLAY_API_TOKEN` is **not set** (default):

- All API requests are allowed without authentication
- Suitable for local-only development (`localhost:3000`)

> **Note:** The CLI (`powerplay` commands) is not affected by this token. The CLI reads/writes stores directly on disk and never goes through the web API.
