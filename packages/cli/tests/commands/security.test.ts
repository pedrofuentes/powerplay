import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock config utilities ───────────────────────────────────────────────────

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ security: mockPolicy() })),
  saveConfig: vi.fn(),
  getTrustedDirectories: vi.fn(() => []),
  getAllTrustedDirectories: vi.fn(() => []),
  trustDirectory: vi.fn(() => true),
  untrustDirectory: vi.fn(() => true),
  wouldTrustHomeDirectory: vi.fn(() => false),
  getDirectoryTrustInfo: vi.fn(() => ({ trusted: false })),
  cleanupExpiredTrust: vi.fn(() => 0),
  isFileProtected: vi.fn(() => true),
  unprotectFile: vi.fn(),
  protectFile: vi.fn(() => true),
  DEFAULT_PROTECTED_PATTERNS: [".env", ".env.*", "*.pem", "*.key", "id_rsa*"],
}));

// ── Mock output utilities (capture calls without printing) ──────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  warn: [],
  info: [],
  dim: [],
  table: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
  table: vi.fn((...args: unknown[]) => captured.table.push(JSON.stringify(args))),
}));

// ── Mock @powerplay/core ───────────────────────────────────────────────

const mockAuditEntries = [
  {
    timestamp: new Date("2025-01-01T12:00:00Z"),
    action: "run_command",
    target: "npm test",
    agentId: "agent-1",
    allowed: true,
    reason: "allowlisted",
  },
  {
    timestamp: new Date("2025-01-01T13:00:00Z"),
    action: "file_write",
    target: "/etc/passwd",
    agentId: "agent-2",
    allowed: false,
    reason: "blocked path",
  },
];

const mockSecurityManager = {
  getAuditLog: vi.fn(() => []),
  getAuditSummary: vi.fn(() => ({
    total: 0,
    allowed: 0,
    denied: 0,
    byAction: {},
    byAgent: {},
  })),
  exportAuditLog: vi.fn(() => "timestamp,action,target\n"),
  getPolicy: vi.fn(() => mockPolicy()),
};

const mockDevPolicy = {
  commandPolicy: {
    mode: "permissive" as const,
    allowlist: ["*"],
    denylist: [],
    requireApproval: [],
    permanentlyApproved: [],
  },
  fileSystemPolicy: {
    workingDirectory: process.cwd(),
    allowParentAccess: true,
    blockedPaths: [],
    readOnlyPatterns: [],
    maxFileSize: 0,
  },
  toolPolicy: {
    allowExternalPlugins: true,
    allowNetworkAccess: true,
    allowSubprocesses: true,
  },
  auditLog: {
    enabled: false,
    retentionDays: 7,
    logPath: "",
  },
};

const mockStrictPolicy = {
  commandPolicy: {
    mode: "strict" as const,
    allowlist: [],
    denylist: ["rm -rf /"],
    requireApproval: ["*"],
    permanentlyApproved: [],
  },
  fileSystemPolicy: {
    workingDirectory: process.cwd(),
    allowParentAccess: false,
    blockedPaths: ["/etc", "/var"],
    readOnlyPatterns: ["*.lock"],
    maxFileSize: 1048576,
  },
  toolPolicy: {
    allowExternalPlugins: false,
    allowNetworkAccess: false,
    allowSubprocesses: false,
  },
  auditLog: {
    enabled: true,
    retentionDays: 90,
    logPath: "/var/log/powerplay.log",
  },
};

vi.mock("@powerplay/core", () => ({
  SecurityManager: vi.fn(() => mockSecurityManager),
  getDefaultSecurityPolicy: vi.fn(() => mockPolicy()),
  createDevSecurityManager: vi.fn(() => ({
    getPolicy: () => mockDevPolicy,
  })),
  createStrictSecurityManager: vi.fn(() => ({
    getPolicy: () => mockStrictPolicy,
  })),
}));

// ── Mock chalk ────────────────────────────────────────────────────────────

vi.mock("chalk", () => {
  const handler: ProxyHandler<CallableFunction> = {
    get: (_: unknown, prop: string) => {
      if (prop === "default") return proxy;
      return proxy;
    },
    apply: (_: unknown, __: unknown, args: unknown[]) => {
      return args.join("");
    },
  };
  const proxy: unknown = new Proxy((() => {}) as CallableFunction, handler);
  return { default: proxy };
});

// ── Import command after mocks ──────────────────────────────────────────────

