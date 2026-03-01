import { describe, it, expect, vi, beforeEach } from "vitest";

const mockListByAgent = vi.fn();

vi.mock("@powerplay/core", () => ({
  TaskStore: vi.fn(),
  TeamStore: vi.fn(),
  SessionStore: vi.fn().mockImplementation(() => ({
    listByAgent: mockListByAgent,
  })),
}));

import { GET } from "@/app/api/agents/[id]/chat/route";

function makeRequest(agentId: string): Request {
  return new Request(`http://localhost/api/agents/${agentId}/chat`, {
    method: "GET",
  });
}

function makeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("GET /api/agents/[id]/chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty messages when agent has no sessions", async () => {
    mockListByAgent.mockReturnValue([]);

    const response = await GET(makeRequest("agent-1") as never, makeContext("agent-1"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ messages: [] });
  });

  it("returns empty messages when agent has no active/paused sessions", async () => {
    mockListByAgent.mockReturnValue([
      { id: "s1", status: "completed", messages: [] },
      { id: "s2", status: "failed", messages: [] },
    ]);

    const response = await GET(makeRequest("agent-2") as never, makeContext("agent-2"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ messages: [] });
  });

  it("returns messages from an active session", async () => {
    const updatedAt = new Date().toISOString();
    mockListByAgent.mockReturnValue([
      {
        id: "session-1",
        status: "active",
        updatedAt,
        messages: [
          { role: "user", content: "Hello" },
          { role: "assistant", content: "Hi there" },
        ],
      },
    ]);

    const response = await GET(makeRequest("agent-1") as never, makeContext("agent-1"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.sessionId).toBe("session-1");
    expect(body.updatedAt).toBe(updatedAt);
    expect(body.messages).toEqual([
      { role: "user", content: "Hello" },
      { role: "agent", content: "Hi there" },
    ]);
  });

  it("maps assistant role to agent", async () => {
    mockListByAgent.mockReturnValue([
      {
        id: "s1",
        status: "active",
        updatedAt: new Date().toISOString(),
        messages: [
          { role: "assistant", content: "I am an agent" },
          { role: "user", content: "noted" },
          { role: "system", content: "system msg" },
        ],
      },
    ]);

    const response = await GET(makeRequest("agent-1") as never, makeContext("agent-1"));
    const body = await response.json();

    expect(body.messages[0].role).toBe("agent");
    expect(body.messages[1].role).toBe("user");
    expect(body.messages[2].role).toBe("system");
  });

  it("returns messages from a paused session", async () => {
    mockListByAgent.mockReturnValue([
      {
        id: "paused-session",
        status: "paused",
        updatedAt: new Date().toISOString(),
        messages: [{ role: "user", content: "paused msg" }],
      },
    ]);

    const response = await GET(makeRequest("agent-1") as never, makeContext("agent-1"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.sessionId).toBe("paused-session");
    expect(body.messages).toEqual([{ role: "user", content: "paused msg" }]);
  });

  it("prefers active session over paused when both exist", async () => {
    mockListByAgent.mockReturnValue([
      {
        id: "active-session",
        status: "active",
        updatedAt: new Date().toISOString(),
        messages: [{ role: "user", content: "active" }],
      },
      {
        id: "paused-session",
        status: "paused",
        updatedAt: new Date().toISOString(),
        messages: [{ role: "user", content: "paused" }],
      },
    ]);

    const response = await GET(makeRequest("agent-1") as never, makeContext("agent-1"));
    const body = await response.json();

    // find() returns the first match — active comes first
    expect(body.sessionId).toBe("active-session");
  });

  it("skips completed sessions and finds active one", async () => {
    mockListByAgent.mockReturnValue([
      { id: "done", status: "completed", messages: [] },
      {
        id: "live",
        status: "active",
        updatedAt: new Date().toISOString(),
        messages: [{ role: "user", content: "hello" }],
      },
    ]);

    const response = await GET(makeRequest("agent-1") as never, makeContext("agent-1"));
    const body = await response.json();

    expect(body.sessionId).toBe("live");
  });

  it("calls listByAgent with the correct agent ID from params", async () => {
    mockListByAgent.mockReturnValue([]);

    await GET(makeRequest("specific-agent") as never, makeContext("specific-agent"));

    expect(mockListByAgent).toHaveBeenCalledWith("specific-agent");
  });
});
