import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfig: Record<string, unknown> = {};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfig })),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "test-key" })),
}));

// ── Mock output utilities ───────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  header: [],
  info: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockModels = [
  { id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Default model" },
  { id: "claude-opus", apiId: "claude-opus-4-6", description: "Best model" },
  { id: "claude-haiku", apiId: "claude-haiku-4-5-20251001", description: "Fast model" },
];

vi.mock("@powerplay/core", () => ({
  SUPPORTED_MODELS: [
    { id: "claude-sonnet", apiId: "claude-sonnet-4-6", description: "Default model" },
    { id: "claude-opus", apiId: "claude-opus-4-6", description: "Best model" },
    { id: "claude-haiku", apiId: "claude-haiku-4-5-20251001", description: "Fast model" },
  ],
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: mockModels,
  })),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { createModelsCommand } from "../../src/commands/models.js";
import { resolveProviderConfig } from "../../src/utils/config.js";
import { createProvider } from "@powerplay/core";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) captured[key] = [];
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("models command", () => {
  beforeEach(() => {
    clearCaptured();
    for (const key of Object.keys(mockConfig)) delete mockConfig[key];
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("lists models with provider name in header", () => {
    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.header.some((h) => h.includes("anthropic"))).toBe(true);
  });

  it("displays all available models", () => {
    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.info.some((i) => i.includes("claude-sonnet"))).toBe(true);
    expect(captured.info.some((i) => i.includes("claude-opus"))).toBe(true);
    expect(captured.info.some((i) => i.includes("claude-haiku"))).toBe(true);
  });

  it("marks default model with asterisk", () => {
    // Default is claude-sonnet when no config
    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.info.some((i) => i.includes("claude-sonnet") && i.includes("*"))).toBe(true);
  });

  it("marks configured default model", () => {
    mockConfig["defaultModel"] = "claude-opus";
    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.info.some((i) => i.includes("claude-opus") && i.includes("*"))).toBe(true);
    // claude-sonnet should NOT be marked
    expect(captured.info.some((i) => i.includes("claude-sonnet") && i.includes("*"))).toBe(false);
  });

  it("shows API ID for each model", () => {
    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.dim.some((d) => d.includes("claude-sonnet-4-6"))).toBe(true);
    expect(captured.dim.some((d) => d.includes("claude-opus-4-6"))).toBe(true);
  });

  it("shows footer with help text", () => {
    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.dim.some((d) => d.includes("configured default model"))).toBe(true);
    expect(captured.dim.some((d) => d.includes("powerplay config set default-model"))).toBe(true);
  });

  it("falls back to SUPPORTED_MODELS when provider cannot be resolved", () => {
    vi.mocked(resolveProviderConfig).mockImplementationOnce(() => {
      throw new Error("No API key");
    });

    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    // Should still list models from SUPPORTED_MODELS fallback
    expect(captured.info.some((i) => i.includes("claude-sonnet"))).toBe(true);
    expect(captured.header.some((h) => h.includes("anthropic"))).toBe(true);
  });

  it("uses provider name from resolved provider", () => {
    vi.mocked(createProvider).mockReturnValueOnce({
      name: "github-models",
      models: [
        { id: "gpt-4o", apiId: "gpt-4o", description: "OpenAI GPT-4o" },
      ],
    } as ReturnType<typeof createProvider>);

    const cmd = createModelsCommand();
    cmd.parse(["node", "test"]);

    expect(captured.header.some((h) => h.includes("github-models"))).toBe(true);
    expect(captured.info.some((i) => i.includes("gpt-4o"))).toBe(true);
  });
});
