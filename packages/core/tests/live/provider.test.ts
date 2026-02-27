import { describe, it, expect } from "vitest";
import { LIVE, HAS_PROVIDER, MODEL, createVerifiedProvider, verbose } from "./setup.js";
import type { AIProvider } from "../../src/engine/providers/types.js";

let provider: AIProvider | undefined;
let connected = false;

if (LIVE && HAS_PROVIDER) {
  try {
    const result = await createVerifiedProvider();
    provider = result.provider;
    connected = result.connected;
  } catch {
    connected = false;
  }
}

describe.skipIf(!LIVE || !HAS_PROVIDER || !connected)("Live Provider Tests", () => {

  it("basic chat returns text and usage", async () => {
    const prompt = "Respond with exactly one word: hello";
    verbose("→ User:", prompt);

    const result = await provider!.chat({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [{ role: "user", content: prompt }],
    });

    verbose("← Agent:", result.text);
    verbose("  Tokens:", `in=${result.usage.inputTokens} out=${result.usage.outputTokens}`);

    expect(result.text).toBeTruthy();
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.usage).toBeDefined();
    expect(result.usage.inputTokens).toBeGreaterThan(0);
    expect(result.usage.outputTokens).toBeGreaterThan(0);
  }, 30000);

  it("streaming returns text chunks", async () => {
    const prompt = "Respond with exactly one word: hello";
    verbose("→ User:", prompt);
    const chunks: string[] = [];

    for await (const event of provider!.stream({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [{ role: "user", content: prompt }],
    })) {
      if (event.type === "text_delta") {
        chunks.push(event.text);
      }
    }

    const fullText = chunks.join("");
    verbose("← Agent (streamed):", fullText);
    verbose("  Chunks:", chunks.length);

    expect(fullText.length).toBeGreaterThan(0);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
  }, 30000);

  it("model validation succeeds", async () => {
    if (!provider!.validateModel) return;
    verbose("Validating model:", MODEL);
    const result = await provider!.validateModel(MODEL);
    verbose("  Valid:", result.valid);
    expect(result.valid).toBe(true);
  }, 30000);

  it("model listing returns available models", () => {
    const models = provider!.models;
    verbose("Available models:", models.length);
    if (models.length > 0) {
      verbose("  First:", models[0].id, `(${models[0].apiId})`);
    }
    expect(models).toBeDefined();
    expect(Array.isArray(models)).toBe(true);
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]).toHaveProperty("id");
  });
});
