import type { AgentDefinition } from "../../src/agents/types.js";
import type { Task } from "../../src/tasks/types.js";
import type { TeamConfig, TeamMember } from "../../src/team/types.js";

/**
 * Create a valid AgentDefinition with sensible defaults.
 */
export function makeAgent(
  overrides: Partial<AgentDefinition> & { id?: string } = {},
): AgentDefinition {
  return {
    id: "agent-1",
    name: "Test Agent",
    role: {
      id: "role-dev",
      title: "Developer",
      domain: "engineering",
      category: "engineering",
      responsibilities: ["write code", "review PRs"],
      systemPrompt: "You are a developer agent.",
    },
    skills: [
      { name: "typescript", level: "senior", description: "TypeScript expertise" },
    ],
    personality: "Helpful and thorough",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet",
    ...overrides,
  };
}

/**
 * Create a valid Task with sensible defaults.
 */
export function makeTask(overrides: Partial<Task> = {}): Task {
  const now = new Date();
  return {
    id: "task-1",
    title: "Test Task",
    description: "A task for testing",
    status: "pending",
    createdBy: "user-1",
    dependencies: [],
    subtasks: [],
    priority: "medium",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/**
 * Create a valid TeamMember with sensible defaults.
 */
export function makeMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    agent: makeAgent({ id: "member-1", name: "Team Member" }),
    status: "idle",
    ...overrides,
  };
}

/**
 * Create a valid TeamConfig with a manager and one member.
 */
export function makeTeam(overrides: Partial<TeamConfig> = {}): TeamConfig {
  const now = new Date();
  return {
    id: "team-1",
    name: "Test Team",
    description: "A team for testing",
    manager: makeAgent({ id: "manager-1", name: "Team Manager" }),
    members: [makeMember()],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
