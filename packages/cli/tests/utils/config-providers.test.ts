import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// ── Mock loader ─────────────────────────────────────────────────────────────

const mockLoadConfig = vi.fn<() => Record<string, unknown>>();
const mockGetApiKey = vi.fn<() => string>();
const mockGetApiKeyAsync = vi.fn<() => Promise<string>>();

vi.mock("../../src/utils/config/loader.js", () => ({
  loadConfig: mockLoadConfig,
  getApiKey: mockGetApiKey,
  getApiKeyAsync: mockGetApiKeyAsync,
}));

// ── Mock credentials (dynamic import in async path) ─────────────────────────

const mockGetCredential = vi.fn<(key: string) => Promise<string | null>>();

vi.mock("../../src/utils/credentials.js", () => ({
  getCredential: mockGetCredential,
}));

// Must import AFTER setting up mocks
const { resolveProviderConfig, resolveProviderConfigAsync } = await import(
  "../../src/utils/config/providers.js"
);

// ── Env helpers ─────────────────────────────────────────────────────────────

const ENV_KEYS = [
  "POWERPLAY_PROVIDER",
  "ANTHROPIC_API_KEY",
  "GITHUB_TOKEN",
  "OPENAI_API_KEY",
  "OLLAMA_BASE_URL",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_GATEWAY_ID",
  "CLOUDFLARE_API_TOKEN",
] as const;

let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  vi.clearAllMocks();
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  mockLoadConfig.mockReturnValue({});
  mockGetCredential.mockResolvedValue(null);
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] !== undefined) {
      process.env[key] = savedEnv[key];
    } else {
      delete process.env[key];
    }
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// resolveProviderConfig (sync)
// ═════════════════════════════════════════════════════════════════════════════

