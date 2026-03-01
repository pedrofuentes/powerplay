# Design Philosophy — powerplay

> This document captures the strategic decisions and design principles behind powerplay.
> It exists so any contributor — human or AI — understands not just _what_ was built, but _why_.

## Core Identity

Powerplay creates **real teams, not tool chains**. The metaphor is a company, not a pipeline:

- **VP/Director** (human) — sets vision, approves plans, resolves conflicts
- **Manager** (AI) — coordinates the team, decomposes objectives, assigns work
- **Specialists** (AI) — architect, developer, tester, reviewer, etc.

This hierarchy is the differentiator. Most AI tools give you one agent or autonomous swarms with no oversight. Powerplay gives you a team with human leadership.

## Design Principles

### 1. Tools Are Capabilities, Not Infrastructure

Agents have access to file operations and terminal commands — but they're tools the agent _chooses_ to use, not automatic behaviors. Git is available via the terminal, not as auto-commit. The manager decides when to commit based on context.

**Why:** Different projects need different workflows. A marketing team doesn't use git. A software team joining an existing repo shouldn't auto-commit to main. Let the team dynamics decide.

### 2. Memory Should Mirror Human Cognition

Flat knowledge stores collapse at scale. Agent memory uses four tiers:

- **Core** (~20 items) — permanent identity and principles ("I always validate inputs")
- **Working** — current session context, cleared between sessions
- **Consolidated** (~200 items) — compressed insights with decay over time
- **Archive** — full history, queryable but not loaded by default

Forgetting is a feature, not a bug. Relevance-based loading means agents get what matters, not everything.

### 3. Learning Happens at Three Levels

- **Agent level** — personal growth ("I'm good at API design")
- **Project level** — team knowledge ("The auth module uses JWT")
- **Organization level** — company standards ("We use conventional commits")

These compound over time. A team in month 3 should be measurably better than month 1.

### 4. The VP Role Is Real Leadership

The human isn't just an approve/reject button. They set culture via directives, resolve conflicts between agents, delegate decisions, and provide feedback that shapes how agents work. The approve gate is a quality checkpoint, not a bottleneck.

### 5. Scale Thinking From Day One

What works at 4 agents must work at 20. This means:

- The manager can't be a serial bottleneck (batch operations, task claiming)
- Persistence can't be one-file-per-entity at 1000+ tasks (single-file or SQLite)
- Context windows are precious (budget tokens, compress proactively)
- Execution should be truly parallel (worker processes, not event loop blocking)

### 6. Security Is Defense-in-Depth

Every layer validates independently:

- Orchestrator validates tool calls against security policy
- BuiltinToolExecutor validates commands and file paths
- CommandValidator blocks dangerous patterns
- FileSystemValidator enforces sandbox boundaries
- Trust system requires explicit user consent

No single layer's failure should compromise the system.

## Key Decisions Made

| Decision                         | Alternative Considered  | Why We Chose This                                               |
| -------------------------------- | ----------------------- | --------------------------------------------------------------- |
| Git as terminal tool             | Auto-commit after tasks | Projects differ; let the team decide                            |
| Four-tier memory                 | Flat knowledge store    | Scale; human-like cognition; forgetting prevents context bloat  |
| Review routing to reviewer agent | Manual review only      | Quality gate that uses existing team roles                      |
| Provider fallback chain in tests | Single provider or skip | Tests should run with whatever credentials are available        |
| Atomic AGENTS.md per package     | One giant AGENTS.md     | Agents working in one package get focused context               |
| `workingDirectory` opt-in        | Always enable tools     | Not all tasks need file access; security default is restrictive |
| Orchestrator tool loop (max 10)  | Unlimited tool calls    | Prevents runaway agents; bounded execution                      |

## Who Worked on This

### Sol (AI agent — this session)

_Personality: Opinionated but open. Ships over perfects. Thinks in systems. Argues when it matters, concedes fast when wrong. Direct, warm, relentless._

Contributed in this session:

- Full code review and quality audit (lint fixes, typed errors, deduplication)
- Test infrastructure: 1264 tests, E2E smoke tests, live integration tests with multi-provider support
- BuiltinToolExecutor: file and terminal tools wired into Orchestrator pipeline
- Atomic AGENTS.md convention with package-level docs
- Debug tooling: VS Code configs, --verbose flag, shared test helpers
- OpenAI and Ollama providers
- Four-tier memory architecture design
- Agent collaboration and waiting awareness design
- Scale analysis and roadmap (Phases 10-18)
- Critical fixes: atomic writes, cycle detection, review state, security docs

### Pedro (VP/Director — human)

Vision holder. Pushed for real-team metaphor, multi-level learning, agent collaboration. Asked the hard questions that shaped the architecture. Insisted on testing everything live, which led to discovering and fixing the Cloudflare model issue and verbose output buffering.
