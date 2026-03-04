import type { TeamConfig } from "../team/types.js";
import { DuplicateTeamNameError } from "../errors.js";
import { JsonStore } from "./store.js";

export class TeamStore {
  private store: JsonStore<TeamConfig>;

  constructor(basePath?: string) {
    this.store = new JsonStore<TeamConfig>("teams", basePath);
  }

  save(team: TeamConfig): void {
    const conflict = this.store
      .list()
      .find((t) => t.name.toLowerCase() === team.name.toLowerCase() && t.id !== team.id);
    if (conflict) {
      throw new DuplicateTeamNameError(team.name, conflict.name);
    }
    this.store.save(team);
  }

  get(id: string): TeamConfig | null {
    return this.store.get(id);
  }

  list(): TeamConfig[] {
    return this.store.list();
  }

  findByName(name: string): TeamConfig | null {
    const teams = this.store.list();
    return teams.find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? null;
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  exists(id: string): boolean {
    return this.store.exists(id);
  }

  clear(): void {
    this.store.clear();
  }
}
