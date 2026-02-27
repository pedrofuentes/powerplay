import { describe, it, expect, beforeAll } from "vitest";
import { AnthropicProvider } from "../../src/engine/providers/anthropic.js";

const LIVE = process.env.POWERPLAY_LIVE_TESTS === "true";
const API_KEY = process.env.ANTHROPIC_API_KEY;

describe.skipIf(!LIVE || !API_KEY)("Live Provider Tests", () => {
  let provider: AnthropicProvider;
  const MODEL = "claude-haiku-3-5-20241022";

  beforeAll(() => {
    console.log("Running live provider tests");
    provider = new AnthropicProvider({ apiKey: API_KEY! });
  });

  it("Anthropic basic chat", async () => {
    const result = await provider.chat({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [{ role: "user", content: "Respond with exactly one word: hello" }],
    });

    expect(result.text).toBeTruthy();
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.id).toBeTruthy();
    expect(result.usage).toBeDefined();
    expect(result.usage.inputTokens).toBeGreaterThan(0);
    expect(result.usage.outputTokens).toBeGreaterThan(0);
  }, );

  it("Anthropic streaming", async () => {
    const chunks: string[] = [];

    for await (const event of provider.stream({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [{ role: "user", content: "Respond with exactly one word: hello" }],
    })) {
      if (event.type === "text_delta") {
        chunks.push(event.text);
      }
    }

    const fullText = chunks.join("");
    expect(fullText.length).toBeGreaterThan(0);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
  }, );

  it("Anthropic model validation", async () => {
    const result = await provider.validateModel(MODEL);

    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  }, );

  it("Anthropic invalid key", async () => {
    const badProvider = new AnthropicProvider({ apiKey: "sk-ant-invalid" });

    try {
      await badProvider.chat({
        model: MODEL,
        maxTokens: 10,
        system: "You are a helpful assistant.",
        messages: [{ role: "user", content: "Hi" }],
      });
      expect.fail("Should have thrown an error");
    } catch (err) {
      expect(err).toBeDefined();
      const message = err instanceof Error ? err.message : String(err);
      expect(message.toLowerCase()).toMatch(/auth|invalid|unauthorized|401|permission/);
    }
  }, );

  it("Anthropic model listing", () => {
    const models = provider.models;

    expect(models).toBeDefined();
    expect(Array.isArray(models)).toBe(true);
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]).toHaveProperty("id");
    expect(models[0]).toHaveProperty("apiId");
  });
});
