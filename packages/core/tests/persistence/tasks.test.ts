import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { TaskStore } from "../../src/persistence/tasks.js";
import type { Task, TaskStatus, TaskPriority } from "../../src/tasks/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: overrides.id ?? "task-1",
    title: overrides.title ?? "Test Task",
    description: overrides.description ?? "A test task description",
    status: overrides.status ?? ("pending" as TaskStatus),
    assignee: overrides.assignee,
    createdBy: overrides.createdBy ?? "user-1",
    dependencies: overrides.dependencies ?? [],
    subtasks: overrides.subtasks ?? [],
    parentTask: overrides.parentTask,
    plan: overrides.plan,
    result: overrides.result,
    priority: overrides.priority ?? ("medium" as TaskPriority),
    teamId: overrides.teamId,
    createdAt: overrides.createdAt ?? new Date("2025-06-15T10:00:00.000Z"),
    updatedAt: overrides.updatedAt ?? new Date("2025-06-15T10:00:00.000Z"),
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("TaskStore", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "taskstore-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── save / get round-trip ─────────────────────────────────────────────────

  it("should save and get a task by id with all fields including Dates", () => {
    const store = new TaskStore(tmpDir);
    const task = makeTask({
      id: "task-1",
      title: "Build feature",
      description: "Build the persistence layer",
      status: "in_progress" as TaskStatus,
      assignee: "agent-backend",
      createdBy: "leader",
      dependencies: ["task-0"],
      subtasks: ["task-1a", "task-1b"],
      parentTask: "epic-1",
      plan: "Step 1: ...",
      priority: "high" as TaskPriority,
    });

    store.save(task);
    const loaded = store.get("task-1")!;

    expect(loaded).not.toBeNull();
    expect(loaded.id).toBe("task-1");
    expect(loaded.title).toBe("Build feature");
    expect(loaded.description).toBe("Build the persistence layer");
    expect(loaded.status).toBe("in_progress");
    expect(loaded.assignee).toBe("agent-backend");
    expect(loaded.createdBy).toBe("leader");
    expect(loaded.dependencies).toEqual(["task-0"]);
    expect(loaded.subtasks).toEqual(["task-1a", "task-1b"]);
    expect(loaded.parentTask).toBe("epic-1");
    expect(loaded.plan).toBe("Step 1: ...");
    expect(loaded.priority).toBe("high");
    expect(loaded.createdAt).toBeInstanceOf(Date);
    expect(loaded.updatedAt).toBeInstanceOf(Date);
  });

  // ── listByStatus ──────────────────────────────────────────────────────────

  it("should list tasks filtered by status", () => {
    const store = new TaskStore(tmpDir);

    store.save(makeTask({ id: "t1", status: "pending" as TaskStatus }));
    store.save(makeTask({ id: "t2", status: "in_progress" as TaskStatus }));
    store.save(makeTask({ id: "t3", status: "pending" as TaskStatus }));
    store.save(makeTask({ id: "t4", status: "completed" as TaskStatus }));

    const pending = store.listByStatus("pending");
    expect(pending).toHaveLength(2);
    expect(pending.map((t) => t.id).sort()).toEqual(["t1", "t3"]);

    const inProgress = store.listByStatus("in_progress");
    expect(inProgress).toHaveLength(1);
    expect(inProgress[0]!.id).toBe("t2");

    const completed = store.listByStatus("completed");
    expect(completed).toHaveLength(1);
    expect(completed[0]!.id).toBe("t4");
  });

  it("should return empty array when no tasks match the status", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "t1", status: "pending" as TaskStatus }));

    expect(store.listByStatus("completed")).toEqual([]);
  });

  // ── listByAssignee ────────────────────────────────────────────────────────

  it("should list tasks filtered by assignee", () => {
    const store = new TaskStore(tmpDir);

    store.save(makeTask({ id: "t1", assignee: "agent-a" }));
    store.save(makeTask({ id: "t2", assignee: "agent-b" }));
    store.save(makeTask({ id: "t3", assignee: "agent-a" }));
    store.save(makeTask({ id: "t4" })); // no assignee

    const agentA = store.listByAssignee("agent-a");
    expect(agentA).toHaveLength(2);
    expect(agentA.map((t) => t.id).sort()).toEqual(["t1", "t3"]);

    const agentB = store.listByAssignee("agent-b");
    expect(agentB).toHaveLength(1);
    expect(agentB[0]!.id).toBe("t2");
  });

  it("should return empty array when no tasks match the assignee", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "t1", assignee: "agent-a" }));

    expect(store.listByAssignee("agent-z")).toEqual([]);
  });

  // ── multiple tasks filtering ──────────────────────────────────────────────

  it("should filter correctly with multiple statuses and assignees", () => {
    const store = new TaskStore(tmpDir);

    store.save(
      makeTask({
        id: "t1",
        status: "pending" as TaskStatus,
        assignee: "agent-a",
      }),
    );
    store.save(
      makeTask({
        id: "t2",
        status: "in_progress" as TaskStatus,
        assignee: "agent-a",
      }),
    );
    store.save(
      makeTask({
        id: "t3",
        status: "pending" as TaskStatus,
        assignee: "agent-b",
      }),
    );
    store.save(
      makeTask({
        id: "t4",
        status: "completed" as TaskStatus,
        assignee: "agent-b",
      }),
    );
    store.save(
      makeTask({
        id: "t5",
        status: "review" as TaskStatus,
        assignee: "agent-a",
      }),
    );

    // Filter by status
    const pending = store.listByStatus("pending");
    expect(pending).toHaveLength(2);

    const review = store.listByStatus("review");
    expect(review).toHaveLength(1);
    expect(review[0]!.id).toBe("t5");

    // Filter by assignee
    const agentATasks = store.listByAssignee("agent-a");
    expect(agentATasks).toHaveLength(3);
    expect(agentATasks.map((t) => t.id).sort()).toEqual(["t1", "t2", "t5"]);

    const agentBTasks = store.listByAssignee("agent-b");
    expect(agentBTasks).toHaveLength(2);
  });

  // ── Date fields preserved ─────────────────────────────────────────────────

  it("should preserve Date fields through save/get", () => {
    const store = new TaskStore(tmpDir);
    const created = new Date("2025-05-20T08:00:00.000Z");
    const updated = new Date("2025-05-20T09:30:00.000Z");
    const task = makeTask({
      id: "date-task",
      createdAt: created,
      updatedAt: updated,
    });

    store.save(task);
    const loaded = store.get("date-task")!;

    expect(loaded.createdAt).toBeInstanceOf(Date);
    expect(loaded.updatedAt).toBeInstanceOf(Date);
    expect(loaded.createdAt.toISOString()).toBe("2025-05-20T08:00:00.000Z");
    expect(loaded.updatedAt.toISOString()).toBe("2025-05-20T09:30:00.000Z");
  });

  // ── list ──────────────────────────────────────────────────────────────────

  it("should list all tasks", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "t1" }));
    store.save(makeTask({ id: "t2" }));
    store.save(makeTask({ id: "t3" }));

    expect(store.list()).toHaveLength(3);
  });

  it("should return empty list when no tasks exist", () => {
    const store = new TaskStore(tmpDir);
    expect(store.list()).toEqual([]);
  });

  // ── delete ────────────────────────────────────────────────────────────────

  it("should delete a task", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "del-me" }));

    expect(store.delete("del-me")).toBe(true);
    expect(store.get("del-me")).toBeNull();
  });

  it("should return false when deleting a non-existent task", () => {
    const store = new TaskStore(tmpDir);
    expect(store.delete("ghost")).toBe(false);
  });

  // ── clear ─────────────────────────────────────────────────────────────────

  it("should clear all tasks", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "t1" }));
    store.save(makeTask({ id: "t2" }));

    store.clear();
    expect(store.list()).toEqual([]);
  });

  // ── overwrite ─────────────────────────────────────────────────────────────

  it("should overwrite a task when saved with the same id", () => {
    const store = new TaskStore(tmpDir);

    store.save(
      makeTask({
        id: "upd",
        title: "Original",
        status: "pending" as TaskStatus,
      }),
    );
    store.save(
      makeTask({
        id: "upd",
        title: "Updated",
        status: "in_progress" as TaskStatus,
      }),
    );

    const loaded = store.get("upd")!;
    expect(loaded.title).toBe("Updated");
    expect(loaded.status).toBe("in_progress");
  });

  // ── listByTeam ─────────────────────────────────────────────────────────────

  it("should list tasks filtered by teamId", () => {
    const store = new TaskStore(tmpDir);

    store.save(makeTask({ id: "t1", teamId: "team-a" }));
    store.save(makeTask({ id: "t2", teamId: "team-b" }));
    store.save(makeTask({ id: "t3", teamId: "team-a" }));
    store.save(makeTask({ id: "t4" })); // no teamId

    const teamA = store.listByTeam("team-a");
    expect(teamA).toHaveLength(2);
    expect(teamA.map((t) => t.id).sort()).toEqual(["t1", "t3"]);
  });

  it("should return empty array when no tasks match the teamId", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "t1", teamId: "team-x" }));

    expect(store.listByTeam("team-z")).toEqual([]);
  });

  // ── listByTeam ordering ────────────────────────────────────────────────────

  it("should return tasks sorted by createdAt ascending", () => {
    const store = new TaskStore(tmpDir);

    // Save tasks with different createdAt timestamps in non-chronological order
    store.save(
      makeTask({ id: "t3", teamId: "team-a", createdAt: new Date("2025-06-17T10:00:00Z") }),
    );
    store.save(
      makeTask({ id: "t1", teamId: "team-a", createdAt: new Date("2025-06-15T10:00:00Z") }),
    );
    store.save(
      makeTask({ id: "t2", teamId: "team-a", createdAt: new Date("2025-06-16T10:00:00Z") }),
    );

    const result = store.listByTeam("team-a");
    expect(result.map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
  });

  it("should maintain consistent ordering across multiple listByTeam calls", () => {
    const store = new TaskStore(tmpDir);

    store.save(
      makeTask({ id: "b", teamId: "team-x", createdAt: new Date("2025-06-20T10:00:00Z") }),
    );
    store.save(
      makeTask({ id: "a", teamId: "team-x", createdAt: new Date("2025-06-10T10:00:00Z") }),
    );
    store.save(
      makeTask({ id: "c", teamId: "team-x", createdAt: new Date("2025-06-15T10:00:00Z") }),
    );

    const first = store.listByTeam("team-x").map((t) => t.id);
    const second = store.listByTeam("team-x").map((t) => t.id);
    expect(first).toEqual(second);
    expect(first).toEqual(["a", "c", "b"]);
  });

  it("should sort tasks with identical createdAt deterministically by id", () => {
    const store = new TaskStore(tmpDir);
    const sameTime = new Date("2025-06-15T10:00:00Z");

    store.save(makeTask({ id: "z-task", teamId: "team-a", createdAt: sameTime }));
    store.save(makeTask({ id: "a-task", teamId: "team-a", createdAt: sameTime }));
    store.save(makeTask({ id: "m-task", teamId: "team-a", createdAt: sameTime }));

    const result = store.listByTeam("team-a");
    expect(result.map((t) => t.id)).toEqual(["a-task", "m-task", "z-task"]);
  });

  // ── clearByTeam ───────────────────────────────────────────────────────────

  it("should clear only tasks with matching teamId", () => {
    const store = new TaskStore(tmpDir);

    store.save(makeTask({ id: "t1", teamId: "team-a" }));
    store.save(makeTask({ id: "t2", teamId: "team-b" }));
    store.save(makeTask({ id: "t3", teamId: "team-a" }));
    store.save(makeTask({ id: "t4" })); // no teamId

    store.clearByTeam("team-a");

    expect(store.list()).toHaveLength(2);
    expect(store.get("t1")).toBeNull();
    expect(store.get("t3")).toBeNull();
    expect(store.get("t2")).not.toBeNull();
    expect(store.get("t4")).not.toBeNull();
  });

  it("should not remove anything when clearByTeam has no matches", () => {
    const store = new TaskStore(tmpDir);
    store.save(makeTask({ id: "t1", teamId: "team-x" }));
    store.save(makeTask({ id: "t2" }));

    store.clearByTeam("team-nonexistent");
    expect(store.list()).toHaveLength(2);
  });

  // ── optional fields ───────────────────────────────────────────────────────

  it("should handle tasks with no optional fields", () => {
    const store = new TaskStore(tmpDir);
    const task = makeTask({ id: "minimal" });
    // Explicitly unset optional fields
    delete (task as Record<string, unknown>).assignee;
    delete (task as Record<string, unknown>).parentTask;
    delete (task as Record<string, unknown>).plan;
    delete (task as Record<string, unknown>).result;
    delete (task as Record<string, unknown>).priority;

    store.save(task);
    const loaded = store.get("minimal")!;

    expect(loaded.id).toBe("minimal");
    expect(loaded.assignee).toBeUndefined();
    expect(loaded.parentTask).toBeUndefined();
    expect(loaded.plan).toBeUndefined();
    expect(loaded.result).toBeUndefined();
  });

  // ── findByPrefix ────────────────────────────────────────────────────────

  describe("findByPrefix", () => {
    it("should return exact match when full ID is provided", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc12345xyz" }));

      const result = store.findByPrefix("abc12345xyz");
      expect(result).not.toBeNull();
      expect(result!.id).toBe("abc12345xyz");
    });

    it("should return task matching a unique prefix", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc12345xyz" }));
      store.save(makeTask({ id: "def67890uvw" }));

      const result = store.findByPrefix("abc1234");
      expect(result).not.toBeNull();
      expect(result!.id).toBe("abc12345xyz");
    });

    it("should return null when no tasks match the prefix", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc12345xyz" }));

      const result = store.findByPrefix("zzz");
      expect(result).toBeNull();
    });

    it("should return null when prefix is empty", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc12345xyz" }));

      const result = store.findByPrefix("");
      expect(result).toBeNull();
    });

    it("should throw when multiple tasks match the prefix", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc12345xyz" }));
      store.save(makeTask({ id: "abc12399uvw" }));

      expect(() => store.findByPrefix("abc123")).toThrow(/ambiguous/i);
    });

    it("should return unique match even with similar IDs", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc12345xyz" }));
      store.save(makeTask({ id: "abc99999uvw" }));

      const result = store.findByPrefix("abc1234");
      expect(result).not.toBeNull();
      expect(result!.id).toBe("abc12345xyz");
    });

    it("should prefer exact match over prefix match", () => {
      const store = new TaskStore(tmpDir);
      store.save(makeTask({ id: "abc" }));
      store.save(makeTask({ id: "abcdef" }));

      const result = store.findByPrefix("abc");
      expect(result).not.toBeNull();
      expect(result!.id).toBe("abc");
    });
  });
});
