import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGet = vi.fn();
const mockSave = vi.fn();

vi.mock("@powerplay/core", () => ({
  TaskStore: vi.fn().mockImplementation(() => ({
    get: mockGet,
    save: mockSave,
  })),
  TeamStore: vi.fn(),
  SessionStore: vi.fn(),
}));

import { POST } from "@/app/api/tasks/[id]/approve/route";

function makeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("POST /api/tasks/[id]/approve", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("approves a planned task", async () => {
    const task = {
      id: "task-1",
      title: "Do something",
      status: "planned",
      createdBy: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockGet.mockReturnValue(task);

    const request = new Request("http://localhost/api/tasks/task-1/approve", {
      method: "POST",
    });
    const response = await POST(request, makeContext("task-1"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("approved");
    expect(mockSave).toHaveBeenCalledOnce();
  });

  it("returns 404 when task does not exist", async () => {
    mockGet.mockReturnValue(undefined);

    const request = new Request("http://localhost/api/tasks/missing/approve", {
      method: "POST",
    });
    const response = await POST(request, makeContext("missing"));

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error).toBe("Task not found");
  });

  it("returns 400 when task is not in planned status", async () => {
    const task = {
      id: "task-2",
      title: "Already done",
      status: "pending",
      createdBy: "user-1",
    };
    mockGet.mockReturnValue(task);

    const request = new Request("http://localhost/api/tasks/task-2/approve", {
      method: "POST",
    });
    const response = await POST(request, makeContext("task-2"));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain("Cannot approve");
    expect(body.error).toContain("pending");
  });
});
