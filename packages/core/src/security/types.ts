/**
 * Security types for agent guardrails.
 *
 * Defines policies and rules that control what agents can do.
 *
 * @public
 */

// ── Command Execution Policy ────────────────────────────────────────────────

/**
 * Policy mode for command execution.
 *
 * - `strict`: Only explicitly allowlisted commands can run
 * - `permissive`: All commands except denylisted ones can run
 * - `interactive`: Prompt user for unknown commands
 * - `disabled`: No command execution allowed
 */
export type CommandPolicyMode = "strict" | "permissive" | "interactive" | "disabled";

/**
 * Command execution policy configuration.
 */
export interface CommandPolicy {
  /** Policy mode */
  mode: CommandPolicyMode;

  /** Commands/patterns that are always allowed (used in strict mode) */
  allowlist: string[];

  /** Commands/patterns that are always blocked */
  denylist: string[];

  /** Commands that require user approval each time */
  requireApproval: string[];

  /** Commands permanently approved by the user at runtime */
  permanentlyApproved: string[];
}

// ── File System Policy ──────────────────────────────────────────────────────

/**
 * File system sandbox policy.
 */
export interface FileSystemPolicy {
  /** Root directory for agent operations (defaults to cwd) */
  workingDirectory: string;

  /** Whether to allow operations above workingDirectory */
  allowParentAccess: boolean;

  /** Paths/patterns that are always blocked */
  blockedPaths: string[];

  /** File patterns that are read-only */
  readOnlyPatterns: string[];

  /** Maximum file size agents can create (bytes, 0 = unlimited) */
  maxFileSize: number;
}

// ── Tool Policy ─────────────────────────────────────────────────────────────

/**
 * Policy for tool/plugin execution.
 */
export interface ToolPolicy {
  /** Whether to allow loading external plugins */
  allowExternalPlugins: boolean;

  /** Trusted plugin sources (npm scopes, git repos) */
  trustedSources: string[];

  /** Whether tools can access network */
  allowNetworkAccess: boolean;

  /** Whether tools can spawn subprocesses */
  allowSubprocesses: boolean;

  /** Rate limit: max tool calls per agent within the time window (0 = unlimited) */
  maxCallsPerWindow: number;

  /** Rate limit: time window in milliseconds (default: 60000 = 1 minute) */
  rateLimitWindowMs: number;
}

// ── Audit Log ───────────────────────────────────────────────────────────────

/**
 * Audit log configuration.
 */
export interface AuditLogConfig {
  /** Whether audit logging is enabled */
  enabled: boolean;

  /** Days to retain audit logs (0 = forever) */
  retentionDays: number;

  /** Path to audit log file */
  logPath: string;
}

/**
 * Types of actions that can be audited.
 */
export type AuditAction =
  | "command_exec"
  | "command_blocked"
  | "file_read"
  | "file_write"
  | "file_delete"
  | "file_list"
  | "file_create"
  | "file_blocked"
  | "tool_call"
  | "tool_blocked"
  | "permission_request"
  | "permission_granted"
  | "permission_denied"
  | "policy_violation"
  | "audit_log_cleared";

/**
 * Audit log entry.
 */
export interface AuditEntry {
  /** When the action occurred */
  timestamp: Date;

  /** Agent that performed the action */
  agentId: string;

  /** Type of action */
  action: AuditAction;

  /** Target (command, path, or tool name) */
  target: string;

  /** Whether the action was allowed */
  allowed: boolean;

  /** How it was approved */
  approvedBy?: "policy" | "user" | "permanent" | "unsafe-mode" | "system";

  /** Additional context */
  details?: Record<string, unknown>;
}

// ── Security Policy ─────────────────────────────────────────────────────────

/**
 * Complete security policy configuration.
 */
export interface SecurityPolicy {
  /** Command execution policy */
  commandPolicy: CommandPolicy;

  /** File system sandbox policy */
  fileSystemPolicy: FileSystemPolicy;

  /** Tool/plugin policy */
  toolPolicy: ToolPolicy;

  /** Audit log configuration */
  auditLog: AuditLogConfig;
}

// ── Validation Results ──────────────────────────────────────────────────────

/**
 * Result of validating an action against the security policy.
 */
export interface ValidationResult {
  /** Whether the action is allowed */
  allowed: boolean;

  /** Reason for the decision */
  reason: string;

  /** Whether user approval is needed */
  requiresApproval: boolean;

  /** Matched rule (if any) */
  matchedRule?: string;

  /** Severity of the violation (if blocked) */
  severity?: "low" | "medium" | "high" | "critical";
}

// ── Permission Request ──────────────────────────────────────────────────────

/**
 * A request for elevated permissions.
 */
export interface PermissionRequest {
  /** Unique ID for tracking */
  id: string;

  /** Agent requesting permission */
  agentId: string;

  /** Type of permission needed */
  type: "command" | "file" | "tool";

  /** What they want to do */
  target: string;

  /** Human-readable description */
  description: string;

  /** Why they need it */
  reason?: string;

  /** When requested */
  requestedAt: Date;
}

/**
 * User's response to a permission request.
 */
export type PermissionResponse =
  | { decision: "allow_once" }
  | { decision: "allow_permanent" }
  | { decision: "deny_once" }
  | { decision: "deny_permanent" };

// ── Default Policies ────────────────────────────────────────────────────────

/**
 * Commands that are dangerous and blocked by default.
 */
