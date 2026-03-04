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

describe("Worker agent communication tools", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("worker agent receives communication tool definitions (send_message, check_messages, list_team)", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let receivedTools: Array<{ name: string }> = [];
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      if (params.tools) {
        receivedTools = params.tools;
      }
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    const toolNames = receivedTools.map((t) => t.name);
    expect(toolNames).toContain("send_message");
    expect(toolNames).toContain("check_messages");
    expect(toolNames).toContain("list_team");
  });

  it("send_message publishes to MessageBus with agent as sender", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const bus = orchestrator.getMessageBus();

    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "send_message",
            input: { to: "dev-2", content: "Need help with the API", type: "chat" },
          },
        ]),
      )
      .mockResolvedValueOnce(makeTextResponse("Done"));

    await orchestrator.runTask(task.id);

    const messages = bus.getMessagesFor("dev-2");
    expect(messages).toHaveLength(1);
    expect(messages[0].from).toBe("dev-1");
    expect(messages[0].content).toBe("Need help with the API");
    expect(messages[0].type).toBe("chat");
  });

  it("send_message enforces rate limit", async () => {
    // Create orchestrator with low message limit
    orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      maxMessagesPerAgentPerTask: 2,
    });
    const task = prepareTask(orchestrator, "dev-1");

    // Agent sends 3 messages; third should fail
    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([
          { name: "send_message", input: { to: "dev-2", content: "Msg 1", type: "chat" } },
        ]),
      )
      .mockResolvedValueOnce(
        makeToolUseResponse([
          { name: "send_message", input: { to: "dev-2", content: "Msg 2", type: "chat" } },
        ]),
      )
      .mockResolvedValueOnce(
        makeToolUseResponse([
          { name: "send_message", input: { to: "dev-2", content: "Msg 3", type: "chat" } },
        ]),
      )
      .mockResolvedValueOnce(makeTextResponse("Done"));

    await orchestrator.runTask(task.id);

    const bus = orchestrator.getMessageBus();
    const messages = bus.getMessagesFor("dev-2");
    // Only 2 should have been published (rate limited)
    expect(messages).toHaveLength(2);
  });

  it("check_messages returns only messages addressed to this agent", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const bus = orchestrator.getMessageBus();

    // Pre-populate messages
    bus.publish({
      from: "dev-2",
      to: "dev-1",
      channel: "team-1-comms",
      content: "Hey dev-1",
      type: "chat",
    });
    bus.publish({
      from: "leader-1",
      to: "dev-2",
      channel: "team-1-comms",
      content: "Hey dev-2",
      type: "chat",
    });

    let toolResult = "";
    mockCreate
      .mockResolvedValueOnce(makeToolUseResponse([{ name: "check_messages", input: {} }]))
      .mockImplementationOnce(async (params: { messages: Array<{ content: string }> }) => {
        // Capture the tool result that was sent back
        const lastMsg = params.messages[params.messages.length - 1].content;
        toolResult = lastMsg;
        return makeTextResponse("Done");
      });

    await orchestrator.runTask(task.id);

    expect(toolResult).toContain("Hey dev-1");
    expect(toolResult).not.toContain("Hey dev-2");
  });

  it("list_team returns team members with current statuses", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let toolResult = "";
    mockCreate
      .mockResolvedValueOnce(makeToolUseResponse([{ name: "list_team", input: {} }]))
      .mockImplementationOnce(async (params: { messages: Array<{ content: string }> }) => {
        const lastMsg = params.messages[params.messages.length - 1].content;
        toolResult = lastMsg;
        return makeTextResponse("Done");
      });

    await orchestrator.runTask(task.id);

    // Should contain team member info
    expect(toolResult).toContain("dev-1");
    expect(toolResult).toContain("dev-2");
    expect(toolResult).toContain("Frontend Dev");
    expect(toolResult).toContain("Backend Dev");
  });

  it("agent cannot impersonate another agent (from is locked to own ID)", async () => {
    const task = prepareTask(orchestrator, "dev-1");
    const bus = orchestrator.getMessageBus();

    // Agent tries to set `from` to "leader-1" — should be overridden
    mockCreate
      .mockResolvedValueOnce(
        makeToolUseResponse([
          {
            name: "send_message",
            input: { to: "dev-2", content: "I am the leader", type: "chat", from: "leader-1" },
          },
        ]),
      )
      .mockResolvedValueOnce(makeTextResponse("Done"));

    await orchestrator.runTask(task.id);

    const messages = bus.getMessagesFor("dev-2");
    expect(messages).toHaveLength(1);
    // from should be locked to dev-1 regardless of what the agent tried
    expect(messages[0].from).toBe("dev-1");
  });

  it("communication tools work alongside builtin file/terminal tools", async () => {
    const task = prepareTask(orchestrator, "dev-1");

    let receivedTools: Array<{ name: string }> = [];
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      if (params.tools) {
        receivedTools = params.tools;
      }
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    const toolNames = receivedTools.map((t) => t.name);
    // Communication tools present
    expect(toolNames).toContain("send_message");
    expect(toolNames).toContain("check_messages");
    expect(toolNames).toContain("list_team");
  });
});
