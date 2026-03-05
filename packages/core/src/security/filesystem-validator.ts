/**
 * File system validator.
 *
 * Validates file system operations against the security policy
 * to enforce sandbox boundaries and protect sensitive files.
 *
 * @public
 */

import { resolve, relative, normalize, sep, basename } from "node:path";
import { homedir } from "node:os";
import { existsSync, realpathSync } from "node:fs";
import type { FileSystemPolicy, ValidationResult } from "./types.js";

/**
 * Types of file system operations.
 */
export type FileOperation = "read" | "write" | "delete" | "list" | "create";

/**
 * Validates file system operations against the security policy.
 */
export class FileSystemValidator {
  private policy: FileSystemPolicy;
  private resolvedWorkingDir: string;

  constructor(policy: FileSystemPolicy) {
    this.policy = policy;
    this.resolvedWorkingDir = this.resolvePath(policy.workingDirectory);
  }

  /**
   * Update the policy at runtime.
   */
  updatePolicy(policy: Partial<FileSystemPolicy>): void {
    this.policy = { ...this.policy, ...policy };
    if (policy.workingDirectory) {
      this.resolvedWorkingDir = this.resolvePath(policy.workingDirectory);
    }
  }

  /**
   * Get the current policy.
   */
  getPolicy(): FileSystemPolicy {
    return { ...this.policy };
  }

  /**
   * Get the resolved working directory.
   */
  getWorkingDirectory(): string {
    return this.resolvedWorkingDir;
  }

  /**
   * Validate a file operation against the policy.
   */
  validate(path: string, operation: FileOperation): ValidationResult {
    // Block null bytes that could trick path resolution
    if (path.includes("\0")) {
      return {
        allowed: false,
        reason: "Path contains null byte",
        requiresApproval: false,
        severity: "critical",
      };
    }

    // Block UNC paths
    if (path.startsWith("\\\\") || path.startsWith("//")) {
      return {
        allowed: false,
        reason: "UNC paths are not allowed",
        requiresApproval: false,
        severity: "high",
      };
    }

    const resolvedPath = this.resolvePath(path);
    const relativePath = this.getRelativePath(resolvedPath);

    // Check if path is blocked
    const blockMatch = this.matchesBlockedPath(resolvedPath, path);
    if (blockMatch) {
      return {
        allowed: false,
        reason: `Path blocked by policy: ${blockMatch}`,
        requiresApproval: false,
        matchedRule: blockMatch,
        severity: this.getBlockSeverity(blockMatch),
      };
    }

    // Check sandbox boundary
    if (!this.policy.allowParentAccess && !this.isWithinSandbox(resolvedPath)) {
      return {
        allowed: false,
        reason: `Path is outside sandbox: ${relativePath}`,
        requiresApproval: true,
        severity: "high",
      };
    }

    // Check read-only patterns for write/delete operations
    if (operation === "write" || operation === "delete") {
      const readOnlyMatch = this.matchesReadOnlyPattern(resolvedPath, path);
      if (readOnlyMatch) {
        return {
          allowed: false,
          reason: `File is read-only: ${readOnlyMatch}`,
          requiresApproval: true,
          matchedRule: readOnlyMatch,
          severity: "medium",
        };
      }
    }

    // All checks passed
    return {
      allowed: true,
      reason: "Path allowed by policy",
      requiresApproval: false,
    };
  }

  /**
   * Validate file size for write operations.
   */
  validateFileSize(sizeBytes: number): ValidationResult {
    if (this.policy.maxFileSize === 0) {
      return {
        allowed: true,
        reason: "No file size limit",
        requiresApproval: false,
      };
    }

    if (sizeBytes > this.policy.maxFileSize) {
      return {
        allowed: false,
        reason: `File size ${this.formatSize(sizeBytes)} exceeds limit of ${this.formatSize(this.policy.maxFileSize)}`,
        requiresApproval: true,
        severity: "medium",
      };
    }

    return {
      allowed: true,
      reason: "File size within limits",
      requiresApproval: false,
    };
  }

