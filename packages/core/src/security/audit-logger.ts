/**
 * Audit logger for security events.
 *
 * Logs all security-relevant events to a file for later review.
 * Uses JSON Lines format for easy parsing and analysis.
 *
 * @public
 */

import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { homedir } from "node:os";
import type { AuditEntry, AuditLogConfig, AuditAction } from "./types.js";
import { logger } from "../logger.js";

/**
 * Audit logger that records security events.
 */
export class AuditLogger {
  private config: AuditLogConfig;
  private logPath: string;
  private buffer: AuditEntry[] = [];
  private flushTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(config: AuditLogConfig) {
    this.config = config;
    this.logPath = this.resolveLogPath(config.logPath);

    if (config.enabled) {
      this.ensureLogDirectory();
    }
  }

  /**
   * Update the configuration.
   */
  updateConfig(config: Partial<AuditLogConfig>): void {
    this.config = { ...this.config, ...config };
    if (config.logPath) {
      this.logPath = this.resolveLogPath(config.logPath);
      this.ensureLogDirectory();
    }
  }

  /**
   * Get the current configuration.
   */
  getConfig(): AuditLogConfig {
    return { ...this.config };
  }

  /**
   * Log a security event.
   */
  log(entry: Omit<AuditEntry, "timestamp">): void {
    if (!this.config.enabled) return;

    const fullEntry: AuditEntry = {
      ...entry,
      timestamp: new Date(),
    };

    this.buffer.push(fullEntry);

    // Flush immediately for important events
    if (this.isImportantEvent(entry.action, entry.allowed)) {
      this.flush();
    } else {
      this.scheduleFlush();
    }
  }

  /**
   * Log a command execution attempt.
   */
  logCommand(
    agentId: string,
    command: string,
    allowed: boolean,
    approvedBy?: AuditEntry["approvedBy"],
    details?: Record<string, unknown>,
  ): void {
    this.log({
      agentId,
      action: allowed ? "command_exec" : "command_blocked",
      target: this.sanitizeTarget(command),
      allowed,
      approvedBy,
      details,
    });
  }

  /**
   * Log a file operation.
   */
  logFileOp(
    agentId: string,
    path: string,
    operation: "read" | "write" | "delete" | "list" | "create",
    allowed: boolean,
    approvedBy?: AuditEntry["approvedBy"],
    details?: Record<string, unknown>,
  ): void {
    const action = allowed ? (`file_${operation}` as AuditAction) : "file_blocked";

    this.log({
      agentId,
      action,
      target: this.sanitizeTarget(path),
      allowed,
      approvedBy,
      details,
    });
  }

  /**
   * Log a tool call.
   */
  logToolCall(
    agentId: string,
    toolName: string,
    allowed: boolean,
    details?: Record<string, unknown>,
  ): void {
    this.log({
      agentId,
      action: allowed ? "tool_call" : "tool_blocked",
      target: toolName,
      allowed,
      details,
    });
  }

  /**
   * Log a permission request/response.
   */
  logPermission(
    agentId: string,
    target: string,
    decision: "granted" | "denied",
    details?: Record<string, unknown>,
  ): void {
    this.log({
      agentId,
      action: decision === "granted" ? "permission_granted" : "permission_denied",
      target,
      allowed: decision === "granted",
      approvedBy: "user",
      details,
    });
  }

  /**
   * Log a policy violation.
   */
  logViolation(agentId: string, target: string, details: Record<string, unknown>): void {
    this.log({
      agentId,
      action: "policy_violation",
      target,
      allowed: false,
      details,
    });
  }

  /**
   * Flush buffered entries to disk.
   */
  flush(): void {
    if (!this.config.enabled || this.buffer.length === 0) return;

    if (this.flushTimeout) {
      clearTimeout(this.flushTimeout);
      this.flushTimeout = null;
    }

    try {
      const lines =
        this.buffer.map((entry) => JSON.stringify(this.serializeEntry(entry))).join("\n") + "\n";

      appendFileSync(this.logPath, lines, "utf-8");
      // Set restrictive permissions on Unix (owner read/write only)
      if (process.platform !== "win32") {
        try {
          chmodSync(this.logPath, 0o600);
        } catch {
          // Ignore permission errors (e.g., on read-only filesystems)
        }
      }
      this.buffer = [];
    } catch (error) {
      // Log to console if file writing fails
      logger.error("Failed to write audit log", { logPath: this.logPath, error: String(error) });
    }
  }

  /**
   * Read recent audit entries.
   */
  getRecentEntries(count: number = 100): AuditEntry[] {
    if (!existsSync(this.logPath)) {
      return [...this.buffer];
    }

    try {
      const content = readFileSync(this.logPath, "utf-8");
      const lines = content.trim().split("\n").filter(Boolean);
      const recentLines = lines.slice(-count);

      const entries = recentLines
        .map((line) => this.deserializeEntry(line))
        .filter((e): e is AuditEntry => e !== null);

      // Include buffered entries
      return [...entries, ...this.buffer].slice(-count);
    } catch {
      return [...this.buffer];
    }
  }

  /**
   * Filter entries by criteria.
   */
  filterEntries(filters: {
    agentId?: string;
    action?: AuditAction | AuditAction[];
    allowed?: boolean;
    since?: Date;
    until?: Date;
    limit?: number;
  }): AuditEntry[] {
    const entries = this.getRecentEntries(filters.limit ?? 1000);

    return entries.filter((entry) => {
      if (filters.agentId && entry.agentId !== filters.agentId) {
        return false;
      }

      if (filters.action) {
        const actions = Array.isArray(filters.action) ? filters.action : [filters.action];
        if (!actions.includes(entry.action)) {
          return false;
        }
      }

      if (filters.allowed !== undefined && entry.allowed !== filters.allowed) {
        return false;
      }

      if (filters.since && entry.timestamp < filters.since) {
        return false;
      }

      if (filters.until && entry.timestamp > filters.until) {
        return false;
      }

      return true;
    });
  }

