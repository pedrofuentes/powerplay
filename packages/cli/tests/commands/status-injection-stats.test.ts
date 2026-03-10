import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};
const mockTeams: Record<string, Record<string, unknown>> = {};

const mockTeamStore = {
  save: vi.fn(),
  get: vi.fn(),
  list: vi.fn(() => Object.values(mockTeams)),
  findByName: vi.fn((name: string) => mockTeams[name] ?? null),
  delete: vi.fn(),
  exists: vi.fn(),
  clear: vi.fn(),
};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig })),
  loadProjectConfig: vi.fn(() => null),
  hasProjectConfig: vi.fn(() => false),
  getTeamStore: vi.fn(() => mockTeamStore),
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

// ── Mock chalk ──────────────────────────────────────────────────────────────

vi.mock("chalk", () => {
  const identity = (s: string) => s;
  const handler: ProxyHandler<typeof identity> = {
    get: () => new Proxy(identity, handler),
    apply: (_target, _thisArg, args) => args[0],
  };
  return { default: new Proxy(identity, handler) };
});

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockOrchestrator = {
  getAgentStatuses: vi.fn(() => new Map()),
  getInjectionDetectionStats: vi.fn(() => ({
    totalChecks: 0,
    detectionsCount: 0,
    detectionsBySource: {} as Record<string, number>,
  })),
};

const mockTaskStoreInstance = {
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(),
  save: vi.fn(),
};

const mockQuestionStoreInstance = {
  listPending: vi.fn(() => []),
  list: vi.fn(() => []),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => mockTaskStoreInstance),
  QuestionStore: vi.fn(() => mockQuestionStoreInstance),
  resolveModelPricing: vi.fn(() => null),
  calculateCost: vi.fn(() => ({ totalCost: 0 })),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createStatusCommand } from "../../src/commands/status.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

const sampleTeam = {
  id: "team-1",
  name: "alpha",
  description: "Alpha team",
  manager: {
    id: "m-1",
    name: "Manager",
    role: { id: "mgr", title: "Manager", domain: "leadership" },
  },
  members: [
    {
      agent: {
        id: "dev-1",
        name: "Developer",
        role: { id: "dev", title: "Developer", domain: "code" },
      },
      status: "idle",
    },
  ],
  createdAt: new Date("2025-06-01"),
  updatedAt: new Date("2025-06-01"),
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("status --verbose injection detection stats", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    for (const key of Object.keys(mockTeams)) delete mockTeams[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("accepts --verbose flag", () => {
    const cmd = createStatusCommand();
    const verboseOpt = cmd.options.find((o) => o.long === "--verbose");
    expect(verboseOpt).toBeDefined();
  });

  it("shows injection detection stats when verbose is enabled and detections exist", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.getInjectionDetectionStats.mockReturnValue({
      totalChecks: 42,
      detectionsCount: 3,
      detectionsBySource: { "task-description": 2, "agent-message": 1 },
    });

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test", "--verbose"]);

    expect(captured.header.some((h) => h.includes("Injection Detection"))).toBe(true);
    expect(captured.info.some((i) => i.includes("Total checks") && i.includes("42"))).toBe(true);
    expect(captured.info.some((i) => i.includes("Detections") && i.includes("3"))).toBe(true);
    expect(
      captured.info.some((i) => i.includes("task-description") && i.includes("agent-message")),
    ).toBe(true);
  });

  it("does not show injection detection section when verbose is disabled", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(captured.header.every((h) => !h.includes("Injection Detection"))).toBe(true);
  });

  it("shows 'No injection attempts detected' when detections count is zero", async () => {
    mockConfig["defaultTeam"] = "alpha";
    mockTeams["alpha"] = sampleTeam;
    mockOrchestrator.getInjectionDetectionStats.mockReturnValue({
      totalChecks: 10,
      detectionsCount: 0,
      detectionsBySource: {},
    });

    const cmd = createStatusCommand();
    await cmd.parseAsync(["node", "test", "--verbose"]);

    expect(captured.header.some((h) => h.includes("Injection Detection"))).toBe(true);
    expect(captured.dim.some((d) => d.includes("No injection attempts detected"))).toBe(true);
  });
});
