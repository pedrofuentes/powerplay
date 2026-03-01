import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TaskStore } from "../../src/persistence/tasks.js";
import { TeamStore } from "../../src/persistence/teams.js";
import { SessionStore } from "../../src/persistence/sessions.js";
import { KnowledgeStore } from "../../src/persistence/knowledge.js";
import { makeTask, makeTeam } from "../helpers/factories.js";

describe("Store Integration", () => {
  let tmpDir: string;
  let taskStore: TaskStore;
  let teamStore: TeamStore;
  let sessionStore: SessionStore;
  let knowledgeStore: KnowledgeStore;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "powerplay-integration-"));
    taskStore = new TaskStore(tmpDir);
    teamStore = new TeamStore(tmpDir);
    sessionStore = new SessionStore(tmpDir);
    knowledgeStore = new KnowledgeStore(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── TaskStore ──────────────────────────────────────────────────────────────

  it("should persist and retrieve tasks across store instances", () => {
    const task = makeTask({ id: "task-1", title: "Test task" });
    taskStore.save(task);

    // Create a new store instance pointing to same directory
    const freshStore = new TaskStore(tmpDir);
    const retrieved = freshStore.get("task-1");
    expect(retrieved).not.toBeNull();
    expect(retrieved!.title).toBe("Test task");
  });

  it("should handle task status updates through store", () => {
    const task = makeTask({ id: "lifecycle-task", title: "Lifecycle test" });
    taskStore.save(task);

    const updated = { ...task, status: "completed" as const, updatedAt: new Date() };
    taskStore.save(updated);

    const retrieved = taskStore.get("lifecycle-task");
    expect(retrieved!.status).toBe("completed");
  });

  it("should filter tasks by status", () => {
    const statuses = ["pending", "completed", "pending"] as const;
    for (let i = 0; i < statuses.length; i++) {
      taskStore.save(
        makeTask({
          id: `task-filter-${i}`,
          title: `Task ${statuses[i]}`,
          status: statuses[i],
        }),
      );
    }

    const pending = taskStore.listByStatus("pending");
    expect(pending.length).toBe(2);

    const completed = taskStore.listByStatus("completed");
    expect(completed.length).toBe(1);
  });

  it("should invalidate cache when data changes", () => {
    taskStore.save(makeTask({ id: "cached-task", title: "Cached" }));

    const list1 = taskStore.list();
    expect(list1.length).toBe(1);

    taskStore.save(makeTask({ id: "new-task", title: "New" }));

    const list2 = taskStore.list();
    expect(list2.length).toBe(2);
  });

  it("should remove entries on delete", () => {
    taskStore.save(makeTask({ id: "doomed-task", title: "Will be deleted" }));

    expect(taskStore.get("doomed-task")).not.toBeNull();
    taskStore.delete("doomed-task");
    expect(taskStore.get("doomed-task")).toBeNull();
    expect(taskStore.list().length).toBe(0);
  });

  // ── TeamStore ──────────────────────────────────────────────────────────────

  it("should persist and retrieve teams", () => {
    const team = makeTeam({ id: "team-int", name: "Integration Team" });
    teamStore.save(team);

    const freshStore = new TeamStore(tmpDir);
    const retrieved = freshStore.get("team-int");
    expect(retrieved).not.toBeNull();
    expect(retrieved!.name).toBe("Integration Team");
    expect(retrieved!.members.length).toBe(1);
  });

  it("should find teams by name", () => {
    teamStore.save(makeTeam({ id: "team-a", name: "Alpha" }));
    teamStore.save(makeTeam({ id: "team-b", name: "Beta" }));

    expect(teamStore.findByName("Alpha")).not.toBeNull();
    expect(teamStore.findByName("Alpha")!.id).toBe("team-a");
    expect(teamStore.findByName("Gamma")).toBeNull();
  });

  // ── SessionStore ───────────────────────────────────────────────────────────

  it("should persist and retrieve sessions", () => {
    sessionStore.save({
      id: "session-1",
      teamId: "team-1",
      agentId: "agent-1",
      status: "active",
      messages: [{ role: "user", content: "Hello" }],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const sessions = sessionStore.listByAgent("agent-1");
    expect(sessions.length).toBe(1);
    expect(sessions[0].status).toBe("active");
  });

  it("should filter sessions by team", () => {
    sessionStore.save({
      id: "s1",
      teamId: "team-a",
      agentId: "agent-1",
      status: "active",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    sessionStore.save({
      id: "s2",
      teamId: "team-b",
      agentId: "agent-2",
      status: "completed",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(sessionStore.listByTeam("team-a").length).toBe(1);
    expect(sessionStore.listByTeam("team-b").length).toBe(1);
    expect(sessionStore.listByTeam("team-c").length).toBe(0);
  });

  // ── KnowledgeStore ─────────────────────────────────────────────────────────

  it("should store and query knowledge entries", () => {
    knowledgeStore.save({
      id: "entry-1",
      teamId: "team-1",
      scope: "team",
      scopeId: "team-1",
      type: "fact",
      content: "The auth module uses JWT tokens for authentication",
      source: "task-result",
      createdAt: new Date(),
      tags: ["auth", "jwt"],
      importance: 0.8,
    });

    knowledgeStore.save({
      id: "entry-2",
      teamId: "team-1",
      scope: "team",
      scopeId: "team-1",
      type: "fact",
      content: "Database uses PostgreSQL with connection pooling",
      source: "task-result",
      createdAt: new Date(),
      tags: ["database", "postgresql"],
      importance: 0.7,
    });

    const results = knowledgeStore.query({ teamId: "team-1", text: "authentication JWT" });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].entry.content).toContain("JWT");
  });

  it("should filter knowledge by team", () => {
    knowledgeStore.save({
      id: "k1",
      teamId: "team-a",
      scope: "team",
      scopeId: "team-a",
      type: "decision",
      content: "Use React for UI",
      source: "planning",
      createdAt: new Date(),
      tags: ["react"],
      importance: 0.5,
    });
    knowledgeStore.save({
      id: "k2",
      teamId: "team-b",
      scope: "team",
      scopeId: "team-b",
      type: "pattern",
      content: "Use repository pattern for data access",
      source: "review",
      createdAt: new Date(),
      tags: ["architecture"],
      importance: 0.6,
    });

    expect(knowledgeStore.listByTeam("team-a").length).toBe(1);
    expect(knowledgeStore.listByTeam("team-b").length).toBe(1);
  });

  it("should filter knowledge by type", () => {
    knowledgeStore.save({
      id: "k-fact",
      teamId: "team-1",
      scope: "team",
      scopeId: "team-1",
      type: "fact",
      content: "Node.js 22 is required",
      source: "docs",
      createdAt: new Date(),
      tags: ["node"],
      importance: 0.9,
    });
    knowledgeStore.save({
      id: "k-decision",
      teamId: "team-1",
      scope: "team",
      scopeId: "team-1",
      type: "decision",
      content: "Use pnpm over npm",
      source: "meeting",
      createdAt: new Date(),
      tags: ["tooling"],
      importance: 0.7,
    });

    expect(knowledgeStore.listByType("fact").length).toBe(1);
    expect(knowledgeStore.listByType("decision").length).toBe(1);
    expect(knowledgeStore.listByType("pattern").length).toBe(0);
  });

  // ── Cross-store interactions ───────────────────────────────────────────────

  it("should handle concurrent operations across stores in same directory", () => {
    // All stores write to the same basePath but different subdirectories
    taskStore.save(makeTask({ id: "cross-task" }));
    teamStore.save(makeTeam({ id: "cross-team" }));
    sessionStore.save({
      id: "cross-session",
      teamId: "cross-team",
      agentId: "agent-1",
      status: "active",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    knowledgeStore.save({
      id: "cross-knowledge",
      teamId: "cross-team",
      scope: "team",
      scopeId: "cross-team",
      type: "fact",
      content: "Cross-store test",
      source: "test",
      createdAt: new Date(),
      tags: [],
      importance: 0.5,
    });

    // Each store should only see its own data
    expect(taskStore.list().length).toBe(1);
    expect(teamStore.list().length).toBe(1);
    expect(sessionStore.list().length).toBe(1);
    expect(knowledgeStore.list().length).toBe(1);
  });

  it("should preserve date types through serialization roundtrip", () => {
    const now = new Date();
    taskStore.save(makeTask({ id: "date-task", createdAt: now, updatedAt: now }));

    // Read from a fresh store instance (no cache)
    const freshStore = new TaskStore(tmpDir);
    const retrieved = freshStore.get("date-task");
    expect(retrieved).not.toBeNull();
    expect(retrieved!.createdAt).toBeInstanceOf(Date);
    expect(retrieved!.updatedAt).toBeInstanceOf(Date);
    expect(retrieved!.createdAt.getTime()).toBe(now.getTime());
  });
});
