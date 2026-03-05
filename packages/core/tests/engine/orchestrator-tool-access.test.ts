import { describe, it, expect, beforeEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import type { StreamEvent } from "../../src/engine/types.js";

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
import { SecurityManager, getDefaultSecurityPolicy } from "../../src/security/index.js";
import { BuiltinToolExecutor } from "../../src/engine/tools/builtin.js";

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

function makeToolCallResponse(toolName: string, toolId: string, input: Record<string, unknown>) {
  return {
    id: "msg-123",
    content: [
      { type: "tool_use", id: toolId, name: toolName, input },
      { type: "text", text: "" },
    ],
    stop_reason: "tool_use",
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

describe("Chat tool access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes communication tools to chatWithAgent", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(
      async (params: { tools?: Array<{ name: string }>; messages: Array<{ content: string }> }) => {
        capturedTools = params.tools;
        return makeTextResponse("Hello!");
      },
    );

    await orchestrator.chatWithAgent("dev-1", "Hi");

    expect(capturedTools).toBeDefined();
    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("send_message");
    expect(names).toContain("check_messages");
    expect(names).toContain("list_team");
    expect(names).toContain("ask_user");
  });

  it("executes tool calls during chat and feeds results back", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let callCount = 0;
    mockCreate.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        // First call: agent wants to check messages
        return makeToolCallResponse("check_messages", "tc-1", {});
      }
      // Second call: agent responds after seeing tool results
      return makeTextResponse("I checked my messages, nothing new.");
    });

    const response = await orchestrator.chatWithAgent("dev-1", "Check your messages");

    // Should have called the API twice (initial + after tool result)
    expect(callCount).toBe(2);
    expect(response).toContain("I checked my messages");
  });

  it("passes communication tools to streamChatWithAgent", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");

    let capturedTools: Array<{ name: string }> | undefined;
    mockStream.mockImplementation(
      (params: { tools?: Array<{ name: string }>; messages: Array<{ content: string }> }) => {
        capturedTools = params.tools;
        const events: unknown[] = [
          { type: "message_start", message: { id: "msg-1" } },
          { type: "content_block_start", index: 0, content_block: { type: "text" } },
          { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi!" } },
          { type: "content_block_stop", index: 0 },
          { type: "message_stop" },
        ];
        return {
          [Symbol.asyncIterator]() {
            let i = 0;
            return {
              async next(): Promise<IteratorResult<unknown>> {
                if (i < events.length) return { value: events[i++], done: false };
                return { value: undefined, done: true };
              },
            };
          },
        };
      },
    );

    const stream = orchestrator.streamChatWithAgent("dev-1", "Hi");
    for await (const _event of stream) {
      // consume
    }

    expect(capturedTools).toBeDefined();
    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("send_message");
    expect(names).toContain("ask_user");
  });
});

describe("Chat with workingDirectory gets builtin tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes builtin file tools when workingDirectory is configured", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(2),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(
      async (params: { tools?: Array<{ name: string }>; messages: Array<{ content: string }> }) => {
        capturedTools = params.tools;
        return makeTextResponse("Sure, let me read that file.");
      },
    );

    await orchestrator.chatWithAgent("dev-1", "Can you read package.json?");

    expect(capturedTools).toBeDefined();
    const names = capturedTools!.map((t) => t.name);
    // Agent has tools: ["read_file", "write_file"] — only those builtin tools are included
    expect(names).toContain("read_file");
    expect(names).toContain("write_file");
    // Also has communication tools
    expect(names).toContain("send_message");
  });
});

