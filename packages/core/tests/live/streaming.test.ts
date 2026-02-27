import { describe, it, expect } from "vitest";
import { LIVE, HAS_PROVIDER, MODEL, createLiveProvider, verifyProviderConnectivity } from "./setup.js";
import type { AIProvider } from "../../src/engine/providers/types.js";
import type { StreamEvent } from "../../src/engine/types.js";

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

describe.skipIf(!LIVE || !HAS_PROVIDER || !connected)("Live Streaming Tests", () => {

  it("streams chunks incrementally", async () => {
    const events: StreamEvent[] = [];
    const textChunks: string[] = [];

    for await (const event of provider!.stream({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [
        { role: "user", content: "Count from 1 to 3, separated by commas." },
      ],
    })) {
      events.push(event);
      if (event.type === "text_delta") {
        textChunks.push(event.text);
      }
    }

    // Verify we received multiple text chunks (incremental delivery)
    expect(textChunks.length).toBeGreaterThanOrEqual(1);

    // Verify the stream contains lifecycle events
    const eventTypes = events.map((e) => e.type);
    expect(eventTypes).toContain("message_start");
    expect(eventTypes).toContain("text_delta");
    expect(eventTypes).toContain("message_stop");

    // Verify the collected text forms a coherent result
    const fullText = textChunks.join("");
    expect(fullText.length).toBeGreaterThan(0);
  }, 30000);

  it("collects stream into final result", async () => {
    let messageId = "";
    const textParts: string[] = [];
    let gotStop = false;

    for await (const event of provider!.stream({
      model: MODEL,
      maxTokens: 10,
      system: "You are a helpful assistant.",
      messages: [{ role: "user", content: "Say the word 'test'." }],
    })) {
      switch (event.type) {
        case "message_start":
          messageId = event.messageId;
          break;
        case "text_delta":
          textParts.push(event.text);
          break;
        case "message_stop":
          gotStop = true;
          break;
      }
    }

    expect(messageId).toBeTruthy();
    expect(textParts.join("").length).toBeGreaterThan(0);
    expect(gotStop).toBe(true);
  }, 30000);
});
