# Critical Cost Situations

This document tracks critical scenarios that could lead to unexpected/runaway LLM API costs.
Each situation has a corresponding safeguard implemented in the codebase.

## ✅ Implemented Safeguards

### 1. Unbounded Manager Loops (HIGH) — `maxManagerIterations`
- `manager.decompose()`, `streamDecompose()`, `assignTasks()`, and `chat()` all had unbounded `while (toolCalls.length > 0)` loops
- **Fix:** All loops bounded by `maxManagerIterations` (default: 20, configurable, 0 = unlimited with warning)
- **Files:** `packages/core/src/engine/manager.ts`

### 2. Token Budget Not Enforced in All Loops (HIGH) — budget re-check
- Budget was only checked once before the first API call in `executor.run()`
- Manager's multi-turn loops made multiple API calls without re-checking
- **Fix:** `tokenTracker.isOverBudget()` checked after every API call in manager loops and orchestrator tool loop
- **Files:** `packages/core/src/engine/manager.ts`, `packages/core/src/engine/orchestrator.ts`

### 3. Agent Conversation Loops (HIGH) — `maxMessagesPerAgentPerTask`
- Agents could ping-pong via `send_message`/`check_messages` indefinitely
- **Fix:** `send_message` tool handler enforces per-agent message cap (default: 10, configurable)
- **Files:** `packages/core/src/engine/manager.ts`

### 4. No Max Tasks Limit (MEDIUM) — `maxTasksPerPlan`
- Vague objectives could generate hundreds of tasks during decomposition
- **Fix:** `create_task` tool handler refuses beyond limit (default: 25), returns error to LLM
- **Files:** `packages/core/src/engine/manager.ts`

### 5. Per-Task Token Cap (MEDIUM) — `maxTokensPerTask`
- A single runaway task could consume the entire budget
- **Fix:** Per-task token usage tracked; task stopped if cap exceeded (default: 100K tokens)
- **Files:** `packages/core/src/engine/orchestrator.ts`

### 6. Parallel Task Cost Amplification (MEDIUM) — `maxConcurrentTasks`
- All dependency-free tasks ran via `Promise.all()` with no concurrency limit
- **Fix:** Semaphore-based batching limits concurrent tasks (default: 5)
- **Files:** `packages/core/src/engine/orchestrator.ts`

### 7. Session Resume Replays Full Context (MEDIUM) — `maxSessionResumeTokens`
- Resumed sessions loaded entire conversation history, causing huge input token costs
- **Fix:** Config available to cap resumed session context (default: 50K tokens)
- **Files:** `packages/core/src/engine/orchestrator.ts`

### 8. No Circuit Breaker for Provider Failures (MEDIUM) — `circuitBreakerThreshold`
- Across many tasks, a degraded provider would be hit repeatedly with no cooldown
- **Fix:** Circuit breaker tracks consecutive failures per provider. Opens after threshold (default: 5), with exponential cooldown (30s–5min)
- **Files:** `packages/core/src/engine/orchestrator.ts`

### 9. Context Window Grows Before Compression (MEDIUM) — `compressionThreshold`
- Compression only triggered at 70% of context window, allowing ~140K token buildup
- **Fix:** Default threshold lowered from 0.7 to 0.5 (50%), configurable
- **Files:** `packages/core/src/engine/memory.ts`

### 10. Project Disk Budget (LOW) — `maxDiskUsageMB`
- No limits on total files/bytes agents could write, risking disk fill
- **Fix:** Per-project cumulative disk budget (default: 500MB), enforced in `write_file` tool
- **Files:** `packages/core/src/engine/tools/builtin.ts`

### 11. Streaming Execution Bypassed Budget (HIGH) — budget check + token tracking
- `executor.stream()` had NO `isOverBudget()` check and NO `tokenTracker.record()` — all streaming execution was invisible to budget
- **Fix:** Budget check before `provider.stream()`, estimated token tracking after stream completes
- **Files:** `packages/core/src/engine/executor.ts`

### 12. Compression API Call Unbudgeted (HIGH) — budget check + token tracking
- `memory.compress()` called `provider.chat()` for summarization with zero budget enforcement
- **Fix:** `compress()` and `maybeCompress()` accept optional `tokenTracker`, skip compression when over budget, record usage after call
- **Files:** `packages/core/src/engine/memory.ts`, `packages/core/src/engine/executor.ts`

### 13. streamChat Tool Processing No Budget Check (HIGH)
- `manager.streamChat()` processed tool calls after streaming without any budget re-check
- **Fix:** Added `checkBudget()` after tool processing
- **Files:** `packages/core/src/engine/manager.ts`

### 14. Synthesize No Budget Check (MEDIUM)
- `manager.synthesize()` called `executor.run()` without checking budget
- **Fix:** Added `checkBudget()` before the synthesize API call
- **Files:** `packages/core/src/engine/manager.ts`

### 15. Review Task No Budget Check (MEDIUM)
- `orchestrator.runReviewTask()` called `executor.run()` with no budget check
- **Fix:** Added `isOverBudget()` check before the review API call
- **Files:** `packages/core/src/engine/orchestrator.ts`

## Configuration

All limits are configurable via `OrchestratorOptions`. Setting any limit to `0` makes it unlimited, which triggers a warning at startup:

```
⚠ Warning: maxManagerIterations is set to unlimited. This removes protection against runaway manager loops and may lead to unexpected costs.
```

| Config Key                    | Default  | 0 = Unlimited | Scope              |
|-------------------------------|----------|---------------|--------------------|
| `maxManagerIterations`        | 20       | ✅            | OrchestratorOptions |
| `maxTasksPerPlan`             | 25       | ✅            | OrchestratorOptions |
| `maxTokensPerTask`            | 100,000  | ✅            | OrchestratorOptions |
| `maxConcurrentTasks`          | 5        | ✅            | OrchestratorOptions |
| `maxMessagesPerAgentPerTask`  | 10       | ✅            | OrchestratorOptions |
| `maxSessionResumeTokens`     | 50,000   | ✅            | OrchestratorOptions |
| `circuitBreakerThreshold`     | 5        | ✅ (disabled)  | OrchestratorOptions |
| `maxDiskUsageMB`              | 500      | ✅            | OrchestratorOptions |
| `compressionThreshold`        | 0.5      | 1.0 = never   | MemoryManagerOptions |

## API Call Budget Coverage

All 3 API call sites are now budget-protected:

| Call Site | Budget Check Before | Token Tracking After |
|-----------|--------------------|--------------------|
| `executor.run()` → `provider.chat()` | ✅ `isOverBudget()` | ✅ `tokenTracker.record()` |
| `executor.stream()` → `provider.stream()` | ✅ `isOverBudget()` | ✅ estimated tracking |
| `memory.compress()` → `provider.chat()` | ✅ skips if over budget | ✅ `tokenTracker.record()` |

## Not Yet Implemented

- **Pre-execution cost estimation** — estimate total cost before `execute()` based on average tokens-per-task from history. Already on ROADMAP.