import { nanoid } from "nanoid";
import type { AgentDefinition } from "../agents/types.js";
import {
  TeamConfigSchema,
  TeamMemberSchema,
  type MemberStatus,
  type TeamConfig,
  type TeamMember,
} from "./types.js";

export class TeamBuilder {
  private name: string = "";
  private description: string = "";
  private leader?: AgentDefinition;
  private members: TeamMember[] = [];

  setName(name: string): this {
    this.name = name;
    return this;
  }

  setDescription(desc: string): this {
    this.description = desc;
    return this;
  }

  setLeader(agent: AgentDefinition): this {
    this.leader = agent;
    return this;
  }

  addMember(agent: AgentDefinition, status?: MemberStatus): this {
    const duplicate = this.members.find((m) => m.agent.id === agent.id);
    if (duplicate) {
      throw new Error(`Member with agent id "${agent.id}" already exists in the team`);
    }
    if (this.leader && this.leader.id === agent.id) {
      throw new Error(`Agent "${agent.id}" is already the team leader`);
    }
    const member = TeamMemberSchema.parse({
      agent,
      status: status ?? "idle",
    });
    this.members.push(member);
    return this;
  }

  removeMember(agentId: string): this {
    const idx = this.members.findIndex((m) => m.agent.id === agentId);
    if (idx === -1) {
      throw new Error(`Member with agent id "${agentId}" not found`);
    }
    this.members.splice(idx, 1);
    return this;
  }

  build(): TeamConfig {
    if (!this.leader) {
      throw new Error("Team must have a leader");
    }
    if (!this.name) {
      throw new Error("Team must have a name");
    }

    const now = new Date();
    const config = TeamConfigSchema.parse({
      id: nanoid(),
      name: this.name,
      description: this.description,
      leader: this.leader,
      members: this.members,
      createdAt: now,
      updatedAt: now,
    });

    return config;
  }

  static fromAgents(
    name: string,
    description: string,
    leader: AgentDefinition,
    members: AgentDefinition[],
  ): TeamConfig {
    const builder = new TeamBuilder();
    builder.setName(name).setDescription(description).setLeader(leader);

    for (const agent of members) {
      builder.addMember(agent);
    }

    return builder.build();
  }
}
