import { describe, it, expect, beforeEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";

// ── Mock @anthropic-ai/sdk ──────────────────────────────────────────────────

const mockCreate = vi.fn();
const mockStream = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: class MockAnthropic {
      messages = {
        create: mockCreate,
        stream: mockStream,
      };
    },
  };
});

// Must import after vi.mock
import { Orchestrator } from "../../src/engine/orchestrator.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeManagerDef(): AgentDefinition {
  return {
    id: "leader-1",
    name: "Team Leader",
    role: {
      id: "role-leader",
      title: "Team Leader",
      domain: "management",
      responsibilities: ["coordinate team"],
      systemPrompt: "You are a team manager.",
    },
    skills: [{ name: "project-management", level: "senior", description: "PM expertise" }],
    personality: "Organized",
    tools: ["create_task", "assign_task"],
    model: "claude-sonnet",
  };
}

function makeMemberDef(id: string, name: string): AgentDefinition {
  return {
    id,
    name,
    role: {
      id: `role-${id}`,
      title: name,
      domain: "engineering",
      responsibilities: ["write code"],
      systemPrompt: `You are ${name}.`,
    },
    skills: [{ name: "typescript", level: "senior", description: "TS expertise" }],
    personality: "Helpful",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
  };
}

function makeTeamConfig(): TeamConfig {
  const now = new Date();
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeManagerDef(),
    members: [
      { agent: makeMemberDef("dev-1", "Frontend Dev"), status: "idle" },
      { agent: makeMemberDef("dev-2", "Backend Dev"), status: "idle" },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function makeTextResponse(text: string) {
  return {
    id: "msg-123",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

function makeToolUseResponse(
  calls: Array<{ name: string; input: Record<string, unknown> }>,
  text = "",
) {
  const content: Array<Record<string, unknown>> = [];
  if (text) {
    content.push({ type: "text", text });
  }
  for (let i = 0; i < calls.length; i++) {
    content.push({
      type: "tool_use",
      id: `tool-call-${i}`,
      name: calls[i].name,
      input: calls[i].input,
    });
  }
  return {
    id: "msg-456",
    content,
    stop_reason: "tool_use",
    usage: { input_tokens: 150, output_tokens: 75 },
  };
}

function prepareTask(orchestrator: Orchestrator, agentId: string, title = "Build UI") {
  const board = orchestrator.getTaskBoard();
  board.createTask({
    title,
    description: `Work on ${title}`,
    createdBy: "leader-1",
    dependencies: [],
  });
  const task = board.listTasks().find((t) => t.title === title)!;
  board.assignTask(task.id, agentId);
  board.transition(task.id, "planned");
  board.transition(task.id, "approved");
  board.transition(task.id, "in_progress");
  return task;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Scratchpad tools in orchestrator", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("scratchpad tools are included in agent tool definitions", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let receivedTools: Array<{ name: string }> = [];
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      if (params.tools) receivedTools = params.tools;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    const toolNames = receivedTools.map((t) => t.name);
    expect(toolNames).toContain("scratchpad_write");
    expect(toolNames).toContain("scratchpad_read");
    expect(toolNames).toContain("scratchpad_append");
    expect(toolNames).toContain("scratchpad_list");
  });

  it("agent can write and read from scratchpad", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let toolResult = "";
    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "scratchpad_write",
            input: { section: "api-design", content: "Use RESTful endpoints" },
          },
        ]),
      )
      .mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "scratchpad_read",
            input: { section: "api-design" },
          },
        ]),
      )
      .mockImplementationOnce(async (params: { messages: Array<{ content: string }> }) => {
        toolResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      });

    await orchestrator.runTask(task.id);

    expect(toolResult).toContain("Use RESTful endpoints");
    expect(toolResult).toContain("dev-1");

    // Verify via the accessor
    const pad = orchestrator.getScratchpad();
    expect(pad.read("api-design")?.content).toBe("Use RESTful endpoints");
    expect(pad.read("api-design")?.author).toBe("dev-1");
  });

  it("agent can append to scratchpad section", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const pad = orchestrator.getScratchpad();
    pad.write("notes", "Line 1", "dev-2");

    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "scratchpad_append",
            input: { section: "notes", content: "\nLine 2 from dev-1" },
          },
        ]),
      )
      .mockResolvedValueOnce(makeTextResponse("Done"));

    await orchestrator.runTask(task.id);

    expect(pad.read("notes")?.content).toBe("Line 1\nLine 2 from dev-1");
    expect(pad.read("notes")?.author).toBe("dev-1");
  });

  it("agent can list scratchpad sections", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const pad = orchestrator.getScratchpad();
    pad.write("design", "Design notes", "architect");
    pad.write("testing", "Test plan", "tester");

    let toolResult = "";
    mockCreate
      .mockResolvedValueOnce(makeToolUseResponse([{ name: "scratchpad_list", input: {} }]))
      .mockImplementationOnce(async (params: { messages: Array<{ content: string }> }) => {
        toolResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      });

    await orchestrator.runTask(task.id);

    expect(toolResult).toContain("design");
    expect(toolResult).toContain("testing");
  });

  it("scratchpad is shared across agents", async () => {
    const pad = orchestrator.getScratchpad();

    // dev-1 writes
    const task1 = prepareTask(orchestrator, "dev-1", "Task 1");
    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "scratchpad_write",
            input: { section: "shared-doc", content: "Dev 1's contribution" },
          },
        ]),
      )
      .mockResolvedValueOnce(makeTextResponse("Done"));

    await orchestrator.runTask(task1.id);

    // dev-2 reads and sees dev-1's content
    const task2 = prepareTask(orchestrator, "dev-2", "Task 2");

    let toolResult = "";
    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([{ name: "scratchpad_read", input: { section: "shared-doc" } }]),
      )
      .mockImplementationOnce(async (params: { messages: Array<{ content: string }> }) => {
        toolResult = params.messages[params.messages.length - 1].content;
        return makeTextResponse("Done");
      });

    await orchestrator.runTask(task2.id);

    expect(toolResult).toContain("Dev 1's contribution");
  });

  it("getScratchpad accessor works", () => {
    const pad = orchestrator.getScratchpad();
    expect(pad).toBeDefined();
    expect(pad.sectionCount).toBe(0);
  });
});
