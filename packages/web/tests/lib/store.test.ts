import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@powerplay/core", () => ({
  TeamStore: vi.fn().mockImplementation(() => ({
    list: vi.fn().mockReturnValue([]),
    get: vi.fn(),
    save: vi.fn(),
  })),
  TaskStore: vi.fn().mockImplementation(() => ({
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

import { getTeamStore, getTaskStore, getSessionStore } from "@/lib/store";
import { TeamStore, TaskStore, SessionStore } from "@powerplay/core";

describe("store singletons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getTeamStore returns a TeamStore instance", () => {
    const store = getTeamStore();
    expect(store).toBeDefined();
    expect(TeamStore).toHaveBeenCalled();
  });

  it("getTaskStore returns a TaskStore instance", () => {
    const store = getTaskStore();
    expect(store).toBeDefined();
    expect(TaskStore).toHaveBeenCalled();
  });

  it("getSessionStore returns a SessionStore instance", () => {
    const store = getSessionStore();
    expect(store).toBeDefined();
    expect(SessionStore).toHaveBeenCalled();
  });
});
