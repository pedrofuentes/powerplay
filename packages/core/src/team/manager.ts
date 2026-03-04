import { nanoid } from "nanoid";
import type { AgentDefinition } from "../agents/types.js";
import {
  TeamConfigSchema,
  TeamMemberSchema,
  type CreateTeamInput,
  type MemberStatus,
  type TeamConfig,
} from "./types.js";
import {
  TeamNotFoundError,
  DuplicateMemberError,
  MemberNotFoundError,
  DuplicateTeamNameError,
} from "../errors.js";

export class TeamManager {
  private teams: Map<string, TeamConfig> = new Map();

  createTeam(input: CreateTeamInput): TeamConfig {
    const now = new Date();
    const config = TeamConfigSchema.parse({
      ...input,
      id: nanoid(),
      createdAt: now,
      updatedAt: now,
    });
    const existing = this.findTeamByName(config.name);
    if (existing) {
      throw new DuplicateTeamNameError(config.name, existing.name);
    }
    this.teams.set(config.id, config);
    return config;
  }

  getTeam(id: string): TeamConfig | undefined {
    return this.teams.get(id);
  }

  getTeamOrThrow(id: string): TeamConfig {
    const team = this.teams.get(id);
    if (!team) {
      throw new TeamNotFoundError(id);
    }
    return team;
  }

  listTeams(): TeamConfig[] {
    return Array.from(this.teams.values());
  }

  findTeamByName(name: string): TeamConfig | undefined {
    return this.listTeams().find((t) => t.name.toLowerCase() === name.toLowerCase());
  }

  updateTeam(
    id: string,
    updates: Partial<Omit<TeamConfig, "id" | "createdAt" | "updatedAt">>,
  ): TeamConfig {
    const existing = this.getTeamOrThrow(id);
    const updated = TeamConfigSchema.parse({
      ...existing,
      ...updates,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    });
    if (updated.name.toLowerCase() !== existing.name.toLowerCase()) {
      const conflict = this.findTeamByName(updated.name);
      if (conflict) {
        throw new DuplicateTeamNameError(updated.name, conflict.name);
      }
    }
    this.teams.set(id, updated);
    return updated;
  }

  addMember(teamId: string, agent: AgentDefinition): TeamConfig {
    const team = this.getTeamOrThrow(teamId);
    const duplicate = team.members.find((m) => m.agent.id === agent.id);
    if (duplicate) {
      throw new DuplicateMemberError(agent.id, "exists", teamId);
    }
    if (team.manager.id === agent.id) {
      throw new DuplicateMemberError(agent.id, "is-manager", teamId);
    }
    const member = TeamMemberSchema.parse({ agent, status: "idle" });
    return this.updateTeam(teamId, {
      members: [...team.members, member],
    });
  }

  removeMember(teamId: string, agentId: string): TeamConfig {
    const team = this.getTeamOrThrow(teamId);
    const idx = team.members.findIndex((m) => m.agent.id === agentId);
    if (idx === -1) {
      throw new MemberNotFoundError(agentId, teamId);
    }
    const members = [...team.members];
    members.splice(idx, 1);
    return this.updateTeam(teamId, { members });
  }

  setMemberStatus(teamId: string, agentId: string, status: MemberStatus): TeamConfig {
    const team = this.getTeamOrThrow(teamId);
    const idx = team.members.findIndex((m) => m.agent.id === agentId);
    if (idx === -1) {
      throw new MemberNotFoundError(agentId, teamId);
    }
    const members = team.members.map((m) => (m.agent.id === agentId ? { ...m, status } : m));
    return this.updateTeam(teamId, { members });
  }

  setMemberTask(teamId: string, agentId: string, taskId: string | undefined): TeamConfig {
    const team = this.getTeamOrThrow(teamId);
    const idx = team.members.findIndex((m) => m.agent.id === agentId);
    if (idx === -1) {
      throw new MemberNotFoundError(agentId, teamId);
    }
    const members = team.members.map((m) =>
      m.agent.id === agentId ? { ...m, currentTask: taskId } : m,
    );
    return this.updateTeam(teamId, { members });
  }

  disbandTeam(id: string): boolean {
    if (!this.teams.has(id)) {
      throw new TeamNotFoundError(id);
    }
    return this.teams.delete(id);
  }

  clear(): void {
    this.teams.clear();
  }

  get size(): number {
    return this.teams.size;
  }
}
