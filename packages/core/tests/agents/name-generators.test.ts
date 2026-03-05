import { describe, it, expect } from "vitest";
import {
  generateAgentName,
  PHONETIC_NAMES,
  CELESTIAL_NAMES,
} from "../../src/agents/name-generators.js";

describe("generateAgentName", () => {
  describe("role-title strategy", () => {
    it("returns the role title as-is", () => {
      expect(generateAgentName("role-title", 0, "Frontend Lead")).toBe("Frontend Lead");
    });

    it("returns the role title for any index", () => {
      expect(generateAgentName("role-title", 5, "Backend Developer")).toBe("Backend Developer");
    });
  });

  describe("phonetic strategy", () => {
    it("returns NATO phonetic alphabet name for index 0", () => {
      expect(generateAgentName("phonetic", 0)).toBe("Alpha");
    });

    it("returns NATO phonetic alphabet name for index 1", () => {
      expect(generateAgentName("phonetic", 1)).toBe("Bravo");
    });

    it("returns correct names for all standard positions", () => {
      const expected = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
      for (let i = 0; i < expected.length; i++) {
        expect(generateAgentName("phonetic", i)).toBe(expected[i]);
      }
    });

    it("wraps around when index exceeds alphabet length", () => {
      const len = PHONETIC_NAMES.length;
      expect(generateAgentName("phonetic", len)).toBe(`${PHONETIC_NAMES[0]} 2`);
      expect(generateAgentName("phonetic", len + 1)).toBe(`${PHONETIC_NAMES[1]} 2`);
    });

    it("handles large indices gracefully", () => {
      const name = generateAgentName("phonetic", 100);
      expect(name).toBeTruthy();
      expect(typeof name).toBe("string");
      expect(name.length).toBeGreaterThan(0);
    });
  });

  describe("celestial strategy", () => {
    it("returns celestial body name for index 0", () => {
      expect(generateAgentName("celestial", 0)).toBe(CELESTIAL_NAMES[0]);
    });

    it("returns different names for different indices", () => {
      const name0 = generateAgentName("celestial", 0);
      const name1 = generateAgentName("celestial", 1);
      expect(name0).not.toBe(name1);
    });

    it("wraps around when index exceeds list length", () => {
      const len = CELESTIAL_NAMES.length;
      expect(generateAgentName("celestial", len)).toBe(`${CELESTIAL_NAMES[0]} 2`);
    });

    it("handles large indices gracefully", () => {
      const name = generateAgentName("celestial", 100);
      expect(name).toBeTruthy();
      expect(typeof name).toBe("string");
    });
  });

  describe("numbered strategy", () => {
    it("returns 'Agent 1' for index 0", () => {
      expect(generateAgentName("numbered", 0)).toBe("Agent 1");
    });

    it("returns 'Agent 2' for index 1", () => {
      expect(generateAgentName("numbered", 1)).toBe("Agent 2");
    });

    it("returns sequential numbers", () => {
      for (let i = 0; i < 10; i++) {
        expect(generateAgentName("numbered", i)).toBe(`Agent ${i + 1}`);
      }
    });

    it("handles large indices", () => {
      expect(generateAgentName("numbered", 999)).toBe("Agent 1000");
    });
  });

  describe("custom strategy", () => {
    it("returns role title as fallback when no custom name provided", () => {
      expect(generateAgentName("custom", 0, "Frontend Lead")).toBe("Frontend Lead");
    });

    it("returns role title for any index when no custom name", () => {
      expect(generateAgentName("custom", 3, "QA Engineer")).toBe("QA Engineer");
    });
  });

  describe("edge cases", () => {
    it("handles negative index for numbered strategy", () => {
      // Should still produce a valid string
      const name = generateAgentName("numbered", -1);
      expect(typeof name).toBe("string");
      expect(name).toBe("Agent 0");
    });

    it("role-title returns empty string fallback when no role provided", () => {
      const name = generateAgentName("role-title", 0);
      expect(name).toBe("Agent");
    });
  });
});

describe("PHONETIC_NAMES", () => {
  it("has at least 26 entries (NATO alphabet)", () => {
    expect(PHONETIC_NAMES.length).toBeGreaterThanOrEqual(26);
  });

  it("contains no duplicates", () => {
    const unique = new Set(PHONETIC_NAMES);
    expect(unique.size).toBe(PHONETIC_NAMES.length);
  });

  it("all entries are non-empty strings", () => {
    for (const name of PHONETIC_NAMES) {
      expect(typeof name).toBe("string");
      expect(name.length).toBeGreaterThan(0);
    }
  });
});

describe("CELESTIAL_NAMES", () => {
  it("has a reasonable number of entries", () => {
    expect(CELESTIAL_NAMES.length).toBeGreaterThanOrEqual(10);
  });

  it("contains no duplicates", () => {
    const unique = new Set(CELESTIAL_NAMES);
    expect(unique.size).toBe(CELESTIAL_NAMES.length);
  });

  it("all entries are non-empty strings", () => {
    for (const name of CELESTIAL_NAMES) {
      expect(typeof name).toBe("string");
      expect(name.length).toBeGreaterThan(0);
    }
  });
});
