/**
 * Live agent tool tests — a REAL AI provider decides to use tools,
 * those tools execute with real file I/O and terminal commands,
 * and the agent sees the results.
 *
 * This tests the full loop:
 *   Prompt → AI returns tool_use → BuiltinToolExecutor runs it → result sent back → AI responds
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  LIVE,
  HAS_PROVIDER,
  MODEL,
  createVerifiedProvider,
  verbose,
} from "./setup.js";
import type { AIProvider } from "../../src/engine/providers/types.js";
import {
  BuiltinToolExecutor,
  FILE_TOOL_DEFINITIONS,
  TERMINAL_TOOL_DEFINITIONS,
} from "../../src/engine/tools/builtin.js";
import { SecurityManager } from "../../src/security/manager.js";
import { getDefaultSecurityPolicy } from "../../src/security/types.js";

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

describe.skipIf(!LIVE || !HAS_PROVIDER || !connected)(
  "Live Agent Tool Execution",
  () => {
    let sandbox: string;
    let executor: BuiltinToolExecutor;

    beforeAll(() => {
      sandbox = mkdtempSync(join(tmpdir(), "powerplay-live-tools-"));
      const policy = getDefaultSecurityPolicy();
      policy.fileSystemPolicy.workingDirectory = sandbox;
      policy.commandPolicy.mode = "permissive";
      const security = new SecurityManager({ policy });
      executor = new BuiltinToolExecutor({
        workingDirectory: sandbox,
        securityManager: security,
      });
      verbose("Sandbox:", sandbox);
    });

    afterAll(() => {
      if (sandbox) rmSync(sandbox, { recursive: true, force: true });
    });

    /**
     * Helper: send a message with tools, execute any tool calls, send results back.
     * Returns the final text response from the agent.
     */
    async function chatWithTools(
      system: string,
      userMessage: string,
      tools: typeof FILE_TOOL_DEFINITIONS,
    ): Promise<{ text: string; toolsUsed: string[] }> {
      verbose("→ User:", userMessage);
      const toolsUsed: string[] = [];

      // Step 1: Send prompt with tool definitions
      let result = await provider!.chat({
        model: MODEL,
        maxTokens: 500,
        system,
        messages: [{ role: "user", content: userMessage }],
        tools,
      });

      verbose("← AI response:", result.text || "(tool calls only)");
      verbose("  Tool calls:", result.toolCalls.length);

      // Step 2: Process tool calls in a loop (max 5 iterations)
      const messages: Array<{ role: "user" | "assistant"; content: string }> = [
        { role: "user", content: userMessage },
      ];

      let iterations = 0;
      while (result.toolCalls.length > 0 && iterations < 5) {
        iterations++;

        // Add assistant response (may include text + tool calls)
        if (result.text) {
          messages.push({ role: "assistant", content: result.text });
        }

        // Execute each tool call and collect results
        const toolResults: string[] = [];
        for (const call of result.toolCalls) {
          verbose(`  🔧 Tool: ${call.name}(${JSON.stringify(call.input)})`);
          toolsUsed.push(call.name);
          const toolResult = await executor.execute(
            "live-test-agent",
            call.name,
            call.input,
          );
          const output = toolResult.success
            ? toolResult.output
            : `Error: ${toolResult.error}`;
          verbose(`  🔧 Result: ${output.slice(0, 200)}`);
          toolResults.push(
            `Tool ${call.name} (id: ${call.id}): ${output}`,
          );
        }

        // Send tool results back as user message
        const toolResponseMsg = toolResults.join("\n\n");
        messages.push({ role: "user", content: toolResponseMsg });

        // Get next response
        result = await provider!.chat({
          model: MODEL,
          maxTokens: 500,
          system,
          messages,
          tools,
        });

        verbose("← AI follow-up:", result.text?.slice(0, 200) || "(more tool calls)");
      }

      return { text: result.text, toolsUsed };
    }

    // ── Test: Agent writes a file and reads it back ─────────────────────

    it(
      "agent writes a file, then reads it to verify",
      async () => {
        const { text, toolsUsed } = await chatWithTools(
          "You are a helpful assistant with file access. Use the write_file tool to create files and read_file to read them. Always use the tools — do not simulate file operations in text.",
          'Create a file called "hello.txt" with the content "Hello from the AI agent!" in the current directory, then read it back to confirm it was written correctly.',
          FILE_TOOL_DEFINITIONS,
        );

        verbose("Final response:", text);
        verbose("Tools used:", toolsUsed);

        // Verify the agent used write_file
        expect(toolsUsed).toContain("write_file");

        // Verify the file actually exists on disk
        const filePath = join(sandbox, "hello.txt");
        expect(existsSync(filePath)).toBe(true);
        const content = readFileSync(filePath, "utf-8");
        expect(content).toBe("Hello from the AI agent!");
        verbose("✅ File verified on disk:", content);
      },
      60_000,
    );

    // ── Test: Agent runs a terminal command and reads output ─────────────

    it(
      "agent runs a terminal command and reports the output",
      async () => {
        const { text, toolsUsed } = await chatWithTools(
          "You are a helpful assistant with terminal access. Use the run_command tool to execute commands. Always use the tool — do not guess the output.",
          'Run the command "node -e \\"console.log(2+2)\\"" and tell me the result.',
          TERMINAL_TOOL_DEFINITIONS,
        );

        verbose("Final response:", text);
        verbose("Tools used:", toolsUsed);

        // Verify the agent used run_command
        expect(toolsUsed).toContain("run_command");

        // The agent should mention "4" in its response
        expect(text).toMatch(/4/);
        verbose("✅ Agent correctly reported command output");
      },
      60_000,
    );

    // ── Test: Agent creates a file via terminal then reads via file tool ─

    it(
      "agent creates file via terminal and reads via file tool",
      async () => {
        const { text, toolsUsed } = await chatWithTools(
          "You are a helpful assistant with both terminal and file access. Use run_command to execute commands and read_file to read files. Always use the tools.",
          'Use the terminal to create a file called "from-terminal.txt" containing "written by command" (use a node -e command with fs.writeFileSync), then use the read_file tool to verify its contents.',
          [...FILE_TOOL_DEFINITIONS, ...TERMINAL_TOOL_DEFINITIONS],
        );

        verbose("Final response:", text);
        verbose("Tools used:", toolsUsed);

        // Verify both tools were used
        expect(toolsUsed).toContain("run_command");
        expect(toolsUsed).toContain("read_file");

        // Verify the file exists on disk
        const filePath = join(sandbox, "from-terminal.txt");
        expect(existsSync(filePath)).toBe(true);
        verbose("✅ File created by terminal verified:", readFileSync(filePath, "utf-8"));
      },
      60_000,
    );
  },
);
