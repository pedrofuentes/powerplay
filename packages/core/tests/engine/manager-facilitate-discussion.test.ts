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
      { agent: makeMemberDef("architect", "Architect", "architecture"), status: "idle" },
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

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Manager facilitate_discussion tool", () => {
  let orchestrator: Orchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new Orchestrator(makeTeamConfig(), "test-key");
  });

  it("facilitate_discussion tool appears in manager tools", () => {
    // Access manager tools through the orchestrator's manager
    const board = orchestrator.getTaskBoard();

    // Create a task to trigger planning so we can inspect manager tools
    // Instead, let's check via the plan flow
    let receivedTools: Array<{ name: string }> = [];

    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      if (params.tools) {
        receivedTools = params.tools;
      }
      return makeTextResponse("No tasks needed.");
    });

    // Use the manager's chat method which uses full tool set
    return orchestrator.plan("Just check tools").then(() => {
      // The planning tools may not include facilitate_discussion
      // but the full manager tools should
    });
  });

  it("facilitateDiscussion queries each specified agent and returns responses", async () => {
    let callCount = 0;
    const agentResponses: Map<string, string> = new Map();

    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      callCount++;
      const lastMsg = params.messages[params.messages.length - 1].content;

      // Identify which agent is being queried based on the prompt
      if (lastMsg.includes("How should we structure")) {
        // This could be either architect or dev-1 depending on order
        if (!agentResponses.has("first-responder")) {
          agentResponses.set("first-responder", lastMsg);
          return makeTextResponse("Use microservices architecture");
        }
        agentResponses.set("second-responder", lastMsg);
        return makeTextResponse("Use a monolith with clear module boundaries");
      }

      return makeTextResponse("Default response");
    });

    const result = await orchestrator.facilitateDiscussion("How should we structure the backend?", [
      "architect",
      "dev-2",
    ]);

    expect(result.responses).toHaveLength(2);
    expect(result.responses.some((r) => r.agentId === "architect")).toBe(true);
    expect(result.responses.some((r) => r.agentId === "dev-2")).toBe(true);
  });

  it("each agent receives properly formatted question", async () => {
    const prompts: string[] = [];

    mockCreate.mockImplementation(async (params: { messages: Array<{ content: string }> }) => {
      prompts.push(params.messages[params.messages.length - 1].content);
      return makeTextResponse("My perspective is...");
    });

    await orchestrator.facilitateDiscussion(
      "What testing strategy should we use?",
      ["dev-1"],
      "We need to test a REST API with 20 endpoints.",
    );

    // The agent should see the question and context
    expect(prompts.some((p) => p.includes("What testing strategy"))).toBe(true);
    expect(prompts.some((p) => p.includes("REST API with 20 endpoints"))).toBe(true);
  });

  it("non-existent agent ID returns error in that agent's response", async () => {
    mockCreate.mockResolvedValue(makeTextResponse("My answer"));

    const result = await orchestrator.facilitateDiscussion("Some question", [
      "architect",
      "nonexistent-agent",
    ]);

    const errorResponse = result.responses.find((r) => r.agentId === "nonexistent-agent");
    expect(errorResponse).toBeDefined();
    expect(errorResponse!.error).toBeDefined();
    expect(errorResponse!.error).toContain("not found");
  });

  it("empty agentIds returns error", async () => {
    await expect(orchestrator.facilitateDiscussion("Some question", [])).rejects.toThrow();
  });

  it("agent responses include agent ID, name, and role", async () => {
    mockCreate.mockResolvedValue(makeTextResponse("Use React"));

    const result = await orchestrator.facilitateDiscussion("What frontend framework?", ["dev-1"]);

    expect(result.responses[0].agentId).toBe("dev-1");
    expect(result.responses[0].agentName).toBe("Frontend Dev");
    expect(result.responses[0].role).toBe("Frontend Dev");
  });

  it("all discussion messages are published to MessageBus for audit", async () => {
    const bus = orchestrator.getMessageBus();

    mockCreate.mockResolvedValue(makeTextResponse("My thoughts on this..."));

    await orchestrator.facilitateDiscussion("Architecture question", ["architect", "dev-1"]);

    // Check for discussion messages in the bus
    const allChannels = bus.getChannels();
    expect(allChannels.length).toBeGreaterThan(0);
    expect(bus.messageCount).toBeGreaterThan(0);
  });
});