  /**
   * Get a summary of audit events.
   */
  getSummary(since?: Date): {
    total: number;
    allowed: number;
    denied: number;
    byAction: Record<string, number>;
    byAgent: Record<string, number>;
  } {
    const entries = this.filterEntries({ since, limit: 10000 });

    const summary = {
      total: entries.length,
      allowed: 0,
      denied: 0,
      byAction: {} as Record<string, number>,
      byAgent: {} as Record<string, number>,
    };

    for (const entry of entries) {
      if (entry.allowed) {
        summary.allowed++;
      } else {
        summary.denied++;
      }

      summary.byAction[entry.action] = (summary.byAction[entry.action] ?? 0) + 1;
      summary.byAgent[entry.agentId] = (summary.byAgent[entry.agentId] ?? 0) + 1;
    }

    return summary;
  }

  /**
   * Clear old entries based on retention policy.
   */
  pruneOldEntries(): number {
    if (this.config.retentionDays === 0 || !existsSync(this.logPath)) {
      return 0;
    }

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - this.config.retentionDays);

    const entries = this.getRecentEntries(100000);
    const retained = entries.filter((e) => e.timestamp >= cutoff);
    const pruned = entries.length - retained.length;

    if (pruned > 0) {
      const lines =
        retained.map((entry) => JSON.stringify(this.serializeEntry(entry))).join("\n") + "\n";

      writeFileSync(this.logPath, lines, "utf-8");
      // Set restrictive permissions on Unix (owner read/write only)
      if (process.platform !== "win32") {
        try {
          chmodSync(this.logPath, 0o600);
        } catch {
          // Ignore permission errors (e.g., on read-only filesystems)
        }
      }
    }

    return pruned;
  }

  /**
   * Clear all audit logs.
   */
  clear(): void {
    this.buffer = [];
    if (existsSync(this.logPath)) {
      writeFileSync(this.logPath, "", "utf-8");
    }
  }

  /**
   * Export entries to a different format.
   */
  export(format: "json" | "csv"): string {
    const entries = this.getRecentEntries(100000);

    if (format === "json") {
      return JSON.stringify(entries, null, 2);
    }

    // CSV format
    const headers = ["timestamp", "agentId", "action", "target", "allowed", "approvedBy"];
    const lines = [headers.join(",")];

    for (const entry of entries) {
      const row = [
        entry.timestamp.toISOString(),
        entry.agentId,
        entry.action,
        `"${entry.target.replace(/"/g, '""')}"`,
        String(entry.allowed),
        entry.approvedBy ?? "",
      ];
      lines.push(row.join(","));
    }

    return lines.join("\n");
  }

  // ── Private Methods ────────────────────────────────────────────────────

  /**
   * Sanitize a target string to redact known secret patterns.
   */
  private sanitizeTarget(target: string): string {
    return (
      target
        // Redact Bearer tokens
        .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
        // Redact common API key formats
        .replace(/\b(sk-|pk-|key-|token-)[a-zA-Z0-9]{10,}\b/g, "$1[REDACTED]")
        // Redact Authorization headers
        .replace(/Authorization:\s*\S+/gi, "Authorization: [REDACTED]")
        // Redact env var patterns that look like secrets
        .replace(/([A-Z_]*(KEY|SECRET|TOKEN|PASSWORD)[A-Z_]*)=\S+/g, "$1=[REDACTED]")
    );
  }

  /**
   * Resolve the log path, expanding ~.
   */
  private resolveLogPath(path: string): string {
    const expanded = path.replace(/^~/, homedir());
    return resolve(expanded);
  }

  /**
   * Ensure the log directory exists.
   */
  private ensureLogDirectory(): void {
    const dir = dirname(this.logPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  /**
   * Check if an event should trigger immediate flush.
   */
  private isImportantEvent(action: AuditAction, allowed: boolean): boolean {
    // Always flush blocked events and permission responses
    const importantActions: AuditAction[] = [
      "command_blocked",
      "file_blocked",
      "tool_blocked",
      "permission_granted",
      "permission_denied",
      "policy_violation",
    ];
    return importantActions.includes(action) || !allowed;
  }

  /**
   * Schedule a delayed flush.
   */
  private scheduleFlush(): void {
    if (this.flushTimeout) return;
    this.flushTimeout = setTimeout(() => {
      this.flushTimeout = null;
      this.flush();
    }, 1000);
  }

  /**
   * Serialize an entry for storage.
   */
  private serializeEntry(entry: AuditEntry): Record<string, unknown> {
    return {
      ...entry,
      timestamp: entry.timestamp.toISOString(),
    };
  }

  /**
   * Deserialize an entry from storage.
   */
  private deserializeEntry(line: string): AuditEntry | null {
    try {
      const data = JSON.parse(line);
      return {
        ...data,
        timestamp: new Date(data.timestamp),
      };
    } catch {
      return null;
    }
  }
}

/**
 * Create a no-op audit logger for testing.
 */
export function createNoOpAuditLogger(): AuditLogger {
  return new AuditLogger({
    enabled: false,
    retentionDays: 0,
    logPath: "/dev/null",
  });
}
