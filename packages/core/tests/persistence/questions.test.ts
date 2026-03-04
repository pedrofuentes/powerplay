import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { QuestionStore } from "../../src/persistence/questions.js";
import type { Question, QuestionStatus } from "../../src/persistence/questions.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: overrides.id ?? "q-1",
    teamId: overrides.teamId ?? "team-1",
    taskId: overrides.taskId ?? "task-1",
    agentId: overrides.agentId ?? "agent-1",
    agentName: overrides.agentName ?? "Developer",
    question: overrides.question ?? "Should I use REST or GraphQL?",
    context: overrides.context,
    options: overrides.options,
    status: overrides.status ?? "pending",
    answer: overrides.answer,
    askedAt: overrides.askedAt ?? new Date("2025-06-15T10:00:00.000Z"),
    answeredAt: overrides.answeredAt,
    timeoutMs: overrides.timeoutMs,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("QuestionStore", () => {
  let tmpDir: string;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "questionstore-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── save / get round-trip ─────────────────────────────────────────────────

  it("should save and retrieve a question by id", () => {
    const store = new QuestionStore(tmpDir);
    const question = makeQuestion({ id: "q1", question: "Which database?" });

    store.save(question);
    const loaded = store.get("q1");

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("q1");
    expect(loaded!.teamId).toBe("team-1");
    expect(loaded!.question).toBe("Which database?");
    expect(loaded!.status).toBe("pending");
    expect(loaded!.agentName).toBe("Developer");
  });

  it("should return null for non-existent question", () => {
    const store = new QuestionStore(tmpDir);
    expect(store.get("ghost")).toBeNull();
  });

  it("should preserve optional fields", () => {
    const store = new QuestionStore(tmpDir);
    store.save(
      makeQuestion({
        id: "q-opts",
        context: "The spec mentions both REST and GraphQL",
        options: ["REST", "GraphQL", "Both"],
        timeoutMs: 60000,
      }),
    );

    const loaded = store.get("q-opts");
    expect(loaded!.context).toBe("The spec mentions both REST and GraphQL");
    expect(loaded!.options).toEqual(["REST", "GraphQL", "Both"]);
    expect(loaded!.timeoutMs).toBe(60000);
  });

  // ── list ──────────────────────────────────────────────────────────────────

  it("should list all questions", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1" }));
    store.save(makeQuestion({ id: "q2" }));
    store.save(makeQuestion({ id: "q3" }));

    expect(store.list()).toHaveLength(3);
  });

  it("should return empty list when no questions exist", () => {
    const store = new QuestionStore(tmpDir);
    expect(store.list()).toEqual([]);
  });

  // ── listPending ───────────────────────────────────────────────────────────

  it("should list only pending questions", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));
    store.save(makeQuestion({ id: "q2", status: "answered", answer: "REST" }));
    store.save(makeQuestion({ id: "q3", status: "pending" }));
    store.save(makeQuestion({ id: "q4", status: "timed_out" }));

    const pending = store.listPending();
    expect(pending).toHaveLength(2);
    expect(pending.map((q) => q.id).sort()).toEqual(["q1", "q3"]);
  });

  it("should filter pending questions by teamId", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", teamId: "team-a", status: "pending" }));
    store.save(makeQuestion({ id: "q2", teamId: "team-b", status: "pending" }));
    store.save(makeQuestion({ id: "q3", teamId: "team-a", status: "pending" }));

    const pending = store.listPending("team-a");
    expect(pending).toHaveLength(2);
    expect(pending.map((q) => q.id).sort()).toEqual(["q1", "q3"]);
  });

  it("should return empty array when no pending questions match teamId", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", teamId: "team-x", status: "answered", answer: "yes" }));

    expect(store.listPending("team-x")).toEqual([]);
  });

  // ── listByTask ────────────────────────────────────────────────────────────

  it("should filter questions by taskId", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", taskId: "task-a" }));
    store.save(makeQuestion({ id: "q2", taskId: "task-b" }));
    store.save(makeQuestion({ id: "q3", taskId: "task-a" }));

    const taskA = store.listByTask("task-a");
    expect(taskA).toHaveLength(2);
    expect(taskA.map((q) => q.id).sort()).toEqual(["q1", "q3"]);
  });

  // ── listByTeam ────────────────────────────────────────────────────────────

  it("should filter questions by teamId", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", teamId: "team-a" }));
    store.save(makeQuestion({ id: "q2", teamId: "team-b" }));
    store.save(makeQuestion({ id: "q3", teamId: "team-a" }));

    const teamA = store.listByTeam("team-a");
    expect(teamA).toHaveLength(2);
  });

  // ── listByAgent ───────────────────────────────────────────────────────────

  it("should filter questions by agentId", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", agentId: "agent-a" }));
    store.save(makeQuestion({ id: "q2", agentId: "agent-b" }));
    store.save(makeQuestion({ id: "q3", agentId: "agent-a" }));

    const agentA = store.listByAgent("agent-a");
    expect(agentA).toHaveLength(2);
  });

  // ── answer ────────────────────────────────────────────────────────────────

  it("should answer a pending question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));

    const answered = store.answer("q1", "Use REST");
    expect(answered).not.toBeNull();
    expect(answered!.status).toBe("answered");
    expect(answered!.answer).toBe("Use REST");
    expect(answered!.answeredAt).toBeInstanceOf(Date);

    // Verify persisted
    const loaded = store.get("q1");
    expect(loaded!.status).toBe("answered");
    expect(loaded!.answer).toBe("Use REST");
  });

  it("should return null when answering a non-existent question", () => {
    const store = new QuestionStore(tmpDir);
    expect(store.answer("ghost", "answer")).toBeNull();
  });

  it("should return null when answering an already answered question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(
      makeQuestion({
        id: "q1",
        status: "answered",
        answer: "old answer",
        answeredAt: new Date(),
      }),
    );

    expect(store.answer("q1", "new answer")).toBeNull();
  });

  it("should return null when answering a timed-out question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "timed_out" }));

    expect(store.answer("q1", "too late")).toBeNull();
  });

  // ── timeout ───────────────────────────────────────────────────────────────

  it("should timeout a pending question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));

    const timedOut = store.timeout("q1");
    expect(timedOut).not.toBeNull();
    expect(timedOut!.status).toBe("timed_out");
    expect(timedOut!.answeredAt).toBeInstanceOf(Date);

    const loaded = store.get("q1");
    expect(loaded!.status).toBe("timed_out");
  });

  it("should return null when timing out a non-existent question", () => {
    const store = new QuestionStore(tmpDir);
    expect(store.timeout("ghost")).toBeNull();
  });

  it("should return null when timing out an already answered question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(
      makeQuestion({ id: "q1", status: "answered", answer: "yes", answeredAt: new Date() }),
    );

    expect(store.timeout("q1")).toBeNull();
  });

  // ── skip ──────────────────────────────────────────────────────────────────

  it("should skip a pending question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));

    const skipped = store.skip("q1");
    expect(skipped).not.toBeNull();
    expect(skipped!.status).toBe("skipped");
    expect(skipped!.answeredAt).toBeInstanceOf(Date);
  });

  it("should return null when skipping a non-pending question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "timed_out" }));

    expect(store.skip("q1")).toBeNull();
  });

  // ── delete ────────────────────────────────────────────────────────────────

  it("should delete a question", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "del-me" }));

    expect(store.delete("del-me")).toBe(true);
    expect(store.get("del-me")).toBeNull();
  });

  it("should return false when deleting a non-existent question", () => {
    const store = new QuestionStore(tmpDir);
    expect(store.delete("ghost")).toBe(false);
  });

  // ── clearByTeam ───────────────────────────────────────────────────────────

  it("should clear all questions for a team", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", teamId: "team-a" }));
    store.save(makeQuestion({ id: "q2", teamId: "team-b" }));
    store.save(makeQuestion({ id: "q3", teamId: "team-a" }));

    store.clearByTeam("team-a");
    expect(store.listByTeam("team-a")).toEqual([]);
    expect(store.listByTeam("team-b")).toHaveLength(1);
  });

  // ── clear ─────────────────────────────────────────────────────────────────

  it("should clear all questions", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1" }));
    store.save(makeQuestion({ id: "q2" }));

    store.clear();
    expect(store.list()).toEqual([]);
  });

  // ── overwrite ─────────────────────────────────────────────────────────────

  it("should overwrite a question when saved with the same id", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", question: "Original?" }));
    store.save(makeQuestion({ id: "q1", question: "Updated?" }));

    const loaded = store.get("q1");
    expect(loaded!.question).toBe("Updated?");
  });

  // ── status transitions: only pending can transition ───────────────────────

  it("should not allow double-answering", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));

    const first = store.answer("q1", "First answer");
    expect(first).not.toBeNull();

    const second = store.answer("q1", "Second answer");
    expect(second).toBeNull();

    // Original answer preserved
    const loaded = store.get("q1");
    expect(loaded!.answer).toBe("First answer");
  });

  it("should not allow skipping after timeout", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));

    store.timeout("q1");
    expect(store.skip("q1")).toBeNull();
  });

  it("should not allow timeout after skip", () => {
    const store = new QuestionStore(tmpDir);
    store.save(makeQuestion({ id: "q1", status: "pending" }));

    store.skip("q1");
    expect(store.timeout("q1")).toBeNull();
  });
});
