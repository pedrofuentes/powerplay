import type { TeamConfig } from "@powerplay/core";
import type { AgentDefinition } from "@powerplay/core";

// Palette of chalk-compatible color names for deterministic agent coloring
const COLOR_PALETTE = [
  "cyan",
  "magenta",
  "yellow",
  "green",
  "blue",
  "red",
  "white",
  "gray",
] as const;

/**
 * Resolve an agent ID to a human-readable display string.
 * Format depends on the team's naming strategy.
 */
export function resolveAgentDisplay(agentId: string, team: TeamConfig): string {
  if (!agentId) return "unassigned";

  const agent = findAgentById(agentId, team);
  if (!agent) return agentId.slice(0, 8);

  const strategy = team.namingStrategy ?? "role-title";

  if (strategy === "role-title") {
    // If name matches role title, show just the title (no redundancy)
    if (agent.name === agent.role.title) {
      return agent.role.title;
    }
    // Otherwise show role title with name as context
    return `${agent.role.title} (${agent.name})`;
  }

  // For all other strategies (phonetic, celestial, numbered, custom):
  // name is primary, role title is context
  if (agent.name === agent.role.title) {
    return `${agent.name} (${agent.role.title})`;
  }
  return `${agent.name} (${agent.role.title})`;
}

/**
 * Find an agent in a team by flexible query (name, role.id, role.title, or raw ID).
 * Searches manager and all members. Case-insensitive for text matching.
 */
export function findAgent(team: TeamConfig, query: string): AgentDefinition | undefined {
  if (!query) return undefined;

  const q = query.toLowerCase();

  // Special keyword: "manager"
  if (q === "manager") return team.manager;

  // Search all agents (manager + members)
  const allAgents = findAllAgents(team);

  // Match by name, role.id, role.title, or raw ID
  return allAgents.find(
    (a) =>
      a.name.toLowerCase() === q ||
      a.role.id.toLowerCase() === q ||
      a.role.title.toLowerCase() === q ||
      a.id === query,
  );
}

/**
 * Get all agents in a team (manager + all members).
 */
export function findAllAgents(team: TeamConfig): AgentDefinition[] {
  return [team.manager, ...team.members.map((m) => m.agent)];
}

/**
 * Deterministic color assignment for an agent based on role title.
 * Returns a chalk color name string.
 */
export function agentColor(roleTitle: string): string {
  let hash = 0;
  for (let i = 0; i < roleTitle.length; i++) {
    hash = (hash * 31 + roleTitle.charCodeAt(i)) | 0;
  }
  return COLOR_PALETTE[Math.abs(hash) % COLOR_PALETTE.length];
}

// ── Internal ──────────────────────────────────────────────────────────────

function findAgentById(agentId: string, team: TeamConfig): AgentDefinition | undefined {
  if (team.manager.id === agentId) return team.manager;
  const member = team.members.find((m) => m.agent.id === agentId);
  return member?.agent;
}
