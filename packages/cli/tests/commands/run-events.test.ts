import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Task, TaskStatus, OrchestratorEvent } from "@powerplay/core";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {
  defaultModel: "claude-sonnet",
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig })),
  loadProjectConfig: vi.fn(() => null),
  hasProjectConfig: vi.fn(() => false),
  saveProjectConfig: vi.fn(),
  isDirectoryTrusted: vi.fn(() => true),
  getDirectoryTrustInfo: vi.fn(() => ({ trusted: true, mode: "full", reason: "trusted-dir" })),
  trustDirectory: vi.fn(),
  wouldTrustHomeDirectory: vi.fn(() => false),
}));

const sampleTeam = {
  id: "team-1",
  name: "Test Team",
  manager: {
    id: "mgr-1",
    name: "Manager",
    role: { id: "mgr", title: "Manager", domain: "leadership" },
  },
  members: [
    {
      agent: {
        id: "dev-1",
        name: "Developer",
        role: { id: "dev", title: "Senior Developer", domain: "code" },
      },
      status: "idle",
    },
    {
      agent: {
        id: "arch-1",
        name: "Architect",
        role: { id: "arch", title: "Software Architect", domain: "architecture" },
      },
      status: "idle",
    },
  ],
  createdAt: new Date("2025-06-01"),
  updatedAt: new Date("2025-06-01"),
};

vi.mock("../../src/utils/resolve.js", () => ({
  resolveActiveTeam: vi.fn(() => sampleTeam),
  resolveProviderOrWarn: vi.fn(() => ({
    provider: "anthropic",
    apiKey: "test-key",
  })),
}));

// ── Mock output utilities ───────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  warn: [],
  info: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
  table: vi.fn(),
  agentStatus: vi.fn((name: string) => name),
  taskStatus: vi.fn((status: string) => status),
  progressBar: vi.fn(() => "████░░ 50%"),
}));

vi.mock("chalk", () => {
  const identity = (s: string) => s;
  const handler: ProxyHandler<typeof identity> = {
    get: () => new Proxy(identity, handler),
    apply: (_target, _thisArg, args) => args[0],
  };
  return { default: new Proxy(identity, handler) };
});

// ── Mock @powerplay/core ────────────────────────────────────────────────────

function makeTestTask(overrides: Partial<Task> = {}): Task {
  const now = new Date();
  return {
    id: "task-1",
    title: "Test Task",
    description: "A test task",
    status: "approved" as TaskStatus,
    createdBy: "user-1",
    dependencies: [],
    subtasks: [],
    teamId: "team-1",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
  listByStatus: vi.fn(() => []),
  listByAssignee: vi.fn(() => []),
  findByPrefix: vi.fn(),
  delete: vi.fn(),
  clearByTeam: vi.fn(),
  clear: vi.fn(),
};

let subscribeCallback: ((event: OrchestratorEvent) => void) | null = null;

const mockOrchestrator = {
  getAgentStatuses: vi.fn(() => new Map()),
  subscribe: vi.fn((cb: (event: OrchestratorEvent) => void) => {
    subscribeCallback = cb;
  }),
  execute: vi.fn(async () => {
    // Simulate events during execution
    if (subscribeCallback) {
      subscribeCallback({ type: "execution_complete", summary: "All done" });
    }
  }),
  runTask: vi.fn().mockResolvedValue({ response: "done" }),
  streamRunTask: vi.fn(),
  resetExecutingTasks: vi.fn(() => []),
};

vi.mock("@powerplay/core", async () => {
  const actual = await vi.importActual<typeof import("@powerplay/core")>("@powerplay/core");
  return {
    ...actual,
    Orchestrator: vi.fn(() => mockOrchestrator),
    TaskStore: vi.fn(() => mockTaskStoreInstance),
    SessionStore: vi.fn(() => ({})),
    KnowledgeStore: vi.fn(() => ({})),
    QuestionStore: vi.fn(() => ({ listPending: vi.fn(() => []) })),
    createProvider: vi.fn(() => ({})),
    TokenTracker: vi.fn((_budget?: number) => ({
      totalTokens: 0,
      record: vi.fn(),
      setBudget: vi.fn(),
    })),
    SecurityManager: vi.fn(() => ({})),
    getDefaultSecurityPolicy: vi.fn(() => ({
      fileSystemPolicy: {},
      commandPolicy: {},
    })),
    detectProjectRoot: vi.fn(() => "/test"),
  };
});

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: vi.fn(),
}));

vi.mock("../../src/utils/jobs.js", () => ({
  delegateToWorker: vi.fn(),
  JobStore: vi.fn(() => ({
    list: vi.fn(() => []),
    detectStaleJobs: vi.fn(),
  })),
  isProcessAlive: vi.fn(() => false),
}));

