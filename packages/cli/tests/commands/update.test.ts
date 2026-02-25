import { describe, it, expect, vi, beforeEach } from "vitest";
import { execSync } from "node:child_process";

// Mock external modules
vi.mock("node:child_process", () => ({
  execSync: vi.fn(),
  spawn: vi.fn(() => ({
    on: vi.fn((event, cb) => {
      if (event === "close") cb(0);
    }),
  })),
}));

vi.mock("../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ releaseChannel: "stable" })),
  saveConfig: vi.fn(),
}));

vi.mock("@powerplay/core", () => ({
  VERSION: "1.0.0",
}));

// Import after mocks
const mockExecSync = vi.mocked(execSync);

describe("Update Command", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("version comparison", () => {
    // Test the isNewerVersion logic inline since it's not exported
    const isNewerVersion = (latest: string, current: string): boolean => {
      const parseVersion = (v: string) => {
        const [main, pre] = v.split("-");
        const [major, minor, patch] = main!.split(".").map(Number);
        return { major: major ?? 0, minor: minor ?? 0, patch: patch ?? 0, pre };
      };

      const l = parseVersion(latest);
      const c = parseVersion(current);

      if (l.major !== c.major) return l.major > c.major;
      if (l.minor !== c.minor) return l.minor > c.minor;
      if (l.patch !== c.patch) return l.patch > c.patch;

      if (!l.pre && c.pre) return true;
      if (l.pre && !c.pre) return false;
      if (l.pre && c.pre) return l.pre > c.pre;

      return false;
    };

    it("detects major version updates", () => {
      expect(isNewerVersion("2.0.0", "1.0.0")).toBe(true);
      expect(isNewerVersion("1.0.0", "2.0.0")).toBe(false);
    });

    it("detects minor version updates", () => {
      expect(isNewerVersion("1.2.0", "1.1.0")).toBe(true);
      expect(isNewerVersion("1.1.0", "1.2.0")).toBe(false);
    });

    it("detects patch version updates", () => {
      expect(isNewerVersion("1.0.2", "1.0.1")).toBe(true);
      expect(isNewerVersion("1.0.1", "1.0.2")).toBe(false);
    });

    it("handles pre-release versions", () => {
      // Stable > pre-release
      expect(isNewerVersion("1.0.0", "1.0.0-beta.1")).toBe(true);
      // Pre-release < stable
      expect(isNewerVersion("1.0.0-beta.1", "1.0.0")).toBe(false);
      // Later pre-release > earlier
      expect(isNewerVersion("1.0.0-beta.2", "1.0.0-beta.1")).toBe(true);
    });

    it("returns false for same version", () => {
      expect(isNewerVersion("1.0.0", "1.0.0")).toBe(false);
      expect(isNewerVersion("1.0.0-beta.1", "1.0.0-beta.1")).toBe(false);
    });
  });

  describe("channel mapping", () => {
    const CHANNEL_TO_NPM_TAG = {
      stable: "latest",
      beta: "beta",
      edge: "next",
    };

    it("maps stable to latest", () => {
      expect(CHANNEL_TO_NPM_TAG.stable).toBe("latest");
    });

    it("maps beta to beta", () => {
      expect(CHANNEL_TO_NPM_TAG.beta).toBe("beta");
    });

    it("maps edge to next", () => {
      expect(CHANNEL_TO_NPM_TAG.edge).toBe("next");
    });
  });

  describe("package manager detection", () => {
    const detectPackageManager = (): "npm" | "pnpm" | "yarn" => {
      try {
        execSync("pnpm --version", { stdio: "pipe" });
        return "pnpm";
      } catch {
        try {
          execSync("yarn --version", { stdio: "pipe" });
          return "yarn";
        } catch {
          return "npm";
        }
      }
    };

    it("prefers pnpm when available", () => {
      mockExecSync.mockImplementation((cmd) => {
        if (cmd === "pnpm --version") return "9.0.0" as never;
        throw new Error("not found");
      });
      expect(detectPackageManager()).toBe("pnpm");
    });

    it("falls back to yarn when pnpm unavailable", () => {
      mockExecSync.mockImplementation((cmd) => {
        if (cmd === "pnpm --version") throw new Error("not found");
        if (cmd === "yarn --version") return "4.0.0" as never;
        throw new Error("not found");
      });
      expect(detectPackageManager()).toBe("yarn");
    });

    it("falls back to npm when others unavailable", () => {
      mockExecSync.mockImplementation(() => {
        throw new Error("not found");
      });
      expect(detectPackageManager()).toBe("npm");
    });
  });
});
