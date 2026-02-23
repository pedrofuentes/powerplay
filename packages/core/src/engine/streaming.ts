import type { StreamEvent } from "./types.js";

// ── Stream to SSE ───────────────────────────────────────────────────────────

/**
 * Converts an async generator of StreamEvents into a ReadableStream
 * that emits Server-Sent Events (SSE) formatted data.
 */
export function streamToSSE(
  events: AsyncGenerator<StreamEvent>,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of events) {
          const sseData = formatSSEData(event);
          controller.enqueue(encoder.encode(sseData));
        }
        controller.close();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const errorEvent = formatSSEData({ type: "error", error: message });
        controller.enqueue(encoder.encode(errorEvent));
        controller.close();
      }
    },
  });
}

// ── Format SSE Data ─────────────────────────────────────────────────────────

/**
 * Formats a single StreamEvent as an SSE data frame.
 */
export function formatSSEData(event: StreamEvent): string {
  const data = JSON.stringify(event);
  return `event: ${event.type}\ndata: ${data}\n\n`;
}

// ── Collect Stream ──────────────────────────────────────────────────────────

/**
 * Collects all text_delta events from a stream into a single string.
 */
export async function collectStream(
  events: AsyncGenerator<StreamEvent>,
): Promise<string> {
  let result = "";
  for await (const event of events) {
    if (event.type === "text_delta") {
      result += event.text;
    }
  }
  return result;
}
