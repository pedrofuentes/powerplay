import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

/**
 * Tests for the directory trust system and protected file patterns.
 *
 * Strategy: Mock `node:os` so that:
 *   - homedir() → a fixed "fake home" directory (controls CONFIG_DIR)
 *   - tmpdir()  → a "fake tmp" subdirectory  (controls isWithinTempDir)
 *
 * Both are created via vi.hoisted (which runs before vi.mock) so that the
 * mock factory can reference them, and the module-level CONFIG_DIR resolves
 * to our test fixture.
 *
 * Test directories that should NOT be considered temp are created under
 * fixtureRoot/projects/ (outside fakeTmp).
 */

// ── Create fixture directories in vi.hoisted (runs before vi.mock) ──────────

const { fakeHome, fakeTmp, fixtureRoot, projectsRoot } = vi.hoisted(() => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const fs = require("node:fs");
  const path = require("node:path");
  const os = require("node:os");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const realTmp: string = os.tmpdir();
  const root: string = fs.mkdtempSync(path.join(realTmp, "pp-trust-"));
  const home = path.join(root, "home");
  const tmp = path.join(root, "tmp");
  const projects = path.join(root, "projects");

  fs.mkdirSync(path.join(home, ".powerplay"), { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(home, ".powerplay", "config.json"), "{}", "utf-8");

  return {
    fakeHome: home as string,
    fakeTmp: tmp as string,
    fixtureRoot: root as string,
    projectsRoot: projects as string,
  };
});

// ── Mock node:os BEFORE importing config ────────────────────────────────────

vi.mock("node:os", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:os")>();
  return {
    ...original,
    homedir: () => fakeHome,
    tmpdir: () => fakeTmp,
  };
});

// Dynamic import AFTER mock is registered — ensures CONFIG_DIR uses fakeHome
const config = await import("../../src/utils/config.js");

// ── Helpers ─────────────────────────────────────────────────────────────────

const configPath = join(fakeHome, ".powerplay", "config.json");

function setConfig(data: Record<string, unknown>): void {
  writeFileSync(configPath, JSON.stringify(data, null, 2), "utf-8");
}

function resetConfig(): void {
  writeFileSync(configPath, "{}", "utf-8");
}

