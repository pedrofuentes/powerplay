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

import { POST } from "@/app/api/tasks/[id]/reject/route";

function makeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

function makeRequest(body?: unknown): Request {
  return new Request("http://localhost/api/tasks/task-1/reject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("POST /api/tasks/[id]/reject", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a planned task with a custom reason", async () => {
    const task = {
      id: "task-1",
      title: "Review PR",
      status: "planned",
      createdBy: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockGet.mockReturnValue(task);

    const response = await POST(
      makeRequest({ reason: "Not relevant" }),
      makeContext("task-1"),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("rejected");
    expect(body.result).toBe("Not relevant");
    expect(mockSave).toHaveBeenCalledOnce();
  });

  it("uses default reason when no body is provided", async () => {
    const task = {
      id: "task-1",
      title: "Review PR",
      status: "planned",
      createdBy: "user-1",
    };
    mockGet.mockReturnValue(task);

    const request = new Request("http://localhost/api/tasks/task-1/reject", {
      method: "POST",
    });
    const response = await POST(request, makeContext("task-1"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.result).toBe("Rejected by user");
  });

  it("returns 404 when task does not exist", async () => {
    mockGet.mockReturnValue(undefined);

    const response = await POST(makeRequest(), makeContext("missing"));

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error).toBe("Task not found");
  });

  it("returns 400 when task is not in planned status", async () => {
    const task = {
      id: "task-2",
      title: "Already approved",
      status: "approved",
      createdBy: "user-1",
    };
    mockGet.mockReturnValue(task);

    const response = await POST(makeRequest(), makeContext("task-2"));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain("Cannot reject");
    expect(body.error).toContain("approved");
  });
});
