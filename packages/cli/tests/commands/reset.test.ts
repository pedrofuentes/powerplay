import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock stores ─────────────────────────────────────────────────────────────

const mockTeamStore = {
  list: vi.fn(() => [{ id: "t1", name: "My Team" }]),
  clear: vi.fn(),
};

const mockTaskStore = {
  list: vi.fn(() => [{ id: "task-1" }, { id: "task-2" }]),
  clear: vi.fn(),
};

const mockSessionStore = {
  list: vi.fn(() => [{ id: "sess-1" }]),
  clear: vi.fn(),
};

const mockKnowledgeStore = {
  list: vi.fn(() => []),
  clear: vi.fn(),
};

const mockDirectiveStore = {
  clear: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  TeamStore: vi.fn(() => mockTeamStore),
  TaskStore: vi.fn(() => mockTaskStore),
  SessionStore: vi.fn(() => mockSessionStore),
  KnowledgeStore: vi.fn(() => mockKnowledgeStore),
  DirectiveStore: vi.fn(() => mockDirectiveStore),
}));

// ── Mock config utilities ───────────────────────────────────────────────────

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({
    defaultTeam: "My Team",
    activeTeamId: "t1",
  })),
  saveConfig: vi.fn(),
  getTeamStore: vi.fn(() => mockTeamStore),
}));

// ── Mock output utilities ───────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  success: [],
  error: [],
  warn: [],
  info: [],
};

vi.mock("../../src/utils/output.js", () => ({
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
}));

// ── Mock readline ───────────────────────────────────────────────────────────

const mockRl = {
  question: vi.fn(),
  close: vi.fn(),
};

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => mockRl),
}));

// Must import after mocks
import { createResetCommand } from "../../src/commands/reset.js";
import { saveConfig } from "../../src/utils/config.js";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("powerplay reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captured.success = [];
    captured.error = [];
    captured.warn = [];
    captured.info = [];
  });

  it("clears all stores when user confirms both prompts", async () => {
    // First prompt: "yes", second prompt: "RESET"
    mockRl.question.mockResolvedValueOnce("yes").mockResolvedValueOnce("RESET");

    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTeamStore.clear).toHaveBeenCalledOnce();
    expect(mockTaskStore.clear).toHaveBeenCalledOnce();
    expect(mockSessionStore.clear).toHaveBeenCalledOnce();
    expect(mockKnowledgeStore.clear).toHaveBeenCalledOnce();
    expect(saveConfig).toHaveBeenCalled();
    expect(captured.success.length).toBeGreaterThan(0);
  });

  it("aborts when user says no at first prompt", async () => {
    mockRl.question.mockResolvedValueOnce("no");

    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTeamStore.clear).not.toHaveBeenCalled();
    expect(mockTaskStore.clear).not.toHaveBeenCalled();
    expect(mockSessionStore.clear).not.toHaveBeenCalled();
    expect(mockKnowledgeStore.clear).not.toHaveBeenCalled();
    expect(
      captured.info.some(
        (m) => m.toLowerCase().includes("abort") || m.toLowerCase().includes("cancel"),
      ),
    ).toBe(true);
  });

  it("aborts when user types wrong confirmation word", async () => {
    mockRl.question.mockResolvedValueOnce("yes").mockResolvedValueOnce("reset"); // lowercase, not "RESET"

    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockTeamStore.clear).not.toHaveBeenCalled();
    expect(mockTaskStore.clear).not.toHaveBeenCalled();
    expect(
      captured.info.some(
        (m) => m.toLowerCase().includes("abort") || m.toLowerCase().includes("cancel"),
      ),
    ).toBe(true);
  });

  it("skips prompts with --yes flag", async () => {
    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test", "--yes"]);

    expect(mockRl.question).not.toHaveBeenCalled();
    expect(mockTeamStore.clear).toHaveBeenCalledOnce();
    expect(mockTaskStore.clear).toHaveBeenCalledOnce();
    expect(mockSessionStore.clear).toHaveBeenCalledOnce();
    expect(mockKnowledgeStore.clear).toHaveBeenCalledOnce();
  });

  it("resets config defaultTeam and activeTeamId", async () => {
    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test", "--yes"]);

    const savedConfig = vi.mocked(saveConfig).mock.calls[0][0];
    expect(savedConfig.defaultTeam).toBeUndefined();
    expect(savedConfig.activeTeamId).toBeUndefined();
  });

  it("closes readline after prompts", async () => {
    mockRl.question.mockResolvedValueOnce("yes").mockResolvedValueOnce("RESET");

    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockRl.close).toHaveBeenCalled();
  });

  it("closes readline even when user cancels at first prompt", async () => {
    mockRl.question.mockResolvedValueOnce("no");

    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test"]);

    expect(mockRl.close).toHaveBeenCalled();
  });

  it("shows warning before first prompt", async () => {
    mockRl.question.mockResolvedValueOnce("no");

    const cmd = createResetCommand();
    await cmd.parseAsync(["node", "test"]);

    // Should warn about what will be deleted
    expect(captured.warn.some((m) => m.includes("teams") || m.includes("data"))).toBe(true);
  });
});
