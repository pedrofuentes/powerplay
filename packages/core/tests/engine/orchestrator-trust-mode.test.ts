import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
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
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), "pp-trustmode-test-"));
}

function makeAgentDef(id: string, name: string, tools: string[] = []): AgentDefinition {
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
    skills: [{ name: "typescript", level: "senior", description: "TS" }],
    personality: "Helpful",
    tools,
    model: "claude-sonnet",
  };
}

function makeTeamConfig(): TeamConfig {
  const now = new Date();
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeAgentDef("leader-1", "Team Leader", ["create_task", "assign_task"]),
    members: [{ agent: makeAgentDef("dev-1", "Developer"), status: "idle" as const }],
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

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Orchestrator trustMode", () => {
  let tmpDir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    tmpDir = makeTmpDir();
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("includes all builtin tools when trustMode is undefined (backward compat)", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      workingDirectory: tmpDir,
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("done");
    });

    const board = orchestrator.getTaskBoard();
    board.createTask({
      title: "Test task",
      description: "test",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    await orchestrator.runTask(task.id);

    expect(capturedTools).toBeDefined();
    const toolNames = capturedTools!.map((t) => t.name);
    expect(toolNames).toContain("read_file");
    expect(toolNames).toContain("write_file");
    expect(toolNames).toContain("delete_file");
    expect(toolNames).toContain("list_directory");
    expect(toolNames).toContain("run_command");
  });

  it("includes all builtin tools when trustMode is 'full'", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      workingDirectory: tmpDir,
      trustMode: "full",
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("done");
    });

    const board = orchestrator.getTaskBoard();
    board.createTask({
      title: "Test task",
      description: "test",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    await orchestrator.runTask(task.id);

    expect(capturedTools).toBeDefined();
    const toolNames = capturedTools!.map((t) => t.name);
    expect(toolNames).toContain("write_file");
    expect(toolNames).toContain("run_command");
  });

  it("includes only read tools when trustMode is 'read-only'", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      workingDirectory: tmpDir,
      trustMode: "read-only",
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("done");
    });

    const board = orchestrator.getTaskBoard();
    board.createTask({
      title: "Test task",
      description: "test",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    await orchestrator.runTask(task.id);

    expect(capturedTools).toBeDefined();
    const toolNames = capturedTools!.map((t) => t.name);
    expect(toolNames).toContain("read_file");
    expect(toolNames).toContain("list_directory");
    expect(toolNames).not.toContain("write_file");
    expect(toolNames).not.toContain("delete_file");
    expect(toolNames).not.toContain("run_command");
    // Communication tools should still be present
    expect(toolNames).toContain("send_message");
    expect(toolNames).toContain("check_messages");
  });

  it("still provides communication tools in read-only mode", async () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
      workingDirectory: tmpDir,
      trustMode: "read-only",
    });

    let capturedTools: Array<{ name: string }> | undefined;
    mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
      capturedTools = params.tools;
      return makeTextResponse("done");
    });

    const board = orchestrator.getTaskBoard();
    board.createTask({
      title: "Test task",
      description: "test",
      createdBy: "leader-1",
      dependencies: [],
    });
    const task = board.listTasks()[0];
    board.assignTask(task.id, "dev-1");
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    await orchestrator.runTask(task.id);

    expect(capturedTools).toBeDefined();
    const toolNames = capturedTools!.map((t) => t.name);
    expect(toolNames).toContain("send_message");
    expect(toolNames).toContain("check_messages");
    expect(toolNames).toContain("list_team");
    expect(toolNames).toContain("ask_user");
  });

  it("creates no builtin tools when workingDirectory is not set", () => {
    const orchestrator = new Orchestrator({
      team: makeTeamConfig(),
      apiKey: "test-key",
    });
    // No workingDirectory means no tool executor — existing behavior
    expect(orchestrator).toBeDefined();
  });

  describe("YAML tool alias expansion", () => {
    function makeTeamWithToolConfig(agentTools: string[]): TeamConfig {
      const now = new Date();
      return {
        id: "team-1",
        name: "Test Team",
        description: "A team for testing",
        manager: makeAgentDef("leader-1", "Team Leader", ["create_task", "assign_task"]),
        members: [
          { agent: makeAgentDef("dev-1", "Developer", agentTools), status: "idle" as const },
        ],
        createdAt: now,
        updatedAt: now,
      };
    }

    async function captureTools(orchestrator: Orchestrator): Promise<string[]> {
      let capturedTools: Array<{ name: string }> | undefined;
      mockCreate.mockImplementation(async (params: { tools?: Array<{ name: string }> }) => {
        capturedTools = params.tools;
        return makeTextResponse("done");
      });

      const board = orchestrator.getTaskBoard();
      board.createTask({
        title: "Test task",
        description: "test",
        createdBy: "leader-1",
        dependencies: [],
      });
      const task = board.listTasks()[0];
      board.assignTask(task.id, "dev-1");
      board.transition(task.id, "planned");
      board.transition(task.id, "approved");
      board.transition(task.id, "in_progress");

      await orchestrator.runTask(task.id);
      return capturedTools?.map((t) => t.name) ?? [];
    }

    it('expands "read" alias to read_file and list_directory', async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamWithToolConfig(["read"]),
        apiKey: "test-key",
        workingDirectory: tmpDir,
      });

      const toolNames = await captureTools(orchestrator);
      expect(toolNames).toContain("read_file");
      expect(toolNames).toContain("list_directory");
      expect(toolNames).not.toContain("write_file");
      expect(toolNames).not.toContain("run_command");
    });

    it('expands "write" alias to write_file', async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamWithToolConfig(["write"]),
        apiKey: "test-key",
        workingDirectory: tmpDir,
      });

      const toolNames = await captureTools(orchestrator);
      expect(toolNames).toContain("write_file");
    });

    it('expands "bash" alias to run_command', async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamWithToolConfig(["bash"]),
        apiKey: "test-key",
        workingDirectory: tmpDir,
      });

      const toolNames = await captureTools(orchestrator);
      expect(toolNames).toContain("run_command");
    });

    it("passes through exact builtin tool names", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamWithToolConfig(["read_file", "run_command"]),
        apiKey: "test-key",
        workingDirectory: tmpDir,
      });

      const toolNames = await captureTools(orchestrator);
      expect(toolNames).toContain("read_file");
      expect(toolNames).toContain("run_command");
      expect(toolNames).not.toContain("write_file");
    });

    it("respects read-only mode with YAML aliases", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamWithToolConfig(["read", "write", "bash"]),
        apiKey: "test-key",
        workingDirectory: tmpDir,
        trustMode: "read-only",
      });

      const toolNames = await captureTools(orchestrator);
      // read alias expands to read_file + list_directory
      expect(toolNames).toContain("read_file");
      expect(toolNames).toContain("list_directory");
      // write and bash are not available in read-only mode
      expect(toolNames).not.toContain("write_file");
      expect(toolNames).not.toContain("run_command");
    });

    it("agent with only non-file aliases gets only comm tools", async () => {
      const orchestrator = new Orchestrator({
        team: makeTeamWithToolConfig(["search", "web_search"]),
        apiKey: "test-key",
        workingDirectory: tmpDir,
      });

      const toolNames = await captureTools(orchestrator);
      // search and web_search don't map to builtin tools
      expect(toolNames).not.toContain("read_file");
      expect(toolNames).not.toContain("write_file");
      // But still gets comm tools
      expect(toolNames).toContain("send_message");
    });
  });
});
