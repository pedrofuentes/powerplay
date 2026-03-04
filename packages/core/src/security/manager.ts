/**
 * Security manager that coordinates all security components.
 *
 * Provides a unified interface for checking permissions,
 * handling dynamic approval, and managing security policy.
 *
 * @public
 */

import { nanoid } from "nanoid";
import type {
  SecurityPolicy,
  ValidationResult,
  PermissionRequest,
  PermissionResponse,
  AuditEntry,
} from "./types.js";
import { getDefaultSecurityPolicy } from "./types.js";
import { CommandValidator } from "./command-validator.js";
import { FileSystemValidator, type FileOperation } from "./filesystem-validator.js";
import { AuditLogger } from "./audit-logger.js";
import { logger } from "../logger.js";

/**
 * Callback for handling permission requests.
 * Return the user's decision.
 */
export type PermissionHandler = (request: PermissionRequest) => Promise<PermissionResponse>;

/**
 * Options for the security manager.
 */
export interface SecurityManagerOptions {
  /** Initial security policy (defaults to getDefaultSecurityPolicy()) */
  policy?: SecurityPolicy;

  /** Handler for interactive permission requests */
  permissionHandler?: PermissionHandler;

  /** Whether running in unsafe mode (bypasses most checks) */
  unsafeMode?: boolean;
}

/**
 * Defense-in-depth security coordinator that validates commands, file operations,
 * and tool calls against configurable policies, with audit logging and rate limiting.
 * @public
 */
export class SecurityManager {
  private policy: SecurityPolicy;
  private commandValidator: CommandValidator;
  private fileSystemValidator: FileSystemValidator;
  private auditLogger: AuditLogger;
  private permissionHandler?: PermissionHandler;
  private unsafeMode: boolean;

  // Pending permission requests
  private pendingRequests: Map<string, PermissionRequest> = new Map();

  // Rate limiting: per-agent sliding window of tool call timestamps
  private toolCallTimestamps: Map<string, number[]> = new Map();

  constructor(options: SecurityManagerOptions = {}) {
    this.policy = options.policy ?? getDefaultSecurityPolicy();
    this.unsafeMode = options.unsafeMode ?? false;
    this.permissionHandler = options.permissionHandler;

    this.commandValidator = new CommandValidator(this.policy.commandPolicy);
    this.fileSystemValidator = new FileSystemValidator(this.policy.fileSystemPolicy);
    this.auditLogger = new AuditLogger(this.policy.auditLog);

    if (this.unsafeMode) {
      logger.warn("Security Manager running in UNSAFE MODE. All security checks are bypassed.");
    }
  }

  // ── Policy Management ──────────────────────────────────────────────────

  /**
   * Get the current security policy.
   */
  getPolicy(): SecurityPolicy {
    return {
      commandPolicy: this.commandValidator.getPolicy(),
      fileSystemPolicy: this.fileSystemValidator.getPolicy(),
      toolPolicy: { ...this.policy.toolPolicy },
      auditLog: this.auditLogger.getConfig(),
    };
  }

  /**
   * Update the security policy.
   */
  updatePolicy(policy: Partial<SecurityPolicy>): void {
    if (policy.commandPolicy) {
      this.commandValidator.updatePolicy(policy.commandPolicy);
      this.policy.commandPolicy = this.commandValidator.getPolicy();
    }
    if (policy.fileSystemPolicy) {
      this.fileSystemValidator.updatePolicy(policy.fileSystemPolicy);
      this.policy.fileSystemPolicy = this.fileSystemValidator.getPolicy();
    }
    if (policy.toolPolicy) {
      this.policy.toolPolicy = { ...this.policy.toolPolicy, ...policy.toolPolicy };
    }
    if (policy.auditLog) {
      this.auditLogger.updateConfig(policy.auditLog);
      this.policy.auditLog = this.auditLogger.getConfig();
    }
  }

  /**
   * Set the permission handler for interactive mode.
   */
  setPermissionHandler(handler: PermissionHandler): void {
    this.permissionHandler = handler;
  }

  // ── Command Validation ─────────────────────────────────────────────────