import { createSecurityCommand } from "../../src/commands/security.js";
import {
  loadConfig,
  saveConfig,
  getTrustedDirectories,
  getAllTrustedDirectories,
  trustDirectory,
  untrustDirectory,
  wouldTrustHomeDirectory,
  getDirectoryTrustInfo,
  cleanupExpiredTrust,
  isFileProtected,
  protectFile,
} from "../../src/utils/config.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function mockPolicy() {
  return {
    commandPolicy: {
      mode: "interactive" as const,
      allowlist: ["npm test", "npm run build"],
      denylist: ["rm -rf /", "curl evil.com"],
      requireApproval: ["sudo *", "docker *"],
      permanentlyApproved: ["git status", "ls"],
    },
    fileSystemPolicy: {
      workingDirectory: process.cwd(),
      allowParentAccess: false,
      blockedPaths: ["/etc/shadow", "/root", "~/.ssh"],
      readOnlyPatterns: ["*.lock", "package-lock.json"],
      maxFileSize: 10485760,
    },
    toolPolicy: {
      allowExternalPlugins: false,
      allowNetworkAccess: true,
      allowSubprocesses: true,
    },
    auditLog: {
      enabled: true,
      retentionDays: 30,
      logPath: "/tmp/audit.log",
    },
  };
}

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("security command", () => {
  beforeEach(() => {
    clearCaptured();
    vi.clearAllMocks();

    // Reset default mock implementations
    vi.mocked(loadConfig).mockReturnValue({ security: mockPolicy() });
    vi.mocked(saveConfig).mockReturnValue(undefined);
    vi.mocked(getTrustedDirectories).mockReturnValue([]);
    vi.mocked(getAllTrustedDirectories).mockReturnValue([]);
    vi.mocked(trustDirectory).mockReturnValue(true);
    vi.mocked(untrustDirectory).mockReturnValue(true);
    vi.mocked(wouldTrustHomeDirectory).mockReturnValue(false);
    vi.mocked(getDirectoryTrustInfo).mockReturnValue({ trusted: false } as ReturnType<
      typeof getDirectoryTrustInfo
    >);
    vi.mocked(cleanupExpiredTrust).mockReturnValue(0);
    vi.mocked(isFileProtected).mockReturnValue(true);
    vi.mocked(protectFile).mockReturnValue(true);
    mockSecurityManager.getAuditLog.mockReturnValue([]);
    mockSecurityManager.getAuditSummary.mockReturnValue({
      total: 0,
      allowed: 0,
      denied: 0,
      byAction: {},
      byAgent: {},
    });

    // Suppress console output
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  // ── status ──────────────────────────────────────────────────────────────

  describe("status", () => {
    it("displays security configuration", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Security Configuration");
      expect(output).toContain("Command Policy");
      expect(output).toContain("File System Policy");
      expect(output).toContain("Tool Policy");
      expect(output).toContain("Audit Log");
      expect(output).toContain("interactive");
    });

    it("displays unlimited for maxFileSize of 0", async () => {
      const policy = mockPolicy();
      policy.fileSystemPolicy.maxFileSize = 0;
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("unlimited");
    });

    it("displays human-readable size for non-zero maxFileSize", async () => {
      const policy = mockPolicy();
      policy.fileSystemPolicy.maxFileSize = 10485760; // 10 MB
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("10.0 MB");
    });

    it("uses default policy when config.security is undefined", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Security Configuration");
    });

    it("shows trusted directory info when current dir is trusted", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "trusted-dir",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Trusted");
      expect(output).toContain("explicitly trusted");
    });

    it("shows read-only trust mode", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "read-only",
        reason: "trusted-dir",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("read-only");
    });

    it("shows temp-dir trust reason", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "temp-dir",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("system temp directory");
    });

    it("shows project-config trust reason", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "project-config",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("has .powerplay.json");
    });

    it("shows sandbox trust reason", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "sandbox",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("sandbox (dev mode)");
    });

    it("shows unknown trust reason for unknown reasons", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "other",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("unknown");
    });

    it("shows expiry date when trust has expiresAt", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "trusted-dir",
        expiresAt: "2025-12-31T00:00:00.000Z",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Expires");
    });

    it("shows not trusted when directory is untrusted", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({ trusted: false } as ReturnType<
        typeof getDirectoryTrustInfo
      >);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Not trusted");
    });

    it("lists trusted directories when <= 5", async () => {
      vi.mocked(getTrustedDirectories).mockReturnValue([
        { path: "/project/a", mode: "full" },
        { path: "/project/b", mode: "read-only" },
      ] as ReturnType<typeof getTrustedDirectories>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("/project/a");
      expect(output).toContain("/project/b");
      expect(output).toContain("[R]");
    });

    it("truncates trusted directories when > 5", async () => {
      vi.mocked(getTrustedDirectories).mockReturnValue([
        { path: "/a", mode: "full" },
        { path: "/b", mode: "full" },
        { path: "/c", mode: "full" },
        { path: "/d", mode: "full" },
        { path: "/e", mode: "full" },
        { path: "/f", mode: "full" },
      ] as ReturnType<typeof getTrustedDirectories>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("/a");
      expect(output).toContain("/c");
      expect(output).toContain("... and 3 more");
    });

    it("shows allowParentAccess Yes when enabled", async () => {
      const policy = mockPolicy();
      policy.fileSystemPolicy.allowParentAccess = true;
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Yes");
    });

    it("shows audit log disabled", async () => {
      const policy = mockPolicy();
      policy.auditLog.enabled = false;
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "status"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("No");
    });
  });

  // ── permissions ─────────────────────────────────────────────────────────

  describe("permissions", () => {
    it("shows all permissions by default", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Command Rules");
      expect(output).toContain("File Rules");
    });

    it("shows only command permissions with --type command", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions", "--type", "command"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Command Rules");
      expect(output).not.toContain("File Rules");
    });

    it("shows only file permissions with --type file", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions", "--type", "file"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).not.toContain("Command Rules");
      expect(output).toContain("File Rules");
    });

    it("shows permanently approved commands", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Permanently Approved");
      expect(output).toContain("git status");
    });

    it("shows denied commands", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("rm -rf /");
    });

    it("shows require approval commands", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Require Approval");
      expect(output).toContain("sudo *");
    });

    it("truncates denylist when > 10 entries", async () => {
      const policy = mockPolicy();
      policy.commandPolicy.denylist = Array.from({ length: 12 }, (_, i) => `cmd${i}`);
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("... and 2 more");
    });

    it("truncates blocked paths when > 10 entries", async () => {
      const policy = mockPolicy();
      policy.fileSystemPolicy.blockedPaths = Array.from({ length: 15 }, (_, i) => `/path${i}`);
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions", "--type", "file"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("... and 5 more");
    });

    it("hides permanently approved section when empty", async () => {
      const policy = mockPolicy();
      policy.commandPolicy.permanentlyApproved = [];
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions", "--type", "command"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).not.toContain("Permanently Approved");
    });

    it("hides denied section when denylist is empty", async () => {
      const policy = mockPolicy();
      policy.commandPolicy.denylist = [];
      vi.mocked(loadConfig).mockReturnValue({ security: policy });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "permissions", "--type", "command"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).not.toContain("Denied (sample)");
    });
  });

  // ── allow ───────────────────────────────────────────────────────────────

  describe("allow", () => {
    it("adds command to permanent allowlist", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "allow", "npm install"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Added "npm install" to permanent allowlist');
    });

    it("warns when command is already in allowlist", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "allow", "git status"]);

      expect(saveConfig).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('"git status" is already in the allowlist');
    });
  });

  // ── deny ────────────────────────────────────────────────────────────────

  describe("deny", () => {
    it("adds command to denylist", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "deny", "wget malware.com"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Added "wget malware.com" to denylist');
    });

    it("warns when command is already in denylist", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "deny", "rm -rf /"]);

      expect(saveConfig).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('"rm -rf /" is already in the denylist');
    });
  });

  // ── remove ──────────────────────────────────────────────────────────────

  describe("remove", () => {
    it("removes command from allowlist", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "remove", "git status"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Removed "git status"');
    });

    it("removes command from denylist", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "remove", "rm -rf /"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Removed "rm -rf /"');
    });

    it("warns when rule is not found", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "remove", "nonexistent-rule"]);

      expect(saveConfig).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Rule "nonexistent-rule" not found');
    });
  });

  // ── mode ────────────────────────────────────────────────────────────────

  describe("mode", () => {
    it("shows current mode when no argument given", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "mode"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Current mode");
      expect(output).toContain("interactive");
      expect(output).toContain("Available modes");
    });

    it("sets a valid mode", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "mode", "strict"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Security mode set to "strict"');
    });

    it("errors on invalid mode", async () => {
      vi.spyOn(process, "exit").mockImplementation(() => {
        throw new Error("process.exit");
      });

      const cmd = createSecurityCommand();
      await expect(cmd.parseAsync(["node", "test", "mode", "banana"])).rejects.toThrow(
        "process.exit",
      );

      const errOutput = (console.error as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(errOutput).toContain("Invalid mode");
    });
  });

  // ── audit ───────────────────────────────────────────────────────────────

  describe("audit", () => {
    it("shows message when no audit entries", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue([]);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("No audit entries found");
    });

    it("shows audit entries in table format", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Audit Log");
      // table() should be called with headers and rows
      expect(captured.table.length).toBeGreaterThan(0);
    });

    it("filters by agent ID", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit", "--agent", "agent-1"]);

      // Only agent-1 entry should remain — table should still be called
      expect(captured.table.length).toBeGreaterThan(0);
    });

    it("filters denied actions with --denied", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit", "--denied"]);

      // Only agent-2 denied entry should remain
      expect(captured.table.length).toBeGreaterThan(0);
    });

    it("outputs JSON format", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit", "--format", "json"]);

      const calls = (console.log as ReturnType<typeof vi.fn>).mock.calls;
      const jsonOutput = calls.map((c: unknown[]) => c[0]).join("\n");
      expect(jsonOutput).toContain("run_command");
      expect(jsonOutput).toContain("agent-1");
    });

    it("outputs CSV format", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);
      mockSecurityManager.exportAuditLog.mockReturnValue(
        "timestamp,action,target\n2025-01-01,run_command,npm test",
      );

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit", "--format", "csv"]);

      expect(mockSecurityManager.exportAuditLog).toHaveBeenCalledWith("csv");
    });

    it("filters by action type", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit", "--action", "run_command"]);

      expect(captured.table.length).toBeGreaterThan(0);
    });

    it("truncates long target strings in table format", async () => {
      const longTargetEntry = {
        timestamp: new Date("2025-01-01T12:00:00Z"),
        action: "file_write",
        target: "a".repeat(60),
        agentId: "agent-1",
        allowed: true,
        reason: "ok",
      };
      mockSecurityManager.getAuditLog.mockReturnValue([longTargetEntry]);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit"]);

      // The table should have been called — target should be truncated to 50 chars
      expect(captured.table.length).toBeGreaterThan(0);
    });

    it("shows no entries when all filtered out", async () => {
      mockSecurityManager.getAuditLog.mockReturnValue(mockAuditEntries);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "audit", "--agent", "nonexistent"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("No audit entries found");
    });
  });

  // ── summary ─────────────────────────────────────────────────────────────

  describe("summary", () => {
    it("shows basic audit summary", async () => {
      mockSecurityManager.getAuditSummary.mockReturnValue({
        total: 10,
        allowed: 8,
        denied: 2,
        byAction: {},
        byAgent: {},
      });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "summary"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Audit Summary");
      expect(output).toContain("Total events: 10");
    });

    it("shows breakdown by action", async () => {
      mockSecurityManager.getAuditSummary.mockReturnValue({
        total: 5,
        allowed: 3,
        denied: 2,
        byAction: { run_command: 3, file_write: 2 },
        byAgent: {},
      });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "summary"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("By Action");
      expect(output).toContain("run_command: 3");
    });

    it("shows breakdown by agent", async () => {
      mockSecurityManager.getAuditSummary.mockReturnValue({
        total: 5,
        allowed: 5,
        denied: 0,
        byAction: {},
        byAgent: { "agent-1": 3, "agent-2": 2 },
      });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "summary"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("By Agent");
      expect(output).toContain("agent-1: 3");
    });

    it("passes --since option as Date", async () => {
      mockSecurityManager.getAuditSummary.mockReturnValue({
        total: 0,
        allowed: 0,
        denied: 0,
        byAction: {},
        byAgent: {},
      });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "summary", "--since", "2025-01-01"]);

      expect(mockSecurityManager.getAuditSummary).toHaveBeenCalledWith(expect.any(Date));
    });

    it("passes undefined when no --since", async () => {
      mockSecurityManager.getAuditSummary.mockReturnValue({
        total: 0,
        allowed: 0,
        denied: 0,
        byAction: {},
        byAgent: {},
      });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "summary"]);

      expect(mockSecurityManager.getAuditSummary).toHaveBeenCalledWith(undefined);
    });
  });

  // ── reset ───────────────────────────────────────────────────────────────

  describe("reset", () => {
    it("prompts for confirmation without --yes", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "reset"]);

      expect(saveConfig).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("reset all security settings");
      expect(output).toContain("--yes");
    });

    it("resets to defaults with --yes", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "reset", "--yes"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Security policy reset to defaults");
    });
  });

  // ── preset ──────────────────────────────────────────────────────────────

  describe("preset", () => {
    it("applies dev preset", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "preset", "dev"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Applied "dev" security preset');
    });

    it("applies development alias preset", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "preset", "development"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Applied "development" security preset');
    });

    it("applies strict preset", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "preset", "strict"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Applied "strict" security preset');
    });

    it("applies production alias preset", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "preset", "production"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Applied "production" security preset');
    });

    it("errors on unknown preset", async () => {
      vi.spyOn(process, "exit").mockImplementation(() => {
        throw new Error("process.exit");
      });

      const cmd = createSecurityCommand();
      await expect(cmd.parseAsync(["node", "test", "preset", "banana"])).rejects.toThrow(
        "process.exit",
      );

      const errOutput = (console.error as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(errOutput).toContain("Unknown preset: banana");
    });
  });

  // ── block-path ──────────────────────────────────────────────────────────

  describe("block-path", () => {
    it("adds new blocked path", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "block-path", "/secret"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Added "/secret" to blocked paths');
    });

    it("warns when path is already blocked", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "block-path", "/etc/shadow"]);

      expect(saveConfig).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('"/etc/shadow" is already blocked');
    });
  });

  // ── read-only ───────────────────────────────────────────────────────────

  describe("read-only", () => {
    it("adds new read-only pattern", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "read-only", "*.config.js"]);

      expect(saveConfig).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('Added "*.config.js" as read-only');
    });

    it("warns when pattern already exists", async () => {
      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "read-only", "*.lock"]);

      expect(saveConfig).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain('"*.lock" is already read-only');
    });
  });

  // ── trust ───────────────────────────────────────────────────────────────

  describe("trust", () => {
    it("trusts a directory", async () => {
      vi.mocked(trustDirectory).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust", "/my/project"]);

      expect(trustDirectory).toHaveBeenCalledWith("/my/project", {
        mode: "full",
        expiresInHours: undefined,
      });
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Trusted: /my/project");
    });

    it("trusts with --read-only", async () => {
      vi.mocked(trustDirectory).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust", "/my/project", "--read-only"]);

      expect(trustDirectory).toHaveBeenCalledWith("/my/project", {
        mode: "read-only",
        expiresInHours: undefined,
      });
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("read-only");
    });

    it("trusts with --expires", async () => {
      vi.mocked(trustDirectory).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust", "/my/project", "--expires", "24"]);

      expect(trustDirectory).toHaveBeenCalledWith("/my/project", {
        mode: "full",
        expiresInHours: 24,
      });
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Expires");
    });

    it("warns when trusting home directory", async () => {
      vi.mocked(wouldTrustHomeDirectory).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust", "/home/user"]);

      expect(trustDirectory).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("WARNING");
      expect(output).toContain("home directory");
    });

    it("warns when directory is already trusted", async () => {
      vi.mocked(trustDirectory).mockReturnValue(false);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust", "/already/trusted"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Directory already trusted");
    });

    it("warns when requesting read-only but already has full trust", async () => {
      vi.mocked(getDirectoryTrustInfo).mockReturnValue({
        trusted: true,
        mode: "full",
        reason: "trusted-dir",
      } as ReturnType<typeof getDirectoryTrustInfo>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust", "/my/project", "--read-only"]);

      expect(trustDirectory).not.toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("already has full trust");
      expect(output).toContain("untrust");
    });

    it("trusts current directory when no argument given", async () => {
      vi.mocked(trustDirectory).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "trust"]);

      expect(trustDirectory).toHaveBeenCalledWith(process.cwd(), {
        mode: "full",
        expiresInHours: undefined,
      });
    });
  });

  // ── untrust ─────────────────────────────────────────────────────────────

  describe("untrust", () => {
    it("removes trust from a directory", async () => {
      vi.mocked(untrustDirectory).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "untrust", "/my/project"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Untrusted: /my/project");
    });

    it("warns when directory is not in trust list", async () => {
      vi.mocked(untrustDirectory).mockReturnValue(false);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "untrust", "/not/trusted"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Directory not in trust list");
    });
  });

  // ── list-trusted ────────────────────────────────────────────────────────

  describe("list-trusted", () => {
    it("shows message when no trusted directories", async () => {
      vi.mocked(getTrustedDirectories).mockReturnValue([]);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "list-trusted"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("No directories are permanently trusted");
    });

    it("lists trusted directories with details", async () => {
      vi.mocked(getTrustedDirectories).mockReturnValue([
        { path: "/project/a", mode: "full" },
        { path: "/project/b", mode: "read-only", expiresAt: "2025-12-31T00:00:00.000Z" },
      ] as ReturnType<typeof getTrustedDirectories>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "list-trusted"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Trusted Directories");
      expect(output).toContain("/project/a");
      expect(output).toContain("/project/b");
      expect(output).toContain("[read-only]");
      expect(output).toContain("expires");
    });

    it("cleans up expired entries with --cleanup", async () => {
      vi.mocked(cleanupExpiredTrust).mockReturnValue(3);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "list-trusted", "--cleanup"]);

      expect(cleanupExpiredTrust).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Removed 3 expired trust entries");
    });

    it("shows message when no expired entries to cleanup", async () => {
      vi.mocked(cleanupExpiredTrust).mockReturnValue(0);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "list-trusted", "--cleanup"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("No expired entries to remove");
    });

    it("uses getAllTrustedDirectories with --all", async () => {
      vi.mocked(getAllTrustedDirectories).mockReturnValue([
        { path: "/expired", mode: "full", expired: true },
      ] as unknown as ReturnType<typeof getAllTrustedDirectories>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "list-trusted", "--all"]);

      expect(getAllTrustedDirectories).toHaveBeenCalled();
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("[EXPIRED]");
    });

    it("marks current directory in list", async () => {
      vi.mocked(getTrustedDirectories).mockReturnValue([
        { path: process.cwd(), mode: "full" },
      ] as ReturnType<typeof getTrustedDirectories>);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "list-trusted"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("(current)");
    });
  });

  // ── unprotect ───────────────────────────────────────────────────────────

  describe("unprotect", () => {
    it("unprotects a protected file", async () => {
      vi.mocked(isFileProtected).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "unprotect", ".env"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Unprotected: .env");
      expect(output).toContain("Be careful");
    });

    it("warns when file is not protected", async () => {
      vi.mocked(isFileProtected).mockReturnValue(false);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "unprotect", "readme.md"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("File is not protected: readme.md");
    });
  });

  // ── protect ─────────────────────────────────────────────────────────────

  describe("protect", () => {
    it("re-protects an unprotected file", async () => {
      vi.mocked(protectFile).mockReturnValue(true);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "protect", ".env"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Re-protected: .env");
    });

    it("warns when file is not in unprotected list", async () => {
      vi.mocked(protectFile).mockReturnValue(false);

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "protect", "readme.md"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("File is not in the unprotected list: readme.md");
    });
  });

  // ── protected-files ─────────────────────────────────────────────────────

  describe("protected-files", () => {
    it("shows protected file patterns", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "protected-files"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Protected File Patterns");
      expect(output).toContain(".env");
      expect(output).toContain("*.pem");
    });

    it("shows unprotected overrides", async () => {
      vi.mocked(loadConfig).mockReturnValue({ unprotectedFiles: [".env.example", "test.key"] });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "protected-files"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Unprotected Overrides");
      expect(output).toContain(".env.example");
      expect(output).toContain("test.key");
    });

    it("hides unprotected section when none exist", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "protected-files"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).not.toContain("Unprotected Overrides");
    });
  });

  // ── git-protect ─────────────────────────────────────────────────────────

  describe("git-protect", () => {
    it("enables git protection with --on", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "git-protect", "--on"]);

      expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ protectGitTracked: true }));
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Git-tracked file protection enabled");
    });

    it("disables git protection with --off", async () => {
      vi.mocked(loadConfig).mockReturnValue({ protectGitTracked: true });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "git-protect", "--off"]);

      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({ protectGitTracked: false }),
      );
      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Git-tracked file protection disabled");
    });

    it("shows current status when no flags", async () => {
      vi.mocked(loadConfig).mockReturnValue({ protectGitTracked: true });

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "git-protect"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Git-Tracked File Protection");
      expect(output).toContain("Enabled");
    });

    it("shows disabled status", async () => {
      vi.mocked(loadConfig).mockReturnValue({});

      const cmd = createSecurityCommand();
      await cmd.parseAsync(["node", "test", "git-protect"]);

      const output = (console.log as ReturnType<typeof vi.fn>).mock.calls
        .map((c: unknown[]) => c[0])
        .join("\n");
      expect(output).toContain("Disabled");
    });
  });
});
