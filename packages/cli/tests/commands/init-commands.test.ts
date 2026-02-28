import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

const mockConfigData: Record<string, unknown> = {};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfigData })),
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfigData, cfg);
  }),
  resolveProviderConfig: vi.fn(() => ({ type: "anthropic", apiKey: "test-key" })),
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
}));

// ── Mock validateModel ──────────────────────────────────────────────────────

vi.mock("../../src/commands/config.js", () => ({
  validateModel: vi.fn(async () => ({ valid: true })),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockDeviceFlow = {
  userCode: "ABCD-1234",
  verificationUri: "https://github.com/login/device",
  pollForToken: vi.fn(async () => "copilot-access-token"),
};

vi.mock("@powerplay/core", () => ({
  CopilotProvider: {
    startDeviceFlow: vi.fn(async () => mockDeviceFlow),
  },
  CF_UPSTREAM_PROVIDERS: [
    { slug: "anthropic", label: "Anthropic (Claude)", apiType: "anthropic", models: [] },
    { slug: "openai", label: "OpenAI (GPT)", apiType: "openai-compatible", models: [] },
  ],
  createProvider: vi.fn(() => ({
    name: "anthropic",
    models: [
      { id: "claude-sonnet", description: "Fast and smart" },
      { id: "claude-opus", description: "Most capable" },
    ],
  })),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { setupProvider } from "../../src/commands/init/provider.js";
import { setupModel } from "../../src/commands/init/model.js";
import { saveConfig, resolveProviderConfig } from "../../src/utils/config.js";
import { validateModel } from "../../src/commands/config.js";
import { createProvider } from "@powerplay/core";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

function clearMockConfig(): void {
  for (const key of Object.keys(mockConfigData)) {
    delete mockConfigData[key];
  }
}

const createMockRl = (answers: string[]) => {
  let idx = 0;
  return {
    question: vi.fn(async () => answers[idx++] ?? ""),
    close: vi.fn(),
  };
};

// ── Tests: setupProvider ─────────────────────────────────────────────────────

describe("setupProvider", () => {
  beforeEach(() => {
    clearCaptured();
    clearMockConfig();
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  // ── Anthropic ───────────────────────────────────────────────────────────

  describe("Anthropic (option 1 / default)", () => {
    it("configures Anthropic with valid API key", async () => {
      const rl = createMockRl(["1", "sk-ant-test-key"]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(true);
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "anthropic",
          anthropicKey: "sk-ant-test-key",
        }),
      );
      expect(captured.success.some((s) => s.includes("anthropic"))).toBe(true);
    });

    it("configures Anthropic with default (empty provider input)", async () => {
      const rl = createMockRl(["", "sk-ant-default-key"]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(true);
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "anthropic",
          anthropicKey: "sk-ant-default-key",
        }),
      );
    });

    it("fails when API key is empty", async () => {
      const rl = createMockRl(["1", ""]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(false);
      expect(captured.error.some((e) => e.includes("API key is required"))).toBe(true);
    });
  });

  // ── GitHub Models ─────────────────────────────────────────────────────

  describe("GitHub Models (option 3)", () => {
    it("configures GitHub Models with token", async () => {
      const rl = createMockRl(["3", "ghp-test-token"]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(true);
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "github-models",
          githubToken: "ghp-test-token",
        }),
      );
    });

    it("fails when GitHub token is empty", async () => {
      const rl = createMockRl(["3", ""]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(false);
      expect(captured.error.some((e) => e.includes("GitHub token is required"))).toBe(true);
    });
  });

  // ── Cloudflare AI Gateway ─────────────────────────────────────────────

  describe("Cloudflare AI Gateway (option 2)", () => {
    it("configures full Cloudflare flow with upstream pass-through auth", async () => {
      // provider=2, accountId, gatewayId, upstream=1 (anthropic), auth=1, upstream key
      const rl = createMockRl(["2", "cf-account-id", "cf-gateway-id", "1", "1", "sk-upstream-key"]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(true);
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "cloudflare-gateway",
          cloudflareAccountId: "cf-account-id",
          cloudflareGatewayId: "cf-gateway-id",
          cfUpstream: "anthropic",
          anthropicKey: "sk-upstream-key",
        }),
      );
    });

    it("fails when account ID is empty", async () => {
      const rl = createMockRl(["2", ""]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(false);
      expect(captured.error.some((e) => e.includes("Account ID is required"))).toBe(true);
    });

    it("fails when gateway ID is empty", async () => {
      const rl = createMockRl(["2", "cf-account", ""]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(false);
      expect(captured.error.some((e) => e.includes("Gateway ID is required"))).toBe(true);
    });

    it("configures Cloudflare with auth method 2 (Cloudflare token)", async () => {
      const rl = createMockRl(["2", "cf-acct", "cf-gw", "1", "2", "cf-api-token"]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(true);
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "cloudflare-gateway",
          cloudflareApiToken: "cf-api-token",
        }),
      );
    });

    it("fails when Cloudflare API token is empty (auth method 2)", async () => {
      const rl = createMockRl(["2", "cf-acct", "cf-gw", "1", "2", ""]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(false);
      expect(captured.error.some((e) => e.includes("Cloudflare API token is required"))).toBe(true);
    });

    it("fails when upstream API key is empty (auth method 1)", async () => {
      const rl = createMockRl(["2", "cf-acct", "cf-gw", "1", "1", ""]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(false);
      expect(captured.error.some((e) => e.includes("required"))).toBe(true);
    });

    it("selects non-anthropic upstream and stores cfUpstreamApiKey", async () => {
      // upstream=2 (openai), auth=1, key
      const rl = createMockRl(["2", "cf-acct", "cf-gw", "2", "1", "openai-key"]);

      const result = await setupProvider(rl as never);

      expect(result).toBe(true);
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          cfUpstream: "openai",
          cfUpstreamApiKey: "openai-key",
        }),
      );
    });
  });
});

// ── Tests: setupModel ────────────────────────────────────────────────────────

describe("setupModel", () => {
  beforeEach(() => {
    clearCaptured();
    clearMockConfig();
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});

    // Reset createProvider to return models
    vi.mocked(createProvider).mockReturnValue({
      name: "anthropic",
      models: [
        { id: "claude-sonnet", description: "Fast and smart" },
        { id: "claude-opus", description: "Most capable" },
      ],
    } as never);

    vi.mocked(validateModel).mockResolvedValue({ valid: true });
  });

  it("selects model from list (option 1)", async () => {
    const rl = createMockRl(["1"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "claude-sonnet" }),
    );
    expect(captured.success.some((s) => s.includes("claude-sonnet"))).toBe(true);
  });

  it("selects second model from list", async () => {
    const rl = createMockRl(["2"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "claude-opus" }),
    );
  });

  it("defaults to first model with empty input", async () => {
    const rl = createMockRl([""]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "claude-sonnet" }),
    );
  });

  it("selects custom model (last option)", async () => {
    // models.length = 2, so option 3 = custom
    const rl = createMockRl(["3", "my-custom-model"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "my-custom-model" }),
    );
  });

  it("custom with empty input uses default model", async () => {
    const rl = createMockRl(["3", ""]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(captured.warn.some((w) => w.includes("No model entered"))).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "claude-sonnet" }),
    );
  });

  it("falls back to default when model validation fails", async () => {
    vi.mocked(validateModel)
      .mockResolvedValueOnce({ valid: false, error: "Model not found" })
      .mockResolvedValueOnce({ valid: true });

    const rl = createMockRl(["3", "bad-model"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(captured.error.some((e) => e.includes("validation failed"))).toBe(true);
    expect(captured.warn.some((w) => w.includes("Using default model"))).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "claude-sonnet" }),
    );
  });

  it("returns false when both primary and fallback validation fail", async () => {
    vi.mocked(validateModel)
      .mockResolvedValueOnce({ valid: false, error: "Primary failed" })
      .mockResolvedValueOnce({ valid: false, error: "Fallback failed" });

    const rl = createMockRl(["3", "bad-model"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(false);
    expect(captured.error.some((e) => e.includes("Default model also failed"))).toBe(true);
  });

  it("shows warning and uses default catalog when fetchAvailableModels fails", async () => {
    vi.mocked(createProvider).mockReturnValue({
      name: "copilot",
      models: [
        { id: "default-model", description: "Default" },
      ],
      fetchAvailableModels: vi.fn(async () => {
        throw new Error("Fetch failed");
      }),
    } as never);

    const rl = createMockRl(["1"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(captured.warn.some((w) => w.includes("Could not fetch models"))).toBe(true);
    // Falls back to provider.models (the default catalog)
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "default-model" }),
    );
  });

  it("returns false when no models available", async () => {
    vi.mocked(createProvider).mockReturnValue({
      name: "empty",
      models: [],
    } as never);

    const rl = createMockRl([]);

    const result = await setupModel(rl as never);

    expect(result).toBe(false);
    expect(captured.warn.some((w) => w.includes("No models available"))).toBe(true);
  });

  it("catches provider config error and shows warning", async () => {
    vi.mocked(resolveProviderConfig).mockImplementationOnce(() => {
      throw new Error("No provider configured");
    });

    const rl = createMockRl([]);

    const result = await setupModel(rl as never);

    expect(result).toBe(false);
    expect(captured.warn.some((w) => w.includes("Could not configure model"))).toBe(true);
    expect(captured.warn.some((w) => w.includes("set one later"))).toBe(true);
  });

  it("uses fetchAvailableModels result when successful", async () => {
    vi.mocked(createProvider).mockReturnValue({
      name: "copilot",
      models: [{ id: "default-catalog", description: "Default" }],
      fetchAvailableModels: vi.fn(async () => [
        { id: "fetched-model-1", description: "Fetched 1" },
        { id: "fetched-model-2", description: "Fetched 2" },
      ]),
    } as never);

    const rl = createMockRl(["1"]);

    const result = await setupModel(rl as never);

    expect(result).toBe(true);
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "fetched-model-1" }),
    );
  });
});
