import { vi } from "vitest";

/**
 * Create a CliConfig-shaped object with sensible defaults.
 */
export function mockConfig(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    defaultTeam: "test-team",
    teamSource: "global",
    ...overrides,
  };
}

/**
 * Create a mock TeamStore with findByName/list and other common methods.
 * Optionally seed with initial teams keyed by name.
 */
export function mockTeamStore(
  teams: Record<string, Record<string, unknown>> = {},
) {
  const store = { ...teams };

  return {
    save: vi.fn((team: Record<string, unknown>) => {
      store[team["name"] as string] = team;
    }),
    get: vi.fn(
      (id: string) =>
        Object.values(store).find((t) => t["id"] === id) ?? null,
    ),
    list: vi.fn(() => Object.values(store)),
    findByName: vi.fn((name: string) => store[name] ?? null),
    delete: vi.fn((id: string) => {
      const entry = Object.entries(store).find(([, t]) => t["id"] === id);
      if (entry) {
        delete store[entry[0]];
        return true;
      }
      return false;
    }),
    exists: vi.fn(),
    clear: vi.fn(() => {
      for (const key of Object.keys(store)) {
        delete store[key];
      }
    }),
  };
}
