import { describe, it, expect, beforeEach, vi } from "vitest";
import { AgentExecutor } from "../../src/engine/executor.js";
import { SECURITY_PREAMBLE } from "../../src/security/prompt-security.js";
import { makeAgent, makeMockProvider } from "../helpers/index.js";

describe("AgentExecutor buildSystemPrompt — prompt injection defense", () => {
  let executor: AgentExecutor;

  beforeEach(() => {
    vi.clearAllMocks();
    executor = new AgentExecutor({ provider: makeMockProvider() });
  });

  it("includes SECURITY_PREAMBLE in the system prompt", () => {
    const agent = makeAgent();
    const prompt = executor.buildSystemPrompt(agent);
    expect(prompt).toContain(SECURITY_PREAMBLE);
  });

  it("places SECURITY_PREAMBLE after directives when directives are present", () => {
    const directiveText = "Always follow coding standards.";
    executor = new AgentExecutor({
      provider: makeMockProvider(),
      directiveContext: directiveText,
    });
    const agent = makeAgent();
    const prompt = executor.buildSystemPrompt(agent);

    const directivesEnd = prompt.indexOf("</directives>");
    const preambleStart = prompt.indexOf(SECURITY_PREAMBLE);

    expect(directivesEnd).toBeGreaterThan(-1);
    expect(preambleStart).toBeGreaterThan(-1);
    expect(preambleStart).toBeGreaterThan(directivesEnd);
  });

  it("includes SECURITY_PREAMBLE even when there are no directives", () => {
    // No directiveContext set — default executor
    const agent = makeAgent();
    const prompt = executor.buildSystemPrompt(agent);

    expect(prompt).not.toContain("<directives>");
    expect(prompt).toContain(SECURITY_PREAMBLE);
  });

  it("places SECURITY_PREAMBLE at the end of the prompt", () => {
    const agent = makeAgent();
    const prompt = executor.buildSystemPrompt(agent);

    // The preamble should be the last meaningful content in the prompt
    const preambleStart = prompt.indexOf(SECURITY_PREAMBLE);
    const afterPreamble = prompt.slice(preambleStart + SECURITY_PREAMBLE.length).trim();
    expect(afterPreamble).toBe("");
  });
});
