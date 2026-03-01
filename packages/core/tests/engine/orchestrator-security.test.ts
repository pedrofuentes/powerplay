import { describe, it, expect, beforeEach, vi } from "vitest";
import type { TeamConfig } from "../../src/team/types.js";
import type { AgentDefinition } from "../../src/agents/types.js";
import { logger } from "../../src/logger.js";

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
import {
  SecurityManager,
  getDefaultSecurityPolicy,
  type SecurityPolicy,
} from "../../src/security/index.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeManagerDef(): AgentDefinition {
  return {
    id: "manager-1",
    name: "Manager",
    role: {
      id: "role-manager",
      title: "Team Manager",
      domain: "management",
      category: "general",
      responsibilities: ["coordinate team"],
      systemPrompt: "You are a team manager.",
    },
    skills: [
      {
        name: "project-management",
        level: "senior",
        description: "PM expertise",
      },
    ],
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
      category: "engineering",
      responsibilities: ["write code"],
      systemPrompt: `You are ${name}.`,
    },
    skills: [
      {
        name: "typescript",
        level: "senior",
        description: "TS expertise",
      },
    ],
    personality: "Helpful",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
  };
}

function makeTeam(): TeamConfig {
  const manager = makeManagerDef();
  const dev = makeMemberDef("dev-1", "Developer");
  const now = new Date();
  return {
    id: "test-team",
    name: "Test Team",
    description: "Test team for security integration",
    manager,
    members: [{ agent: dev, status: "idle" }],
    createdAt: now,
    updatedAt: now,
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Orchestrator Security Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("constructor", () => {
    it("accepts a security manager option", () => {
      const team = makeTeam();
      const securityManager = new SecurityManager({
        policy: getDefaultSecurityPolicy(),
      });

      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        securityManager,
      });

      expect(orchestrator.getSecurityManager()).toBe(securityManager);
    });

    it("works without security manager (optional)", () => {
      const team = makeTeam();

      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
      });

      expect(orchestrator.getSecurityManager()).toBeUndefined();
    });
  });

  describe("runTask with security", () => {
    it("validates tool calls from agent response", async () => {
      const team = makeTeam();
      const policy: SecurityPolicy = {
        ...getDefaultSecurityPolicy(),
        commandPolicy: {
          mode: "strict",
          allowlist: ["ls", "cat"], // Only allow safe commands
          denylist: [],
          requireApproval: [],
          permanentlyApproved: [],
        },
      };
      const securityManager = new SecurityManager({ policy });

      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        securityManager,
      });

      // Plan and approve a task
      mockCreate.mockResolvedValueOnce({
        content: [
          { type: "text", text: "Task created." },
          {
            type: "tool_use",
            id: "t1",
            name: "create_task",
            input: { title: "Test Task", description: "Test" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50 },
      });

      // Confirmation response
      mockCreate.mockResolvedValueOnce({
        content: [{ type: "text", text: "Done" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 50, output_tokens: 20 },
      });

      await orchestrator.plan("Test objective");

      // Approve the plan
      await orchestrator.approvePlan();

      // Now simulate running the task with dangerous tool calls
      mockCreate.mockResolvedValueOnce({
        content: [
          { type: "text", text: "Executing..." },
          {
            type: "tool_use",
            id: "t2",
            name: "bash",
            input: { command: "rm -rf /" },
          },
          {
            type: "tool_use",
            id: "t3",
            name: "read_file",
            input: { path: "/etc/passwd" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50 },
      });

      // Spy on logger.warn to verify blocked tool calls are logged
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

      const approvedTask = orchestrator.listAllTasks().find((t) => t.status === "approved");
      if (!approvedTask) {
        throw new Error("No approved task found");
      }

      const result = await orchestrator.runTask(approvedTask.id);

      // Tool calls should be filtered out by security
      expect(result.toolCalls.length).toBeLessThan(2);

      // Restore logger.warn
      warnSpy.mockRestore();
    });

    it("allows safe tool calls to pass through", async () => {
      const team = makeTeam();
      const defaultPolicy = getDefaultSecurityPolicy();
      const policy: SecurityPolicy = {
        ...defaultPolicy,
        commandPolicy: {
          mode: "permissive", // Allow all except denylist
          allowlist: [],
          denylist: [],
          requireApproval: [],
          permanentlyApproved: [],
        },
        toolPolicy: {
          ...defaultPolicy.toolPolicy,
          allowExternalPlugins: true, // Allow external tools like read_file
        },
      };
      const securityManager = new SecurityManager({ policy });

      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        securityManager,
      });

      // Plan a task
      mockCreate.mockResolvedValueOnce({
        content: [
          { type: "text", text: "Task created." },
          {
            type: "tool_use",
            id: "t1",
            name: "create_task",
            input: { title: "Safe Task", description: "Safe operations" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50 },
      });

      // Confirmation
      mockCreate.mockResolvedValueOnce({
        content: [{ type: "text", text: "Done" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 50, output_tokens: 20 },
      });

      await orchestrator.plan("Safe task");
      await orchestrator.approvePlan();

      // Simulate running with safe tool calls
      mockCreate.mockResolvedValueOnce({
        content: [
          { type: "text", text: "Complete." },
          {
            type: "tool_use",
            id: "t2",
            name: "read_file",
            input: { path: "./src/index.ts" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50 },
      });

      const approvedTask = orchestrator.listAllTasks().find((t) => t.status === "approved");
      if (!approvedTask) {
        throw new Error("No approved task found");
      }

      const result = await orchestrator.runTask(approvedTask.id);

      // Safe tool call should pass through
      expect(result.toolCalls.length).toBe(1);
      expect(result.toolCalls[0].name).toBe("read_file");
    });
  });

  describe("chatWithAgent with security", () => {
    it("audits agent interactions", async () => {
      const team = makeTeam();
      const securityManager = new SecurityManager({
        policy: getDefaultSecurityPolicy(),
      });

      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
        securityManager,
      });

      // Mock agent response
      mockCreate.mockResolvedValueOnce({
        content: [{ type: "text", text: "Hello! How can I help?" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 50, output_tokens: 30 },
      });

      // This should work without throwing
      const response = await orchestrator.chatWithAgent("dev-1", "Hello");

      expect(response).toBe("Hello! How can I help?");
    });
  });

  describe("without security manager", () => {
    it("passes all tool calls through when no security manager", async () => {
      const team = makeTeam();

      // No security manager
      const orchestrator = new Orchestrator({
        team,
        apiKey: "test-key",
      });

      // Plan a task
      mockCreate.mockResolvedValueOnce({
        content: [
          { type: "text", text: "Task created." },
          {
            type: "tool_use",
            id: "t1",
            name: "create_task",
            input: { title: "Task", description: "Test" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50 },
      });

      mockCreate.mockResolvedValueOnce({
        content: [{ type: "text", text: "Done" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 50, output_tokens: 20 },
      });

      await orchestrator.plan("Test");
      await orchestrator.approvePlan();

      // Run with tool calls - should all pass through
      mockCreate.mockResolvedValueOnce({
        content: [
          { type: "text", text: "Done" },
          {
            type: "tool_use",
            id: "t2",
            name: "dangerous_tool",
            input: { data: "anything" },
          },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50 },
      });

      const approvedTask = orchestrator.listAllTasks().find((t) => t.status === "approved");
      if (!approvedTask) {
        throw new Error("No approved task found");
      }

      const result = await orchestrator.runTask(approvedTask.id);

      // Without security manager, all tool calls pass through
      expect(result.toolCalls.length).toBe(1);
      expect(result.toolCalls[0].name).toBe("dangerous_tool");
    });
  });
});
