import { describe, it, expect, beforeAll } from "vitest";
import { LIVE, HAS_PROVIDER, MODEL, createLiveProvider, verifyProviderConnectivity } from "./setup.js";
import type { AIProvider } from "../../src/engine/providers/types.js";
import { AnthropicProvider } from "../../src/engine/providers/anthropic.js";

// Run connectivity check once before deciding to skip
let provider: AIProvider | undefined;
let connected = false;

if (LIVE && HAS_PROVIDER) {
  try {
    provider = createLiveProvider();
    connected = await verifyProviderConnectivity(provider);
  } catch {
    connected = false;
  }
}

describe.skipIf(!LIVE || !HAS_PROVIDER || !connected)("Live Provider Tests", () => {

  it("basic chat returns text and usage", async () => {
    const result = await provider!.chat({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [{ role: "user", content: "Respond with exactly one word: hello" }],
    });

    expect(result.text).toBeTruthy();
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.usage).toBeDefined();
    expect(result.usage.inputTokens).toBeGreaterThan(0);
    expect(result.usage.outputTokens).toBeGreaterThan(0);
  }, 30000);

  it("streaming returns text chunks", async () => {
    const chunks: string[] = [];

    for await (const event of provider!.stream({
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
  }, 30000);

  it("model validation succeeds", async () => {
    if (!provider!.validateModel) return; // some providers don't have this
    const result = await provider!.validateModel(MODEL);
    expect(result.valid).toBe(true);
  }, 30000);

  it("model listing returns available models", () => {
    const models = provider!.models;

    expect(models).toBeDefined();
    expect(Array.isArray(models)).toBe(true);
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]).toHaveProperty("id");
  });
});
