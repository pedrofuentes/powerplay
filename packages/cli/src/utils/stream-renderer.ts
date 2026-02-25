import chalk from "chalk";
import type { StreamEvent } from "@powerplay/core";
import type { Writable } from "node:stream";

// ── Options ──────────────────────────────────────────────────────────────────

export interface RenderStreamOptions {
  /** Show tool calls inline (default true) */
  showToolCalls?: boolean;
  /** Prefix each message (e.g. agent name) */
  prefix?: string;
  /** Output target — defaults to process.stdout */
  output?: Writable;
}

// ── Stream Renderer ──────────────────────────────────────────────────────────

/**
 * Renders a stream of AI events to the terminal (or a writable stream)
 * in real-time.
 *
 * - `text_delta` ➜ written character-by-character (no newline buffering)
 * - `tool_use`   ➜ dim yellow `  ⚡ tool_name(arg=val, ...)`
 * - `error`      ➜ red error line
 * - `message_stop` ➜ trailing newline
 * - Other events  ➜ ignored (structural only)
 */
export async function renderStream(
  events: AsyncIterable<StreamEvent>,
  options: RenderStreamOptions = {},
): Promise<string> {
  const { showToolCalls = true, prefix, output = process.stdout } = options;
  let fullText = "";
  let prefixWritten = false;

  const write = (text: string): void => {
    output.write(text);
  };

  for await (const event of events) {
    switch (event.type) {
      case "text_delta": {
        if (prefix && !prefixWritten) {
          write(chalk.bold(prefix + ": "));
          prefixWritten = true;
        }
        fullText += event.text;
        write(event.text);
        break;
      }

      case "tool_use": {
        if (showToolCalls) {
          const args = Object.entries(event.input)
            .map(([k, v]) => {
              const val =
                typeof v === "string"
                  ? v.length > 60
                    ? v.slice(0, 57) + "..."
                    : v
                  : JSON.stringify(v);
              return `${k}=${val}`;
            })
            .join(", ");
          write(chalk.dim.yellow(`\n  ⚡ ${event.name}(${args})\n`));
        }
        break;
      }

      case "error": {
        write(chalk.red(`\n✗ Error: ${event.error}\n`));
        break;
      }

      case "message_stop": {
        write("\n");
        break;
      }

      // Structural events — no output
      default:
        break;
    }
  }

  return fullText;
}