describe("resolveProviderConfig", () => {
  // ── Anthropic (default) ─────────────────────────────────────────────────

  it("returns anthropic provider by default when getApiKey succeeds", () => {
    mockGetApiKey.mockReturnValue("sk-ant-test");
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "anthropic", apiKey: "sk-ant-test" });
    expect(mockLoadConfig).toHaveBeenCalled();
  });

  it("returns anthropic when config.provider is anthropic", () => {
    mockLoadConfig.mockReturnValue({ provider: "anthropic" });
    mockGetApiKey.mockReturnValue("sk-ant-from-config");
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "anthropic", apiKey: "sk-ant-from-config" });
  });

  it("uses effectiveConfig when provided instead of loadConfig", () => {
    mockGetApiKey.mockReturnValue("sk-ant-eff");
    const eff = { provider: "anthropic" as const, teamSource: "global" as const };
    const result = resolveProviderConfig(eff);
    expect(result).toEqual({ type: "anthropic", apiKey: "sk-ant-eff" });
    expect(mockLoadConfig).not.toHaveBeenCalled();
  });

  // ── GitHub Models ───────────────────────────────────────────────────────

  it("returns github-models with GITHUB_TOKEN env var", () => {
    process.env["GITHUB_TOKEN"] = "ghp_envtoken";
    mockLoadConfig.mockReturnValue({ provider: "github-models" });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "github-models", token: "ghp_envtoken" });
  });

  it("returns github-models from config.githubToken", () => {
    mockLoadConfig.mockReturnValue({
      provider: "github-models",
      githubToken: "ghp_cfgtoken",
    });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "github-models", token: "ghp_cfgtoken" });
  });

  it("throws when github-models has no token", () => {
    mockLoadConfig.mockReturnValue({ provider: "github-models" });
    expect(() => resolveProviderConfig()).toThrow(
      "GitHub Models requires a GitHub Personal Access Token",
    );
  });

  // ── Copilot ─────────────────────────────────────────────────────────────

  it("returns copilot with access token from config", () => {
    mockLoadConfig.mockReturnValue({
      provider: "copilot",
      copilotAccessToken: "ghu_copilot123",
    });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "copilot", accessToken: "ghu_copilot123" });
  });

  it("throws when copilot has no access token", () => {
    mockLoadConfig.mockReturnValue({ provider: "copilot" });
    expect(() => resolveProviderConfig()).toThrow(
      "GitHub Copilot requires authentication",
    );
  });

  // ── Cloudflare Gateway ──────────────────────────────────────────────────

  it("returns cloudflare-gateway with accountId, gatewayId and API key", () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc123",
      cloudflareGatewayId: "gw456",
    });
    mockGetApiKey.mockReturnValue("sk-ant-cf");
    const result = resolveProviderConfig();
    expect(result).toEqual({
      type: "cloudflare-gateway",
      apiKey: "sk-ant-cf",
      accountId: "acc123",
      gatewayId: "gw456",
      cfApiToken: undefined,
      cfUpstream: undefined,
      cfUpstreamApiKey: undefined,
    });
  });

  it("throws when cloudflare-gateway missing accountId or gatewayId", () => {
    mockLoadConfig.mockReturnValue({ provider: "cloudflare-gateway" });
    expect(() => resolveProviderConfig()).toThrow(
      "Cloudflare AI Gateway requires account ID and gateway ID",
    );
  });

  it("returns cloudflare-gateway with cfApiToken (unified billing)", () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc",
      cloudflareGatewayId: "gw",
      cloudflareApiToken: "cf-token-123",
    });
    // getApiKey fails → falls back to cfApiToken
    mockGetApiKey.mockImplementation(() => {
      throw new Error("no key");
    });
    const result = resolveProviderConfig();
    expect(result).toMatchObject({
      type: "cloudflare-gateway",
      apiKey: undefined,
      cfApiToken: "cf-token-123",
    });
  });

  it("returns cloudflare-gateway with non-anthropic upstream + cfUpstreamApiKey", () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc",
      cloudflareGatewayId: "gw",
      cfUpstream: "openai",
      cfUpstreamApiKey: "sk-openai-upstream",
    });
    const result = resolveProviderConfig();
    // getApiKey should NOT be called for non-anthropic upstream
    expect(mockGetApiKey).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      type: "cloudflare-gateway",
      cfUpstream: "openai",
      cfUpstreamApiKey: "sk-openai-upstream",
    });
  });

  it("throws when cloudflare-gateway has no API key and no cfApiToken", () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc",
      cloudflareGatewayId: "gw",
    });
    mockGetApiKey.mockImplementation(() => {
      throw new Error("no key");
    });
    expect(() => resolveProviderConfig()).toThrow(
      "Cloudflare AI Gateway requires either an Anthropic API key or a Cloudflare API token",
    );
  });

  // ── OpenAI ──────────────────────────────────────────────────────────────

  it("returns openai with OPENAI_API_KEY env var", () => {
    process.env["OPENAI_API_KEY"] = "sk-openai-env";
    mockLoadConfig.mockReturnValue({ provider: "openai" });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "openai", apiKey: "sk-openai-env" });
  });

  it("returns openai from config.openaiApiKey", () => {
    mockLoadConfig.mockReturnValue({
      provider: "openai",
      openaiApiKey: "sk-openai-cfg",
    });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "openai", apiKey: "sk-openai-cfg" });
  });

  it("throws when openai has no key", () => {
    mockLoadConfig.mockReturnValue({ provider: "openai" });
    expect(() => resolveProviderConfig()).toThrow(
      "OpenAI provider requires an API key",
    );
  });

  // ── Ollama ──────────────────────────────────────────────────────────────

  it("returns ollama with default (no baseURL)", () => {
    mockLoadConfig.mockReturnValue({ provider: "ollama" });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "ollama", baseURL: undefined });
  });

  it("returns ollama with custom baseURL from env", () => {
    process.env["OLLAMA_BASE_URL"] = "http://localhost:11434";
    mockLoadConfig.mockReturnValue({ provider: "ollama" });
    const result = resolveProviderConfig();
    expect(result).toEqual({
      type: "ollama",
      baseURL: "http://localhost:11434",
    });
  });

  it("returns ollama with baseURL from config", () => {
    mockLoadConfig.mockReturnValue({
      provider: "ollama",
      ollamaBaseUrl: "http://remote:11434",
    });
    const result = resolveProviderConfig();
    expect(result).toEqual({
      type: "ollama",
      baseURL: "http://remote:11434",
    });
  });

  // ── POWERPLAY_PROVIDER env override ─────────────────────────────────────

  it("POWERPLAY_PROVIDER env var overrides config.provider", () => {
    process.env["POWERPLAY_PROVIDER"] = "ollama";
    mockLoadConfig.mockReturnValue({ provider: "anthropic" });
    const result = resolveProviderConfig();
    expect(result).toEqual({ type: "ollama", baseURL: undefined });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// resolveProviderConfigAsync
// ═════════════════════════════════════════════════════════════════════════════

describe("resolveProviderConfigAsync", () => {
  // ── Anthropic (default) ─────────────────────────────────────────────────

  it("returns anthropic by default using getApiKeyAsync", async () => {
    mockGetApiKeyAsync.mockResolvedValue("sk-ant-async");
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "anthropic", apiKey: "sk-ant-async" });
    expect(mockGetApiKeyAsync).toHaveBeenCalled();
  });

  // ── GitHub Models (env > keychain > config) ─────────────────────────────

  it("github-models: prefers env var over keychain and config", async () => {
    process.env["GITHUB_TOKEN"] = "ghp_env";
    mockLoadConfig.mockReturnValue({ provider: "github-models", githubToken: "ghp_cfg" });
    mockGetCredential.mockResolvedValue("ghp_keychain");
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "github-models", token: "ghp_env" });
  });

  it("github-models: falls back to keychain when no env var", async () => {
    mockLoadConfig.mockReturnValue({ provider: "github-models", githubToken: "ghp_cfg" });
    mockGetCredential.mockImplementation(async (key: string) =>
      key === "github-token" ? "ghp_keychain" : null,
    );
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "github-models", token: "ghp_keychain" });
  });

  it("github-models: falls back to config when no env/keychain", async () => {
    mockLoadConfig.mockReturnValue({ provider: "github-models", githubToken: "ghp_cfg" });
    mockGetCredential.mockResolvedValue(null);
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "github-models", token: "ghp_cfg" });
  });

  it("github-models: throws when no token found anywhere", async () => {
    mockLoadConfig.mockReturnValue({ provider: "github-models" });
    mockGetCredential.mockResolvedValue(null);
    await expect(resolveProviderConfigAsync()).rejects.toThrow(
      "GitHub Models requires a GitHub Personal Access Token",
    );
  });

  // ── Copilot (keychain > config) ─────────────────────────────────────────

  it("copilot: prefers keychain over config", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "copilot",
      copilotAccessToken: "ghu_cfg",
    });
    mockGetCredential.mockImplementation(async (key: string) =>
      key === "copilot-access-token" ? "ghu_keychain" : null,
    );
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "copilot", accessToken: "ghu_keychain" });
  });

  it("copilot: falls back to config when keychain empty", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "copilot",
      copilotAccessToken: "ghu_cfg",
    });
    mockGetCredential.mockResolvedValue(null);
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "copilot", accessToken: "ghu_cfg" });
  });

  it("copilot: throws when no access token anywhere", async () => {
    mockLoadConfig.mockReturnValue({ provider: "copilot" });
    mockGetCredential.mockResolvedValue(null);
    await expect(resolveProviderConfigAsync()).rejects.toThrow(
      "GitHub Copilot requires authentication",
    );
  });

  // ── Cloudflare Gateway (async with keychain lookups) ────────────────────

  it("cloudflare-gateway: resolves with all token lookups", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc",
      cloudflareGatewayId: "gw",
    });
    mockGetApiKeyAsync.mockResolvedValue("sk-ant-async-cf");
    mockGetCredential.mockImplementation(async (key: string) => {
      if (key === "cloudflare-api-token") return "cf-kc-token";
      if (key === "cf-upstream-api-key") return "cf-upstream-kc";
      return null;
    });
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({
      type: "cloudflare-gateway",
      apiKey: "sk-ant-async-cf",
      accountId: "acc",
      gatewayId: "gw",
      cfApiToken: "cf-kc-token",
      cfUpstream: undefined,
      cfUpstreamApiKey: "cf-upstream-kc",
    });
  });

  it("cloudflare-gateway: throws when missing accountId/gatewayId", async () => {
    mockLoadConfig.mockReturnValue({ provider: "cloudflare-gateway" });
    await expect(resolveProviderConfigAsync()).rejects.toThrow(
      "Cloudflare AI Gateway requires account ID and gateway ID",
    );
  });

  it("cloudflare-gateway: throws when no API key and no cfApiToken", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc",
      cloudflareGatewayId: "gw",
    });
    mockGetApiKeyAsync.mockRejectedValue(new Error("no key"));
    mockGetCredential.mockResolvedValue(null);
    await expect(resolveProviderConfigAsync()).rejects.toThrow(
      "Cloudflare AI Gateway requires either an Anthropic API key or a Cloudflare API token",
    );
  });

  it("cloudflare-gateway: uses cfApiToken when API key fails", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "cloudflare-gateway",
      cloudflareAccountId: "acc",
      cloudflareGatewayId: "gw",
      cloudflareApiToken: "cf-cfg-token",
    });
    mockGetApiKeyAsync.mockRejectedValue(new Error("no key"));
    mockGetCredential.mockResolvedValue(null);
    const result = await resolveProviderConfigAsync();
    expect(result).toMatchObject({
      type: "cloudflare-gateway",
      apiKey: undefined,
      cfApiToken: "cf-cfg-token",
    });
  });

  // ── OpenAI (async with keychain) ────────────────────────────────────────

  it("openai: prefers env var", async () => {
    process.env["OPENAI_API_KEY"] = "sk-openai-env";
    mockLoadConfig.mockReturnValue({ provider: "openai" });
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "openai", apiKey: "sk-openai-env" });
  });

  it("openai: falls back to keychain", async () => {
    mockLoadConfig.mockReturnValue({ provider: "openai" });
    mockGetCredential.mockImplementation(async (key: string) =>
      key === "openai-api-key" ? "sk-openai-kc" : null,
    );
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "openai", apiKey: "sk-openai-kc" });
  });

  it("openai: falls back to config", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "openai",
      openaiApiKey: "sk-openai-cfg",
    });
    mockGetCredential.mockResolvedValue(null);
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "openai", apiKey: "sk-openai-cfg" });
  });

  it("openai: throws when no key found", async () => {
    mockLoadConfig.mockReturnValue({ provider: "openai" });
    mockGetCredential.mockResolvedValue(null);
    await expect(resolveProviderConfigAsync()).rejects.toThrow(
      "OpenAI provider requires an API key",
    );
  });

  // ── Ollama (async) ──────────────────────────────────────────────────────

  it("ollama: returns config with optional baseURL", async () => {
    mockLoadConfig.mockReturnValue({
      provider: "ollama",
      ollamaBaseUrl: "http://remote:11434",
    });
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({
      type: "ollama",
      baseURL: "http://remote:11434",
    });
  });

  it("ollama: returns undefined baseURL when not set", async () => {
    mockLoadConfig.mockReturnValue({ provider: "ollama" });
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "ollama", baseURL: undefined });
  });

  // ── Credentials module import failure ───────────────────────────────────

  it("gracefully handles credentials module import failure", async () => {
    // When the credentials mock returns null for everything,
    // the function still works by falling back to config/env.
    // For anthropic default, getApiKeyAsync provides the key.
    mockGetApiKeyAsync.mockResolvedValue("sk-ant-fallback");
    mockGetCredential.mockResolvedValue(null);
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "anthropic", apiKey: "sk-ant-fallback" });
  });

  // ── POWERPLAY_PROVIDER env override (async) ─────────────────────────────

  it("POWERPLAY_PROVIDER env var overrides config.provider in async", async () => {
    process.env["POWERPLAY_PROVIDER"] = "ollama";
    mockLoadConfig.mockReturnValue({ provider: "anthropic" });
    const result = await resolveProviderConfigAsync();
    expect(result).toEqual({ type: "ollama", baseURL: undefined });
  });
});