  /**
   * Check if a path is within the sandbox.
   * Resolves symlinks to prevent symlink escape attacks.
   */
  isWithinSandbox(path: string): boolean {
    const resolvedPath = this.resolvePath(path);

    // Follow symlinks if the path exists to detect escape via symlinks
    const realPath = existsSync(resolvedPath) ? realpathSync(resolvedPath) : resolvedPath;

    // On Windows, normalize case for case-insensitive filesystem (NTFS)
    const comparePath = process.platform === "win32" ? realPath.toLowerCase() : realPath;
    const compareWorkDir =
      process.platform === "win32"
        ? this.resolvedWorkingDir.toLowerCase()
        : this.resolvedWorkingDir;

    const relativePath = relative(compareWorkDir, comparePath);

    // If relative path starts with "..", it's outside the sandbox
    // Also handle Windows drive letter changes
    if (relativePath.startsWith("..") || relativePath.startsWith(sep + "..")) {
      return false;
    }

    // On Windows, check for drive letter changes
    if (process.platform === "win32") {
      const pathDrive = realPath.substring(0, 2).toUpperCase();
      const sandboxDrive = this.resolvedWorkingDir.substring(0, 2).toUpperCase();
      if (pathDrive !== sandboxDrive) {
        return false;
      }
    }

    return true;
  }

  /**
   * Check if a path traversal is attempted.
   */
  hasPathTraversal(path: string): boolean {
    // Check for explicit traversal patterns
    if (path.includes("..")) {
      const resolvedPath = this.resolvePath(path);
      return !this.isWithinSandbox(resolvedPath);
    }

    return false;
  }

  /**
   * Get a safe path within the sandbox (throws if outside).
   */
  getSafePath(path: string): string {
    const result = this.validate(path, "read");
    if (!result.allowed && !result.requiresApproval) {
      throw new Error(`Security violation: ${result.reason}`);
    }
    return this.resolvePath(path);
  }

  /**
   * Add a path to the blocked list.
   */
  addBlockedPath(pattern: string): void {
    if (!this.policy.blockedPaths.includes(pattern)) {
      this.policy.blockedPaths.push(pattern);
    }
  }

  /**
   * Add a path to the read-only list.
   */
  addReadOnlyPattern(pattern: string): void {
    if (!this.policy.readOnlyPatterns.includes(pattern)) {
      this.policy.readOnlyPatterns.push(pattern);
    }
  }

  /**
   * Remove a path from the blocked list.
   */
  removeBlockedPath(pattern: string): boolean {
    const idx = this.policy.blockedPaths.indexOf(pattern);
    if (idx !== -1) {
      this.policy.blockedPaths.splice(idx, 1);
      return true;
    }
    return false;
  }

  // ── Private Methods ────────────────────────────────────────────────────

  /**
   * Resolve a path, expanding ~ to home directory.
   */
  private resolvePath(path: string): string {
    // Block null bytes that could trick path resolution
    if (path.includes("\0")) {
      throw new Error("Path contains null byte");
    }

    let expanded = path;

    // Expand ~ to home directory
    if (path.startsWith("~")) {
      expanded = path.replace(/^~/, homedir());
    }

    // Resolve to absolute path
    return resolve(expanded);
  }

  /**
   * Get the relative path from the sandbox root.
   */
  private getRelativePath(absolutePath: string): string {
    return relative(this.resolvedWorkingDir, absolutePath);
  }

