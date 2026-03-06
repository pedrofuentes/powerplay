import { nanoid } from "nanoid";
import {
  type Task,
  type TaskEvent,
  type TaskStatus,
  type TokenCount,
  type CreateTaskInput,
  TaskSchema,
  CreateTaskInputSchema,
} from "./types.js";
import { TaskNotFoundError, InvalidTransitionError } from "../errors.js";

// ── Valid state transitions ──────────────────────────────────────────────────

const VALID_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  pending: ["planned", "rejected"],
  planned: ["approved", "rejected"],
  approved: ["in_progress", "rejected"],
  in_progress: ["review", "completed", "rejected", "approved"],
  review: ["completed", "in_progress", "rejected"],
  rejected: ["pending"],
  completed: [],
};

// ── TaskBoard ────────────────────────────────────────────────────────────────

/**
 * In-memory task state machine with event-driven notifications.
 * Enforces valid state transitions, dependency constraints, and cycle detection.
 * @public
 */
export class TaskBoard {
  private tasks: Map<string, Task> = new Map();
  private listeners: Set<(event: TaskEvent) => void> = new Set();

  createTask(input: CreateTaskInput): Task {
    const validated = CreateTaskInputSchema.parse(input);

    const now = new Date();
    const task = TaskSchema.parse({
      id: nanoid(),
      title: validated.title,
      description: validated.description,
      status: validated.status ?? "pending",
      assignee: validated.assignee,
      createdBy: validated.createdBy,
      dependencies: validated.dependencies ?? [],
      subtasks: validated.subtasks ?? [],
      parentTask: validated.parentTask,
      plan: validated.plan,
      result: validated.result,
      priority: validated.priority,
      teamId: validated.teamId,
      createdAt: now,
      updatedAt: now,
    });

    this.tasks.set(task.id, task);
    this.emit({ type: "created", task, timestamp: new Date() });
    return task;
  }

  getTask(id: string): Task | undefined {
    return this.tasks.get(id);
  }

  getTaskOrThrow(id: string): Task {
    const task = this.tasks.get(id);
    if (!task) throw new TaskNotFoundError(id);
    return task;
  }

  listTasks(filter?: {
    status?: TaskStatus;
    assignee?: string;
    parentTask?: string;
    teamId?: string;
  }): Task[] {
    let result = Array.from(this.tasks.values());

    if (filter?.status) {
      result = result.filter((t) => t.status === filter.status);
    }
    if (filter?.assignee) {
      result = result.filter((t) => t.assignee === filter.assignee);
    }
    if (filter?.parentTask !== undefined) {
      result = result.filter((t) => t.parentTask === filter.parentTask);
    }
    if (filter?.teamId) {
      result = result.filter((t) => t.teamId === filter.teamId);
    }

    return result.sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
  }

  updateTask(id: string, updates: Partial<Omit<Task, "id" | "createdAt">>): Task {
    const existing = this.getTaskOrThrow(id);

    // If status is being changed, validate the transition
    if (updates.status && updates.status !== existing.status) {
      this.validateTransition(existing.status, updates.status);
    }

    const updated = TaskSchema.parse({
      ...existing,
      ...updates,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "updated",
      taskId: id,
      updates,
      timestamp: new Date(),
    });
    return updated;
  }

  /**
   * Transitions a task to a new status, validating the transition and dependency constraints.
   * @param id - Task ID
   * @param newStatus - Target status
   * @returns The updated task
   * @public
   */
  transition(id: string, newStatus: TaskStatus): Task {
    const existing = this.getTaskOrThrow(id);
    this.validateTransition(existing.status, newStatus);

    // Validate dependencies are satisfied before starting execution
    if (newStatus === "in_progress" && existing.dependencies.length > 0) {
      const unfinished = existing.dependencies.filter((depId) => {
        const dep = this.tasks.get(depId);
        return !dep || dep.status !== "completed";
      });
      if (unfinished.length > 0) {
        throw new Error(
          `Cannot start task "${id}": unfinished dependencies: ${unfinished.join(", ")}`,
        );
      }
    }

    const from = existing.status;
    const updated = TaskSchema.parse({
      ...existing,
      status: newStatus,
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "status_changed",
      taskId: id,
      from,
      to: newStatus,
      timestamp: new Date(),
    });
    return updated;
  }

  assignTask(id: string, agentId: string): Task {
    const existing = this.getTaskOrThrow(id);

    const updated = TaskSchema.parse({
      ...existing,
      assignee: agentId,
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "assigned",
      taskId: id,
      agentId,
      timestamp: new Date(),
    });
    return updated;
  }

  submitPlan(id: string, plan: string): Task {
    const existing = this.getTaskOrThrow(id);
    this.validateTransition(existing.status, "planned");

    const updated = TaskSchema.parse({
      ...existing,
      plan,
      status: "planned",
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "plan_submitted",
      taskId: id,
      plan,
      timestamp: new Date(),
    });
    return updated;
  }

  approve(id: string): Task {
    const existing = this.getTaskOrThrow(id);
    this.validateTransition(existing.status, "approved");

    const updated = TaskSchema.parse({
      ...existing,
      status: "approved",
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "approved",
      taskId: id,
      timestamp: new Date(),
    });
    return updated;
  }

