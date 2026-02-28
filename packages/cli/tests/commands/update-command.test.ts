import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock child_process ──────────────────────────────────────────────────────

vi.mock("node:child_process", () => ({
  execSync: vi.fn(),
  spawn: vi.fn(),
}));

// ── Mock config ─────────────────────────────────────────────────────────────

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ releaseChannel: "stable" })),
  saveConfig: vi.fn(),
}));

// ── Mock output ─────────────────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  info: [],
  warn: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

vi.mock("@powerplay/core", () => ({
  VERSION: "1.0.0",
}));

// ── Imports after mocks ─────────────────────────────────────────────────────

import { execSync, spawn } from "node:child_process";
import { loadConfig, saveConfig } from "../../src/utils/config.js";
import {
  createUpdateCommand,
  checkForUpdates,
  installUpdate,
  runPostUpdateTasks,
  getLatestVersion,
} from "../../src/commands/update.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

// ── Tests ───────────────────────────────────────────────────────────────────

// Helper to set up spawn mock that resolves with given exit code
function mockSpawnSuccess(code = 0): void {
  vi.mocked(spawn).mockReturnValue({
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (event === "close") setTimeout(() => cb(code), 0);
    }),
  } as never);
}

describe("update command (real imports)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCaptured();
    vi.spyOn(console, "log").mockImplementation(() => {});

    // Default spawn: exits with code 0
    mockSpawnSuccess(0);

    // Default execSync: pnpm detected, npm view returns current version
    vi.mocked(execSync).mockImplementation((cmd: string) => {
      if (typeof cmd === "string" && cmd.includes("npm view"))
        return "1.0.0" as never;
      if (typeof cmd === "string" && cmd.includes("pnpm --version"))
        return "9.0.0" as never;
      throw new Error("not found");
    });
  });

  // ── createUpdateCommand() via parseAsync ────────────────────────────────

  describe("createUpdateCommand", () => {
    it("shows latest version when no update available", async () => {
      const cmd = createUpdateCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.success.some((m) => m.includes("latest version"))).toBe(
        true,
      );
    });

    it("installs update when newer version available", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("npm view"))
          return "2.0.0" as never;
        if (typeof cmd === "string" && cmd.includes("pnpm --version"))
          return "9.0.0" as never;
        throw new Error("not found");
      });

      const cmd = createUpdateCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(spawn).toHaveBeenCalled();
      expect(captured.success.some((m) => m.includes("2.0.0"))).toBe(true);
    });

    it("shows error when install fails", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("npm view"))
          return "2.0.0" as never;
        if (typeof cmd === "string" && cmd.includes("pnpm --version"))
          return "9.0.0" as never;
        throw new Error("not found");
      });

      mockSpawnSuccess(1);

      const cmd = createUpdateCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.error.some((m) => m.includes("Update failed"))).toBe(
        true,
      );
    });

    it("--check only checks and shows update message", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("npm view"))
          return "2.0.0" as never;
        if (typeof cmd === "string" && cmd.includes("pnpm --version"))
          return "9.0.0" as never;
        throw new Error("not found");
      });

      const cmd = createUpdateCommand();
      await cmd.parseAsync(["--check"], { from: "user" });

      expect(spawn).not.toHaveBeenCalled();
      expect(
        captured.info.some((m) => m.includes("powerplay update")),
      ).toBe(true);
    });

    it("--channel beta uses beta channel", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("npm view"))
          return "1.0.0" as never;
        if (typeof cmd === "string" && cmd.includes("pnpm --version"))
          return "9.0.0" as never;
        throw new Error("not found");
      });

      const cmd = createUpdateCommand();
      await cmd.parseAsync(["--channel", "beta"], { from: "user" });

      expect(captured.dim.some((m) => m.includes("beta"))).toBe(true);
    });

    it("--channel invalid shows error", async () => {
      const cmd = createUpdateCommand();
      await cmd.parseAsync(["--channel", "invalid"], {
        from: "user",
      });

      expect(
        captured.error.some((m) => m.includes('Invalid channel')),
      ).toBe(true);
    });

    it("channel subcommand with no name shows current", async () => {
      const cmd = createUpdateCommand();
      await cmd.parseAsync(["channel"], { from: "user" });

      expect(captured.info.some((m) => m.includes("Current channel"))).toBe(
        true,
      );
      expect(
        captured.dim.some((m) => m.includes("Available channels")),
      ).toBe(true);
    });

    it("channel subcommand with valid name saves config", async () => {
      const cmd = createUpdateCommand();
      await cmd.parseAsync(["channel", "beta"], { from: "user" });

      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({ releaseChannel: "beta" }),
      );
      expect(captured.success.some((m) => m.includes("beta"))).toBe(true);
    });

    it("channel subcommand with invalid name shows error", async () => {
      const cmd = createUpdateCommand();
      await cmd.parseAsync(["channel", "invalid"], {
        from: "user",
      });

      expect(
        captured.error.some((m) => m.includes('Invalid channel')),
      ).toBe(true);
    });
  });

  // ── Exported functions directly ─────────────────────────────────────────

  describe("getLatestVersion", () => {
    it("returns version from npm for stable", async () => {
      vi.mocked(execSync).mockReturnValue("2.5.0\n" as never);
      const result = await getLatestVersion("stable");
      expect(result).toBe("2.5.0");
      expect(execSync).toHaveBeenCalledWith(
        expect.stringContaining("@latest"),
        expect.any(Object),
      );
    });

    it("returns null on error", async () => {
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error("network error");
      });
      const result = await getLatestVersion("stable");
      expect(result).toBeNull();
    });
  });

  describe("checkForUpdates", () => {
    it("returns updateAvailable true when newer version exists", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("npm view"))
          return "3.0.0" as never;
        throw new Error("not found");
      });

      const info = await checkForUpdates("stable");
      expect(info.updateAvailable).toBe(true);
      expect(info.latest).toBe("3.0.0");
      expect(info.current).toBe("1.0.0");
    });

    it("returns updateAvailable false when same version", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("npm view"))
          return "1.0.0" as never;
        throw new Error("not found");
      });

      const info = await checkForUpdates("stable");
      expect(info.updateAvailable).toBe(false);
    });

    it("returns updateAvailable false when npm returns null", async () => {
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error("not published");
      });

      const info = await checkForUpdates("stable");
      expect(info.updateAvailable).toBe(false);
      expect(info.latest).toBe("1.0.0"); // falls back to current
    });
  });

  describe("installUpdate", () => {
    it("spawns with pnpm args when pnpm detected", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("pnpm --version"))
          return "9.0.0" as never;
        throw new Error("not found");
      });

      mockSpawnSuccess(0);

      const result = await installUpdate("stable");
      expect(result).toBe(true);
      expect(spawn).toHaveBeenCalledWith(
        "pnpm",
        ["add", "-g", "@powerplay/cli@latest"],
        expect.any(Object),
      );
    });

    it("spawns with npm args when npm is fallback", async () => {
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error("not found");
      });

      mockSpawnSuccess(0);

      const result = await installUpdate("beta");
      expect(result).toBe(true);
      expect(spawn).toHaveBeenCalledWith(
        "npm",
        ["install", "-g", "@powerplay/cli@beta"],
        expect.any(Object),
      );
    });

    it("returns false when spawn exits with error code", async () => {
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error("not found");
      });

      mockSpawnSuccess(1);

      const result = await installUpdate("stable");
      expect(result).toBe(false);
    });

    it("returns false on spawn error event", async () => {
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error("not found");
      });

      vi.mocked(spawn).mockReturnValue({
        on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
          if (event === "error") setTimeout(() => cb(new Error("fail")), 0);
        }),
      } as never);

      const result = await installUpdate("stable");
      expect(result).toBe(false);
    });

    it("spawns with yarn args when yarn detected", async () => {
      vi.mocked(execSync).mockImplementation((cmd: string) => {
        if (typeof cmd === "string" && cmd.includes("pnpm --version"))
          throw new Error("not found");
        if (typeof cmd === "string" && cmd.includes("yarn --version"))
          return "4.0.0" as never;
        throw new Error("not found");
      });

      mockSpawnSuccess(0);

      const result = await installUpdate("stable");
      expect(result).toBe(true);
      expect(spawn).toHaveBeenCalledWith(
        "yarn",
        ["global", "add", "@powerplay/cli@latest"],
        expect.any(Object),
      );
    });
  });

  describe("runPostUpdateTasks", () => {
    it("loads config and shows success", async () => {
      await runPostUpdateTasks();
      expect(loadConfig).toHaveBeenCalled();
      expect(captured.dim.some((m) => m.includes("validated"))).toBe(true);
    });

    it("handles config load error gracefully", async () => {
      vi.mocked(loadConfig).mockImplementation(() => {
        throw new Error("corrupt config");
      });

      await runPostUpdateTasks();
      expect(
        captured.warn.some((m) => m.includes("corrupt config")),
      ).toBe(true);
    });
  });
});
