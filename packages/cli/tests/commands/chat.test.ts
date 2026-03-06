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
  loadEffectiveConfig: vi.fn(() => ({ ...mockConfig, teamSource: "global" })),
  getTeamStore: vi.fn(() => mockTeamStore),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "test-key" })),
  hasProjectConfig: vi.fn(() => false),
}));

// ── Mock trust utilities ────────────────────────────────────────────────────

vi.mock("../../src/utils/trust.js", () => ({
  checkDirectoryTrust: vi.fn().mockResolvedValue({ trusted: true, mode: "full" }),
  addSessionTrust: vi.fn(),
  clearSessionTrust: vi.fn(),
}));

// ── Mock resolve utilities ──────────────────────────────────────────────────

vi.mock("../../src/utils/resolve.js", () => ({
  resolveActiveTeam: vi.fn(),
  resolveProviderOrWarn: vi.fn(),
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
  taskStatus: vi.fn((status: string) => status),
}));

vi.mock("../../src/utils/stream-renderer.js", () => ({
  renderStream: vi.fn(async () => ""),
}));

// ── Mock node:fs (for security setup) ───────────────────────────────────────

vi.mock("node:fs", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, existsSync: vi.fn(() => true), mkdirSync: vi.fn() };
});

// ── Mock readline ───────────────────────────────────────────────────────────

const mockRl = {
  question: vi.fn(),
  close: vi.fn(),
};

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => mockRl),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockOrchestrator = {
  plan: vi.fn(),
  streamPlan: vi.fn(async function* () {}),
  listAllTasks: vi.fn(() => []),
  chatWithManager: vi.fn(async () => "manager response"),
  chatWithAgent: vi.fn(async () => "agent response"),
  streamChatWithManager: vi.fn(async function* () {
    yield "streamed";
  }),
  streamChatWithAgent: vi.fn(async function* () {
    yield "streamed";
  }),
  subscribe: vi.fn(),
  getAgentStatuses: vi.fn(() => new Map()),
};

vi.mock("@powerplay/core", () => ({
  Orchestrator: vi.fn(() => mockOrchestrator),
  TaskStore: vi.fn(() => ({ list: vi.fn(() => []) })),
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
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: [],
  })),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createChatCommand } from "../../src/commands/chat.js";
import { resolveActiveTeam, resolveProviderOrWarn } from "../../src/utils/resolve.js";
import { renderStream } from "../../src/utils/stream-renderer.js";
import { getTeamStore } from "../../src/utils/config.js";

// ── Test data ───────────────────────────────────────────────────────────────

const mockTeam = {
  name: "test-team",
  manager: { id: "mgr-1", name: "Manager", role: { id: "manager", title: "Manager" } },
  members: [
    { agent: { id: "dev-1", name: "Developer", role: { id: "developer", title: "Developer" } } },
    { agent: { id: "qa-1", name: "QA", role: { id: "qa", title: "Quality Engineer" } } },
  ],
};