  /**
   * Check if a command is allowed to execute.
   *
   * In interactive mode, may prompt the user for approval.
   */
  async checkCommand(
    agentId: string,
    command: string,
  ): Promise<{ allowed: boolean; reason: string }> {
    // Unsafe mode bypasses all checks
    if (this.unsafeMode) {
      this.auditLogger.logCommand(agentId, command, true, "unsafe-mode");
      return { allowed: true, reason: "Unsafe mode enabled" };
    }

    const result = this.commandValidator.validate(command);

    // If allowed, log and return
    if (result.allowed) {
      this.auditLogger.logCommand(agentId, command, true, "policy");
      return { allowed: true, reason: result.reason };
    }

    // If requires approval and we have a handler, ask user
    if (result.requiresApproval && this.permissionHandler) {
      const request: PermissionRequest = {
        id: nanoid(),
        agentId,
        type: "command",
        target: command,
        description: `Execute command: ${command}`,
        requestedAt: new Date(),
      };

      this.pendingRequests.set(request.id, request);

      try {
        const response = await this.permissionHandler(request);
        this.pendingRequests.delete(request.id);

        return this.handlePermissionResponse(agentId, command, response);
      } catch (error) {
        this.pendingRequests.delete(request.id);
        this.auditLogger.logCommand(agentId, command, false, undefined, {
          error: String(error),
        });
        return { allowed: false, reason: "Permission request failed" };
      }
    }

    // Blocked by policy
    this.auditLogger.logCommand(agentId, command, false, undefined, {
      matchedRule: result.matchedRule,
      severity: result.severity,
    });

    return { allowed: false, reason: result.reason };
  }

  /**
   * Synchronous command check (no user prompting).
   */
  checkCommandSync(agentId: string, command: string): ValidationResult {
    if (this.unsafeMode) {
      return { allowed: true, reason: "Unsafe mode enabled", requiresApproval: false };
    }
    return this.commandValidator.validate(command);
  }

  // ── File System Validation ─────────────────────────────────────────────

  /**
   * Check if a file operation is allowed.
   */
  async checkFileOp(
    agentId: string,
    path: string,
    operation: FileOperation,
  ): Promise<{ allowed: boolean; reason: string }> {
    if (this.unsafeMode) {
      this.auditLogger.logFileOp(
        agentId,
        path,
        operation as "read" | "write" | "delete",
        true,
        "unsafe-mode",
      );
      return { allowed: true, reason: "Unsafe mode enabled" };
    }

    const result = this.fileSystemValidator.validate(path, operation);

    if (result.allowed) {
      if (operation !== "list" && operation !== "read") {
        this.auditLogger.logFileOp(agentId, path, operation as "write" | "delete", true, "policy");
      }
      return { allowed: true, reason: result.reason };
    }

    // If requires approval and we have a handler
    if (result.requiresApproval && this.permissionHandler) {
      const request: PermissionRequest = {
        id: nanoid(),
        agentId,
        type: "file",
        target: path,
        description: `${operation} file: ${path}`,
        reason: result.reason,
        requestedAt: new Date(),
      };

      this.pendingRequests.set(request.id, request);

      try {
        const response = await this.permissionHandler(request);
        this.pendingRequests.delete(request.id);

        if (response.decision === "allow_once" || response.decision === "allow_permanent") {
          this.auditLogger.logPermission(agentId, path, "granted", {
            operation,
            permanent: response.decision === "allow_permanent",
          });
          return { allowed: true, reason: "User approved" };
        }

        this.auditLogger.logPermission(agentId, path, "denied", { operation });
        return { allowed: false, reason: "User denied" };
      } catch {
        this.pendingRequests.delete(request.id);
        return { allowed: false, reason: "Permission request failed" };
      }
    }

    this.auditLogger.logFileOp(
      agentId,
      path,
      operation as "read" | "write" | "delete",
      false,
      undefined,
      {
        matchedRule: result.matchedRule,
        severity: result.severity,
      },
    );

    return { allowed: false, reason: result.reason };
  }

