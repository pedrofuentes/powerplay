import { describe, it, expect, beforeEach, vi } from "vitest";
import { TaskBoard } from "../../src/tasks/board.js";
import type {
  Task,
  TaskEvent,
  TaskStatus,
  TaskPriority,
  CreateTaskInput,
} from "../../src/tasks/types.js";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Builds a minimal valid CreateTaskInput with optional overrides. */
function makeTaskInput(overrides: Partial<CreateTaskInput> = {}): CreateTaskInput {
  return {
    title: "Test Task",
    description: "A task for testing",
    createdBy: "user-1",
    ...overrides,
  };
}

/** Shorthand: creates a task on a board and returns it. */
function addTask(board: TaskBoard, overrides: Partial<CreateTaskInput> = {}): Task {
  return board.createTask(makeTaskInput(overrides));
}

/** Builds a complete Task object for importTask tests. */
function makeFullTask(overrides: Partial<Task> = {}): Task {
  const now = new Date();
  return {
    id: overrides.id ?? "import-task-1",
    title: overrides.title ?? "Imported Task",
    description: overrides.description ?? "A task imported from persistence",
    status: overrides.status ?? ("pending" as TaskStatus),
    assignee: overrides.assignee,
    createdBy: overrides.createdBy ?? "leader-1",
    dependencies: overrides.dependencies ?? [],
    subtasks: overrides.subtasks ?? [],
    parentTask: overrides.parentTask,
    plan: overrides.plan,
    result: overrides.result,
    priority: overrides.priority ?? ("medium" as TaskPriority),
    teamId: overrides.teamId,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}
// ── Tests ────────────────────────────────────────────────────────────────────

describe("TaskBoard", () => {
  let board: TaskBoard;

  beforeEach(() => {
    board = new TaskBoard();
  });

  // ── Creating tasks ────────────────────────────────────────────────────

  describe("createTask", () => {
    it("creates a task with auto-generated id and timestamps", () => {
      const task = addTask(board);
      expect(task.id).toBeDefined();
      expect(task.id.length).toBeGreaterThan(0);
      expect(task.title).toBe("Test Task");
      expect(task.description).toBe("A task for testing");
      expect(task.createdBy).toBe("user-1");
      expect(task.createdAt).toBeInstanceOf(Date);
      expect(task.updatedAt).toBeInstanceOf(Date);
      expect(board.size).toBe(1);
    });

    it("defaults status to 'pending'", () => {
      const task = addTask(board);
      expect(task.status).toBe("pending");
    });

    it("defaults dependencies to empty array", () => {
      const task = addTask(board);
      expect(task.dependencies).toEqual([]);
    });

    it("defaults subtasks to empty array", () => {
      const task = addTask(board);
      expect(task.subtasks).toEqual([]);
    });

    it("accepts all optional fields", () => {
      const task = addTask(board, {
        assignee: "agent-1",
        dependencies: ["dep-1", "dep-2"],
        subtasks: ["sub-1"],
        parentTask: "parent-1",
        plan: "Do the thing",
        result: "It was done",
        priority: "high",
        status: "planned",
      });
      expect(task.assignee).toBe("agent-1");
      expect(task.dependencies).toEqual(["dep-1", "dep-2"]);
      expect(task.subtasks).toEqual(["sub-1"]);
      expect(task.parentTask).toBe("parent-1");
      expect(task.plan).toBe("Do the thing");
      expect(task.result).toBe("It was done");
      expect(task.priority).toBe("high");
      expect(task.status).toBe("planned");
    });

    it("assigns unique ids to each task", () => {
      const t1 = addTask(board);
      const t2 = addTask(board, { title: "Second Task" });
      expect(t1.id).not.toBe(t2.id);
    });

    it("rejects a task with empty title", () => {
      expect(() => addTask(board, { title: "" })).toThrow();
    });

    it("rejects a task with empty createdBy", () => {
      expect(() => addTask(board, { createdBy: "" })).toThrow();
    });

    it("allows empty description", () => {
      const task = addTask(board, { description: "" });
      expect(task.description).toBe("");
    });

    it("handles very long text fields", () => {
      const longText = "x".repeat(50_000);
      const task = addTask(board, {
        title: "Long Task",
        description: longText,
      });
      expect(task.description).toBe(longText);
      expect(task.description.length).toBe(50_000);
    });
  });

  // ── Getting tasks ─────────────────────────────────────────────────────

  describe("getTask", () => {
    it("returns the task when found", () => {
      const created = addTask(board);
      const found = board.getTask(created.id);
      expect(found).toBeDefined();
      expect(found!.id).toBe(created.id);
    });

    it("returns undefined when not found", () => {
      expect(board.getTask("nonexistent")).toBeUndefined();
    });
  });

  describe("getTaskOrThrow", () => {
    it("returns the task when found", () => {
      const created = addTask(board);
      const found = board.getTaskOrThrow(created.id);
      expect(found.id).toBe(created.id);
    });

    it("throws when the task is not found", () => {
      expect(() => board.getTaskOrThrow("missing")).toThrow('Task "missing" not found');
    });
  });

  // ── Listing tasks ─────────────────────────────────────────────────────

  describe("listTasks", () => {
    it("returns an empty array when board is empty", () => {
      expect(board.listTasks()).toEqual([]);
    });

    it("returns all tasks when no filter is given", () => {
      addTask(board, { title: "A" });
      addTask(board, { title: "B" });
      addTask(board, { title: "C" });
      expect(board.listTasks()).toHaveLength(3);
    });

    it("filters by status", () => {
      addTask(board); // pending
      addTask(board, { status: "planned" });
      addTask(board, { status: "planned" });
      expect(board.listTasks({ status: "pending" })).toHaveLength(1);
      expect(board.listTasks({ status: "planned" })).toHaveLength(2);
      expect(board.listTasks({ status: "completed" })).toHaveLength(0);
    });

    it("filters by assignee", () => {
      addTask(board, { assignee: "agent-a" });
      addTask(board, { assignee: "agent-a" });
      addTask(board, { assignee: "agent-b" });
      addTask(board); // no assignee
      expect(board.listTasks({ assignee: "agent-a" })).toHaveLength(2);
      expect(board.listTasks({ assignee: "agent-b" })).toHaveLength(1);
      expect(board.listTasks({ assignee: "agent-c" })).toHaveLength(0);
    });

    it("filters by parentTask", () => {
      addTask(board, { parentTask: "parent-1" });
      addTask(board, { parentTask: "parent-1" });
      addTask(board, { parentTask: "parent-2" });
      addTask(board); // no parent
      expect(board.listTasks({ parentTask: "parent-1" })).toHaveLength(2);
      expect(board.listTasks({ parentTask: "parent-2" })).toHaveLength(1);
    });

    it("combines multiple filters", () => {
      addTask(board, { assignee: "agent-a", status: "planned" });
      addTask(board, { assignee: "agent-a" }); // pending
      addTask(board, { assignee: "agent-b", status: "planned" });
      expect(board.listTasks({ status: "planned", assignee: "agent-a" })).toHaveLength(1);
    });

    it("returns tasks sorted by createdAt ascending", () => {
      // Import tasks with explicit createdAt to control order
      board.importTask(
        makeFullTask({ id: "late", title: "Late", createdAt: new Date("2025-06-20T10:00:00Z") }),
      );
      board.importTask(
        makeFullTask({ id: "early", title: "Early", createdAt: new Date("2025-06-10T10:00:00Z") }),
      );
      board.importTask(
        makeFullTask({ id: "mid", title: "Mid", createdAt: new Date("2025-06-15T10:00:00Z") }),
      );

      const result = board.listTasks();
      expect(result.map((t) => t.id)).toEqual(["early", "mid", "late"]);
    });

    it("sorts tasks with identical createdAt deterministically by id", () => {
      const sameTime = new Date("2025-06-15T10:00:00Z");
      board.importTask(makeFullTask({ id: "z-task", createdAt: sameTime }));
      board.importTask(makeFullTask({ id: "a-task", createdAt: sameTime }));
      board.importTask(makeFullTask({ id: "m-task", createdAt: sameTime }));

      const result = board.listTasks();
      expect(result.map((t) => t.id)).toEqual(["a-task", "m-task", "z-task"]);
    });

    it("maintains sort order after filtering", () => {
      board.importTask(
        makeFullTask({ id: "c", assignee: "agent-a", createdAt: new Date("2025-06-20T10:00:00Z") }),
      );
      board.importTask(
        makeFullTask({ id: "a", assignee: "agent-a", createdAt: new Date("2025-06-10T10:00:00Z") }),
      );
      board.importTask(
        makeFullTask({ id: "b", assignee: "agent-b", createdAt: new Date("2025-06-15T10:00:00Z") }),
      );

      const result = board.listTasks({ assignee: "agent-a" });
      expect(result.map((t) => t.id)).toEqual(["a", "c"]);
    });
  });

  // ── Status transitions ────────────────────────────────────────────────

  describe("transition", () => {
    // Valid transitions
    const validTransitions: [TaskStatus, TaskStatus][] = [
      ["pending", "planned"],
      ["pending", "rejected"],
      ["planned", "approved"],
      ["planned", "rejected"],
      ["approved", "in_progress"],
      ["approved", "rejected"],
      ["in_progress", "review"],
      ["in_progress", "completed"],
      ["in_progress", "rejected"],
      ["in_progress", "approved"],
      ["review", "completed"],
      ["review", "in_progress"],
      ["review", "rejected"],
      ["rejected", "pending"],
    ];

    for (const [from, to] of validTransitions) {
      it(`allows transition from "${from}" to "${to}"`, () => {
        const task = addTask(board, { status: from as CreateTaskInput["status"] });
        const updated = board.transition(task.id, to);
        expect(updated.status).toBe(to);
      });
    }

    // Invalid transitions
    const invalidTransitions: [TaskStatus, TaskStatus][] = [
      ["pending", "approved"],
      ["pending", "in_progress"],
      ["pending", "review"],
      ["pending", "completed"],
      ["planned", "pending"],
      ["planned", "in_progress"],
      ["planned", "review"],
      ["planned", "completed"],
      ["approved", "pending"],
      ["approved", "planned"],
      ["approved", "review"],
      ["approved", "completed"],
      ["in_progress", "pending"],
      ["in_progress", "planned"],
      ["review", "pending"],
      ["review", "planned"],
      ["review", "approved"],
      ["rejected", "planned"],
      ["rejected", "approved"],
      ["rejected", "in_progress"],
      ["rejected", "review"],
      ["rejected", "completed"],
      ["completed", "pending"],
      ["completed", "planned"],
      ["completed", "approved"],
      ["completed", "in_progress"],
      ["completed", "review"],
      ["completed", "rejected"],
    ];

    for (const [from, to] of invalidTransitions) {
      it(`rejects transition from "${from}" to "${to}"`, () => {
        const task = addTask(board, { status: from as CreateTaskInput["status"] });
        expect(() => board.transition(task.id, to)).toThrow(
          `Invalid transition from "${from}" to "${to}"`,
        );
      });
    }

    it("throws when trying to transition a non-existent task", () => {
      expect(() => board.transition("no-such-id", "planned")).toThrow(
        'Task "no-such-id" not found',
      );
    });

    it("updates the updatedAt timestamp on transition", () => {
      const task = addTask(board);
      const originalUpdatedAt = task.updatedAt;
      // Small delay to ensure timestamp difference
      const updated = board.transition(task.id, "planned");
      expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(originalUpdatedAt.getTime());
    });

    it("blocks transition to in_progress when dependencies are not completed", () => {
      const dep = addTask(board, { status: "approved" });
      const task = board.createTask({
        title: "Dependent task",
        description: "Depends on dep",
        createdBy: "manager",
        status: "approved",
        dependencies: [dep.id],
      });
      expect(() => board.transition(task.id, "in_progress")).toThrow("unfinished dependencies");
    });

    it("allows transition to in_progress when all dependencies are completed", () => {
      const dep = addTask(board, { status: "approved" });
      board.transition(dep.id, "in_progress");
      board.complete(dep.id, "done");

      const task = board.createTask({
        title: "Dependent task",
        description: "Depends on dep",
        createdBy: "manager",
        status: "approved",
        dependencies: [dep.id],
      });
      const updated = board.transition(task.id, "in_progress");
      expect(updated.status).toBe("in_progress");
    });
  });

  // ── Assigning tasks ───────────────────────────────────────────────────

  describe("assignTask", () => {
    it("assigns an agent to a task", () => {
      const task = addTask(board);
      const updated = board.assignTask(task.id, "agent-42");
      expect(updated.assignee).toBe("agent-42");
    });

    it("overwrites a previous assignment", () => {
      const task = addTask(board, { assignee: "agent-1" });
      const updated = board.assignTask(task.id, "agent-2");
      expect(updated.assignee).toBe("agent-2");
    });

    it("throws when assigning a non-existent task", () => {
      expect(() => board.assignTask("nope", "agent-1")).toThrow('Task "nope" not found');
    });

    it("updates the updatedAt timestamp", () => {
      const task = addTask(board);
      const updated = board.assignTask(task.id, "agent-1");
      expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(task.updatedAt.getTime());
    });
  });

  // ── Submitting plans ──────────────────────────────────────────────────

  describe("submitPlan", () => {
    it("submits a plan and transitions to planned", () => {
      const task = addTask(board); // pending
      const updated = board.submitPlan(task.id, "Step 1: Do X. Step 2: Do Y.");
      expect(updated.plan).toBe("Step 1: Do X. Step 2: Do Y.");
      expect(updated.status).toBe("planned");
    });

    it("throws when submitting plan from invalid status", () => {
      const task = addTask(board, { status: "approved" });
      expect(() => board.submitPlan(task.id, "some plan")).toThrow(
        'Invalid transition from "approved" to "planned"',
      );
    });

    it("throws for non-existent task", () => {
      expect(() => board.submitPlan("missing", "plan")).toThrow('Task "missing" not found');
    });
  });

  // ── Approve / reject workflow ─────────────────────────────────────────

  describe("approve", () => {
    it("transitions a planned task to approved", () => {
      const task = addTask(board, { status: "planned" });
      const approved = board.approve(task.id);
      expect(approved.status).toBe("approved");
    });

    it("throws when approving from invalid status", () => {
      const task = addTask(board); // pending
      expect(() => board.approve(task.id)).toThrow(
        'Invalid transition from "pending" to "approved"',
      );
    });

    it("throws for non-existent task", () => {
      expect(() => board.approve("ghost")).toThrow('Task "ghost" not found');
    });
  });

  describe("reject", () => {
    it("transitions a task to rejected with a reason", () => {
      const task = addTask(board, { status: "planned" });
      const rejected = board.reject(task.id, "Needs more detail");
      expect(rejected.status).toBe("rejected");
      expect(rejected.result).toBe("Needs more detail");
    });

    it("can reject from pending", () => {
      const task = addTask(board);
      const rejected = board.reject(task.id, "Not needed");
      expect(rejected.status).toBe("rejected");
    });

    it("can reject from approved", () => {
      const task = addTask(board, { status: "approved" });
      const rejected = board.reject(task.id, "Budget cut");
      expect(rejected.status).toBe("rejected");
    });

    it("can reject from in_progress", () => {
      const task = addTask(board, { status: "in_progress" });
      const rejected = board.reject(task.id, "Wrong approach");
      expect(rejected.status).toBe("rejected");
    });

    it("can reject from review", () => {
      const task = addTask(board, { status: "review" });
      const rejected = board.reject(task.id, "Quality issues");
      expect(rejected.status).toBe("rejected");
    });

    it("cannot reject a completed task", () => {
      const task = addTask(board, { status: "completed" });
      expect(() => board.reject(task.id, "Too late")).toThrow(
        'Invalid transition from "completed" to "rejected"',
      );
    });

    it("cannot reject an already rejected task", () => {
      const task = addTask(board, { status: "rejected" });
      expect(() => board.reject(task.id, "Double reject")).toThrow(
        'Invalid transition from "rejected" to "rejected"',
      );
    });

    it("throws for non-existent task", () => {
      expect(() => board.reject("missing", "reason")).toThrow('Task "missing" not found');
    });
  });

  // ── Completing tasks ──────────────────────────────────────────────────

  describe("complete", () => {
    it("completes a task with a result from in_progress", () => {
      const task = addTask(board, { status: "in_progress" });
      const completed = board.complete(task.id, "Feature implemented");
      expect(completed.status).toBe("completed");
      expect(completed.result).toBe("Feature implemented");
    });

    it("completes a task from review", () => {
      const task = addTask(board, { status: "review" });
      const completed = board.complete(task.id, "Review passed");
      expect(completed.status).toBe("completed");
    });

    it("throws when completing from invalid status", () => {
      const task = addTask(board); // pending
      expect(() => board.complete(task.id, "result")).toThrow(
        'Invalid transition from "pending" to "completed"',
      );
    });

    it("throws when completing an already completed task", () => {
      const task = addTask(board, { status: "completed" });
      expect(() => board.complete(task.id, "again")).toThrow(
        'Invalid transition from "completed" to "completed"',
      );
    });

    it("throws for non-existent task", () => {
      expect(() => board.complete("nope", "result")).toThrow('Task "nope" not found');
    });

    it("stores tokenUsage when provided", () => {
      const task = addTask(board, { status: "in_progress" });
      const completed = board.complete(task.id, "Done", { inputTokens: 500, outputTokens: 200 });
      expect(completed.tokenUsage).toEqual({ inputTokens: 500, outputTokens: 200 });
    });

    it("preserves existing tokenUsage when none provided", () => {
      const task = addTask(board, { status: "in_progress" });
      board.updateTask(task.id, { tokenUsage: { inputTokens: 100, outputTokens: 50 } });
      board.transition(task.id, "review");
      const completed = board.complete(task.id, "Done");
      expect(completed.tokenUsage).toEqual({ inputTokens: 100, outputTokens: 50 });
    });

    it("overrides existing tokenUsage when new value provided", () => {
      const task = addTask(board, { status: "in_progress" });
      board.updateTask(task.id, { tokenUsage: { inputTokens: 100, outputTokens: 50 } });
      board.transition(task.id, "review");
      const completed = board.complete(task.id, "Done", { inputTokens: 999, outputTokens: 888 });
      expect(completed.tokenUsage).toEqual({ inputTokens: 999, outputTokens: 888 });
    });

    it("returns undefined tokenUsage when none set anywhere", () => {
      const task = addTask(board, { status: "in_progress" });
      const completed = board.complete(task.id, "Done");
      expect(completed.tokenUsage).toBeUndefined();
    });
  });

  // ── Dependency tracking ───────────────────────────────────────────────

  describe("getBlockedTasks", () => {
    it("returns empty when no tasks exist", () => {
      expect(board.getBlockedTasks()).toEqual([]);
    });

    it("returns empty when no tasks have dependencies", () => {
      addTask(board);
      addTask(board);
      expect(board.getBlockedTasks()).toEqual([]);
    });

    it("returns tasks whose dependencies are not all completed", () => {
      const dep1 = addTask(board, { title: "Dep 1" });
      const dep2 = addTask(board, { title: "Dep 2" });
      const blocked = addTask(board, {
        title: "Blocked",
        dependencies: [dep1.id, dep2.id],
      });

      const blockedTasks = board.getBlockedTasks();
      expect(blockedTasks).toHaveLength(1);
      expect(blockedTasks[0].id).toBe(blocked.id);
    });

    it("does not include tasks whose deps are all completed", () => {
      const dep1 = addTask(board, { title: "Dep 1", status: "in_progress" });
      const dep2 = addTask(board, { title: "Dep 2", status: "in_progress" });
      board.complete(dep1.id, "done");
      board.complete(dep2.id, "done");

      addTask(board, {
        title: "Not blocked",
        dependencies: [dep1.id, dep2.id],
      });

      expect(board.getBlockedTasks()).toHaveLength(0);
    });

    it("considers tasks with non-existent dependencies as blocked", () => {
      addTask(board, {
        title: "Blocked",
        dependencies: ["nonexistent-dep"],
      });
      expect(board.getBlockedTasks()).toHaveLength(1);
    });

    it("considers partially completed dependencies as blocked", () => {
      const dep1 = addTask(board, { title: "Dep 1", status: "in_progress" });
      const dep2 = addTask(board, { title: "Dep 2" });
      board.complete(dep1.id, "done");

      addTask(board, {
        title: "Partially blocked",
        dependencies: [dep1.id, dep2.id],
      });

      expect(board.getBlockedTasks()).toHaveLength(1);
    });
  });

  describe("getReadyTasks", () => {
    it("returns empty when board is empty", () => {
      expect(board.getReadyTasks()).toEqual([]);
    });

    it("returns approved tasks with no dependencies", () => {
      addTask(board, { status: "approved" });
      addTask(board); // pending, should not be returned
      expect(board.getReadyTasks()).toHaveLength(1);
    });

    it("returns approved tasks whose dependencies are all completed", () => {
      const dep = addTask(board, { title: "Dep", status: "in_progress" });
      board.complete(dep.id, "done");

      addTask(board, {
        title: "Ready",
        status: "approved",
        dependencies: [dep.id],
      });

      expect(board.getReadyTasks()).toHaveLength(1);
    });

    it("does not return approved tasks with incomplete dependencies", () => {
      const dep = addTask(board, { title: "Dep" }); // pending

      addTask(board, {
        title: "Not ready",
        status: "approved",
        dependencies: [dep.id],
      });

      expect(board.getReadyTasks()).toHaveLength(0);
    });

    it("does not return non-approved tasks regardless of deps", () => {
      addTask(board, { status: "pending" });
      addTask(board, { status: "planned" });
      addTask(board, { status: "in_progress" });
      addTask(board, { status: "review" });
      addTask(board, { status: "completed" });
      addTask(board, { status: "rejected" });
      expect(board.getReadyTasks()).toHaveLength(0);
    });
  });

  // ── getDependentTasks ───────────────────────────────────────────────

  describe("getDependentTasks", () => {
    it("returns empty array when no tasks depend on given task", () => {
      const task = addTask(board, { status: "completed" });
      expect(board.getDependentTasks(task.id)).toEqual([]);
    });

    it("returns tasks that directly depend on given task", () => {
      const dep = addTask(board, { title: "Dependency", status: "completed" });
      const child1 = addTask(board, {
        title: "Child 1",
        status: "approved",
        dependencies: [dep.id],
      });
      const child2 = addTask(board, {
        title: "Child 2",
        status: "approved",
        dependencies: [dep.id],
      });
      // Unrelated task should not be returned
      addTask(board, { title: "Unrelated", status: "approved" });

      const dependents = board.getDependentTasks(dep.id);
      expect(dependents).toHaveLength(2);
      expect(dependents.map((t) => t.id)).toContain(child1.id);
      expect(dependents.map((t) => t.id)).toContain(child2.id);
    });

    it("does not return transitive dependents (only direct)", () => {
      const a = addTask(board, { title: "A", status: "completed" });
      const b = addTask(board, {
        title: "B",
        status: "approved",
        dependencies: [a.id],
      });
      addTask(board, {
        title: "C",
        status: "approved",
        dependencies: [b.id],
      });

      const dependents = board.getDependentTasks(a.id);
      expect(dependents).toHaveLength(1);
      expect(dependents[0].id).toBe(b.id);
    });
  });

  // ── rejectWithCascade ─────────────────────────────────────────────

  describe("rejectWithCascade", () => {
    it("rejects the target task and returns it in rejected list", () => {
      const task = addTask(board, { status: "in_progress" });
      const rejected = board.rejectWithCascade(task.id, "Task failed");

      expect(rejected).toHaveLength(1);
      expect(rejected[0].id).toBe(task.id);
      expect(rejected[0].status).toBe("rejected");
      expect(board.getTask(task.id)?.status).toBe("rejected");
    });

    it("cascade-rejects direct dependent tasks", () => {
      const parent = addTask(board, { title: "Parent", status: "in_progress" });
      const child = addTask(board, {
        title: "Child",
        status: "approved",
        dependencies: [parent.id],
      });

      const rejected = board.rejectWithCascade(parent.id, "Parent failed");

      expect(rejected).toHaveLength(2);
      expect(board.getTask(parent.id)?.status).toBe("rejected");
      expect(board.getTask(child.id)?.status).toBe("rejected");
      expect(board.getTask(child.id)?.result).toContain("Blocked by failed dependency");
    });

    it("cascade-rejects transitive dependent tasks", () => {
      const a = addTask(board, { title: "A", status: "in_progress" });
      const b = addTask(board, {
        title: "B",
        status: "approved",
        dependencies: [a.id],
      });
      const c = addTask(board, {
        title: "C",
        status: "approved",
        dependencies: [b.id],
      });

      const rejected = board.rejectWithCascade(a.id, "A failed");

      expect(rejected).toHaveLength(3);
      expect(board.getTask(a.id)?.status).toBe("rejected");
      expect(board.getTask(b.id)?.status).toBe("rejected");
      expect(board.getTask(c.id)?.status).toBe("rejected");
    });

    it("does not cascade to already completed tasks", () => {
      const parent = addTask(board, { title: "Parent", status: "in_progress" });
      const completedChild = addTask(board, {
        title: "Completed Child",
        status: "in_progress",
        dependencies: [parent.id],
      });
      board.complete(completedChild.id, "Done");

      const rejected = board.rejectWithCascade(parent.id, "Parent failed");

      expect(rejected).toHaveLength(1);
      expect(board.getTask(completedChild.id)?.status).toBe("completed");
    });

    it("does not cascade to already rejected tasks", () => {
      const parent = addTask(board, { title: "Parent", status: "in_progress" });
      const alreadyRejected = addTask(board, {
        title: "Already Rejected",
        status: "planned",
        dependencies: [parent.id],
      });
      board.reject(alreadyRejected.id, "Rejected earlier");

      const rejected = board.rejectWithCascade(parent.id, "Parent failed");

      // Only parent should be newly rejected
      expect(rejected).toHaveLength(1);
      expect(rejected[0].id).toBe(parent.id);
    });

    it("handles diamond dependency pattern", () => {
      //   A
      //  / \
      // B   C
      //  \ /
      //   D
      const a = addTask(board, { title: "A", status: "in_progress" });
      const b = addTask(board, {
        title: "B",
        status: "approved",
        dependencies: [a.id],
      });
      const c = addTask(board, {
        title: "C",
        status: "approved",
        dependencies: [a.id],
      });
      const d = addTask(board, {
        title: "D",
        status: "approved",
        dependencies: [b.id, c.id],
      });

      const rejected = board.rejectWithCascade(a.id, "A failed");

      expect(rejected).toHaveLength(4);
      expect(board.getTask(a.id)?.status).toBe("rejected");
      expect(board.getTask(b.id)?.status).toBe("rejected");
      expect(board.getTask(c.id)?.status).toBe("rejected");
      expect(board.getTask(d.id)?.status).toBe("rejected");
    });

    it("emits rejected events for cascaded tasks", () => {
      const events: TaskEvent[] = [];
      board.subscribe((e) => events.push(e));

      const parent = addTask(board, { title: "Parent", status: "in_progress" });
      addTask(board, {
        title: "Child",
        status: "approved",
        dependencies: [parent.id],
      });

      // Clear creation events
      events.length = 0;

      board.rejectWithCascade(parent.id, "Parent failed");

      const rejectedEvents = events.filter((e) => e.type === "rejected");
      expect(rejectedEvents).toHaveLength(2);
    });
  });

  // ── Event subscription ────────────────────────────────────────────────

  describe("subscribe", () => {
    it("emits 'created' event when a task is created", () => {
      const events: TaskEvent[] = [];
      board.subscribe((e) => events.push(e));
      const task = addTask(board);

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("created");
      if (events[0].type === "created") {
        expect(events[0].task.id).toBe(task.id);
        expect(events[0].timestamp).toBeInstanceOf(Date);
      }
    });

    it("emits 'status_changed' event on transition", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board);
      board.subscribe((e) => events.push(e));
      board.transition(task.id, "planned");

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("status_changed");
      if (events[0].type === "status_changed") {
        expect(events[0].taskId).toBe(task.id);
        expect(events[0].from).toBe("pending");
        expect(events[0].to).toBe("planned");
      }
    });

    it("emits 'assigned' event on assignTask", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board);
      board.subscribe((e) => events.push(e));
      board.assignTask(task.id, "agent-7");

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("assigned");
      if (events[0].type === "assigned") {
        expect(events[0].taskId).toBe(task.id);
        expect(events[0].agentId).toBe("agent-7");
      }
    });

    it("emits 'plan_submitted' event on submitPlan", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board);
      board.subscribe((e) => events.push(e));
      board.submitPlan(task.id, "The plan");

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("plan_submitted");
      if (events[0].type === "plan_submitted") {
        expect(events[0].taskId).toBe(task.id);
        expect(events[0].plan).toBe("The plan");
      }
    });

    it("emits 'approved' event on approve", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board, { status: "planned" });
      board.subscribe((e) => events.push(e));
      board.approve(task.id);

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("approved");
      if (events[0].type === "approved") {
        expect(events[0].taskId).toBe(task.id);
      }
    });

    it("emits 'rejected' event on reject", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board, { status: "planned" });
      board.subscribe((e) => events.push(e));
      board.reject(task.id, "Bad plan");

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("rejected");
      if (events[0].type === "rejected") {
        expect(events[0].taskId).toBe(task.id);
        expect(events[0].reason).toBe("Bad plan");
      }
    });

    it("emits 'completed' event on complete", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board, { status: "in_progress" });
      board.subscribe((e) => events.push(e));
      board.complete(task.id, "All done");

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("completed");
      if (events[0].type === "completed") {
        expect(events[0].taskId).toBe(task.id);
        expect(events[0].result).toBe("All done");
      }
    });

    it("emits 'updated' event on updateTask", () => {
      const events: TaskEvent[] = [];
      const task = addTask(board);
      board.subscribe((e) => events.push(e));
      board.updateTask(task.id, { title: "Updated Title" });

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("updated");
      if (events[0].type === "updated") {
        expect(events[0].taskId).toBe(task.id);
      }
    });

    it("notifies multiple listeners", () => {
      const events1: TaskEvent[] = [];
      const events2: TaskEvent[] = [];
      board.subscribe((e) => events1.push(e));
      board.subscribe((e) => events2.push(e));
      addTask(board);

      expect(events1).toHaveLength(1);
      expect(events2).toHaveLength(1);
    });

    it("handles rapid sequential events", () => {
      const events: TaskEvent[] = [];
      board.subscribe((e) => events.push(e));

      const t1 = addTask(board); // created
      const t2 = addTask(board); // created
      board.transition(t1.id, "planned"); // status_changed
      board.transition(t2.id, "planned"); // status_changed
      board.approve(t1.id); // approved
      board.approve(t2.id); // approved

      expect(events).toHaveLength(6);
      expect(events[0].type).toBe("created");
      expect(events[1].type).toBe("created");
      expect(events[2].type).toBe("status_changed");
      expect(events[3].type).toBe("status_changed");
      expect(events[4].type).toBe("approved");
      expect(events[5].type).toBe("approved");
    });
  });

  describe("unsubscribe", () => {
    it("stops receiving events after unsubscribing", () => {
      const events: TaskEvent[] = [];
      const unsub = board.subscribe((e) => events.push(e));
      addTask(board); // 1 event
      unsub();
      addTask(board); // should not be received
      expect(events).toHaveLength(1);
    });

    it("does not affect other listeners when one unsubscribes", () => {
      const events1: TaskEvent[] = [];
      const events2: TaskEvent[] = [];
      const unsub1 = board.subscribe((e) => events1.push(e));
      board.subscribe((e) => events2.push(e));

      addTask(board);
      unsub1();
      addTask(board);

      expect(events1).toHaveLength(1);
      expect(events2).toHaveLength(2);
    });

    it("is idempotent (double unsubscribe does not throw)", () => {
      const unsub = board.subscribe(() => {});
      unsub();
      expect(() => unsub()).not.toThrow();
    });
  });

  // ── updateTask ────────────────────────────────────────────────────────

  describe("updateTask", () => {
    it("updates fields on an existing task", () => {
      const task = addTask(board);
      const updated = board.updateTask(task.id, {
        title: "New Title",
        description: "New description",
        priority: "critical",
      });
      expect(updated.title).toBe("New Title");
      expect(updated.description).toBe("New description");
      expect(updated.priority).toBe("critical");
      expect(updated.id).toBe(task.id);
    });

    it("preserves the original createdAt", () => {
      const task = addTask(board);
      const updated = board.updateTask(task.id, { title: "Changed" });
      expect(updated.createdAt.getTime()).toBe(task.createdAt.getTime());
    });

    it("updates the updatedAt timestamp", () => {
      const task = addTask(board);
      const updated = board.updateTask(task.id, { title: "Changed" });
      expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(task.updatedAt.getTime());
    });

    it("validates status transition on update", () => {
      const task = addTask(board); // pending
      expect(() => board.updateTask(task.id, { status: "completed" })).toThrow(
        'Invalid transition from "pending" to "completed"',
      );
    });

    it("allows updating status via updateTask for valid transitions", () => {
      const task = addTask(board); // pending
      const updated = board.updateTask(task.id, { status: "planned" });
      expect(updated.status).toBe("planned");
    });

    it("throws when updating non-existent task", () => {
      expect(() => board.updateTask("ghost", { title: "nope" })).toThrow('Task "ghost" not found');
    });

    it("rejects invalid field values via Zod", () => {
      const task = addTask(board);
      expect(() => board.updateTask(task.id, { title: "" })).toThrow();
    });
  });

  // ── Clear and size ────────────────────────────────────────────────────

  describe("clear", () => {
    it("removes all tasks from the board", () => {
      addTask(board);
      addTask(board);
      addTask(board);
      expect(board.size).toBe(3);
      board.clear();
      expect(board.size).toBe(0);
      expect(board.listTasks()).toEqual([]);
    });
  });

  describe("size", () => {
    it("returns 0 for an empty board", () => {
      expect(board.size).toBe(0);
    });

    it("tracks additions", () => {
      addTask(board);
      expect(board.size).toBe(1);
      addTask(board);
      expect(board.size).toBe(2);
    });
  });

  // ── Edge cases ────────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("handles self-referencing dependencies (task depends on itself)", () => {
      // This is allowed at creation time — the board doesn't prevent it
      const task = addTask(board, { dependencies: ["self-ref"] });
      expect(task.dependencies).toContain("self-ref");
      // The task shows up as blocked since the dep is not completed
      expect(board.getBlockedTasks()).toHaveLength(1);
    });

    it("handles multiple rapid transitions through the state machine", () => {
      const task = addTask(board); // pending
      board.transition(task.id, "planned");
      board.transition(task.id, "approved");
      board.transition(task.id, "in_progress");
      board.transition(task.id, "review");
      board.transition(task.id, "completed");

      const final = board.getTaskOrThrow(task.id);
      expect(final.status).toBe("completed");
    });

    it("rejects transition from completed to any other status", () => {
      const task = addTask(board, { status: "in_progress" });
      board.complete(task.id, "done");

      const allStatuses: TaskStatus[] = [
        "pending",
        "planned",
        "approved",
        "in_progress",
        "review",
        "completed",
        "rejected",
      ];

      for (const status of allStatuses) {
        expect(() => board.transition(task.id, status)).toThrow(
          `Invalid transition from "completed" to "${status}"`,
        );
      }
    });

    it("supports the reject → pending → planned retry flow", () => {
      const task = addTask(board); // pending
      board.transition(task.id, "rejected");
      board.transition(task.id, "pending");
      board.submitPlan(task.id, "New plan");

      const retried = board.getTaskOrThrow(task.id);
      expect(retried.status).toBe("planned");
      expect(retried.plan).toBe("New plan");
    });

    it("full workflow: create → plan → approve → assign → start → review → complete", () => {
      const events: TaskEvent[] = [];
      board.subscribe((e) => events.push(e));

      const task = addTask(board, { title: "Feature X" });
      board.submitPlan(task.id, "Implementation plan for X");
      board.approve(task.id);
      board.assignTask(task.id, "agent-dev");
      board.transition(task.id, "in_progress");
      board.transition(task.id, "review");
      board.complete(task.id, "Feature X delivered");

      const final = board.getTaskOrThrow(task.id);
      expect(final.status).toBe("completed");
      expect(final.plan).toBe("Implementation plan for X");
      expect(final.result).toBe("Feature X delivered");
      expect(final.assignee).toBe("agent-dev");

      // created + plan_submitted + approved + assigned + 2 status_changed + completed
      expect(events).toHaveLength(7);
    });

    it("preserves data integrity after many operations", () => {
      const t1 = addTask(board, { title: "Task 1" });
      const t2 = addTask(board, { title: "Task 2" });
      const t3 = addTask(board, {
        title: "Task 3",
        dependencies: [t1.id, t2.id],
      });

      board.transition(t1.id, "planned");
      board.approve(t1.id);
      board.transition(t1.id, "in_progress");
      board.complete(t1.id, "done");

      // t3 still blocked (t2 not completed)
      expect(board.getBlockedTasks().map((t) => t.id)).toContain(t3.id);

      board.transition(t2.id, "planned");
      board.approve(t2.id);
      board.transition(t2.id, "in_progress");
      board.complete(t2.id, "done");

      // t3 should no longer be blocked (both deps completed)
      expect(board.getBlockedTasks()).toHaveLength(0);

      expect(board.size).toBe(3);
    });

    it("all priority values are accepted", () => {
      const priorities = ["low", "medium", "high", "critical"] as const;
      for (const priority of priorities) {
        const task = addTask(board, { priority });
        expect(task.priority).toBe(priority);
      }
    });

    it("handles task with undefined optional fields", () => {
      const task = addTask(board);
      expect(task.assignee).toBeUndefined();
      expect(task.parentTask).toBeUndefined();
      expect(task.plan).toBeUndefined();
      expect(task.result).toBeUndefined();
      expect(task.priority).toBeUndefined();
    });

    it("rejects whitespace-only title", () => {
      expect(() => addTask(board, { title: "   " })).toThrow();
    });

    it("rejects whitespace-only createdBy", () => {
      expect(() => addTask(board, { createdBy: "   " })).toThrow();
    });
  });

  // ── addDependency ─────────────────────────────────────────────────────

  describe("addDependency", () => {
    it("adds a dependency between two tasks", () => {
      const t1 = addTask(board, { title: "Task 1" });
      const t2 = addTask(board, { title: "Task 2" });
      board.addDependency(t2.id, t1.id);
      const updated = board.getTaskOrThrow(t2.id);
      expect(updated.dependencies).toContain(t1.id);
    });

    it("prevents circular dependencies", () => {
      const t1 = addTask(board, { title: "Task 1" });
      const t2 = addTask(board, { title: "Task 2" });
      board.addDependency(t2.id, t1.id);
      expect(() => board.addDependency(t1.id, t2.id)).toThrow(/circular/i);
    });

    it("prevents self-dependency via addDependency", () => {
      const t1 = addTask(board, { title: "Task 1" });
      expect(() => board.addDependency(t1.id, t1.id)).toThrow(/circular/i);
    });

    it("does not add duplicate dependency", () => {
      const t1 = addTask(board, { title: "Task 1" });
      const t2 = addTask(board, { title: "Task 2" });
      board.addDependency(t2.id, t1.id);
      board.addDependency(t2.id, t1.id); // idempotent
      const updated = board.getTaskOrThrow(t2.id);
      expect(updated.dependencies.filter((d) => d === t1.id)).toHaveLength(1);
    });

    it("throws when adding dependency to a completed task", () => {
      const t1 = addTask(board, { title: "Dep", status: "in_progress" });
      const t2 = addTask(board, { title: "Main", status: "in_progress" });
      board.complete(t2.id, "done");
      expect(() => board.addDependency(t2.id, t1.id)).toThrow(
        /completed.*cannot.*dependenc|cannot.*add.*dependenc.*completed/i,
      );
    });

    it("throws when adding dependency to a rejected task", () => {
      const t1 = addTask(board, { title: "Dep" });
      const t2 = addTask(board, { title: "Main" });
      board.reject(t2.id, "nope");
      expect(() => board.addDependency(t2.id, t1.id)).toThrow(
        /rejected.*cannot.*dependenc|cannot.*add.*dependenc.*rejected/i,
      );
    });
  });

  // -- importTask ------------------------------------------------------------

  describe("importTask", () => {
    it("adds a task to the board", () => {
      const task = makeFullTask({ id: "imp-1", title: "Imported A" });
      board.importTask(task);
      expect(board.size).toBe(1);
      expect(board.getTask("imp-1")).toBeDefined();
    });

    it("imported tasks can be queried with getTask", () => {
      const task = makeFullTask({ id: "imp-2" });
      board.importTask(task);
      const found = board.getTask("imp-2");
      expect(found).toBeDefined();
      expect(found!.id).toBe("imp-2");
      expect(found!.title).toBe("Imported Task");
    });

    it("imported tasks can be queried with getTaskOrThrow", () => {
      board.importTask(makeFullTask({ id: "imp-3" }));
      const found = board.getTaskOrThrow("imp-3");
      expect(found.id).toBe("imp-3");
    });

    it("imported tasks appear in listTasks with no filter", () => {
      board.importTask(makeFullTask({ id: "imp-a" }));
      board.importTask(makeFullTask({ id: "imp-b" }));
      addTask(board);
      expect(board.listTasks()).toHaveLength(3);
    });

    it("imported tasks can be filtered by status via listTasks", () => {
      board.importTask(makeFullTask({ id: "imp-pend", status: "pending" }));
      board.importTask(makeFullTask({ id: "imp-plan", status: "planned" }));
      board.importTask(makeFullTask({ id: "imp-appr", status: "approved" }));
      expect(board.listTasks({ status: "pending" })).toHaveLength(1);
      expect(board.listTasks({ status: "planned" })).toHaveLength(1);
      expect(board.listTasks({ status: "approved" })).toHaveLength(1);
    });

    it("imported tasks can be filtered by assignee via listTasks", () => {
      board.importTask(makeFullTask({ id: "imp-1", assignee: "agent-x" }));
      board.importTask(makeFullTask({ id: "imp-2", assignee: "agent-y" }));
      board.importTask(makeFullTask({ id: "imp-3", assignee: "agent-x" }));
      expect(board.listTasks({ assignee: "agent-x" })).toHaveLength(2);
      expect(board.listTasks({ assignee: "agent-y" })).toHaveLength(1);
    });

    it("imported tasks participate in state machine transitions", () => {
      board.importTask(makeFullTask({ id: "imp-trans", status: "pending" }));
      const planned = board.submitPlan("imp-trans", "The plan");
      expect(planned.status).toBe("planned");
      const approved = board.approve("imp-trans");
      expect(approved.status).toBe("approved");
      const inProgress = board.transition("imp-trans", "in_progress");
      expect(inProgress.status).toBe("in_progress");
      const completed = board.complete("imp-trans", "Done");
      expect(completed.status).toBe("completed");
    });

    it("imported tasks respect invalid transitions", () => {
      board.importTask(makeFullTask({ id: "imp-invalid", status: "pending" }));
      expect(() => board.approve("imp-invalid")).toThrow();
    });

    it("preserves all fields (id, status, assignee, etc.)", () => {
      const createdAt = new Date("2025-01-01T00:00:00.000Z");
      const updatedAt = new Date("2025-01-02T12:00:00.000Z");
      const task = makeFullTask({
        id: "imp-full",
        title: "Full Task",
        description: "Some description",
        status: "in_progress",
        assignee: "agent-dev",
        createdBy: "boss",
        dependencies: ["dep-a", "dep-b"],
        subtasks: ["sub-1"],
        parentTask: "parent-epic",
        plan: "Step 1, Step 2",
        result: "Partial result",
        priority: "critical",
        createdAt,
        updatedAt,
      });
      board.importTask(task);
      const found = board.getTaskOrThrow("imp-full");
      expect(found.id).toBe("imp-full");
      expect(found.title).toBe("Full Task");
      expect(found.description).toBe("Some description");
      expect(found.status).toBe("in_progress");
      expect(found.assignee).toBe("agent-dev");
      expect(found.createdBy).toBe("boss");
      expect(found.dependencies).toEqual(["dep-a", "dep-b"]);
      expect(found.subtasks).toEqual(["sub-1"]);
      expect(found.parentTask).toBe("parent-epic");
      expect(found.plan).toBe("Step 1, Step 2");
      expect(found.result).toBe("Partial result");
      expect(found.priority).toBe("critical");
      expect(found.createdAt.toISOString()).toBe(createdAt.toISOString());
      expect(found.updatedAt.toISOString()).toBe(updatedAt.toISOString());
    });

    it("overwrites an existing task with the same ID", () => {
      board.importTask(makeFullTask({ id: "dup-id", title: "Original" }));
      expect(board.getTaskOrThrow("dup-id").title).toBe("Original");
      board.importTask(makeFullTask({ id: "dup-id", title: "Replacement" }));
      expect(board.size).toBe(1);
      expect(board.getTaskOrThrow("dup-id").title).toBe("Replacement");
    });

    it("overwrites a task created via createTask with the same ID", () => {
      const created = addTask(board, { title: "Created Task" });
      const id = created.id;
      expect(board.size).toBe(1);
      board.importTask(makeFullTask({ id, title: "Overwritten" }));
      expect(board.size).toBe(1);
      expect(board.getTaskOrThrow(id).title).toBe("Overwritten");
    });

    it("throws when importing a task with empty id", () => {
      expect(() => board.importTask(makeFullTask({ id: "" }))).toThrow();
    });

    it("throws when importing a task with empty title", () => {
      expect(() => board.importTask(makeFullTask({ title: "" }))).toThrow();
    });

    it("throws when importing a task with empty createdBy", () => {
      expect(() => board.importTask(makeFullTask({ createdBy: "" }))).toThrow();
    });

    it("throws when importing a task with an invalid status", () => {
      const task = makeFullTask();
      (task as Record<string, unknown>).status = "invalid_status";
      expect(() => board.importTask(task)).toThrow();
    });

    it("throws when importing a task with an invalid priority", () => {
      const task = makeFullTask();
      (task as Record<string, unknown>).priority = "ultra";
      expect(() => board.importTask(task)).toThrow();
    });

    it("does not emit events when importing", () => {
      const events: TaskEvent[] = [];
      board.subscribe((e) => events.push(e));
      board.importTask(makeFullTask({ id: "silent-import" }));
      expect(events).toHaveLength(0);
    });

    it("imported approved tasks appear in getReadyTasks", () => {
      board.importTask(makeFullTask({ id: "ready-1", status: "approved" }));
      const ready = board.getReadyTasks();
      expect(ready).toHaveLength(1);
      expect(ready[0].id).toBe("ready-1");
    });

    it("imported tasks with dependencies participate in getBlockedTasks", () => {
      board.importTask(makeFullTask({ id: "dep-task", status: "pending" }));
      board.importTask(
        makeFullTask({
          id: "blocked-task",
          status: "approved",
          dependencies: ["dep-task"],
        }),
      );
      const blocked = board.getBlockedTasks();
      expect(blocked).toHaveLength(1);
      expect(blocked[0].id).toBe("blocked-task");
    });

    it("can import multiple tasks and interact between them", () => {
      board.importTask(makeFullTask({ id: "task-a", status: "in_progress", title: "Task A" }));
      board.importTask(
        makeFullTask({
          id: "task-b",
          status: "approved",
          dependencies: ["task-a"],
          title: "Task B",
        }),
      );
      expect(board.getBlockedTasks()).toHaveLength(1);
      expect(board.getReadyTasks()).toHaveLength(0);
      board.complete("task-a", "done");
      expect(board.getReadyTasks()).toHaveLength(1);
      expect(board.getReadyTasks()[0].id).toBe("task-b");
      expect(board.getBlockedTasks()).toHaveLength(0);
    });
  });

  // -- teamId support --------------------------------------------------------

  describe("teamId", () => {
    it("createTask passes teamId from input to the created task", () => {
      const task = board.createTask(makeTaskInput({ teamId: "team-alpha" }));
      expect(task.teamId).toBe("team-alpha");
    });

    it("createTask leaves teamId undefined when not provided", () => {
      const task = board.createTask(makeTaskInput());
      expect(task.teamId).toBeUndefined();
    });

    it("listTasks filters by teamId when provided", () => {
      board.createTask(makeTaskInput({ teamId: "team-a" }));
      board.createTask(makeTaskInput({ teamId: "team-b" }));
      board.createTask(makeTaskInput({ teamId: "team-a" }));
      board.createTask(makeTaskInput()); // no teamId

      const filtered = board.listTasks({ teamId: "team-a" });
      expect(filtered).toHaveLength(2);
      expect(filtered.every((t) => t.teamId === "team-a")).toBe(true);
    });

    it("listTasks returns all tasks when teamId filter is not provided", () => {
      board.createTask(makeTaskInput({ teamId: "team-a" }));
      board.createTask(makeTaskInput({ teamId: "team-b" }));
      board.createTask(makeTaskInput());

      expect(board.listTasks()).toHaveLength(3);
    });

    it("listTasks teamId filter works with other filters", () => {
      board.createTask(makeTaskInput({ teamId: "team-a", assignee: "agent-1" }));
      board.createTask(makeTaskInput({ teamId: "team-a", assignee: "agent-2" }));
      board.createTask(makeTaskInput({ teamId: "team-b", assignee: "agent-1" }));

      const filtered = board.listTasks({ teamId: "team-a", assignee: "agent-1" });
      expect(filtered).toHaveLength(1);
      expect(filtered[0]!.teamId).toBe("team-a");
      expect(filtered[0]!.assignee).toBe("agent-1");
    });

    it("clearByTeam removes only tasks with matching teamId", () => {
      board.createTask(makeTaskInput({ teamId: "team-a" }));
      board.createTask(makeTaskInput({ teamId: "team-b" }));
      board.createTask(makeTaskInput({ teamId: "team-a" }));
      board.createTask(makeTaskInput()); // no teamId

      board.clearByTeam("team-a");

      expect(board.size).toBe(2);
      const remaining = board.listTasks();
      expect(remaining.some((t) => t.teamId === "team-a")).toBe(false);
    });

    it("clearByTeam does nothing when no tasks match", () => {
      board.createTask(makeTaskInput({ teamId: "team-b" }));
      board.createTask(makeTaskInput());

      board.clearByTeam("team-nonexistent");
      expect(board.size).toBe(2);
    });

    it("importTask preserves teamId", () => {
      const task = makeFullTask({ id: "imp-team", teamId: "team-x" });
      board.importTask(task);
      expect(board.getTask("imp-team")?.teamId).toBe("team-x");
    });
  });
});