  /**
   * Check if a path matches any blocked pattern.
   */
  private matchesBlockedPath(resolvedPath: string, originalPath: string): string | null {
    const home = homedir();
    const fileName = basename(resolvedPath);
    for (const pattern of this.policy.blockedPaths) {
      // Expand ~ in pattern
      const expandedPattern = pattern.replace(/^~/, home);

      // Direct match
      if (resolvedPath === expandedPattern) {
        return pattern;
      }

      // Directory prefix match
      if (pattern.endsWith("/") || pattern.endsWith(sep)) {
        const patternDir = expandedPattern.replace(/[/\\]$/, "");
        if (resolvedPath.startsWith(patternDir + sep)) {
          return pattern;
        }
      }

      // Glob pattern match
      if (pattern.includes("*")) {
        if (this.matchesGlob(fileName, pattern) || this.matchesGlob(originalPath, pattern)) {
          return pattern;
        }
      }

      // Substring match for sensitive patterns
      if (this.isSensitivePattern(pattern)) {
        const lowerPath = resolvedPath.toLowerCase();
        const lowerPattern = pattern.toLowerCase().replace(/^~[/\\]?/, "");
        if (lowerPath.includes(lowerPattern)) {
          return pattern;
        }
      }
    }

    return null;
  }

  /**
   * Check if a path matches any read-only pattern.
   */
  private matchesReadOnlyPattern(resolvedPath: string, originalPath: string): string | null {
    const fileName = basename(resolvedPath);

    for (const pattern of this.policy.readOnlyPatterns) {
      // Exact filename match
      if (fileName === pattern) {
        return pattern;
      }

      // Glob match
      if (pattern.includes("*")) {
        if (this.matchesGlob(fileName, pattern) || this.matchesGlob(originalPath, pattern)) {
          return pattern;
        }
      }
    }

    return null;
  }

  /**
   * Check if a pattern represents a sensitive path.
   */
  private isSensitivePattern(pattern: string): boolean {
    const sensitiveIndicators = [
      ".ssh",
      ".gnupg",
      ".aws",
      ".azure",
      ".gcloud",
      ".env",
      "password",
      "secret",
      "credential",
      ".pem",
      ".key",
    ];
    const lower = pattern.toLowerCase();
    return sensitiveIndicators.some((s) => lower.includes(s));
  }

  /**
   * Simple glob matching (supports * and ?).
   */
  private matchesGlob(str: string, pattern: string): boolean {
    const regexPattern = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");
    const regex = new RegExp(`^${regexPattern}$`, "i");
    return regex.test(str);
  }

  /**
   * Determine severity based on the blocked pattern.
   */
  private getBlockSeverity(pattern: string): "low" | "medium" | "high" | "critical" {
    const criticalPatterns = [".ssh", ".gnupg", ".aws", ".azure", ".gcloud"];
    const highPatterns = [
      ".env",
      "*.key",
      "*.pem",
      "*secret*",
      "*password*",
      "id_rsa*",
      "id_ed25519*",
      "id_ecdsa*",
    ];
    const mediumPatterns = [".npmrc", ".pypirc", ".netrc"];

    const lower = pattern.toLowerCase();

    if (criticalPatterns.some((p) => lower.includes(p))) {
      return "critical";
    }
    if (highPatterns.some((p) => this.matchesGlob(lower, p.toLowerCase()))) {
      return "high";
    }
    if (mediumPatterns.some((p) => lower.includes(p))) {
      return "medium";
    }
    return "low";
  }

  /**
   * Format bytes to human-readable size.
   */
  private formatSize(bytes: number): string {
    const units = ["B", "KB", "MB", "GB"];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(1)} ${units[unitIndex]}`;
  }
}

/**
 * Utility to normalize a path for cross-platform comparison.
 */
export function normalizePath(path: string): string {
  return normalize(path).replace(/\\/g, "/");
}

/**
 * Check if a path is absolute.
 */
export function isAbsolutePath(path: string): boolean {
  if (process.platform === "win32") {
    return /^[a-zA-Z]:/.test(path) || path.startsWith("\\\\");
  }
  return path.startsWith("/");
}

/**
 * Join paths safely, preventing traversal.
 */
export function safeJoin(base: string, ...paths: string[]): string {
  const result = resolve(base, ...paths);

  // Verify the result is within base
  const relativeResult = relative(base, result);
  if (relativeResult.startsWith("..")) {
    throw new Error(`Path traversal detected: ${paths.join("/")}`);
  }

  return result;
}
