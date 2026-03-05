import { nanoid } from "nanoid";
import type { AgentDefinition } from "../agents/types.js";
import {
  TeamConfigSchema,
  TeamMemberSchema,
  type MemberStatus,
  type NamingStrategy,
  type TeamConfig,
  type TeamMember,
} from "./types.js";
import {
  DuplicateMemberError,
  MemberNotFoundError,
  MissingManagerError,
  MissingTeamNameError,
} from "../errors.js";

export class TeamBuilder {
  private name: string = "";
  private description: string = "";
  private manager?: AgentDefinition;
  private members: TeamMember[] = [];
  private namingStrategy: NamingStrategy = "role-title";

  setName(name: string): this {
    this.name = name;
    return this;
  }

  setDescription(desc: string): this {
    this.description = desc;
    return this;
  }

  setManager(agent: AgentDefinition): this {
    this.manager = agent;
    return this;
  }

  setNamingStrategy(strategy: NamingStrategy): this {
    this.namingStrategy = strategy;
    return this;
  }

  addMember(agent: AgentDefinition, status?: MemberStatus): this {
    const duplicate = this.members.find((m) => m.agent.id === agent.id);
    if (duplicate) {
      throw new DuplicateMemberError(agent.id, "exists");
    }
    if (this.manager && this.manager.id === agent.id) {
      throw new DuplicateMemberError(agent.id, "is-manager");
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
      throw new MemberNotFoundError(agentId);
    }
    this.members.splice(idx, 1);
    return this;
  }

  build(): TeamConfig {
    if (!this.manager) {
      throw new MissingManagerError();
    }
    if (!this.name) {
      throw new MissingTeamNameError();
    }

    const now = new Date();
    const config = TeamConfigSchema.parse({
      id: nanoid(),
      name: this.name,
      description: this.description,
      manager: this.manager,
      members: this.members,
      namingStrategy: this.namingStrategy,
      createdAt: now,
      updatedAt: now,
    });

    return config;
  }

  static fromAgents(
    name: string,
    description: string,
    manager: AgentDefinition,
    members: AgentDefinition[],
  ): TeamConfig {
    const builder = new TeamBuilder();
    builder.setName(name).setDescription(description).setManager(manager);

    for (const agent of members) {
      builder.addMember(agent);
    }

    return builder.build();
  }
}