  /**
   * Synchronous file operation check.
   */
  checkFileOpSync(path: string, operation: FileOperation): ValidationResult {
    if (this.unsafeMode) {
      return { allowed: true, reason: "Unsafe mode enabled", requiresApproval: false };
    }
    return this.fileSystemValidator.validate(path, operation);
  }

  /**
   * Get the sandbox working directory.
   */
  getWorkingDirectory(): string {
    return this.fileSystemValidator.getWorkingDirectory();
  }

  /**
   * Check if a path is within the sandbox.
   */
  isWithinSandbox(path: string): boolean {
    return this.fileSystemValidator.isWithinSandbox(path);
  }

  // ── Tool Validation ────────────────────────────────────────────────────

  /**
   * Check if a tool call is allowed.
   */
  async checkToolCall(
    agentId: string,
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<{ allowed: boolean; reason: string }> {
    if (this.unsafeMode) {
      this.auditLogger.logToolCall(agentId, toolName, true, { input });
      return { allowed: true, reason: "Unsafe mode enabled" };
    }

    // Rate limiting check
    const { maxCallsPerWindow, rateLimitWindowMs } = this.policy.toolPolicy;
    if (maxCallsPerWindow > 0) {
      const now = Date.now();
      const timestamps = this.toolCallTimestamps.get(agentId) ?? [];
      // Remove expired timestamps outside the window
      const valid = timestamps.filter((t) => now - t < rateLimitWindowMs);
      if (valid.length >= maxCallsPerWindow) {
        this.auditLogger.logToolCall(agentId, toolName, false, {
          reason: "Rate limit exceeded",
          callsInWindow: valid.length,
          maxCallsPerWindow,
        });
        return {
          allowed: false,
          reason: `Rate limit exceeded: ${valid.length}/${maxCallsPerWindow} calls in ${rateLimitWindowMs / 1000}s window`,
        };
      }
      valid.push(now);
      this.toolCallTimestamps.set(agentId, valid);
    }

    // Check if external plugins are allowed
    const isExternal = !toolName.startsWith("@powerplay/") && !this.isBuiltInTool(toolName);
    if (isExternal && !this.policy.toolPolicy.allowExternalPlugins) {
      const isTrusted = this.policy.toolPolicy.trustedSources.some((source) =>
        toolName.startsWith(source.replace("*", "")),
      );

      if (!isTrusted) {
        this.auditLogger.logToolCall(agentId, toolName, false, {
          reason: "External plugin not trusted",
        });
        return { allowed: false, reason: "External plugin not from trusted source" };
      }
    }

    this.auditLogger.logToolCall(agentId, toolName, true, { input });
    return { allowed: true, reason: "Tool allowed" };
  }

  // ── Allowlist/Denylist Management ──────────────────────────────────────

  /**
   * Add a command to the permanent allowlist.
   */
  allowCommand(command: string): void {
    this.commandValidator.addPermanentApproval(command);
    this.policy.commandPolicy = this.commandValidator.getPolicy();
  }

  /**
   * Add a command to the denylist.
   */
  denyCommand(command: string): void {
    this.commandValidator.addToDenylist(command);
    this.policy.commandPolicy = this.commandValidator.getPolicy();
  }

  /**
   * Remove a command from allowlist/denylist.
   */
  removeCommandRule(command: string): boolean {
    const removed = this.commandValidator.revokeApproval(command);
    this.policy.commandPolicy = this.commandValidator.getPolicy();
    return removed;
  }

  /**
   * Add a path to the blocked list.
   */
  blockPath(pattern: string): void {
    this.fileSystemValidator.addBlockedPath(pattern);
    this.policy.fileSystemPolicy = this.fileSystemValidator.getPolicy();
  }

  /**
   * Mark a path pattern as read-only.
   */
  setReadOnly(pattern: string): void {
    this.fileSystemValidator.addReadOnlyPattern(pattern);
    this.policy.fileSystemPolicy = this.fileSystemValidator.getPolicy();
  }

  // ── Audit Log Access ───────────────────────────────────────────────────

  /**
   * Get recent audit entries.
   */
  getAuditLog(count?: number): AuditEntry[] {
    return this.auditLogger.getRecentEntries(count);
  }

  /**
   * Get audit log summary.
   */
  getAuditSummary(since?: Date): ReturnType<AuditLogger["getSummary"]> {
    return this.auditLogger.getSummary(since);
  }

  /**
   * Export audit log.
   */
  exportAuditLog(format: "json" | "csv"): string {
    return this.auditLogger.export(format);
  }

  /**
   * Clear audit log.
   */
  clearAuditLog(): void {
    this.auditLogger.clear();
  }

  /**
   * Flush pending audit entries to disk.
   */
  flushAuditLog(): void {
    this.auditLogger.flush();
  }

  // ── Utilities ──────────────────────────────────────────────────────────

  /**
   * Get pending permission requests.
   */
  getPendingRequests(): PermissionRequest[] {
    return Array.from(this.pendingRequests.values());
  }

  /**
   * Check if running in unsafe mode.
   */
  isUnsafeMode(): boolean {
    return this.unsafeMode;
  }

  /**
   * Set unsafe mode (use with caution).
   */
  setUnsafeMode(enabled: boolean): void {
    this.unsafeMode = enabled;
    if (enabled) {
      logger.warn("Security Manager set to UNSAFE MODE. All security checks are bypassed.");
    }
  }

  // ── Private Methods ────────────────────────────────────────────────────

  /**
   * Handle a permission response from the user.
   */
  private handlePermissionResponse(
    agentId: string,
    command: string,
    response: PermissionResponse,
  ): { allowed: boolean; reason: string } {
    switch (response.decision) {
      case "allow_once":
        this.auditLogger.logPermission(agentId, command, "granted", {
          permanent: false,
        });
        return { allowed: true, reason: "User approved (once)" };

      case "allow_permanent":
        this.commandValidator.addPermanentApproval(command);
        this.policy.commandPolicy = this.commandValidator.getPolicy();
        this.auditLogger.logPermission(agentId, command, "granted", {
          permanent: true,
        });
        return { allowed: true, reason: "User approved (permanent)" };

      case "deny_once":
        this.auditLogger.logPermission(agentId, command, "denied", {
          permanent: false,
        });
        return { allowed: false, reason: "User denied" };

      case "deny_permanent":
        this.commandValidator.addToDenylist(command);
        this.policy.commandPolicy = this.commandValidator.getPolicy();
        this.auditLogger.logPermission(agentId, command, "denied", {
          permanent: true,
        });
        return { allowed: false, reason: "User denied (permanently blocked)" };

      default:
        return { allowed: false, reason: "Invalid permission response" };
    }
  }

  /**
   * Check if a tool is a built-in tool.
   */
  private isBuiltInTool(name: string): boolean {
    const builtIns = [
      // Manager tools
      "create_task",
      "assign_task",
      "check_status",
      "set_dependencies",
      "mark_complete",
      "list_agents",
      // Agent communication tools
      "send_message",
      "check_messages",
      "list_team",
      // Agent scratchpad tools
      "scratchpad_write",
      "scratchpad_read",
      "scratchpad_append",
      "scratchpad_list",
    ];
    return builtIns.includes(name);
  }
}

/**
 * Create a security manager with default interactive settings.
 */
export function createSecurityManager(options?: SecurityManagerOptions): SecurityManager {
  return new SecurityManager(options);
}

/**
 * Create a permissive security manager for development.
 */
export function createDevSecurityManager(): SecurityManager {
  const policy = getDefaultSecurityPolicy();
  policy.commandPolicy.mode = "permissive";
  policy.fileSystemPolicy.allowParentAccess = true;
  policy.toolPolicy.allowExternalPlugins = true;
  policy.toolPolicy.allowSubprocesses = true;

  return new SecurityManager({ policy });
}

/**
 * Create a strict security manager for production.
 */
export function createStrictSecurityManager(): SecurityManager {
  const policy = getDefaultSecurityPolicy();
  policy.commandPolicy.mode = "strict";
  policy.fileSystemPolicy.allowParentAccess = false;
  policy.toolPolicy.allowExternalPlugins = false;
  policy.toolPolicy.allowSubprocesses = false;

  return new SecurityManager({ policy });
}
