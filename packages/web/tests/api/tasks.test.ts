import { describe, it, expect, vi, beforeEach } from "vitest";

const mockList = vi.fn();
const mockSave = vi.fn();

vi.mock("@powerplay/core", () => ({
  TaskStore: vi.fn().mockImplementation(() => ({
    list: mockList,
    save: mockSave,
  })),
  TeamStore: vi.fn(),
  SessionStore: vi.fn(),
}));

import { GET, POST } from "@/app/api/tasks/route";

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET /api/tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a list of tasks", async () => {
    const tasks = [
      { id: "1", title: "Task 1", status: "pending" },
      { id: "2", title: "Task 2", status: "approved" },
    ];
    mockList.mockReturnValue(tasks);

    const response = await GET();

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual(tasks);
  });

  it("returns an empty array when no tasks exist", async () => {
    mockList.mockReturnValue([]);

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });
});

describe("POST /api/tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a task with valid fields", async () => {
    const req = makeRequest({
      title: "New Task",
      createdBy: "user-1",
      description: "A test task",
      priority: "high",
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.title).toBe("New Task");
    expect(body.createdBy).toBe("user-1");
    expect(body.description).toBe("A test task");
    expect(body.priority).toBe("high");
    expect(body.status).toBe("pending");
    expect(body.id).toBeDefined();
    expect(mockSave).toHaveBeenCalledOnce();
  });

  it("returns 400 when title is missing", async () => {
    const req = makeRequest({ createdBy: "user-1" });

    const response = await POST(req);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe("Validation failed");
    expect(body.details).toBeDefined();
  });

  it("uses default createdBy when not provided", async () => {
    const req = makeRequest({ title: "A task" });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.createdBy).toBe("vp");
  });

  it("returns 400 for invalid JSON body", async () => {
    const req = new Request("http://localhost/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json",
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe("Invalid request body");
  });
});
