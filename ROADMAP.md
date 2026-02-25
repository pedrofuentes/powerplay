# Powerplay Roadmap

## Completed

### Phase 1: Core Domain (MVP)
- Agent registry with role-based identity (name, domain, capabilities, system prompt)
- Team builder with manager/member hierarchy
- Task board with state machine lifecycle (pending -> planned -> approved -> in_progress -> review -> completed)
- AI engine: executor (tool loop), manager (task decomposition), orchestrator (multi-agent coordination)
- JSON file persistence for teams, tasks, and sessions
- Message bus for inter-agent communication
- CLI commands: init, config, team, plan, approve/reject, run, status, chat
- Web dashboard: team overview, agent list, task kanban board, approvals page
- 653 tests with full mocking (no real API calls)

### Phase 2: Domain Rename
- Renamed from "copilot-leader" to "powerplay" across all packages
- Renamed "leader" role to "manager" in domain model, templates, and tests

### Phase 3: Multi-Provider AI Engine
- Extracted `OpenAICompatibleProvider` base class for reuse across OpenAI-format APIs
- Refactored `GitHubModelsProvider` to extend `OpenAICompatibleProvider`
- Refactored `CloudflareGatewayProvider` from inheritance to inner provider delegation
- Added 7 upstream providers for Cloudflare AI Gateway: Anthropic, OpenAI, Groq, Mistral, DeepSeek, xAI (Grok), Google AI Studio
- Each upstream has its own model catalog and correct gateway URL routing
- Support for both pass-through API keys and Cloudflare unified billing (cfApiToken)
- Provider factory with exhaustive type checking
- Full streaming support for both Anthropic and OpenAI-compatible formats

### Phase 4: Role & Team Expansion
- 19 role templates across 5 categories (Engineering, Research, Design, Content, Marketing) plus General
- 8 team presets covering all categories
- Full Stack Team preset: 9 agents spanning engineering, design, and product management
- Category-based filtering for presets and roles

### Phase 5: Init Wizard & CLI Enhancements
- Interactive provider selection (Anthropic, Cloudflare AI Gateway, GitHub Models)
- Upstream provider picker for Cloudflare with auth method choice
- Model selection from provider's catalog
- Domain-based team building with all presets shown upfront
- `powerplay models` command to list available models
- `powerplay jobs` command for background job management
- Streaming output renderer for real-time agent responses

### Phase 6: Memory & Knowledge
- Agent memory system for cross-session context retention
- Knowledge persistence layer
- Memory-aware workflow integration

### Infrastructure
- Test coverage expanded from 653 to 877 tests
- Background job system with worker process
- `TESTING.md` documentation

## Planned

### Provider Expansion
- [ ] Add remaining Cloudflare upstream providers (Cohere, HuggingFace, etc.)
- [ ] Direct OpenAI provider (without Cloudflare gateway)
- [ ] Ollama provider for local models
- [ ] Provider health checks and fallback chains

### CLI Polish
- [ ] `config set` subcommands for all new fields (cf-upstream, cf-upstream-api-key, etc.)
- [ ] `powerplay export` / `powerplay import` for team configurations
- [ ] Rich terminal UI with Ink components (spinners, progress bars)
- [ ] Agent output streaming in chat with markdown rendering

### Web Dashboard
- [ ] Provider configuration page
- [ ] Model selection UI
- [ ] Real-time task execution monitoring (WebSocket/SSE)
- [ ] Chat interface with streaming responses
- [ ] Team creation wizard matching CLI init flow

### Agent Capabilities
- [ ] Tool definitions per role (file read/write, shell, web search)
- [ ] Agent-to-agent direct communication (not just via manager)
- [ ] Parallel task execution across multiple agents
- [ ] Agent skill specialization based on project context
- [ ] Custom role creation from CLI/web

### Task System
- [ ] Task dependencies and ordering
- [ ] Sub-task decomposition
- [ ] Task templates for common workflows
- [ ] Time tracking and cost estimation per task
- [ ] Task history and audit log

### Persistence & Data
- [ ] SQLite backend option for better query performance
- [ ] Team/task versioning and rollback
- [ ] Export to markdown reports
- [ ] Usage analytics and token tracking per agent/task

### Developer Experience
- [ ] Plugin system for custom providers and tools
- [ ] Configuration file (powerplay.yaml) per project
- [ ] Git integration (auto-commit agent outputs, PR creation)
- [ ] VS Code extension
