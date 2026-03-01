import { describe, it, expect, vi, beforeEach } from "vitest";

// In-memory store maps for realistic behavior
const mockTasks = new Map<string, Record<string, unknown>>();

vi.mock("@powerplay/core", () => ({
  TaskStore: vi.fn().mockImplementation(() => ({
    save: vi.fn((task: Record<string, unknown>) => {
      mockTasks.set(task.id as string, { ...task });
    }),
    get: vi.fn((id: string) => mockTasks.get(id) ?? undefined),
    list: vi.fn(() => Array.from(mockTasks.values())),
    delete: vi.fn((id: string) => mockTasks.delete(id)),
  })),
  TeamStore: vi.fn().mockImplementation(() => ({
    list: vi.fn().mockReturnValue([]),
    get: vi.fn(),
    save: vi.fn(),
  })),
  SessionStore: vi.fn().mockImplementation(() => ({
    list: vi.fn().mockReturnValue([]),
    get: vi.fn(),
    save: vi.fn(),
  })),
}));

import { GET, POST } from "@/app/api/tasks/route";
import { POST as APPROVE } from "@/app/api/tasks/[id]/approve/route";
import { POST as REJECT } from "@/app/api/tasks/[id]/reject/route";

function makePostRequest(body: unknown, url = "http://localhost/api/tasks"): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeGetRequest(url = "http://localhost/api/tasks"): Request {
  return new Request(url, { method: "GET" });
}

function makeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("Task lifecycle integration", () => {
  beforeEach(() => {
    mockTasks.clear();
    vi.clearAllMocks();
  });

  it("creates a task via POST and retrieves it via GET", async () => {
    const createRes = await POST(makePostRequest({ title: "Integration task", priority: "high" }));
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.id).toBeDefined();
    expect(created.title).toBe("Integration task");

    // The task should now be in the in-memory store
    const listRes = await GET(makeGetRequest());
    expect(listRes.status).toBe(200);
    const tasks = await listRes.json();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe(created.id);
    expect(tasks[0].title).toBe("Integration task");
  });

  it("creates multiple tasks and lists them all", async () => {
    await POST(makePostRequest({ title: "Task A" }));
    await POST(makePostRequest({ title: "Task B" }));
    await POST(makePostRequest({ title: "Task C" }));

    const listRes = await GET(makeGetRequest());
    const tasks = await listRes.json();
    expect(tasks).toHaveLength(3);

    const titles = tasks.map((t: Record<string, unknown>) => t.title);
    expect(titles).toContain("Task A");
    expect(titles).toContain("Task B");
    expect(titles).toContain("Task C");
  });

  it("creates tasks with different priorities and all are stored", async () => {
    await POST(makePostRequest({ title: "Low", priority: "low" }));
    await POST(makePostRequest({ title: "High", priority: "high" }));
    await POST(makePostRequest({ title: "Critical", priority: "critical" }));

    const listRes = await GET(makeGetRequest());
    const tasks = (await listRes.json()) as Record<string, unknown>[];
    expect(tasks).toHaveLength(3);

    const priorities = tasks.map((t) => t.priority);
    expect(priorities).toContain("low");
    expect(priorities).toContain("high");
    expect(priorities).toContain("critical");
  });

  it("approves a planned task and verifies state change persists", async () => {
    // Seed a planned task directly into the store
    const taskId = "approve-test-1";
    mockTasks.set(taskId, {
      id: taskId,
      title: "Plan me",
      status: "planned",
      createdBy: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const req = new Request(`http://localhost/api/tasks/${taskId}/approve`, { method: "POST" });
    const res = await APPROVE(req, makeContext(taskId));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.status).toBe("approved");

    // Verify the store was updated
    const stored = mockTasks.get(taskId);
    expect(stored).toBeDefined();
    expect(stored!.status).toBe("approved");
  });

  it("rejects a planned task and verifies reason is stored", async () => {
    const taskId = "reject-test-1";
    mockTasks.set(taskId, {
      id: taskId,
      title: "Reject me",
      status: "planned",
      createdBy: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const req = makePostRequest(
      { reason: "Not feasible" },
      `http://localhost/api/tasks/${taskId}/reject`,
    );
    const res = await REJECT(req, makeContext(taskId));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.status).toBe("rejected");
    expect(body.result).toBe("Not feasible");

    // Verify the store was updated with rejected status and reason
    const stored = mockTasks.get(taskId);
    expect(stored).toBeDefined();
    expect(stored!.status).toBe("rejected");
    expect(stored!.result).toBe("Not feasible");
  });

  it("returns 400 for POST with missing title", async () => {
    const res = await POST(makePostRequest({ description: "no title" }));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toBe("Validation failed");

    // No task should have been stored
    const listRes = await GET(makeGetRequest());
    const tasks = await listRes.json();
    expect(tasks).toHaveLength(0);
  });

  it("returns 400 for POST with invalid priority", async () => {
    const res = await POST(makePostRequest({ title: "Bad priority", priority: "urgent" }));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toBe("Validation failed");
    expect(mockTasks.size).toBe(0);
  });

  it("returns 400 for POST with invalid JSON body", async () => {
    const req = new Request("http://localhost/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not valid json",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockTasks.size).toBe(0);
  });

  it("returns 404 when approving a non-existent task", async () => {
    const req = new Request("http://localhost/api/tasks/ghost/approve", {
      method: "POST",
    });
    const res = await APPROVE(req, makeContext("ghost"));
    expect(res.status).toBe(404);
  });

  it("returns 400 when approving a task not in planned status", async () => {
    const taskId = "pending-task";
    mockTasks.set(taskId, {
      id: taskId,
      title: "Pending",
      status: "pending",
      createdBy: "user-1",
    });

    const req = new Request(`http://localhost/api/tasks/${taskId}/approve`, { method: "POST" });
    const res = await APPROVE(req, makeContext(taskId));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toContain("Cannot approve");

    // Task status should not have changed
    expect(mockTasks.get(taskId)!.status).toBe("pending");
  });

  it("returns 400 when rejecting without a reason", async () => {
    const taskId = "no-reason-task";
    mockTasks.set(taskId, {
      id: taskId,
      title: "Needs reason",
      status: "planned",
      createdBy: "user-1",
    });

    const req = new Request(`http://localhost/api/tasks/${taskId}/reject`, { method: "POST" });
    const res = await REJECT(req, makeContext(taskId));
    expect(res.status).toBe(400);

    // Task status should not have changed
    expect(mockTasks.get(taskId)!.status).toBe("planned");
  });

  it("handles full create → approve lifecycle", async () => {
    // Create a task
    const createRes = await POST(makePostRequest({ title: "Full lifecycle", priority: "high" }));
    const created = await createRes.json();
    const taskId = created.id as string;

    // Manually transition to planned (simulating manager planning)
    mockTasks.set(taskId, { ...mockTasks.get(taskId)!, status: "planned" });

    // Approve it
    const approveReq = new Request(`http://localhost/api/tasks/${taskId}/approve`, {
      method: "POST",
    });
    const approveRes = await APPROVE(approveReq, makeContext(taskId));
    expect(approveRes.status).toBe(200);

    const approved = await approveRes.json();
    expect(approved.status).toBe("approved");
    expect(approved.title).toBe("Full lifecycle");
  });

  it("handles full create → reject lifecycle", async () => {
    // Create a task
    const createRes = await POST(makePostRequest({ title: "Will be rejected" }));
    const created = await createRes.json();
    const taskId = created.id as string;

    // Transition to planned
    mockTasks.set(taskId, { ...mockTasks.get(taskId)!, status: "planned" });

    // Reject it
    const rejectReq = makePostRequest(
      { reason: "Out of scope" },
      `http://localhost/api/tasks/${taskId}/reject`,
    );
    const rejectRes = await REJECT(rejectReq, makeContext(taskId));
    expect(rejectRes.status).toBe(200);

    const rejected = await rejectRes.json();
    expect(rejected.status).toBe("rejected");
    expect(rejected.result).toBe("Out of scope");

    // Verify the final store state
    const stored = mockTasks.get(taskId)!;
    expect(stored.status).toBe("rejected");
    expect(stored.result).toBe("Out of scope");
  });
});
