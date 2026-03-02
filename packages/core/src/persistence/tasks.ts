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

  get(id: string): Task | null {
    return this.store.get(id);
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
    return this.store.list().filter((t) => t.teamId === teamId);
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
