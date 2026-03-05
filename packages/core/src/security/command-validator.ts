/**
 * Command execution validator.
 *
 * Validates commands against the security policy to determine
 * if they should be allowed, blocked, or require approval.
 *
 * @public
 */

import type { CommandPolicy, ValidationResult } from "./types.js";

/**
 * Validates a command against the security policy.
 */
export class CommandValidator {
  private policy: CommandPolicy;

  constructor(policy: CommandPolicy) {
    this.policy = policy;
  }

  /**
   * Update the policy at runtime.
   */
  updatePolicy(policy: Partial<CommandPolicy>): void {
    this.policy = { ...this.policy, ...policy };
  }

  /**
   * Get the current policy.
   */
  getPolicy(): CommandPolicy {
    return { ...this.policy };
  }

  /**
   * Validate a command against the policy.
   */
  validate(command: string): ValidationResult {
    const normalizedCommand = this.normalizeCommand(command);

    // Check if command execution is disabled
    if (this.policy.mode === "disabled") {
      return {
        allowed: false,
        reason: "Command execution is disabled",
        requiresApproval: false,
        severity: "high",
      };
    }

    // Check for shell operators BEFORE other checks
    const shellOp = this.checkShellOperators(command);
    if (shellOp) {
      return {
        allowed: false,
        reason: `Shell operator "${shellOp}" is not allowed. Use separate commands instead.`,
        requiresApproval: false,
        severity: "critical",
      };
    }

    // Check denylist first (always takes precedence)
    const denyMatch = this.matchesPattern(normalizedCommand, this.policy.denylist);
    if (denyMatch) {
      return {
        allowed: false,
        reason: `Command blocked by denylist: ${denyMatch}`,
        requiresApproval: false,
        matchedRule: denyMatch,
        severity: this.getSeverity(denyMatch),
      };
    }

    // Check permanently approved
    const permanentMatch = this.matchesPattern(normalizedCommand, this.policy.permanentlyApproved);
    if (permanentMatch) {
      return {
        allowed: true,
        reason: "Command permanently approved by user",
        requiresApproval: false,
        matchedRule: permanentMatch,
      };
    }

    // Check if approval is required
    const approvalMatch = this.matchesPattern(normalizedCommand, this.policy.requireApproval);
    if (approvalMatch) {
      return {
        allowed: false,
        reason: `Command requires user approval: ${approvalMatch}`,
        requiresApproval: true,
        matchedRule: approvalMatch,
        severity: "medium",
      };
    }

    // Check allowlist
    const allowMatch = this.matchesPattern(normalizedCommand, this.policy.allowlist);
    if (allowMatch) {
      return {
        allowed: true,
        reason: "Command allowed by allowlist",
        requiresApproval: false,
        matchedRule: allowMatch,
      };
    }

    // Apply mode-specific logic
    switch (this.policy.mode) {
      case "strict":
        return {
          allowed: false,
          reason: "Command not in allowlist (strict mode)",
          requiresApproval: false,
          severity: "medium",
        };

      case "permissive":
        return {
          allowed: true,
          reason: "Command allowed (permissive mode)",
          requiresApproval: false,
        };

      case "interactive":
        return {
          allowed: false,
          reason: "Command requires user approval (interactive mode)",
          requiresApproval: true,
          severity: "low",
        };

      default:
        return {
          allowed: false,
          reason: "Unknown policy mode",
          requiresApproval: false,
          severity: "high",
        };
    }
  }

  /**
   * Check if a command is explicitly allowed.
   */
  isExplicitlyAllowed(command: string): boolean {
    const normalized = this.normalizeCommand(command);
    return (
      this.matchesPattern(normalized, this.policy.allowlist) !== null ||
      this.matchesPattern(normalized, this.policy.permanentlyApproved) !== null
    );
  }

  /**
   * Check if a command is explicitly denied.
   */
  isExplicitlyDenied(command: string): boolean {
    const normalized = this.normalizeCommand(command);
    return this.matchesPattern(normalized, this.policy.denylist) !== null;
  }

  /**
   * Add a command to the permanent approval list.
   */
  addPermanentApproval(command: string): void {
    const normalized = this.normalizeCommand(command);
    if (!this.policy.permanentlyApproved.includes(normalized)) {
      this.policy.permanentlyApproved.push(normalized);
    }
  }

  /**
   * Add a command to the denylist.
   */
  addToDenylist(command: string): void {
    const normalized = this.normalizeCommand(command);
    if (!this.policy.denylist.includes(normalized)) {
      this.policy.denylist.push(normalized);
    }
  }

  /**
   * Remove a command from permanent approvals or allowlist.
   */
  revokeApproval(command: string): boolean {
    const normalized = this.normalizeCommand(command);
    const permIdx = this.policy.permanentlyApproved.indexOf(normalized);
    if (permIdx !== -1) {
      this.policy.permanentlyApproved.splice(permIdx, 1);
      return true;
    }
    const allowIdx = this.policy.allowlist.indexOf(normalized);
    if (allowIdx !== -1) {
      this.policy.allowlist.splice(allowIdx, 1);
      return true;
    }
    return false;
  }

  // ── Private Methods ────────────────────────────────────────────────────

