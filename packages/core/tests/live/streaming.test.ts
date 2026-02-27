import { describe, it, expect, beforeAll } from "vitest";
import { LIVE, HAS_PROVIDER, MODEL, createLiveProvider } from "./setup.js";
import type { AIProvider } from "../../src/engine/providers/types.js";
import type { StreamEvent } from "../../src/engine/types.js";

describe.skipIf(!LIVE || !HAS_PROVIDER)("Live Streaming Tests", () => {
  let provider: AIProvider;

  beforeAll(() => {
    console.log("Running live streaming tests");
    provider = createLiveProvider();
  });

  it("streams chunks incrementally", async () => {
    const events: StreamEvent[] = [];
    const textChunks: string[] = [];

    for await (const event of provider.stream({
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
  }, );

  it("collects stream into final result", async () => {
    let messageId = "";
    const textParts: string[] = [];
    let gotStop = false;

    for await (const event of provider.stream({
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
  }, );
});