/** Create a directory under projectsRoot (NOT in fakeTmp). */
function makeProjectDir(name: string): string {
  const dir = join(projectsRoot, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Create a directory under fakeTmp. */
function makeTempDir(name: string): string {
  const dir = join(fakeTmp, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// ── Setup / Teardown ────────────────────────────────────────────────────────

// On Windows, isWithinTempDir also checks TEMP/TMP env vars.
// Since fixtureRoot is inside the real temp, we must override these
// so only fakeTmp is recognized as temp.
const savedTEMP = process.env.TEMP;
const savedTMP = process.env.TMP;

beforeEach(() => {
  resetConfig();
  process.env.TEMP = fakeTmp;
  process.env.TMP = fakeTmp;
});

afterEach(() => {
  process.env.TEMP = savedTEMP;
  process.env.TMP = savedTMP;
});

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
});

// ── Trust System Tests ──────────────────────────────────────────────────────

describe("Directory Trust", () => {
  describe("isDirectoryTrusted", () => {
    it("returns false for untrusted directory", () => {
      const dir = makeProjectDir("untrusted");
      expect(config.isDirectoryTrusted(dir)).toBe(false);
    });

    it("returns true for explicitly trusted directory", () => {
      const dir = makeProjectDir("trusted");
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full" }],
      });
      expect(config.isDirectoryTrusted(dir)).toBe(true);
    });

    it("returns true for subdirectory of trusted directory", () => {
      const parent = makeProjectDir("parent-trust");
      const child = join(parent, "src", "components");
      mkdirSync(child, { recursive: true });
      setConfig({
        trustedDirectories: [{ path: parent, mode: "full" }],
      });
      expect(config.isDirectoryTrusted(child)).toBe(true);
    });

    it("returns false for sibling of trusted directory", () => {
      const trusted = makeProjectDir("sibling-a");
      const sibling = makeProjectDir("sibling-b");
      setConfig({
        trustedDirectories: [{ path: trusted, mode: "full" }],
      });
      expect(config.isDirectoryTrusted(sibling)).toBe(false);
    });

    it("returns false for parent of trusted directory", () => {
      const child = makeProjectDir("deep/child");
      setConfig({
        trustedDirectories: [{ path: child, mode: "full" }],
      });
      expect(config.isDirectoryTrusted(makeProjectDir("deep"))).toBe(false);
    });

    it("returns false for directory with .powerplay.json (no implicit trust)", () => {
      const dir = makeProjectDir("has-config");
      writeFileSync(join(dir, ".powerplay.json"), '{"team":"test"}');
      expect(config.isDirectoryTrusted(dir)).toBe(false);
    });

    it("handles legacy string format in trustedDirectories", () => {
      const dir = makeProjectDir("legacy");
      setConfig({ trustedDirectories: [dir] });
      expect(config.isDirectoryTrusted(dir)).toBe(true);
    });

    it("returns true for directory within temp dir", () => {
      const dir = makeTempDir("auto-trusted");
      expect(config.isDirectoryTrusted(dir)).toBe(true);
    });

    it("returns false for directory on a different drive than trusted entries (Windows cross-drive)", () => {
      // Simulate a trusted dir on C: and test dir on D:
      // relative("C:\\foo", "D:\\bar") returns "D:\\bar" (absolute), not a relative path
      setConfig({
        trustedDirectories: [{ path: "C:\\some\\trusted\\dir", mode: "full" }],
      });
      expect(config.isDirectoryTrusted("D:\\unrelated\\project")).toBe(false);
    });
  });

  describe("isWithinTempDir", () => {
    it("returns true for temp directory itself", () => {
      expect(config.isWithinTempDir(fakeTmp)).toBe(true);
    });

    it("returns true for subdirectory of temp", () => {
      const dir = makeTempDir("sub-temp");
      expect(config.isWithinTempDir(dir)).toBe(true);
    });

    it("returns false for non-temp directory", () => {
      const dir = makeProjectDir("not-temp");
      expect(config.isWithinTempDir(dir)).toBe(false);
    });
  });

  describe("getDirectoryTrustInfo", () => {
    it("returns untrusted info for unknown directory", () => {
      const dir = makeProjectDir("untrusted-info");
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(false);
      expect(info.reason).toBeNull();
    });

    it("returns trusted-dir reason for explicitly trusted", () => {
      const dir = makeProjectDir("explicit-trust");
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full" }],
      });
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(true);
      expect(info.mode).toBe("full");
      expect(info.reason).toBe("trusted-dir");
    });

    it("returns read-only mode for read-only trusted dir", () => {
      const dir = makeProjectDir("read-only-dir");
      setConfig({
        trustedDirectories: [{ path: dir, mode: "read-only" }],
      });
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(true);
      expect(info.mode).toBe("read-only");
    });

    it("returns temp-dir reason for temp directories", () => {
      const dir = makeTempDir("temp-info");
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(true);
      expect(info.reason).toBe("temp-dir");
      expect(info.mode).toBe("full");
    });

    it("includes expiresAt for time-limited trust", () => {
      const dir = makeProjectDir("time-limited");
      const futureDate = new Date(Date.now() + 3600000).toISOString();
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full", expiresAt: futureDate }],
      });
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(true);
      expect(info.reason).toBe("trusted-dir");
      expect(info.expiresAt).toBe(futureDate);
    });

    it("returns sandbox reason when dev mode enabled", () => {
      const sandboxDir = makeProjectDir("dev-sandbox/sandbox");
      const projectDir = makeProjectDir("dev-sandbox");
      const originalCwd = process.cwd;
      process.cwd = () => projectDir;
      setConfig({ devMode: true });
      try {
        const info = config.getDirectoryTrustInfo(sandboxDir);
        expect(info.trusted).toBe(true);
        expect(info.reason).toBe("sandbox");
      } finally {
        process.cwd = originalCwd;
      }
    });

    it("returns untrusted for directory with .powerplay.json (no implicit trust)", () => {
      const dir = makeProjectDir("project-config-info");
      writeFileSync(join(dir, ".powerplay.json"), '{"team":"test"}');
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(false);
      expect(info.reason).toBeNull();
    });
  });

  describe("trustDirectory", () => {
    it("adds a new trusted directory", () => {
      const dir = makeProjectDir("new-project");
      const result = config.trustDirectory(dir);
      expect(result).toBe(true);
      expect(config.isDirectoryTrusted(dir)).toBe(true);
      expect(config.getDirectoryTrustInfo(dir).reason).toBe("trusted-dir");
    });

    it("adds a read-only trusted directory", () => {
      const dir = makeProjectDir("ro-project");
      const result = config.trustDirectory(dir, { mode: "read-only" });
      expect(result).toBe(true);
      expect(config.getDirectoryTrustInfo(dir).mode).toBe("read-only");
    });

    it("adds time-limited trust", () => {
      const dir = makeProjectDir("temp-project");
      const result = config.trustDirectory(dir, { expiresInHours: 24 });
      expect(result).toBe(true);
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.expiresAt).toBeDefined();
      const expiresAt = new Date(info.expiresAt!);
      const diff = expiresAt.getTime() - Date.now();
      expect(diff).toBeGreaterThan(23 * 3600000);
      expect(diff).toBeLessThan(25 * 3600000);
    });

    it("updates existing entry to full from read-only", () => {
      const dir = makeProjectDir("upgrade-project");
      config.trustDirectory(dir, { mode: "read-only" });
      expect(config.getDirectoryTrustInfo(dir).mode).toBe("read-only");
      const result = config.trustDirectory(dir, { mode: "full" });
      expect(result).toBe(true);
      expect(config.getDirectoryTrustInfo(dir).mode).toBe("full");
    });

    it("does not downgrade from full to read-only", () => {
      const dir = makeProjectDir("no-downgrade");
      config.trustDirectory(dir, { mode: "full" });
      const result = config.trustDirectory(dir, { mode: "read-only" });
      expect(result).toBe(false);
      expect(config.getDirectoryTrustInfo(dir).mode).toBe("full");
    });

    it("returns false when parent already provides full trust", () => {
      const parent = makeProjectDir("parent-cover");
      const child = join(parent, "child");
      mkdirSync(child, { recursive: true });
      config.trustDirectory(parent, { mode: "full" });
      const result = config.trustDirectory(child, { mode: "full" });
      expect(result).toBe(false);
    });
  });

  describe("untrustDirectory", () => {
    it("removes a trusted directory", () => {
      const dir = makeProjectDir("to-remove");
      config.trustDirectory(dir);
      expect(config.getDirectoryTrustInfo(dir).reason).toBe("trusted-dir");
      const result = config.untrustDirectory(dir);
      expect(result).toBe(true);
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.reason).not.toBe("trusted-dir");
    });

    it("returns false for non-trusted directory", () => {
      const dir = makeProjectDir("never-trusted");
      expect(config.untrustDirectory(dir)).toBe(false);
    });
  });

  describe("wouldTrustHomeDirectory", () => {
    it("returns true for home directory", () => {
      expect(config.wouldTrustHomeDirectory(fakeHome)).toBe(true);
    });

    it("returns false for non-home directory", () => {
      expect(config.wouldTrustHomeDirectory(projectsRoot)).toBe(false);
    });
  });

  describe("hasWriteAccess", () => {
    it("returns true for full-trust directory", () => {
      const dir = makeProjectDir("full-access");
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full" }],
      });
      expect(config.hasWriteAccess(dir)).toBe(true);
    });

    it("returns false for read-only directory", () => {
      const dir = makeProjectDir("readonly-access");
      setConfig({
        trustedDirectories: [{ path: dir, mode: "read-only" }],
      });
      expect(config.hasWriteAccess(dir)).toBe(false);
    });

    it("returns false for untrusted directory", () => {
      const dir = makeProjectDir("no-access");
      expect(config.hasWriteAccess(dir)).toBe(false);
    });
  });

  describe("getTrustedDirectories", () => {
    it("returns empty array when none configured", () => {
      expect(config.getTrustedDirectories()).toEqual([]);
    });

    it("returns normalized entries", () => {
      const dir1 = makeProjectDir("norm-1");
      const dir2 = makeProjectDir("norm-2");
      setConfig({
        trustedDirectories: [dir1, { path: dir2, mode: "read-only" }],
      });
      const dirs = config.getTrustedDirectories();
      expect(dirs).toHaveLength(2);
      expect(dirs[0].mode).toBe("full");
      expect(dirs[1].mode).toBe("read-only");
    });

    it("filters out expired entries", () => {
      const pastDate = new Date(Date.now() - 3600000).toISOString();
      const futureDate = new Date(Date.now() + 3600000).toISOString();
      setConfig({
        trustedDirectories: [
          { path: makeProjectDir("expired"), mode: "full", expiresAt: pastDate },
          { path: makeProjectDir("valid"), mode: "full", expiresAt: futureDate },
        ],
      });
      const dirs = config.getTrustedDirectories();
      expect(dirs).toHaveLength(1);
      expect(dirs[0].path).toContain("valid");
    });
  });

  describe("getAllTrustedDirectories", () => {
    it("includes expired entries with expired flag", () => {
      const pastDate = new Date(Date.now() - 3600000).toISOString();
      setConfig({
        trustedDirectories: [
          { path: makeProjectDir("all-expired"), mode: "full", expiresAt: pastDate },
          { path: makeProjectDir("all-active"), mode: "full" },
        ],
      });
      const dirs = config.getAllTrustedDirectories();
      expect(dirs).toHaveLength(2);
      const expired = dirs.find((d) => d.path.includes("all-expired"));
      const active = dirs.find((d) => d.path.includes("all-active"));
      expect(expired?.expired).toBe(true);
      expect(active?.expired).toBeFalsy();
    });
  });

  describe("cleanupExpiredTrust", () => {
    it("removes expired entries and returns count", () => {
      const pastDate = new Date(Date.now() - 3600000).toISOString();
      setConfig({
        trustedDirectories: [
          { path: makeProjectDir("cleanup-exp1"), mode: "full", expiresAt: pastDate },
          { path: makeProjectDir("cleanup-exp2"), mode: "full", expiresAt: pastDate },
          { path: makeProjectDir("cleanup-active"), mode: "full" },
        ],
      });
      const removed = config.cleanupExpiredTrust();
      expect(removed).toBe(2);
      const dirs = config.getTrustedDirectories();
      expect(dirs).toHaveLength(1);
      expect(dirs[0].path).toContain("cleanup-active");
    });

    it("returns 0 when no expired entries", () => {
      const dir = makeProjectDir("no-expiry");
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full" }],
      });
      expect(config.cleanupExpiredTrust()).toBe(0);
    });

    it("returns 0 when no entries at all", () => {
      expect(config.cleanupExpiredTrust()).toBe(0);
    });
  });

  describe("expired trust entries", () => {
    it("ignores expired entries when checking trust", () => {
      const dir = makeProjectDir("expired-check");
      const pastDate = new Date(Date.now() - 3600000).toISOString();
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full", expiresAt: pastDate }],
      });
      expect(config.isDirectoryTrusted(dir)).toBe(false);
    });

    it("respects non-expired entries", () => {
      const dir = makeProjectDir("valid-check");
      const futureDate = new Date(Date.now() + 3600000).toISOString();
      setConfig({
        trustedDirectories: [{ path: dir, mode: "full", expiresAt: futureDate }],
      });
      const info = config.getDirectoryTrustInfo(dir);
      expect(info.trusted).toBe(true);
      expect(info.reason).toBe("trusted-dir");
      expect(info.expiresAt).toBe(futureDate);
    });
  });
});