describe("streamRunTask tool access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes communication tools to streamRunTask", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockStream.mockImplementation(
      (params: { tools?: Array<{ name: string }>; messages: Array<{ content: string }> }) => {
        capturedTools = params.tools;
        const events: unknown[] = [
          { type: "message_start", message: { id: "msg-1" } },
          { type: "content_block_start", index: 0, content_block: { type: "text" } },
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Done!" },
          },
          { type: "content_block_stop", index: 0 },
          { type: "message_stop" },
        ];
        return {
          [Symbol.asyncIterator]() {
            let i = 0;
            return {
              async next(): Promise<IteratorResult<unknown>> {
                if (i < events.length) return { value: events[i++], done: false };
                return { value: undefined, done: true };
              },
            };
          },
        };
      },
    );

    const stream = orchestrator.streamRunTask(task.id);
    for await (const _event of stream) {
      // consume
    }

    expect(capturedTools).toBeDefined();
    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("send_message");
    expect(names).toContain("check_messages");
    expect(names).toContain("ask_user");
  });

  it("injects all contexts in streamRunTask", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    // Send a message from dev-2 to dev-1
    const bus = orchestrator.getMessageBus();
    bus.publish({
      from: "dev-2",
      to: "dev-1",
      channel: "team-1-comms",
      content: "API endpoint is ready",
      type: "status_update",
    });

    let capturedPrompt = "";
    mockStream.mockImplementation((params: { messages: Array<{ content: string }> }) => {
      capturedPrompt = params.messages[params.messages.length - 1].content;
      const events: unknown[] = [
        { type: "message_start", message: { id: "msg-1" } },
        { type: "content_block_start", index: 0, content_block: { type: "text" } },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Done!" },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];
      return {
        [Symbol.asyncIterator]() {
          let i = 0;
          return {
            async next(): Promise<IteratorResult<unknown>> {
              if (i < events.length) return { value: events[i++], done: false };
              return { value: undefined, done: true };
            },
          };
        },
      };
    });

    const stream = orchestrator.streamRunTask(task.id);
    for await (const _event of stream) {
      // consume
    }

    // Should contain all contexts that runTask injects
    expect(capturedPrompt).toContain("Build UI"); // task title
    expect(capturedPrompt).toContain("API endpoint is ready"); // message context
    expect(capturedPrompt).toContain("Test Team"); // collaboration context
    expect(capturedPrompt).toContain("VP/Director"); // user interaction context
  });

  it("executes tool calls during streaming", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let streamCallCount = 0;
    mockStream.mockImplementation(() => {
      streamCallCount++;
      if (streamCallCount === 1) {
        // First stream: agent makes a tool call
        const events: unknown[] = [
          { type: "message_start", message: { id: "msg-1" } },
          {
            type: "content_block_start",
            index: 0,
            content_block: { type: "tool_use", id: "tc-1", name: "list_team" },
          },
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "input_json_delta", partial_json: "{}" },
          },
          { type: "content_block_stop", index: 0 },
          { type: "message_stop" },
        ];
        return {
          [Symbol.asyncIterator]() {
            let i = 0;
            return {
              async next(): Promise<IteratorResult<unknown>> {
                if (i < events.length) return { value: events[i++], done: false };
                return { value: undefined, done: true };
              },
            };
          },
        };
      }
      // Second stream: agent responds with text
      const events: unknown[] = [
        { type: "message_start", message: { id: "msg-2" } },
        { type: "content_block_start", index: 0, content_block: { type: "text" } },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Found the team members." },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];
      return {
        [Symbol.asyncIterator]() {
          let i = 0;
          return {
            async next(): Promise<IteratorResult<unknown>> {
              if (i < events.length) return { value: events[i++], done: false };
              return { value: undefined, done: true };
            },
          };
        },
      };
    });

    const events: StreamEvent[] = [];
    const stream = orchestrator.streamRunTask(task.id);
    for await (const event of stream) {
      events.push(event);
    }

    // Should have made 2 stream calls (initial + after tool execution)
    expect(streamCallCount).toBe(2);
    // Should have yielded events from both streams
    expect(events.length).toBeGreaterThan(0);
  });
});

describe("runTask tool access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("always passes communication tools even without workingDirectory", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(2), "test-key");
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(
      async (params: { tools?: Array<{ name: string }>; messages: Array<{ content: string }> }) => {
        capturedTools = params.tools;
        return makeTextResponse("Done.");
      },
    );

    await orchestrator.runTask(task.id);

    expect(capturedTools).toBeDefined();
    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("send_message");
    expect(names).toContain("check_messages");
    expect(names).toContain("list_team");
    expect(names).toContain("ask_user");
  });

  it("includes builtin tools when workingDirectory is configured", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(2),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(
      async (params: { tools?: Array<{ name: string }>; messages: Array<{ content: string }> }) => {
        capturedTools = params.tools;
        return makeTextResponse("Done.");
      },
    );

    await orchestrator.runTask(task.id);

    const names = capturedTools!.map((t) => t.name);
    // Agent has tools: ["read_file", "write_file"] — only those builtin tools are included
    expect(names).toContain("read_file");
    expect(names).toContain("write_file");
    expect(names).toContain("send_message");
  });
});

// ── Tool filtering by agent role definition ─────────────────────────────────

function makeMemberDefWithTools(id: string, name: string, tools: string[]): AgentDefinition {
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
    tools,
    model: "claude-sonnet",
  };
}