// ── Import under test (after mocks) ────────────────────────────────────────

import { createRunCommand } from "../../src/commands/run.js";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("run command event visibility", () => {
  beforeEach(() => {
    for (const key of Object.keys(captured)) captured[key] = [];
    subscribeCallback = null;
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    // Re-wire subscribe to capture callback
    mockOrchestrator.subscribe.mockImplementation((cb: (event: OrchestratorEvent) => void) => {
      subscribeCallback = cb;
    });
    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({ type: "execution_complete", summary: "All done" });
      }
    });
  });

  it("shows agent-to-agent messages with resolved names", async () => {
    mockTaskStoreInstance.listByTeam.mockReturnValue([]);
    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({
          type: "message",
          from: "dev-1",
          to: "arch-1",
          content: "Can you review the schema?",
        });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    const allOutput = [...captured.info, ...captured.dim].join("\n");
    // Should resolve agent IDs to names and show message
    expect(allOutput).toContain("Developer");
    expect(allOutput).toContain("Architect");
    expect(allOutput).toContain("Can you review the schema?");
  });

  it("shows agent status changes with resolved names", async () => {
    mockTaskStoreInstance.listByTeam.mockReturnValue([]);
    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({
          type: "agent_status_changed",
          agentId: "dev-1",
          status: "busy",
        });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    const allOutput = [...captured.info, ...captured.dim].join("\n");
    expect(allOutput).toContain("Developer");
    expect(allOutput).toContain("busy");
  });

  it("shows task title and agent name in task_started event", async () => {
    const task = makeTestTask({
      id: "t-abc",
      title: "Design Architecture",
      assignee: "arch-1",
    });
    mockTaskStoreInstance.listByTeam.mockReturnValue([task]);
    mockTaskStoreInstance.get.mockImplementation((id: string) => (id === "t-abc" ? task : null));

    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({ type: "task_started", taskId: "t-abc" });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    const allOutput = [...captured.info].join("\n");
    expect(allOutput).toContain("Design Architecture");
    expect(allOutput).toContain("Architect");
  });

  it("shows task title and agent name in task_completed event", async () => {
    const task = makeTestTask({
      id: "t-abc",
      title: "Build Frontend",
      assignee: "dev-1",
    });
    mockTaskStoreInstance.get.mockImplementation((id: string) => (id === "t-abc" ? task : null));
    mockTaskStoreInstance.listByTeam.mockReturnValue([task]);

    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({
          type: "task_completed",
          taskId: "t-abc",
          result: { response: "done" } as never,
        });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    const allOutput = [...captured.success].join("\n");
    expect(allOutput).toContain("Build Frontend");
    expect(allOutput).toContain("Developer");
  });

  it("shows task title in task_failed event", async () => {
    const task = makeTestTask({
      id: "t-abc",
      title: "Run Tests",
      assignee: "dev-1",
    });
    mockTaskStoreInstance.get.mockImplementation((id: string) => (id === "t-abc" ? task : null));
    mockTaskStoreInstance.listByTeam.mockReturnValue([task]);

    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({
          type: "task_failed",
          taskId: "t-abc",
          error: "timeout",
        });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    const allOutput = [...captured.error].join("\n");
    expect(allOutput).toContain("Run Tests");
    expect(allOutput).toContain("timeout");
  });

  it("falls back gracefully when task not found in store", async () => {
    mockTaskStoreInstance.get.mockReturnValue(null);
    mockTaskStoreInstance.listByTeam.mockReturnValue([]);

    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({ type: "task_started", taskId: "unknown-id" });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    // Should still show something, even without task details
    const allOutput = [...captured.info].join("\n");
    expect(allOutput).toContain("unknown-id");
  });

  it("shows waiting-on info in agent status changes", async () => {
    mockTaskStoreInstance.listByTeam.mockReturnValue([]);
    mockOrchestrator.execute.mockImplementation(async () => {
      if (subscribeCallback) {
        subscribeCallback({
          type: "agent_status_changed",
          agentId: "arch-1",
          status: "waiting-on-agent",
          waitingOn: "dev-1",
        });
        subscribeCallback({ type: "execution_complete", summary: "done" });
      }
    });

    const cmd = createRunCommand();
    await cmd.parseAsync(["node", "run", "--foreground", "--yes"]);

    const allOutput = [...captured.info, ...captured.dim].join("\n");
    expect(allOutput).toContain("Architect");
    expect(allOutput).toContain("waiting-on-agent");
    expect(allOutput).toContain("Developer");
  });
});
