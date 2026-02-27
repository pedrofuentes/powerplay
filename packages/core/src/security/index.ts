/**
 * Security module for agent guardrails.
 *
 * Provides command execution validation, file system sandboxing,
 * permission escalation, and audit logging.
 *
 * @module security
 * @public
 */

// Types
export type {
  CommandPolicyMode,
  CommandPolicy,
  FileSystemPolicy,
  ToolPolicy,
  AuditLogConfig,
  AuditAction,
  AuditEntry,
  SecurityPolicy,
  ValidationResult,
  PermissionRequest,
  PermissionResponse,
} from "./types.js";

export {
  DEFAULT_COMMAND_DENYLIST,
  DEFAULT_COMMAND_ALLOWLIST,
  DEFAULT_BLOCKED_PATHS,
  getDefaultSecurityPolicy,
} from "./types.js";

// Command Validator
export {
  CommandValidator,
  extractBaseCommand,
  hasPipeChain,
  hasRedirection,
  parseCommand,
} from "./command-validator.js";

// File System Validator
export type { FileOperation } from "./filesystem-validator.js";
export {
  FileSystemValidator,
  normalizePath,
  isAbsolutePath,
  safeJoin,
} from "./filesystem-validator.js";

// Audit Logger
export { AuditLogger, createNoOpAuditLogger } from "./audit-logger.js";

// Security Manager
export type { PermissionHandler, SecurityManagerOptions } from "./manager.js";
export {
  SecurityManager,
  createSecurityManager,
  createDevSecurityManager,
  createStrictSecurityManager,
} from "./manager.js";

// Project Boundary
export { detectProjectRoot, getProjectMarkers } from "./project-boundary.js";