const otherTeam = {
  name: "other-team",
  manager: { id: "mgr-2", name: "Lead", role: { id: "manager", title: "Manager" } },
  members: [
    { agent: { id: "be-1", name: "Backend", role: { id: "backend", title: "Backend Dev" } } },
  ],
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

function setupProviderAndTeam(): void {
  vi.mocked(resolveProviderOrWarn).mockReturnValue({ type: "anthropic", apiKey: "test-key" });
  vi.mocked(resolveActiveTeam).mockReturnValue(mockTeam as never);
}

/** Sets up mockRl.question to return answers in sequence, ending with /exit. */
function setReadlineAnswers(answers: string[]): void {
  const all = [...answers, "/exit"];
  let idx = 0;
  mockRl.question.mockImplementation(async () => all[idx++] ?? "/exit");
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("chat command", () => {
  beforeEach(() => {
    clearCaptured();
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  // ── Provider / team resolution ──────────────────────────────────────────

  describe("early exits", () => {
    it("returns early when provider is not configured", async () => {
      vi.mocked(resolveProviderOrWarn).mockReturnValue(null);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(resolveProviderOrWarn).toHaveBeenCalled();
      expect(captured.header).toHaveLength(0);
    });

    it("returns early when team is not found", async () => {
      vi.mocked(resolveProviderOrWarn).mockReturnValue({ type: "anthropic", apiKey: "k" });
      vi.mocked(resolveActiveTeam).mockReturnValue(null);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(resolveActiveTeam).toHaveBeenCalled();
      expect(captured.header).toHaveLength(0);
    });
  });

  // ── Agent resolution (tested through command) ─────────────────────────

  describe("agent resolution", () => {
    it("defaults to manager when no agent specified", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.header).toContainEqual(expect.stringContaining("Manager"));
    });

    it("resolves agent by manager name", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "Manager"]);

      expect(captured.header).toContainEqual(expect.stringContaining("Manager"));
    });

    it("resolves agent by 'manager' keyword", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "manager"]);

      expect(captured.header).toContainEqual(expect.stringContaining("Manager"));
    });

    it("resolves agent by manager role id", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "manager"]);

      expect(captured.header).toContainEqual(expect.stringContaining("Manager"));
    });

    it("resolves agent by member name", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "Developer"]);

      expect(captured.header).toContainEqual(expect.stringContaining("Developer"));
    });

    it("resolves agent by member role id", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "developer"]);

      expect(captured.header).toContainEqual(expect.stringContaining("Developer"));
    });

    it("resolves agent by member role title (case-insensitive)", async () => {
      setupProviderAndTeam();
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "quality engineer"]);

      expect(captured.header).toContainEqual(expect.stringContaining("QA"));
    });

    it("shows error and lists agents when agent is unknown", async () => {
      setupProviderAndTeam();

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "nonexistent"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("Available agents"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("manager"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("developer"))).toBe(true);
    });
  });

  // ── Delegate flag ─────────────────────────────────────────────────────

  describe("--delegate flag", () => {
    it("shows warning that chat does not support delegate", async () => {
      setupProviderAndTeam();

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "--delegate"]);

      expect(captured.warn.some((w) => w.includes("delegate"))).toBe(true);
    });
  });

  // ── listAvailableAgents output ────────────────────────────────────────

  describe("listAvailableAgents", () => {
    it("lists manager and all members", async () => {
      setupProviderAndTeam();

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "nobody"]);

      expect(captured.dim.some((d) => d.includes("manager") && d.includes("Manager"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("developer") && d.includes("Developer"))).toBe(
        true,
      );
      expect(captured.dim.some((d) => d.includes("qa") && d.includes("QA"))).toBe(true);
    });
  });

  // ── Chat loop slash commands ──────────────────────────────────────────

  describe("chat loop", () => {
    it("exits on /exit command", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/exit"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("Ending chat"))).toBe(true);
      expect(mockRl.close).toHaveBeenCalled();
    });

    it("exits on /quit command", async () => {
      setupProviderAndTeam();
      mockRl.question.mockResolvedValueOnce("/quit");

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("Ending chat"))).toBe(true);
    });

    it("shows help on /help command", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/help"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.dim.some((d) => d.includes("/exit"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("/switch"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("/status"))).toBe(true);
    });

    it("shows status on /status command", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/status"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("Manager"))).toBe(true);
      expect(captured.info.some((i) => i.includes("test-team"))).toBe(true);
      expect(captured.info.some((i) => i.includes("Streaming"))).toBe(true);
    });

    it("switches agent with /switch <agent>", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/switch Developer"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.success.some((s) => s.includes("Switched to Developer"))).toBe(true);
    });

    it("shows error on /switch with invalid agent", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/switch nobody"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
      expect(captured.dim.some((d) => d.includes("Available agents"))).toBe(true);
    });

    it("shows usage on /switch with no args", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/switch"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("Usage"))).toBe(true);
    });

    it("skips empty input", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["", "  ", "/exit"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      // Should eventually exit without errors
      expect(captured.info.some((i) => i.includes("Ending chat"))).toBe(true);
    });

    it("warns on unknown slash command", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/foobar"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.warn.some((w) => w.includes("Unknown command") && w.includes("foobar"))).toBe(
        true,
      );
    });
  });

  // ── Chat messaging ────────────────────────────────────────────────────

  describe("messaging", () => {
    it("sends message to manager via streaming", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["hello manager"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.streamChatWithManager).toHaveBeenCalledWith("hello manager");
      expect(renderStream).toHaveBeenCalled();
    });

    it("hides tool calls during streaming chat", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["hello manager"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      const renderStreamFn = vi.mocked(renderStream);
      expect(renderStreamFn).toHaveBeenCalled();
      const options = renderStreamFn.mock.calls[0][1];
      expect(options).toBeDefined();
      expect(options!.showToolCalls).toBe(false);
    });

    it("sends message to member via streaming", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/switch Developer", "hello dev"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(mockOrchestrator.streamChatWithAgent).toHaveBeenCalledWith("dev-1", "hello dev");
    });

    it("sends message to manager without streaming", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["hello"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "--no-stream"]);

      expect(mockOrchestrator.chatWithManager).toHaveBeenCalledWith("hello");
    });

    it("sends message to member without streaming", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/switch Developer", "hello"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "--no-stream"]);

      expect(mockOrchestrator.chatWithAgent).toHaveBeenCalledWith("dev-1", "hello");
    });

    it("handles chat error gracefully", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["boom"]);
      mockOrchestrator.streamChatWithManager.mockImplementationOnce(() => {
        throw new Error("API failure");
      });

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(
        captured.error.some((e) => e.includes("Chat error") && e.includes("API failure")),
      ).toBe(true);
    });

    it("hides tool calls when streaming with agent too", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/switch Developer", "hello dev"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      const renderStreamFn = vi.mocked(renderStream);
      expect(renderStreamFn).toHaveBeenCalled();
      const options = renderStreamFn.mock.calls[0][1];
      expect(options!.showToolCalls).toBe(false);
    });

    it("sets agent name as prefix during streaming", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["hello"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      const renderStreamFn = vi.mocked(renderStream);
      expect(renderStreamFn).toHaveBeenCalled();
      const options = renderStreamFn.mock.calls[0][1];
      expect(options!.prefix).toBe("Manager");
    });
  });

  // ── Error handling in action ──────────────────────────────────────────

  describe("error handling", () => {
    it("catches and displays errors from the action", async () => {
      vi.mocked(resolveProviderOrWarn).mockImplementation(() => {
        throw new Error("Unexpected failure");
      });

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("Unexpected failure"))).toBe(true);
    });

    it("handles non-Error throws in action", async () => {
      vi.mocked(resolveProviderOrWarn).mockImplementation(() => {
        throw "string error";
      });

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.error.some((e) => e.includes("string error"))).toBe(true);
    });
  });

  // ── --team flag ──────────────────────────────────────────────────────────

  describe("--team flag", () => {
    it("resolves specified team instead of active team", async () => {
      vi.mocked(resolveProviderOrWarn).mockReturnValue({ type: "anthropic", apiKey: "test-key" });
      // resolveActiveTeam should NOT be used when --team is provided
      vi.mocked(resolveActiveTeam).mockReturnValue(null);
      mockTeamStore.findByName.mockImplementation((name: string) => {
        if (name === "other-team") return otherTeam;
        return null;
      });
      setReadlineAnswers([]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "--team", "other-team"]);

      expect(mockTeamStore.findByName).toHaveBeenCalledWith("other-team");
      expect(captured.header).toContainEqual(expect.stringContaining("Lead"));
    });

    it("shows error when specified team is not found", async () => {
      vi.mocked(resolveProviderOrWarn).mockReturnValue({ type: "anthropic", apiKey: "test-key" });
      mockTeamStore.findByName.mockReturnValue(null);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test", "--team", "nonexistent"]);

      expect(mockTeamStore.findByName).toHaveBeenCalledWith("nonexistent");
      expect(captured.error.some((e) => e.includes('Team "nonexistent" not found'))).toBe(true);
      expect(captured.header).toHaveLength(0);
    });
  });

  // ── /team slash command ──────────────────────────────────────────────────

  describe("/team slash command", () => {
    it("shows hint to use --team flag", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/team other-team"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("--team"))).toBe(true);
    });

    it("shows usage when no team name provided", async () => {
      setupProviderAndTeam();
      setReadlineAnswers(["/team"]);

      const cmd = createChatCommand();
      await cmd.parseAsync(["node", "test"]);

      expect(captured.info.some((i) => i.includes("--team"))).toBe(true);
    });
  });
});
