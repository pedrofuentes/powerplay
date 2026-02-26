import { describe, it, expect, vi, beforeEach } from "vitest";

const mockList = vi.fn();

vi.mock("@powerplay/core", () => ({
  TeamStore: vi.fn().mockImplementation(() => ({
    list: mockList,
  })),
  TaskStore: vi.fn(),
  SessionStore: vi.fn(),
}));

import { GET } from "@/app/api/teams/route";

describe("GET /api/teams", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a list of teams as JSON", async () => {
    const teams = [
      { id: "t1", name: "Alpha", description: "Team Alpha", members: [] },
      { id: "t2", name: "Beta", description: "Team Beta", members: [] },
    ];
    mockList.mockReturnValue(teams);

    const response = await GET();

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual(teams);
  });

  it("returns an empty array when no teams exist", async () => {
    mockList.mockReturnValue([]);

    const response = await GET();

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual([]);
  });
});
