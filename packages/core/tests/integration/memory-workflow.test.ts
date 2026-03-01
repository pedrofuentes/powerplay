import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentDefinition } from "../../src/agents/types.js";
import type {
  AIProvider,
  ModelInfo,
  ProviderChatResult,
} from "../../src/engine/providers/types.js";
import { AgentExecutor } from "../../src/engine/executor.js";
import { SessionStore } from "../../src/persistence/sessions.js";
import { KnowledgeStore } from "../../src/persistence/knowledge.js";
import type { KnowledgeEntry } from "../../src/persistence/knowledge.js";
import { SUMMARY_MARKER } from "../../src/engine/memory.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeAgent(overrides: Partial<AgentDefinition> = {}): AgentDefinition {
  return {
    id: "agent-dev",
    name: "Developer",
    role: {
      id: "role-dev",
      title: "Developer",
      domain: "engineering",
      responsibilities: ["write code"],
      systemPrompt: "You are a developer.",
    },
    skills: [],
    personality: "Focused",
    tools: [],
    model: "claude-sonnet",
    ...overrides,
  };
}

function makeMockProvider(responses: string[] = ["OK"]): AIProvider {
  const models: ModelInfo[] = [
    {
      id: "claude-sonnet",
      apiId: "claude-sonnet-4-6",
      description: "Test model",
      contextWindow: 200_000,
    },
  ];

  let callIndex = 0;

  return {
    name: "test-provider",
    models,
    chat: vi.fn().mockImplementation(() => {
      const text = responses[callIndex] ?? responses[responses.length - 1];
      callIndex++;
      return Promise.resolve({
        id: `msg-${callIndex}`,
        text,
        toolCalls: [],
        stopReason: "end_turn",
        usage: { inputTokens: 500, outputTokens: 100 },
      } as ProviderChatResult);
    }),
    stream: vi.fn(),
  } as unknown as AIProvider;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Memory Workflow Integration", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "memory-workflow-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sessions survive across executor instances via SessionStore", async () => {
    const provider = makeMockProvider(["First response", "Second response"]);
    const sessionStore = new SessionStore(tmpDir);

    // First executor instance: create session and run
    const executor1 = new AgentExecutor({
      provider,
      sessionStore,
      teamId: "team-1",
    });
    const agent = makeAgent();
    const session1 = executor1.createSession(agent);
    await executor1.run(session1.id, "Hello");
    executor1.pauseAllSessions();

    // Second executor instance: should resume the session
    const executor2 = new AgentExecutor({
      provider,
      sessionStore,
      teamId: "team-1",
    });
    const session2 = executor2.createSession(agent);

    // Same session ID, history preserved
    expect(session2.id).toBe(session1.id);
    expect(session2.history.length).toBeGreaterThanOrEqual(2); // user + assistant from first run
  });

  it("long conversation triggers compression", async () => {
    // Use a tiny context window to trigger compression
    const tinyModels: ModelInfo[] = [
      {
        id: "claude-sonnet",
        apiId: "claude-sonnet-4-6",
        description: "Test model",
        contextWindow: 500, // Very small
      },
    ];

    let callCount = 0;
    const provider: AIProvider = {
      name: "test-provider",
      models: tinyModels,
      chat: vi.fn().mockImplementation(() => {
        callCount++;
        return Promise.resolve({
          id: `msg-${callCount}`,
          text:
            callCount <= 15
              ? `Response ${callCount}: ${"x".repeat(50)}`
              : "Summary of conversation.",
          toolCalls: [],
          stopReason: "end_turn",
          usage: { inputTokens: 400, outputTokens: 50 },
        } as ProviderChatResult);
      }),
      stream: vi.fn(),
    } as unknown as AIProvider;

    const executor = new AgentExecutor({
      provider,
      memoryOptions: {
        compressionThreshold: 0.7,
        keepRecentMessages: 4,
        defaultContextWindow: 500,
      },
    });

    const session = executor.createSession(makeAgent());

    // Send enough messages to trigger compression
    for (let i = 0; i < 15; i++) {
      await executor.run(session.id, `Message ${i}: ${"y".repeat(50)}`);
    }

    // After compression, history should contain summary + recent messages
    const currentSession = executor.getSession(session.id);
    expect(currentSession).toBeDefined();

    // History should be compressed to summary + keepRecentMessages
    // Exact count depends on when compression triggers, but should be much less than 30 (15 user + 15 assistant)
    expect(currentSession!.history.length).toBeLessThan(30);

    // Should have a summary marker at the beginning
    const hasSummary = currentSession!.history.some((m) => m.content.startsWith(SUMMARY_MARKER));
    expect(hasSummary).toBe(true);
  });

  it("task results become queryable knowledge entries", () => {
    const knowledgeStore = new KnowledgeStore(tmpDir);

    // Simulate what the orchestrator does after task completion
    const entry: KnowledgeEntry = {
      id: "k-1",
      teamId: "team-1",
      scope: "team",
      scopeId: "team-1",
      type: "task_result",
      content: "Implemented authentication with JWT tokens and refresh flow",
      source: "task:task-1",
      tags: ["authentication", "jwt", "tokens", "refresh"],
      importance: 0.7,
      createdAt: new Date(),
    };
    knowledgeStore.save(entry);

    // Query for related topics
    const results = knowledgeStore.query({
      text: "authentication token implementation",
      teamId: "team-1",
    });

    expect(results.length).toBe(1);
    expect(results[0].entry.id).toBe("k-1");
    expect(results[0].score).toBeGreaterThan(0.3);
  });

  it("knowledge context survives across store instances", () => {
    const store1 = new KnowledgeStore(tmpDir);
    store1.save({
      id: "k-1",
      teamId: "team-1",
      scope: "team",
      scopeId: "team-1",
      type: "task_result",
      content: "Database schema designed with users and roles tables",
      source: "task:task-1",
      tags: ["database", "schema", "users", "roles"],
      importance: 0.8,
      createdAt: new Date(),
    });

    // New store instance pointing to same directory
    const store2 = new KnowledgeStore(tmpDir);
    const results = store2.query({
      text: "database schema design",
      teamId: "team-1",
    });

    expect(results.length).toBe(1);
    expect(results[0].entry.content).toContain("Database schema");
  });
});