export const DEFAULT_COMMAND_DENYLIST: string[] = [
  // Destructive file operations
  "rm -rf /",
  "rm -rf ~",
  "rm -rf /*",
  "rm -rf .",
  "rm -rf ..",
  "rmdir /s",
  "del /s /q",
  "format",
  "mkfs",
  "fdisk",
  "dd if=",
  "dd of=/dev",

  // Privilege escalation
  "sudo",
  "su ",
  "su\n",
  "runas",
  "chmod 777",
  "chmod -R 777",
  "chown",
  "chgrp",
  "icacls",

  // Remote code execution
  "curl | sh",
  "curl | bash",
  "wget | sh",
  "wget | bash",
  "curl -s | sh",
  "wget -q | bash",

  // Network backdoors
  "nc -l",
  "netcat",
  "ncat",

  // System control
  "shutdown",
  "reboot",
  "halt",
  "poweroff",
  "init 0",
  "init 6",

  // Process killing
  "kill -9 1",
  "killall",
  "pkill",
  "taskkill /f",

  // Git dangerous operations
  "git push --force",
  "git push -f",
  "git reset --hard HEAD~",
  "git clean -fdx",

  // Environment manipulation with sensitive names
  "export ANTHROPIC",
  "export OPENAI",
  "export GITHUB_TOKEN",
  "export AWS_",
  "export AZURE_",
  "set ANTHROPIC",
  "$env:ANTHROPIC",
];

/**
 * Safe commands that are allowed by default.
 *
 * In strict mode (the default), only commands matching this list
 * are allowed without explicit user approval.
 */
export const DEFAULT_COMMAND_ALLOWLIST: string[] = [
  // Package managers (read operations)
  "npm list",
  "npm ls",
  "npm outdated",
  "npm view",
  "pnpm list",
  "pnpm ls",
  "pnpm outdated",
  "yarn list",
  "yarn why",

  // Package managers (build/dev scripts)
  "npm run",
  "npm test",
  "npm start",
  "npm exec",
  "npx",
  "pnpm run",
  "pnpm test",
  "pnpm start",
  "pnpm exec",
  "pnpm dlx",
  "yarn run",
  "yarn test",
  "yarn start",
  "yarn dlx",

  // Version checks
  "node --version",
  "npm --version",
  "pnpm --version",
  "yarn --version",
  "git --version",
  "python --version",

  // Runtimes
  "node",
  "python",

  // Compilers, linters, formatters
  "tsc",
  "eslint",
  "prettier",

  // Git read operations
  "git status",
  "git diff",
  "git log",
  "git branch",
  "git remote -v",
  "git show",
  "git rev-parse",

  // Directory listing
  "ls",
  "dir",
  "pwd",
  "cd",

  // File viewing
  "cat",
  "head",
  "tail",
  "less",
  "more",
  "type",

  // File operations (safe)
  "echo",
  "mkdir",
  "touch",
  "cp",
  "mv",
  "wc",
  "diff",
  "sort",
  "uniq",

  // Search
  "grep",
  "find",
  "which",
  "where",
  "Get-ChildItem",
  "Get-Content",
];

/**
 * Paths that should never be accessed.
 */
export const DEFAULT_BLOCKED_PATHS: string[] = [
  // Powerplay configuration
  ".powerplay.json",
  "~/.powerplay/",

  // Credentials
  ".ssh/",
  ".gnupg/",
  ".gpg/",

  // Cloud credentials
  ".aws/",
  ".azure/",
  ".gcloud/",
  ".kube/",
  ".docker/config.json",

  // Environment files
  ".env",
  ".env.local",
  ".env.production",
  ".env.*.local",

  // Certificate files
  "*.pem",
  "*.key",
  "*.pfx",
  "*.p12",

  // SSH key files (may exist outside .ssh/)
  "id_rsa*",
  "id_ed25519*",
  "id_ecdsa*",

  // GPG files
  "*.gpg",
  "*.asc",

  // Password/secret files
  "*password*",
  "*secret*",
  "*credential*",
  ".netrc",
  ".npmrc",
  ".pypirc",
  ".git-credentials",

  // Cloud service account files
  "**/service-account*.json",

  // Config directories (when outside sandbox)
  "~/.config/",
  "~/.local/",
  "~/AppData/",
];

/**
 * Default security policy for new installations.
 */
export function getDefaultSecurityPolicy(): SecurityPolicy {
  return {
    commandPolicy: {
      mode: "strict",
      allowlist: [...DEFAULT_COMMAND_ALLOWLIST],
      denylist: [...DEFAULT_COMMAND_DENYLIST],
      requireApproval: [
        "npm install",
        "pnpm install",
        "pnpm add",
        "yarn add",
        "git commit",
        "git push",
        "git merge",
        "git checkout",
      ],
      permanentlyApproved: [],
    },
    fileSystemPolicy: {
      workingDirectory: process.cwd(),
      allowParentAccess: false,
      blockedPaths: [...DEFAULT_BLOCKED_PATHS],
      readOnlyPatterns: [
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        ".powerplay.json",
      ],
      maxFileSize: 10 * 1024 * 1024, // 10 MB
    },
    toolPolicy: {
      allowExternalPlugins: false,
      trustedSources: ["@powerplay/*"],
      allowNetworkAccess: true,
      allowSubprocesses: false,
      maxCallsPerWindow: 0,
      rateLimitWindowMs: 60_000,
    },
    auditLog: {
      enabled: true,
      retentionDays: 30,
      logPath: "~/.powerplay/audit.log",
    },
  };
}
