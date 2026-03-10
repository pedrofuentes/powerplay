import { JsonStore } from "./store.js";
import { hasInjectionRisk } from "../security/prompt-security.js";
import { ValidationError } from "../errors.js";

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
    // Validate directive content length
    if (directive.content.length > 10_000) {
      throw new ValidationError(
        "Directive content exceeds maximum length of 10,000 characters",
        "content",
      );
    }

    // Check for obvious injection patterns
    const risk = hasInjectionRisk(directive.content);
    if (risk.risky) {
      throw new ValidationError(
        `Directive content contains suspected injection patterns: ${risk.patterns.join(", ")}`,
        "content",
      );
    }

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
