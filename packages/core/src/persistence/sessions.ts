import type { ConversationMessage } from "../engine/types.js";
import { JsonStore } from "./store.js";

export type SessionStatus = "active" | "paused" | "completed" | "aborted";
export type SessionPurpose = "chat" | "task";

export interface PersistedSession {
  id: string;
  agentId: string;
  teamId: string;
  messages: ConversationMessage[];
  summary?: string;
  totalTokensEstimate?: number;
  status: SessionStatus;
  /** Distinguishes chat sessions from task execution sessions. Undefined = task (backward compat). */
  purpose?: SessionPurpose;
  createdAt: Date;
  updatedAt: Date;
}

export class SessionStore {
  private store: JsonStore<PersistedSession>;

  constructor(basePath?: string) {
    this.store = new JsonStore<PersistedSession>("sessions", basePath);
  }

  save(session: PersistedSession): void {
    this.store.save(session);
  }

  get(id: string): PersistedSession | null {
    return this.store.get(id);
  }

  list(): PersistedSession[] {
    return this.store.list();
  }

  listByTeam(teamId: string): PersistedSession[] {
    return this.store.list().filter((s) => s.teamId === teamId);
  }

  listByAgent(agentId: string): PersistedSession[] {
    return this.store.list().filter((s) => s.agentId === agentId);
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  clear(): void {
    this.store.clear();
  }
}
