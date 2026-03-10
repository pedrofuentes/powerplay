import { describe, it, expect } from "vitest";
import { getDefaultSecurityPolicy } from "../../src/security/types.js";

describe("getDefaultSecurityPolicy", () => {
  describe("toolPolicy rate limiting defaults", () => {
    it("should default maxCallsPerWindow to 100", () => {
      const policy = getDefaultSecurityPolicy();
      expect(policy.toolPolicy.maxCallsPerWindow).toBe(100);
    });

    it("should default rateLimitWindowMs to 60000 (1 minute)", () => {
      const policy = getDefaultSecurityPolicy();
      expect(policy.toolPolicy.rateLimitWindowMs).toBe(60_000);
    });
  });
});
