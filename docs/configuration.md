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

| Upstream | Models | Auth |
|----------|--------|------|
| Anthropic | Claude family | API key or Cloudflare billing |
| OpenAI | GPT-4, GPT-3.5 | API key or Cloudflare billing |
| Groq | Llama, Mixtral | API key or Cloudflare billing |
| Mistral | Mistral family | API key or Cloudflare billing |
| DeepSeek | DeepSeek family | API key or Cloudflare billing |
| xAI (Grok) | Grok family | API key or Cloudflare billing |
| Google AI Studio | Gemini family | API key or Cloudflare billing |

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