function makeTeamConfigWithAgentTools(agentTools: string[]): TeamConfig {
  const now = new Date();
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeManagerDef(),
    members: [
      {
        agent: makeMemberDefWithTools("dev-1", "Frontend Dev", agentTools),
        status: "idle" as const,
      },
      {
        agent: makeMemberDefWithTools("dev-2", "Backend Dev", ["read_file", "write_file"]),
        status: "idle" as const,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

const COMMUNICATION_TOOL_NAMES = [
  "send_message",
  "check_messages",
  "list_team",
  "scratchpad_write",
  "scratchpad_read",
  "scratchpad_append",
  "scratchpad_list",
  "start_conversation",
  "check_conversations",
  "get_conversation",
  "end_conversation",
  "ask_user",
];

describe("Tool filtering by agent role definition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("agent with tools: ['read_file'] only gets read_file + communication tools via runTask", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools(["read_file"]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("Done.");
    });

    await orchestrator.runTask(task.id);

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).not.toContain("write_file");
    expect(names).not.toContain("delete_file");
    expect(names).not.toContain("list_directory");
    expect(names).not.toContain("run_command");
    for (const commTool of COMMUNICATION_TOOL_NAMES) {
      expect(names).toContain(commTool);
    }
  });

  it("agent with tools: ['read_file', 'write_file'] gets those + communication tools via runTask", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools(["read_file", "write_file"]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("Done.");
    });

    await orchestrator.runTask(task.id);

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).toContain("write_file");
    expect(names).not.toContain("delete_file");
    expect(names).not.toContain("list_directory");
    expect(names).not.toContain("run_command");
    for (const commTool of COMMUNICATION_TOOL_NAMES) {
      expect(names).toContain(commTool);
    }
  });

  it("agent with empty tools array gets all builtin tools (backward compat)", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools([]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("Done.");
    });

    await orchestrator.runTask(task.id);

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).toContain("write_file");
    expect(names).toContain("delete_file");
    expect(names).toContain("list_directory");
    expect(names).toContain("run_command");
    expect(names).toContain("send_message");
    expect(names).toContain("ask_user");
  });

  it("tool filtering applies to chatWithAgent", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools(["read_file"]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("Hello!");
    });

    await orchestrator.chatWithAgent("dev-1", "Hi");

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).not.toContain("write_file");
    expect(names).not.toContain("delete_file");
    expect(names).toContain("send_message");
  });

  it("tool filtering applies to streamChatWithAgent", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools(["read_file"]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockStream.mockImplementation((params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      const events: unknown[] = [
        { type: "message_start", message: { id: "msg-1" } },
        { type: "content_block_start", index: 0, content_block: { type: "text" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi!" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];
      return {
        [Symbol.asyncIterator]() {
          let i = 0;
          return {
            async next(): Promise<IteratorResult<unknown>> {
              if (i < events.length) return { value: events[i++], done: false };
              return { value: undefined, done: true };
            },
          };
        },
      };
    });

    const stream = orchestrator.streamChatWithAgent("dev-1", "Hi");
    for await (const _event of stream) {
      // consume
    }

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).not.toContain("write_file");
    expect(names).not.toContain("delete_file");
    expect(names).toContain("send_message");
  });

  it("tool filtering applies to streamRunTask", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools(["read_file"]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockStream.mockImplementation((params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      const events: unknown[] = [
        { type: "message_start", message: { id: "msg-1" } },
        { type: "content_block_start", index: 0, content_block: { type: "text" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done!" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_stop" },
      ];
      return {
        [Symbol.asyncIterator]() {
          let i = 0;
          return {
            async next(): Promise<IteratorResult<unknown>> {
              if (i < events.length) return { value: events[i++], done: false };
              return { value: undefined, done: true };
            },
          };
        },
      };
    });

    const stream = orchestrator.streamRunTask(task.id);
    for await (const _event of stream) {
      // consume
    }

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("read_file");
    expect(names).not.toContain("write_file");
    expect(names).not.toContain("delete_file");
    expect(names).toContain("send_message");
  });

  it("manager agent still gets manager tools regardless of tool config", async () => {
    const orchestrator = new Orchestrator(makeTeamConfig(1), "test-key");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("Plan created.");
    });

    const task = prepareTask(orchestrator, "leader-1");
    await orchestrator.runTask(task.id);

    const names = capturedTools!.map((t) => t.name);
    expect(names).toContain("send_message");
    expect(names).toContain("ask_user");
  });

  it("tool filtering only affects builtin tools, not communication tools", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfigWithAgentTools(["some_custom_tool"]),
      apiKey: "test-key",
      workingDirectory: process.cwd(),
    });
    const task = prepareTask(orchestrator, "dev-1");

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("Done.");
    });

    await orchestrator.runTask(task.id);

    const names = capturedTools!.map((t) => t.name);
    expect(names).not.toContain("read_file");
    expect(names).not.toContain("write_file");
    for (const commTool of COMMUNICATION_TOOL_NAMES) {
      expect(names).toContain(commTool);
    }
  });
});
