import { describe, it, expect } from "vitest";
import type { StreamEvent } from "../../src/engine/types.js";
import {
  streamToSSE,
  formatSSEData,
  collectStream,
} from "../../src/engine/streaming.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

async function* yieldEvents(
  events: StreamEvent[],
): AsyncGenerator<StreamEvent> {
  for (const event of events) {
    yield event;
  }
}

async function* yieldEventsWithError(
  events: StreamEvent[],
  errorAfter: number,
): AsyncGenerator<StreamEvent> {
  let count = 0;
  for (const event of events) {
    if (count >= errorAfter) {
      throw new Error("Stream interrupted");
    }
    yield event;
    count++;
  }
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let result = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("streaming", () => {
  // ── formatSSEData ──────────────────────────────────────────────────

  describe("formatSSEData", () => {
    it("formats a text_delta event as SSE", () => {
      const event: StreamEvent = { type: "text_delta", text: "Hello" };
      const result = formatSSEData(event);

      expect(result).toBe(
        `event: text_delta\ndata: ${JSON.stringify(event)}\n\n`,
      );
    });

    it("formats a message_start event as SSE", () => {
      const event: StreamEvent = {
        type: "message_start",
        messageId: "msg-123",
      };
      const result = formatSSEData(event);

      expect(result).toContain("event: message_start\n");
      expect(result).toContain('"messageId":"msg-123"');
      expect(result.endsWith("\n\n")).toBe(true);
    });

    it("formats a message_stop event as SSE", () => {
      const event: StreamEvent = { type: "message_stop" };
      const result = formatSSEData(event);

      expect(result).toBe(
        `event: message_stop\ndata: ${JSON.stringify(event)}\n\n`,
      );
    });

    it("formats a tool_use event as SSE", () => {
      const event: StreamEvent = {
        type: "tool_use",
        id: "tool-1",
        name: "create_task",
        input: { title: "Test" },
      };
      const result = formatSSEData(event);

      expect(result).toContain("event: tool_use\n");
      expect(result).toContain('"name":"create_task"');
      expect(result).toContain('"title":"Test"');
    });

    it("formats a content_block_start event as SSE", () => {
      const event: StreamEvent = {
        type: "content_block_start",
        index: 0,
      };
      const result = formatSSEData(event);

      expect(result).toContain("event: content_block_start\n");
      expect(result).toContain('"index":0');
    });

    it("formats a content_block_stop event as SSE", () => {
      const event: StreamEvent = {
        type: "content_block_stop",
        index: 2,
      };
      const result = formatSSEData(event);

      expect(result).toContain("event: content_block_stop\n");
      expect(result).toContain('"index":2');
    });

    it("formats an error event as SSE", () => {
      const event: StreamEvent = { type: "error", error: "Something failed" };
      const result = formatSSEData(event);

      expect(result).toContain("event: error\n");
      expect(result).toContain('"error":"Something failed"');
    });
  });

  // ── collectStream ─────────────────────────────────────────────────

  describe("collectStream", () => {
    it("collects all text_delta events into a single string", async () => {
      const events: StreamEvent[] = [
        { type: "text_delta", text: "Hello" },
        { type: "text_delta", text: " " },
        { type: "text_delta", text: "world" },
      ];

      const result = await collectStream(yieldEvents(events));
      expect(result).toBe("Hello world");
    });

    it("ignores non-text_delta events", async () => {
      const events: StreamEvent[] = [
        { type: "message_start", messageId: "msg-1" },
        { type: "content_block_start", index: 0 },
        { type: "text_delta", text: "Only this" },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];

      const result = await collectStream(yieldEvents(events));
      expect(result).toBe("Only this");
    });

    it("returns empty string when no text_delta events", async () => {
      const events: StreamEvent[] = [
        { type: "message_start", messageId: "msg-1" },
        { type: "message_stop" },
      ];

      const result = await collectStream(yieldEvents(events));
      expect(result).toBe("");
    });

    it("returns empty string for empty stream", async () => {
      const result = await collectStream(yieldEvents([]));
      expect(result).toBe("");
    });

    it("handles many text_delta events", async () => {
      const events: StreamEvent[] = Array.from({ length: 100 }, (_, i) => ({
        type: "text_delta" as const,
        text: `chunk${i} `,
      }));

      const result = await collectStream(yieldEvents(events));
      expect(result).toHaveLength(events.reduce((acc, e) => acc + (e as { text: string }).text.length, 0));
    });
  });

  // ── streamToSSE ───────────────────────────────────────────────────

  describe("streamToSSE", () => {
    it("converts stream events into SSE formatted ReadableStream", async () => {
      const events: StreamEvent[] = [
        { type: "message_start", messageId: "msg-1" },
        { type: "text_delta", text: "Hello" },
        { type: "message_stop" },
      ];

      const stream = streamToSSE(yieldEvents(events));
      const output = await readStream(stream);

      expect(output).toContain("event: message_start\n");
      expect(output).toContain("event: text_delta\n");
      expect(output).toContain("event: message_stop\n");
      expect(output).toContain('"text":"Hello"');
    });

    it("handles empty event stream", async () => {
      const stream = streamToSSE(yieldEvents([]));
      const output = await readStream(stream);

      expect(output).toBe("");
    });

    it("emits error event when stream throws", async () => {
      const events: StreamEvent[] = [
        { type: "text_delta", text: "Before error" },
        { type: "text_delta", text: "This should not appear" },
      ];

      const stream = streamToSSE(yieldEventsWithError(events, 1));
      const output = await readStream(stream);

      expect(output).toContain("event: text_delta\n");
      expect(output).toContain("event: error\n");
      expect(output).toContain("Stream interrupted");
    });

    it("produces valid SSE format with double newline separators", async () => {
      const events: StreamEvent[] = [
        { type: "text_delta", text: "A" },
        { type: "text_delta", text: "B" },
      ];

      const stream = streamToSSE(yieldEvents(events));
      const output = await readStream(stream);

      // Each SSE frame ends with \n\n
      const frames = output.split("\n\n").filter(Boolean);
      expect(frames).toHaveLength(2);
    });
  });
});
