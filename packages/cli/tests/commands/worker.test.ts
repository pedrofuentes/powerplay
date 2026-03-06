import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// ── Mock node:fs ────────────────────────────────────────────────────────────

const mockLogStream = { write: vi.fn(), end: vi.fn() };
vi.mock("node:fs", () => ({
  createWriteStream: vi.fn(() => mockLogStream),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockOrchestrator = {
  streamPlan: vi.fn(async function* () {
    yield { type: "text", text: "plan" };
  }),
  runTask: vi.fn(async () => ({
    response: "Task completed successfully",
    toolCalls: [],
  })),
  streamChatWithManager: vi.fn(async function* () {
    yield { type: "text", text: "chat" };
  }),
  execute: vi.fn(async () => {}),
  subscribe: vi.fn(),
  listAllTasks: vi.fn(() => []),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => ({
    listByTeam: vi.fn(() => []),
    save: vi.fn(),
  })),
  SessionStore: vi.fn(() => ({})),
  KnowledgeStore: vi.fn(() => ({})),
  QuestionStore: vi.fn(() => ({})),
  DirectiveStore: vi.fn(() => ({
    listByTeam: vi.fn(() => []),
  })),
  SecurityManager: vi.fn(() => ({})),
  getDefaultSecurityPolicy: vi.fn(() => ({
    fileSystemPolicy: { workingDirectory: process.cwd() },
  })),
  TokenTracker: vi.fn(() => ({
    totalTokens: 0,
    isOverBudget: vi.fn(() => false),
    getBudget: vi.fn(() => undefined),
    record: vi.fn(),
  })),
  createProvider: vi.fn(() => ({ type: "mock" })),
}));

// ── Mock config utilities ───────────────────────────────────────────────────

const mockProjectConfig = {
  tokenBudget: 100_000,
  tokenUsage: 0,
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ defaultTeam: "test-team", defaultModel: "claude-3" })),
  getTeamStore: vi.fn(() => ({
    findByName: vi.fn(() => ({
      id: "team-1",
      name: "test-team",
      manager: { id: "m-1" },
      members: [],
    })),
  })),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "key-123" })),
  loadProjectConfig: vi.fn(() => ({ ...mockProjectConfig })),
  saveProjectConfig: vi.fn(),
  hasProjectConfig: vi.fn(() => true),
}));

// ── Mock stream renderer ────────────────────────────────────────────────────

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: vi.fn(async (stream: AsyncIterable<unknown>) => {
    for await (const _event of stream) {
      // consume stream events
    }
    return "";
  }),
}));

// ── Mock jobs ───────────────────────────────────────────────────────────────

const mockJobStore = {
  get: vi.fn(() => ({
    id: "job-1",
    status: "running",
    command: "plan",
    args: {},
    logFile: "/tmp/job.log",
    startedAt: new Date().toISOString(),
  })),
  save: vi.fn(),
};

vi.mock("../../src/utils/jobs.js", () => ({
  JobStore: vi.fn(() => mockJobStore),
}));

// ── Helpers ─────────────────────────────────────────────────────────────────

const ENV_DEFAULTS = {
  POWERPLAY_JOB_ID: "job-1",
  POWERPLAY_JOB_COMMAND: "plan",
  POWERPLAY_JOB_ARGS: JSON.stringify({ objective: "build a feature", teamName: "test-team" }),
  POWERPLAY_JOB_LOG: "/tmp/job-1.log",
};

