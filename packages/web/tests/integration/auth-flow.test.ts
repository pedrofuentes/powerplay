import { describe, it, expect, vi, beforeEach } from "vitest";

// In-memory store for realistic behavior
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

const API_TOKEN = "test-secret-token-123";

function makePostRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function makeGetRequest(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/tasks", {
    method: "GET",
    headers,
  });
}

describe("Auth flow integration", () => {
  beforeEach(() => {
    mockTasks.clear();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  describe("when POWERPLAY_API_TOKEN is set", () => {
    beforeEach(() => {
      vi.stubEnv("POWERPLAY_API_TOKEN", API_TOKEN);
    });

    it("rejects unauthenticated POST with 401", async () => {
      const res = await POST(makePostRequest({ title: "Secret task" }));
      expect(res.status).toBe(401);

      const body = await res.json();
      expect(body.error).toContain("Authentication required");

      // Task should NOT have been stored
      expect(mockTasks.size).toBe(0);
    });

    it("rejects unauthenticated GET with 401", async () => {
      const res = await GET(makeGetRequest());
      expect(res.status).toBe(401);
    });

    it("rejects wrong token with 403", async () => {
      const res = await POST(makePostRequest({ title: "Task" }, { authorization: "Bearer wrong" }));
      expect(res.status).toBe(403);
      expect(mockTasks.size).toBe(0);
    });

    it("allows authenticated POST and creates task", async () => {
      const res = await POST(
        makePostRequest(
          { title: "Authenticated task", priority: "high" },
          { authorization: `Bearer ${API_TOKEN}` },
        ),
      );
      expect(res.status).toBe(201);

      const body = await res.json();
      expect(body.title).toBe("Authenticated task");
      expect(mockTasks.size).toBe(1);
    });

    it("allows authenticated GET and returns tasks", async () => {
      // Seed a task
      mockTasks.set("t1", { id: "t1", title: "Existing", status: "pending" });

      const res = await GET(makeGetRequest({ authorization: `Bearer ${API_TOKEN}` }));
      expect(res.status).toBe(200);

      const tasks = await res.json();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].title).toBe("Existing");
    });

    it("returns 401 before 400 — auth check happens before validation", async () => {
      // Send invalid body (missing title) WITHOUT auth
      const res = await POST(makePostRequest({ description: "no title" }));

      // Should get 401 (auth), not 400 (validation)
      expect(res.status).toBe(401);
      expect(mockTasks.size).toBe(0);
    });

    it("returns 400 for invalid body when authenticated", async () => {
      // Send invalid body WITH valid auth
      const res = await POST(
        makePostRequest({ description: "no title" }, { authorization: `Bearer ${API_TOKEN}` }),
      );

      // Should get 400 because auth passed but validation failed
      expect(res.status).toBe(400);
      expect(mockTasks.size).toBe(0);
    });

    it("rejects Authorization header without Bearer prefix", async () => {
      const res = await POST(
        makePostRequest({ title: "Task" }, { authorization: `Token ${API_TOKEN}` }),
      );
      expect(res.status).toBe(401);
    });
  });

  describe("when POWERPLAY_API_TOKEN is not set", () => {
    beforeEach(() => {
      delete process.env["POWERPLAY_API_TOKEN"];
    });

    it("allows unauthenticated POST (dev mode)", async () => {
      const res = await POST(makePostRequest({ title: "Dev task" }));
      expect(res.status).toBe(201);

      const body = await res.json();
      expect(body.title).toBe("Dev task");
      expect(mockTasks.size).toBe(1);
    });

    it("allows unauthenticated GET (dev mode)", async () => {
      mockTasks.set("t1", { id: "t1", title: "Task", status: "pending" });

      const res = await GET(makeGetRequest());
      expect(res.status).toBe(200);

      const tasks = await res.json();
      expect(tasks).toHaveLength(1);
    });

    it("still validates input even without auth", async () => {
      const res = await POST(makePostRequest({ description: "no title" }));
      expect(res.status).toBe(400);
      expect(mockTasks.size).toBe(0);
    });
  });
});
