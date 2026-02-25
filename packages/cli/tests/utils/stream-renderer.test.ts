import { describe, it, expect } from "vitest";
import { Writable } from "node:stream";
import type { StreamEvent } from "@powerplay/core";
import { renderStream } from "../../src/utils/stream-renderer.js";

// ── Mock writable stream ────────────────────────────────────────────────────

function createMockWritable(): { writable: Writable; output: string[] } {
  const output: string[] = [];
  const writable = new Writable({
    write(chunk, _encoding, callback) {
      output.push(chunk.toString());
      callback();
    },
  });
  return { writable, output };
}

// ── Helper: create async iterable from array ─────────────────────────────

async function* eventsFrom(events: StreamEvent[]): AsyncGenerator<StreamEvent> {
  for (const event of events) {
    yield event;
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("renderStream", () => {
  it("writes text_delta content to output", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      { type: "text_delta", text: "Hello " },
      { type: "text_delta", text: "world" },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable });

    const combined = output.join("");
    expect(combined).toContain("Hello ");
    expect(combined).toContain("world");
  });

  it("returns accumulated full text", async () => {
    const { writable } = createMockWritable();
    const events: StreamEvent[] = [
      { type: "text_delta", text: "Hello " },
      { type: "text_delta", text: "world" },
      { type: "message_stop" },
    ];

    const fullText = await renderStream(eventsFrom(events), { output: writable });
    expect(fullText).toBe("Hello world");
  });

  it("renders tool_use events when showToolCalls is true", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      {
        type: "tool_use",
        id: "call-1",
        name: "create_task",
        input: { title: "Build API", priority: "high" },
      },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable, showToolCalls: true });

    const combined = output.join("");
    expect(combined).toContain("create_task");
    expect(combined).toContain("title=Build API");
    expect(combined).toContain("priority=");
  });

  it("hides tool_use events when showToolCalls is false", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      {
        type: "tool_use",
        id: "call-1",
        name: "create_task",
        input: { title: "Build API" },
      },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable, showToolCalls: false });

    const combined = output.join("");
    expect(combined).not.toContain("create_task");
  });

  it("renders error events in red", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      { type: "error", error: "Something went wrong" },
    ];

    await renderStream(eventsFrom(events), { output: writable });

    const combined = output.join("");
    expect(combined).toContain("Something went wrong");
  });

  it("adds newline on message_stop", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      { type: "text_delta", text: "Done" },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable });

    const combined = output.join("");
    expect(combined).toContain("\n");
  });

  it("ignores structural events", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      { type: "message_start", messageId: "msg-1" },
      { type: "content_block_start", index: 0 },
      { type: "content_block_stop", index: 0 },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable });

    // Only message_stop newline should be written
    const combined = output.join("");
    expect(combined).toBe("\n");
  });

  it("writes prefix before first text_delta", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [
      { type: "text_delta", text: "Response" },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable, prefix: "Manager" });

    const combined = output.join("");
    expect(combined).toContain("Manager");
    expect(combined).toContain("Response");
  });

  it("truncates long string values in tool args", async () => {
    const { writable, output } = createMockWritable();
    const longText = "A".repeat(100);
    const events: StreamEvent[] = [
      {
        type: "tool_use",
        id: "call-1",
        name: "test_tool",
        input: { content: longText },
      },
      { type: "message_stop" },
    ];

    await renderStream(eventsFrom(events), { output: writable });

    const combined = output.join("");
    expect(combined).toContain("...");
    expect(combined).not.toContain(longText);
  });

  it("handles empty event stream", async () => {
    const { writable, output } = createMockWritable();
    const events: StreamEvent[] = [];

    const fullText = await renderStream(eventsFrom(events), { output: writable });

    expect(fullText).toBe("");
    expect(output.join("")).toBe("");
  });
});