function setEnv(overrides: Record<string, string | undefined> = {}): void {
  const env = { ...ENV_DEFAULTS, ...overrides };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function clearEnv(): void {
  for (const key of Object.keys(ENV_DEFAULTS)) {
    delete process.env[key];
  }
}

async function importWorker(): Promise<void> {
  try {
    await import("../../src/worker.js");
  } catch {
    // Module may throw from process.exit mock
  }
  // Allow async main() to settle
  await new Promise((resolve) => setTimeout(resolve, 100));
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("worker", () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    clearEnv();
    mockLogStream.write.mockClear();
    mockLogStream.end.mockClear();
    // Mock process.exit as no-op so we can check calls without breaking flow
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
  });

  afterEach(() => {
    exitSpy.mockRestore();
    clearEnv();
  });

  // ── Missing env vars → process.exit(1) ──────────────────────────────────

  it("exits when env vars are missing", async () => {
    await importWorker();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("exits when POWERPLAY_JOB_ID is missing", async () => {
    setEnv({ POWERPLAY_JOB_ID: undefined });
    await importWorker();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("exits when POWERPLAY_JOB_COMMAND is missing", async () => {
    setEnv({ POWERPLAY_JOB_COMMAND: undefined });
    await importWorker();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  // ── Plan command ────────────────────────────────────────────────────────

  it("executes plan command", async () => {
    setEnv();
    await importWorker();

    expect(mockOrchestrator.streamPlan).toHaveBeenCalledWith("build a feature");
    expect(mockLogStream.end).toHaveBeenCalled();
  });

  // ── Run command with taskId ─────────────────────────────────────────────

  it("executes run command with taskId", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ taskId: "task-42", teamName: "test-team" }),
    });

    await importWorker();

    expect(mockOrchestrator.runTask).toHaveBeenCalledWith("task-42");
  });

  // ── Run command without taskId ──────────────────────────────────────────

  it("executes run command without taskId (execute all)", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    expect(mockOrchestrator.execute).toHaveBeenCalled();
    expect(mockOrchestrator.subscribe).toHaveBeenCalled();
  });

  // ── Chat command ────────────────────────────────────────────────────────

  it("executes chat command", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "chat",
      POWERPLAY_JOB_ARGS: JSON.stringify({ message: "hello", teamName: "test-team" }),
    });

    await importWorker();

    expect(mockOrchestrator.streamChatWithManager).toHaveBeenCalledWith("hello");
  });

  // ── Unknown command → throws error ──────────────────────────────────────

  it("fails on unknown command", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "invalid",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const writeArgs = mockLogStream.write.mock.calls.map((c) => String(c[0]));
    expect(writeArgs.some((a) => a.includes("failed") || a.includes("Unknown command"))).toBe(true);
  });

  // ── WorkerError typed errors ──────────────────────────────────────────────

  it("logs actionable message when no team is configured", async () => {
    const { loadConfig } = await import("../../src/utils/config.js");
    (loadConfig as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      defaultTeam: undefined,
      defaultModel: "claude-3",
    });

    setEnv({
      POWERPLAY_JOB_ARGS: JSON.stringify({ objective: "test" }),
    });

    await importWorker();

    const writeArgs = mockLogStream.write.mock.calls.map((c) => String(c[0]));
    expect(writeArgs.some((a) => a.includes("powerplay config set default-team"))).toBe(true);
  });

  it("logs actionable message when team is not found", async () => {
    const { getTeamStore } = await import("../../src/utils/config.js");
    (getTeamStore as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      findByName: vi.fn(() => undefined),
    });

    setEnv({
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "nonexistent", objective: "test" }),
    });

    await importWorker();

    const writeArgs = mockLogStream.write.mock.calls.map((c) => String(c[0]));
    expect(writeArgs.some((a) => a.includes("powerplay team list"))).toBe(true);
    expect(writeArgs.some((a) => a.includes("nonexistent"))).toBe(true);
  });

  it("logs error when plan has no objective", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "plan",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const writeArgs = mockLogStream.write.mock.calls.map((c) => String(c[0]));
    expect(writeArgs.some((a) => a.includes("No objective specified for plan"))).toBe(true);
  });

  it("logs error when chat has no message", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "chat",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const writeArgs = mockLogStream.write.mock.calls.map((c) => String(c[0]));
    expect(writeArgs.some((a) => a.includes("No message specified for chat"))).toBe(true);
  });

  // ── Error during execution → marks job as failed ────────────────────────

  it("marks job as failed on execution error", async () => {
    mockOrchestrator.streamPlan.mockImplementationOnce(async function* () {
      throw new Error("API timeout");
    });

    setEnv();
    await importWorker();

    const saveCalls = mockJobStore.save.mock.calls;
    expect(saveCalls.length).toBeGreaterThan(0);
    const savedJob = saveCalls[saveCalls.length - 1][0] as Record<string, unknown>;
    expect(savedJob["status"]).toBe("failed");
    expect(mockLogStream.end).toHaveBeenCalled();
  });

  // ── Success → marks job as completed ────────────────────────────────────

  it("marks job as completed on success", async () => {
    setEnv();
    await importWorker();

    const saveCalls = mockJobStore.save.mock.calls;
    expect(saveCalls.length).toBeGreaterThan(0);
    const savedJob = saveCalls[saveCalls.length - 1][0] as Record<string, unknown>;
    expect(savedJob["status"]).toBe("completed");
    expect(mockLogStream.end).toHaveBeenCalled();
  });

  // ── Log stream is always closed ─────────────────────────────────────────

  it("always closes log stream in finally block", async () => {
    setEnv();
    await importWorker();

    expect(mockLogStream.end).toHaveBeenCalled();
  });

  // ── Token usage persistence ─────────────────────────────────────────────

  it("persists token usage to project config after run command", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const { saveProjectConfig } = await import("../../src/utils/config.js");
    expect(saveProjectConfig).toHaveBeenCalled();
  });

  it("passes tokenTracker to orchestrator", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const { Orchestrator } = await import("@powerplay/core");
    const constructorCalls = (Orchestrator as ReturnType<typeof vi.fn>).mock.calls;
    expect(constructorCalls.length).toBeGreaterThan(0);
    const opts = constructorCalls[constructorCalls.length - 1][0] as Record<string, unknown>;
    expect(opts["tokenTracker"]).toBeDefined();
  });

  it("passes workingDirectory and securityManager to orchestrator", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const { Orchestrator } = await import("@powerplay/core");
    const constructorCalls = (Orchestrator as ReturnType<typeof vi.fn>).mock.calls;
    expect(constructorCalls.length).toBeGreaterThan(0);
    const opts = constructorCalls[constructorCalls.length - 1][0] as Record<string, unknown>;
    expect(opts["workingDirectory"]).toBeDefined();
    expect(opts["securityManager"]).toBeDefined();
  });

  it("passes sessionStore and knowledgeStore to orchestrator", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const { Orchestrator } = await import("@powerplay/core");
    const constructorCalls = (Orchestrator as ReturnType<typeof vi.fn>).mock.calls;
    expect(constructorCalls.length).toBeGreaterThan(0);
    const opts = constructorCalls[constructorCalls.length - 1][0] as Record<string, unknown>;
    expect(opts["sessionStore"]).toBeDefined();
    expect(opts["knowledgeStore"]).toBeDefined();
  });

  it("passes questionStore to orchestrator", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const { Orchestrator } = await import("@powerplay/core");
    const constructorCalls = (Orchestrator as ReturnType<typeof vi.fn>).mock.calls;
    expect(constructorCalls.length).toBeGreaterThan(0);
    const opts = constructorCalls[constructorCalls.length - 1][0] as Record<string, unknown>;
    expect(opts["questionStore"]).toBeDefined();
  });

  it("passes directiveStore to orchestrator", async () => {
    setEnv({
      POWERPLAY_JOB_COMMAND: "run",
      POWERPLAY_JOB_ARGS: JSON.stringify({ teamName: "test-team" }),
    });

    await importWorker();

    const { Orchestrator } = await import("@powerplay/core");
    const constructorCalls = (Orchestrator as ReturnType<typeof vi.fn>).mock.calls;
    expect(constructorCalls.length).toBeGreaterThan(0);
    const opts = constructorCalls[constructorCalls.length - 1][0] as Record<string, unknown>;
    expect(opts["directiveStore"]).toBeDefined();
  });
});