  /**
   * Check for dangerous shell operators that could chain or redirect commands.
   * Returns the operator found, or null if clean.
   */
  private checkShellOperators(command: string): string | null {
    // Strip quoted strings to avoid false positives on operators inside quotes
    const stripped = command.replace(/"[^"]*"|'[^']*'/g, '""');

    // Check for command chaining operators
    if (/\s*&&\s*/.test(stripped)) return "&&";
    if (/\s*\|\|\s*/.test(stripped)) return "||";
    // Semicolons (but not inside quoted strings, already stripped)
    if (/;\s*/.test(stripped)) return ";";
    // Background execution
    if (/&\s*$/.test(stripped)) return "&";
    // Output redirection
    if (/>>{1}/.test(stripped)) return ">>";
    if (/>/.test(stripped)) return ">";
    // Subshell execution
    if (/\$\(/.test(stripped)) return "$(";
    if (/`/.test(stripped)) return "`";
    // Pipe chains
    if (/\|/.test(stripped)) return "|";

    return null;
  }

  /**
   * Normalize a command for comparison.
   */
  private normalizeCommand(command: string): string {
    return command
      .trim()
      .replace(/\s+/g, " ") // Normalize whitespace
      .toLowerCase();
  }

  /**
   * Check if a command matches any pattern in the list.
   * Returns the matched pattern or null.
   */
  private matchesPattern(command: string, patterns: string[]): string | null {
    for (const pattern of patterns) {
      const normalizedPattern = pattern.toLowerCase().trim();

      // Exact match
      if (command === normalizedPattern) {
        return pattern;
      }

      // Prefix match (e.g., "npm" matches "npm install lodash")
      if (command.startsWith(normalizedPattern + " ")) {
        return pattern;
      }

      // If pattern starts with command (e.g., pattern "rm -rf /" matches "rm -rf")
      if (normalizedPattern.startsWith(command + " ")) {
        continue; // Don't match partial dangerous commands
      }

      // Contains match for patterns that are complete danger indicators
      if (this.isDangerPattern(normalizedPattern) && command.includes(normalizedPattern)) {
        return pattern;
      }

      // Glob-style wildcards
      if (pattern.includes("*")) {
        const regex = this.patternToRegex(normalizedPattern);
        if (regex.test(command)) {
          return pattern;
        }
      }
    }
    return null;
  }

  /**
   * Check if a pattern represents a complete dangerous pattern.
   */
  private isDangerPattern(pattern: string): boolean {
    // Patterns that are dangerous wherever they appear
    const dangerPatterns = [
      "rm -rf /",
      "rm -rf ~",
      "| sh",
      "| bash",
      "--force",
      "chmod 777",
      "sudo",
    ];
    return dangerPatterns.some((p) => pattern.includes(p));
  }

  /**
   * Convert a glob pattern to a regex.
   */
  private patternToRegex(pattern: string): RegExp {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");
    return new RegExp(`^${escaped}$`);
  }

  /**
   * Determine severity based on the matched rule.
   */
  private getSeverity(rule: string): "low" | "medium" | "high" | "critical" {
    const criticalPatterns = [
      "rm -rf /",
      "rm -rf ~",
      "format",
      "mkfs",
      "dd if=",
      "sudo",
      "shutdown",
    ];

    const highPatterns = ["rm -rf", "chmod 777", "kill", "curl | sh", "wget | sh", "nc -l"];

    const mediumPatterns = ["git push --force", "git reset --hard", "chown", "chgrp"];

    const lowerRule = rule.toLowerCase();

    if (criticalPatterns.some((p) => lowerRule.includes(p))) {
      return "critical";
    }
    if (highPatterns.some((p) => lowerRule.includes(p))) {
      return "high";
    }
    if (mediumPatterns.some((p) => lowerRule.includes(p))) {
      return "medium";
    }
    return "low";
  }
}

/**
 * Extract the base command from a full command string.
 * E.g., "npm install lodash" -> "npm"
 */
export function extractBaseCommand(command: string): string {
  const trimmed = command.trim();
  const firstSpace = trimmed.indexOf(" ");
  return firstSpace === -1 ? trimmed : trimmed.substring(0, firstSpace);
}

/**
 * Check if a command appears to be a pipe chain.
 */
export function hasPipeChain(command: string): boolean {
  return command.includes("|");
}

/**
 * Check if a command has output redirection.
 */
export function hasRedirection(command: string): boolean {
  return command.includes(">") || command.includes(">>");
}

/**
 * Parse a command into its components.
 */
export function parseCommand(command: string): {
  base: string;
  args: string[];
  pipes: string[];
  redirects: string[];
} {
  const trimmed = command.trim();

  // Split by pipes first
  const pipeSegments = trimmed.split("|").map((s) => s.trim());

  // Parse the primary command
  const primaryParts = pipeSegments[0].split(/\s+/);
  const base = primaryParts[0];
  const allArgs = primaryParts.slice(1);

  // Separate redirects from args
  const args: string[] = [];
  const redirects: string[] = [];

  let i = 0;
  while (i < allArgs.length) {
    if (allArgs[i].startsWith(">") || allArgs[i] === ">>") {
      // Redirect operator
      if (i + 1 < allArgs.length) {
        redirects.push(`${allArgs[i]} ${allArgs[i + 1]}`);
        i += 2;
      } else {
        redirects.push(allArgs[i]);
        i++;
      }
    } else if (allArgs[i].includes(">")) {
      // Inline redirect like ">file.txt"
      redirects.push(allArgs[i]);
      i++;
    } else {
      args.push(allArgs[i]);
      i++;
    }
  }

  return {
    base,
    args,
    pipes: pipeSegments.slice(1),
    redirects,
  };
}