// ── Protected File Tests ────────────────────────────────────────────────────

describe("Protected Files", () => {
  const base = projectsRoot;

  describe("isFileProtected", () => {
    // ── .env patterns ───────────────────────────────────────────────────
    it("protects .env files", () => {
      expect(config.isFileProtected(join(base, ".env"))).toBe(true);
    });

    it("protects .env.local", () => {
      expect(config.isFileProtected(join(base, ".env.local"))).toBe(true);
    });

    it("protects .env.production", () => {
      expect(config.isFileProtected(join(base, ".env.production"))).toBe(true);
    });

    // ── Certificate / key patterns ──────────────────────────────────────
    it("protects PEM files", () => {
      expect(config.isFileProtected(join(base, "server.pem"))).toBe(true);
    });

    it("protects .key files", () => {
      expect(config.isFileProtected(join(base, "private.key"))).toBe(true);
    });

    it("protects .p12 files", () => {
      expect(config.isFileProtected(join(base, "cert.p12"))).toBe(true);
    });

    it("protects .pfx files", () => {
      expect(config.isFileProtected(join(base, "cert.pfx"))).toBe(true);
    });

    // ── SSH key patterns ────────────────────────────────────────────────
    it("protects SSH keys (id_rsa)", () => {
      expect(config.isFileProtected(join(base, "id_rsa"))).toBe(true);
    });

    it("protects SSH keys (id_ed25519)", () => {
      expect(config.isFileProtected(join(base, "id_ed25519"))).toBe(true);
    });

    it("protects SSH keys (id_ecdsa)", () => {
      expect(config.isFileProtected(join(base, "id_ecdsa"))).toBe(true);
    });

    // ── GPG / PGP ──────────────────────────────────────────────────────
    it("protects .gpg files", () => {
      expect(config.isFileProtected(join(base, "secret.gpg"))).toBe(true);
    });

    it("protects .asc files", () => {
      expect(config.isFileProtected(join(base, "key.asc"))).toBe(true);
    });

    // ── Package manager credentials ─────────────────────────────────────
    it("protects .npmrc", () => {
      expect(config.isFileProtected(join(base, ".npmrc"))).toBe(true);
    });

    it("protects .pypirc", () => {
      expect(config.isFileProtected(join(base, ".pypirc"))).toBe(true);
    });

    it("protects .netrc", () => {
      expect(config.isFileProtected(join(base, ".netrc"))).toBe(true);
    });

    it("protects .git-credentials", () => {
      expect(config.isFileProtected(join(base, ".git-credentials"))).toBe(true);
    });

    // ── Glob patterns with ** ───────────────────────────────────────────
    it("protects credentials.json in subdirectories", () => {
      expect(config.isFileProtected(join(base, "config", "credentials.json"))).toBe(true);
    });

    it("protects service-account*.json in subdirectories", () => {
      expect(config.isFileProtected(join(base, "gcp", "service-account-key.json"))).toBe(true);
    });

    it("protects .aws/credentials", () => {
      expect(config.isFileProtected(join(base, ".aws", "credentials"))).toBe(true);
    });

    it("protects .kube/config", () => {
      expect(config.isFileProtected(join(base, ".kube", "config"))).toBe(true);
    });

    // ── Negative cases ──────────────────────────────────────────────────
    it("does not protect regular source files", () => {
      expect(config.isFileProtected(join(base, "index.ts"))).toBe(false);
    });

    it("does not protect package.json", () => {
      expect(config.isFileProtected(join(base, "package.json"))).toBe(false);
    });

    it("does not protect README.md", () => {
      expect(config.isFileProtected(join(base, "README.md"))).toBe(false);
    });

    it("does not protect .gitignore", () => {
      expect(config.isFileProtected(join(base, ".gitignore"))).toBe(false);
    });

    it("does not protect tsconfig.json", () => {
      expect(config.isFileProtected(join(base, "tsconfig.json"))).toBe(false);
    });
  });

  describe("unprotectFile / protectFile", () => {
    it("unprotects a file that was protected by default", () => {
      const envFile = join(base, ".env");
      expect(config.isFileProtected(envFile)).toBe(true);
      config.unprotectFile(envFile);
      expect(config.isFileProtected(envFile)).toBe(false);
    });

    it("re-protects a previously unprotected file", () => {
      const envFile = join(base, ".env");
      config.unprotectFile(envFile);
      expect(config.isFileProtected(envFile)).toBe(false);
      const result = config.protectFile(envFile);
      expect(result).toBe(true);
      expect(config.isFileProtected(envFile)).toBe(true);
    });

    it("returns false when file was not unprotected", () => {
      expect(config.protectFile(join(base, "some-file.txt"))).toBe(false);
    });
  });

  describe("DEFAULT_PROTECTED_PATTERNS", () => {
    it("contains essential patterns", () => {
      expect(config.DEFAULT_PROTECTED_PATTERNS).toContain(".env");
      expect(config.DEFAULT_PROTECTED_PATTERNS).toContain("*.pem");
      expect(config.DEFAULT_PROTECTED_PATTERNS).toContain("*.key");
      expect(config.DEFAULT_PROTECTED_PATTERNS).toContain("id_rsa*");
      expect(config.DEFAULT_PROTECTED_PATTERNS).toContain(".npmrc");
      expect(config.DEFAULT_PROTECTED_PATTERNS).toContain(".netrc");
    });

    it("includes cloud credential patterns", () => {
      const hasAws = config.DEFAULT_PROTECTED_PATTERNS.some((p: string) => p.includes(".aws"));
      const hasKube = config.DEFAULT_PROTECTED_PATTERNS.some((p: string) => p.includes(".kube"));
      expect(hasAws).toBe(true);
      expect(hasKube).toBe(true);
    });
  });
});

// ── Git Protection Tests ────────────────────────────────────────────────────

describe("Git Protection", () => {
  describe("isInGitRepo", () => {
    it("returns true for a directory with .git", () => {
      const repo = makeProjectDir("has-git");
      mkdirSync(join(repo, ".git"), { recursive: true });
      expect(config.isInGitRepo(repo)).toBe(true);
    });

    it("returns true for subdirectory of a git repo", () => {
      const repo = makeProjectDir("git-repo");
      mkdirSync(join(repo, ".git"), { recursive: true });
      const sub = join(repo, "src", "lib");
      mkdirSync(sub, { recursive: true });
      expect(config.isInGitRepo(sub)).toBe(true);
    });

    it("returns false for directory without git repo", () => {
      const dir = makeProjectDir("no-git");
      expect(config.isInGitRepo(dir)).toBe(false);
    });
  });

  describe("isGitTrackedProtectionEnabled", () => {
    it("returns false by default", () => {
      expect(config.isGitTrackedProtectionEnabled()).toBe(false);
    });

    it("returns true when enabled in config", () => {
      setConfig({ protectGitTracked: true });
      expect(config.isGitTrackedProtectionEnabled()).toBe(true);
    });
  });
});
