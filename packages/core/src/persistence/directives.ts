import { JsonStore } from "./store.js";

export interface Directive {
  id: string;
  teamId: string;
  content: string;
  createdAt: string;
}

export class DirectiveStore {
  private store: JsonStore<Directive>;

  constructor(basePath?: string) {
    this.store = new JsonStore<Directive>("directives", basePath);
  }

  save(directive: Directive): void {
    this.store.save(directive);
  }

  get(id: string): Directive | null {
    return this.store.get(id);
  }

  list(): Directive[] {
    return this.store.list();
  }

  listByTeam(teamId: string): Directive[] {
    return this.store.list().filter((d) => d.teamId === teamId);
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  clear(): void {
    this.store.clear();
  }
}
