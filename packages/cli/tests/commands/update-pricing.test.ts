import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockProvider = {
  name: "anthropic",
  models: [{ id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Default" }],
  chat: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  SUPPORTED_MODELS: [{ id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Default" }],
  createProvider: vi.fn(() => mockProvider),
  DEFAULT_PRICING: new Map([
    ["claude-sonnet", { inputPer1M: 3.0, outputPer1M: 15.0 }],
    ["gpt-4o", { inputPer1M: 2.5, outputPer1M: 10.0 }],
  ]),
  parsePricingResponse: vi.fn((text: string) => {
    // Simple real implementation for testing
    const result: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const match = line.match(
        /^\s*([a-zA-Z0-9._-]+)\s*:\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/,
      );
      if (match) {
        result[match[1]!] = `${match[2]}/${match[3]}`;
      }
    }
    return result;
  }),
  buildPricingPrompt: vi.fn(() => "What are the prices?"),
  TeamStore: vi.fn(() => ({
    save: vi.fn(),
    get: vi.fn(),
    list: vi.fn(() => []),
    findByName: vi.fn(() => null),
    delete: vi.fn(),
    exists: vi.fn(),
    clear: vi.fn(),
  })),
}));

// ── Mock config utilities ───────────────────────────────────────────────────

let mockConfigData: Record<string, unknown> = {};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfigData })),
  saveConfig: vi.fn((config: Record<string, unknown>) => {
    mockConfigData = { ...config };
  }),
  getConfigDir: vi.fn(() => "/mock-home/.powerplay"),
  resolveProviderConfig: vi.fn(() => ({
    type: "anthropic",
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
  taskStatus: vi.fn((status: string) => status),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createConfigCommand } from "../../src/commands/config.js";
import { saveConfig } from "../../src/utils/config.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("config update-pricing", () => {
  beforeEach(() => {
    clearCaptured();
    mockConfigData = {};
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("queries AI and saves parsed pricing to config", async () => {
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "claude-sonnet: 3.00/15.00\ngpt-4o: 2.50/10.00",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(mockProvider.chat).toHaveBeenCalledOnce();
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        modelPricing: expect.objectContaining({
          "claude-sonnet": "3.00/15.00",
          "gpt-4o": "2.50/10.00",
        }),
      }),
    );
    expect(captured.success.some((s) => s.includes("2 model price(s) updated"))).toBe(true);
  });

  it("shows token usage after update", async () => {
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "claude-sonnet: 3.00/15.00",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 200, outputTokens: 80 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(captured.dim.some((d) => d.includes("200 input"))).toBe(true);
    expect(captured.dim.some((d) => d.includes("80 output"))).toBe(true);
  });

  it("warns when no pricing could be parsed", async () => {
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "I don't know the current pricing.",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 50, outputTokens: 30 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(captured.warn.some((w) => w.includes("Could not parse"))).toBe(true);
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it("merges with existing pricing in config", async () => {
    mockConfigData = { modelPricing: { "old-model": "1.00/5.00" } };
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "claude-sonnet: 4.00/20.00",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        modelPricing: {
          "old-model": "1.00/5.00",
          "claude-sonnet": "4.00/20.00",
        },
      }),
    );
  });

  it("shows changed prices in before/after comparison", async () => {
    mockConfigData = { modelPricing: { "claude-sonnet": "2.00/10.00" } };
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "claude-sonnet: 3.00/15.00",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    // Should show the old → new transition with $ signs
    expect(
      captured.info.some((i) => i.includes("$2.00/$10.00") && i.includes("$3.00/$15.00")),
    ).toBe(true);
  });

  it("shows pricing header with format description", async () => {
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "claude-sonnet: 3.00/15.00",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(captured.header.some((h) => h.includes("input") && h.includes("output"))).toBe(true);
  });

  it("displays $ signs on new pricing entries", async () => {
    mockProvider.chat.mockResolvedValueOnce({
      id: "msg-1",
      text: "claude-sonnet: 3.00/15.00",
      toolCalls: [],
      stopReason: "end_turn",
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(captured.info.some((i) => i.includes("$3.00/$15.00") && i.includes("(new)"))).toBe(true);
  });

  it("handles provider errors gracefully", async () => {
    mockProvider.chat.mockRejectedValueOnce(new Error("API rate limit exceeded"));

    const cmd = createConfigCommand();
    await cmd.parseAsync(["node", "test", "update-pricing"]);

    expect(captured.error.some((e) => e.includes("rate limit"))).toBe(true);
  });
});
