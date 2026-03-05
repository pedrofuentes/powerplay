import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  buildTaskIndex,
  buildQuestionIndex,
  resolveTaskRef,
  resolveQuestionRef,
  type RefIndex,
} from "../../src/utils/numbered-refs.js";

describe("buildTaskIndex", () => {
  it("maps tasks to sequential #N references", () => {
    const tasks = [
      { id: "task-abc123", title: "Setup database" },
      { id: "task-def456", title: "Create API" },
      { id: "task-ghi789", title: "Write tests" },
    ];

    const index = buildTaskIndex(tasks);
    expect(index.entries).toHaveLength(3);
    expect(index.entries[0]).toEqual({ ref: "#1", id: "task-abc123", label: "Setup database" });
    expect(index.entries[1]).toEqual({ ref: "#2", id: "task-def456", label: "Create API" });
    expect(index.entries[2]).toEqual({ ref: "#3", id: "task-ghi789", label: "Write tests" });
  });

  it("handles empty task list", () => {
    const index = buildTaskIndex([]);
    expect(index.entries).toHaveLength(0);
  });

  it("handles single task", () => {
    const index = buildTaskIndex([{ id: "t-1", title: "Solo task" }]);
    expect(index.entries).toHaveLength(1);
    expect(index.entries[0].ref).toBe("#1");
  });
});

describe("buildQuestionIndex", () => {
  it("maps questions to sequential QN references", () => {
    const questions = [
      { id: "q-aaa", question: "Redis or Memcached?" },
      { id: "q-bbb", question: "Which auth provider?" },
    ];

    const index = buildQuestionIndex(questions);
    expect(index.entries).toHaveLength(2);
    expect(index.entries[0]).toEqual({ ref: "Q1", id: "q-aaa", label: "Redis or Memcached?" });
    expect(index.entries[1]).toEqual({ ref: "Q2", id: "q-bbb", label: "Which auth provider?" });
  });

  it("handles empty question list", () => {
    const index = buildQuestionIndex([]);
    expect(index.entries).toHaveLength(0);
  });
});

describe("resolveTaskRef", () => {
  const index: RefIndex = {
    type: "task",
    entries: [
      { ref: "#1", id: "task-abc123", label: "Setup database" },
      { ref: "#2", id: "task-def456", label: "Create API" },
    ],
    createdAt: Date.now(),
  };

  it("resolves #1 to the first task ID", () => {
    expect(resolveTaskRef("#1", index)).toBe("task-abc123");
  });

  it("resolves #2 to the second task ID", () => {
    expect(resolveTaskRef("#2", index)).toBe("task-def456");
  });

  it("resolves bare number '1' to the first task ID", () => {
    expect(resolveTaskRef("1", index)).toBe("task-abc123");
  });

  it("returns null for out-of-range ref", () => {
    expect(resolveTaskRef("#99", index)).toBeNull();
  });

  it("returns null for non-numeric ref", () => {
    expect(resolveTaskRef("abc", index)).toBeNull();
  });

  it("passes through raw ID if it matches an entry", () => {
    expect(resolveTaskRef("task-abc123", index)).toBe("task-abc123");
  });

  it("returns null for empty string", () => {
    expect(resolveTaskRef("", index)).toBeNull();
  });
});

describe("resolveQuestionRef", () => {
  const index: RefIndex = {
    type: "question",
    entries: [
      { ref: "Q1", id: "q-aaa", label: "Redis or Memcached?" },
      { ref: "Q2", id: "q-bbb", label: "Which auth provider?" },
    ],
    createdAt: Date.now(),
  };

  it("resolves Q1 to the first question ID", () => {
    expect(resolveQuestionRef("Q1", index)).toBe("q-aaa");
  });

  it("resolves q2 (lowercase) to the second question ID", () => {
    expect(resolveQuestionRef("q2", index)).toBe("q-bbb");
  });

  it("resolves bare number '1' to the first question ID", () => {
    expect(resolveQuestionRef("1", index)).toBe("q-aaa");
  });

  it("returns null for out-of-range ref", () => {
    expect(resolveQuestionRef("Q99", index)).toBeNull();
  });

  it("returns null for non-numeric ref", () => {
    expect(resolveQuestionRef("abc", index)).toBeNull();
  });

  it("passes through raw ID if it matches an entry", () => {
    expect(resolveQuestionRef("q-aaa", index)).toBe("q-aaa");
  });
});
