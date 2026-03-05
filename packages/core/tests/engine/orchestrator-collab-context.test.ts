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

function makeMemberDef(id: string, name: string, domain = "engineering"): AgentDefinition {
  return {
    id,
    name,
    role: {
      id: `role-${id}`,
      title: name,
      domain,
      responsibilities: ["write code"],
      systemPrompt: `You are ${name}.`,
    },
    skills: [{ name: "typescript", level: "senior", description: "TS expertise" }],
    personality: "Helpful",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
  };
}

function makeTeamConfig(memberCount = 2): TeamConfig {
  const now = new Date();
  const members = [
    { agent: makeMemberDef("dev-1", "Frontend Dev"), status: "idle" as const },
    { agent: makeMemberDef("dev-2", "Backend Dev"), status: "idle" as const },
    { agent: makeMemberDef("architect", "Architect", "architecture"), status: "idle" as const },
  ].slice(0, memberCount);
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeManagerDef(),
    members,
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

describe("Collaboration context injection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("injects teammate info and collaboration guidance into task prompt", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(3), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // Should contain teammate info
    expect(capturedPrompt).toContain("Backend Dev");
    expect(capturedPrompt).toContain("Architect");
    // Should contain collaboration guidance
    expect(capturedPrompt).toContain("send_message");
    expect(capturedPrompt).toContain("help_request");
  });

  it("lists teammate names, roles, and IDs", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(3), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    expect(capturedPrompt).toContain("dev-2");
    expect(capturedPrompt).toContain("architect");
    expect(capturedPrompt).toContain("Backend Dev");
    expect(capturedPrompt).toContain("Architect");
  });

  it("does not include the executing agent in the teammate list", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(3), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // Collaboration section should NOT list the agent's own entry
    // Look for teammate section specifically
    const collabSection = capturedPrompt.split("teammates")[1] ?? capturedPrompt;
    // dev-1 / Frontend Dev should not appear as a teammate
    expect(collabSection).not.toContain("Frontend Dev");
  });

  // Updated: single-member teams still get collaboration context because the
  // manager is now included in the teammate list. The agent should know about
  // their manager even in a 1-member team.
  it("includes manager as teammate even for single-member teams", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(1), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // Single-member team still has the manager as a teammate
    expect(capturedPrompt).toContain("Team Leader");
    expect(capturedPrompt).toContain("Test Team");
  });

  it("mentions scratchpad for shared notes", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    expect(capturedPrompt).toContain("scratchpad");
  });

  it("includes team name in collaboration context", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    expect(capturedPrompt).toContain("Test Team");
  });

  it("includes the agent's own identity in collaboration context", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // Should tell the agent who they are on the team
    expect(capturedPrompt).toContain("Frontend Dev");
    // Should appear in an identity statement, not just teammate list
    const beforeTeammates = capturedPrompt.split("teammates")[0] ?? "";
    expect(beforeTeammates).toContain("Frontend Dev");
  });

  it("includes manager in teammate list", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    expect(capturedPrompt).toContain("Team Leader");
  });
});

describe("Chat with agent team context", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("injects team context when chatting with an agent", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let capturedMessages: Array<{ role: string; content: string }> = [];
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        capturedMessages = params.messages;
        return makeTextResponse("Hello!");
      },
    );

    await orchestrator.chatWithAgent("dev-1", "What do you think about TypeScript?");

    const allContent = capturedMessages.map((m) => m.content).join("\n");
    // Should include team context
    expect(allContent).toContain("Test Team");
    expect(allContent).toContain("Backend Dev");
  });

  it("includes ask_user guidance in chat context", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let capturedMessages: Array<{ role: string; content: string }> = [];
    mockCreate.mockImplementation(
      async (params: { messages: Array<{ role: string; content: string }> }) => {
        capturedMessages = params.messages;
        return makeTextResponse("Hello!");
      },
    );

    await orchestrator.chatWithAgent("dev-1", "How should we proceed?");

    const allContent = capturedMessages.map((m) => m.content).join("\n");
    expect(allContent).toContain("VP/Director");
  });

  it("passes communication tools to chat so model uses proper tool calling", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let capturedTools: unknown[] | undefined;
    mockCreate.mockImplementation(
      async (params: { tools?: unknown[]; messages: Array<{ role: string; content: string }> }) => {
        capturedTools = params.tools;
        return makeTextResponse("I checked the team status.");
      },
    );

    await orchestrator.chatWithAgent("dev-1", "Tell me about the team");

    // Should have passed tools (send_message, check_messages, list_team, etc.)
    expect(capturedTools).toBeDefined();
    expect(capturedTools!.length).toBeGreaterThan(0);
    const toolNames = capturedTools!.map((t: Record<string, unknown>) => t["name"]);
    expect(toolNames).toContain("list_team");
    expect(toolNames).toContain("send_message");
    expect(toolNames).toContain("check_messages");
  });

  it("executes tool calls and returns final text in chat", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        // First call: model wants to use list_team
        return {
          id: "msg-1",
          content: [
            { type: "text", text: "Let me check." },
            { type: "tool_use", id: "tool-1", name: "list_team", input: {} },
          ],
          stop_reason: "tool_use",
          usage: { input_tokens: 100, output_tokens: 50 },
        };
      }
      // Second call: model responds with final text after tool result
      return makeTextResponse("The team has 2 developers.");
    });

    const response = await orchestrator.chatWithAgent("dev-1", "Who is on the team?");

    expect(callCount).toBe(2);
    expect(response).toBe("The team has 2 developers.");
  });

  it("strips tool_call xml tags from response text if model outputs them", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    mockCreate.mockImplementation(async () => {
      return makeTextResponse(
        'Let me check. <tool_call>{"name":"list_team"}</tool_call> Here are the results.',
      );
    });

    const response = await orchestrator.chatWithAgent("dev-1", "Who is on the team?");

    // Should not contain raw tool_call XML
    expect(response).not.toContain("<tool_call>");
    expect(response).not.toContain("</tool_call>");
    expect(response).toContain("Here are the results.");
  });
});
