import { nanoid } from "nanoid";
import { AgentDefinition, AgentDefinitionSchema, type RoleCategory } from "./types.js";
import { AgentNotFoundError, ValidationError } from "../errors.js";

export class AgentRegistry {
  private agents: Map<string, AgentDefinition> = new Map();

  add(agent: Omit<AgentDefinition, "id"> & { id?: string }): AgentDefinition {
    const validated = AgentDefinitionSchema.parse({
      ...agent,
      id: agent.id || nanoid(),
    });
    if (this.agents.has(validated.id)) {
      throw new ValidationError(`Agent with id "${validated.id}" already exists`);
    }
    this.agents.set(validated.id, validated);
    return validated;
  }

  get(id: string): AgentDefinition | undefined {
    return this.agents.get(id);
  }

  getOrThrow(id: string): AgentDefinition {
    const agent = this.agents.get(id);
    if (!agent) throw new AgentNotFoundError(id);
    return agent;
  }

  list(): AgentDefinition[] {
    return Array.from(this.agents.values());
  }

  findByRole(roleId: string): AgentDefinition[] {
    return this.list().filter((a) => a.role.id === roleId);
  }

  findByDomain(domain: string): AgentDefinition[] {
    return this.list().filter((a) => a.role.domain === domain);
  }

  findBySkill(skillName: string): AgentDefinition[] {
    return this.list().filter((a) => a.skills.some((s) => s.name === skillName));
  }

  findByCategory(category: RoleCategory): AgentDefinition[] {
    return this.list().filter((a) => a.role.category === category);
  }

  update(id: string, updates: Partial<Omit<AgentDefinition, "id">>): AgentDefinition {
    const existing = this.getOrThrow(id);
    const updated = AgentDefinitionSchema.parse({ ...existing, ...updates, id });
    this.agents.set(id, updated);
    return updated;
  }

  remove(id: string): boolean {
    return this.agents.delete(id);
  }

  clear(): void {
    this.agents.clear();
  }

  get size(): number {
    return this.agents.size;
  }
}