  reject(id: string, reason: string): Task {
    const existing = this.getTaskOrThrow(id);
    this.validateTransition(existing.status, "rejected");

    const updated = TaskSchema.parse({
      ...existing,
      status: "rejected",
      result: reason,
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "rejected",
      taskId: id,
      reason,
      timestamp: new Date(),
    });
    return updated;
  }

  complete(id: string, result: string, tokenUsage?: TokenCount): Task {
    const existing = this.getTaskOrThrow(id);
    this.validateTransition(existing.status, "completed");

    const updated = TaskSchema.parse({
      ...existing,
      status: "completed",
      result,
      tokenUsage: tokenUsage ?? existing.tokenUsage,
      updatedAt: new Date(),
    });

    this.tasks.set(id, updated);
    this.emit({
      type: "completed",
      taskId: id,
      result,
      timestamp: new Date(),
    });
    return updated;
  }

  addDependency(taskId: string, dependsOnId: string): void {
    const task = this.getTaskOrThrow(taskId);
    // Verify the dependency task exists
    this.getTaskOrThrow(dependsOnId);

    if (task.status === "completed" || task.status === "rejected") {
      throw new Error(`Cannot add dependency to task "${taskId}": task is ${task.status}`);
    }

    if (this.wouldCreateCycle(taskId, dependsOnId)) {
      throw new Error(
        `Cannot add dependency: ${taskId} → ${dependsOnId} would create a circular dependency`,
      );
    }

    if (!task.dependencies.includes(dependsOnId)) {
      const updated = TaskSchema.parse({
        ...task,
        dependencies: [...task.dependencies, dependsOnId],
        updatedAt: new Date(),
      });
      this.tasks.set(taskId, updated);
      this.emit({
        type: "updated",
        taskId,
        updates: { dependencies: updated.dependencies },
        timestamp: new Date(),
      });
    }
  }

  getBlockedTasks(): Task[] {
    return Array.from(this.tasks.values()).filter((task) => {
      if (task.dependencies.length === 0) return false;
      return task.dependencies.some((depId) => {
        const dep = this.tasks.get(depId);
        return !dep || dep.status !== "completed";
      });
    });
  }

  /**
   * Returns tasks that directly depend on the given task ID.
   * @param taskId - The task ID to find dependents for
   * @returns Tasks whose dependencies array includes taskId
   * @public
   */
  getDependentTasks(taskId: string): Task[] {
    return Array.from(this.tasks.values()).filter((task) => task.dependencies.includes(taskId));
  }

  /**
   * Rejects a task and transitively cascade-rejects all dependent tasks.
   * Skips tasks that are already completed or rejected.
   * @param taskId - The root task to reject
   * @param reason - The rejection reason for the root task
   * @returns All tasks that were rejected (root + cascaded)
   * @public
   */
  rejectWithCascade(taskId: string, reason: string): Task[] {
    const rejected: Task[] = [];

    const cascade = (id: string, cascadeReason: string): void => {
      const task = this.getTask(id);
      if (!task || task.status === "completed" || task.status === "rejected") return;

      const rejectedTask = this.reject(id, cascadeReason);
      rejected.push(rejectedTask);

      // Cascade to all direct dependents
      const dependents = this.getDependentTasks(id);
      for (const dep of dependents) {
        cascade(dep.id, `Blocked by failed dependency: ${id}`);
      }
    };

    cascade(taskId, reason);
    return rejected;
  }

  /**
   * Returns approved tasks whose dependencies are all completed (ready for execution).
   * @returns Tasks that can be immediately executed
   * @public
   */
  getReadyTasks(): Task[] {
    return Array.from(this.tasks.values()).filter((task) => {
      if (task.status !== "approved") return false;
      if (task.dependencies.length === 0) return true;
      return task.dependencies.every((depId) => {
        const dep = this.tasks.get(depId);
        return dep && dep.status === "completed";
      });
    });
  }

  subscribe(listener: (event: TaskEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: TaskEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  clear(): void {
    this.tasks.clear();
  }

  clearByTeam(teamId: string): void {
    for (const [id, task] of this.tasks) {
      if (task.teamId === teamId) {
        this.tasks.delete(id);
      }
    }
  }

  /**
   * Import a task directly into the board without validation or events.
   * Used to restore tasks from persistence.
   */
  importTask(task: Task): void {
    this.tasks.set(task.id, TaskSchema.parse(task));
  }

  get size(): number {
    return this.tasks.size;
  }

  private wouldCreateCycle(taskId: string, newDepId: string): boolean {
    const visited = new Set<string>();
    const stack = [newDepId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === taskId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      const task = this.tasks.get(current);
      if (task?.dependencies) {
        stack.push(...task.dependencies);
      }
    }
    return false;
  }

  private validateTransition(from: TaskStatus, to: TaskStatus): void {
    const allowed = VALID_TRANSITIONS[from];
    if (!allowed.includes(to)) {
      throw new InvalidTransitionError(from, to);
    }
  }
}
