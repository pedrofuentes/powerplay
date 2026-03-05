import type { Task, TaskStatus } from "../tasks/types.js";
import { JsonStore } from "./store.js";

export class TaskStore {
  private store: JsonStore<Task>;

  constructor(basePath?: string) {
    this.store = new JsonStore<Task>("tasks", basePath);
  }

  save(task: Task): void {
    this.store.save(task);
  }

  get(id: string, options?: { forceRefresh?: boolean }): Task | null {
    return this.store.get(id, options);
  }

  /**
   * Find a task by ID prefix. Returns the task if exactly one matches.
   * Returns null if no match. Throws if the prefix is ambiguous (multiple matches).
   */
  findByPrefix(prefix: string): Task | null {
    if (!prefix) return null;
    // Exact match first
    const exact = this.store.get(prefix);
    if (exact) return exact;
    // Prefix search
    const matches = this.store.list().filter((t) => t.id.startsWith(prefix));
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];
    throw new Error(
      `Ambiguous task ID prefix "${prefix}" matches ${matches.length} tasks: ${matches.map((t) => t.id).join(", ")}`,
    );
  }

  list(): Task[] {
    return this.store.list();
  }

  listByStatus(status: TaskStatus): Task[] {
    return this.store.list().filter((t) => t.status === status);
  }

  listByAssignee(assignee: string): Task[] {
    return this.store.list().filter((t) => t.assignee === assignee);
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  listByTeam(teamId: string): Task[] {
    return this.store
      .list()
      .filter((t) => t.teamId === teamId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }

  clearByTeam(teamId: string): void {
    const tasks = this.store.list().filter((t) => t.teamId === teamId);
    for (const task of tasks) {
      this.store.delete(task.id);
    }
  }

  clear(): void {
    this.store.clear();
  }
}
