import { describe, it, expect } from "vitest";
import { TeamConfigSchema, NamingStrategy } from "../../src/team/types.js";
import { makeTeam } from "../helpers/factories.js";

describe("NamingStrategy", () => {
  describe("valid strategies", () => {
    const validStrategies = ["role-title", "phonetic", "celestial", "numbered", "custom"] as const;

    for (const strategy of validStrategies) {
      it(`accepts "${strategy}" as a valid naming strategy`, () => {
        const result = NamingStrategy.safeParse(strategy);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toBe(strategy);
        }
      });
    }
  });

  describe("invalid strategies", () => {
    const invalidValues = ["random", "human-names", "", 123, null, undefined];

    for (const value of invalidValues) {
      it(`rejects ${JSON.stringify(value)} as naming strategy`, () => {
        const result = NamingStrategy.safeParse(value);
        expect(result.success).toBe(false);
      });
    }
  });
});

describe("TeamConfigSchema with namingStrategy", () => {
  it("defaults namingStrategy to 'role-title' when not provided", () => {
    const team = makeTeam();
    // makeTeam doesn't set namingStrategy, so it should get the default
    const parsed = TeamConfigSchema.parse(team);
    expect(parsed.namingStrategy).toBe("role-title");
  });

  it("accepts a team with explicit namingStrategy", () => {
    const team = makeTeam({ namingStrategy: "phonetic" });
    const parsed = TeamConfigSchema.parse(team);
    expect(parsed.namingStrategy).toBe("phonetic");
  });

  it("accepts all valid naming strategies on TeamConfig", () => {
    const strategies = ["role-title", "phonetic", "celestial", "numbered", "custom"] as const;

    for (const strategy of strategies) {
      const team = makeTeam({ namingStrategy: strategy });
      const parsed = TeamConfigSchema.parse(team);
      expect(parsed.namingStrategy).toBe(strategy);
    }
  });

  it("rejects invalid namingStrategy values on TeamConfig", () => {
    const team = makeTeam();
    // @ts-expect-error - intentionally passing invalid value
    team.namingStrategy = "invalid-strategy";
    expect(() => TeamConfigSchema.parse(team)).toThrow();
  });

  it("preserves backward compatibility with persisted data (no namingStrategy field)", () => {
    // Simulate loading old persisted team data that has no namingStrategy
    const rawData = {
      id: "team-old",
      name: "Legacy Team",
      description: "A team from before naming strategy existed",
      manager: makeTeam().manager,
      members: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      // namingStrategy intentionally omitted
    };

    const parsed = TeamConfigSchema.parse(rawData);
    expect(parsed.namingStrategy).toBe("role-title");
    expect(parsed.id).toBe("team-old");
  });
});
