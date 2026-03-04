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

  it("skips collaboration context for single-member teams", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(1), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedPrompt = "";
    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      return makeTextResponse("Done");
    });

    await orchestrator.runTask(task.id);

    // No collaboration context for solo agent
    expect(capturedPrompt).not.toContain("teammates");
    expect(capturedPrompt).not.toContain("help_request");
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
});
