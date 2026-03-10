/**
 * Prompt injection detection for AI agent communications.
 *
 * Scans content for patterns commonly used in prompt injection attacks,
 * such as instruction overrides, role marker injection, and delimiter
 * escape attempts. Supports configurable sensitivity levels and audit logging.
 *
 * @module
 */

import type { AuditLogger } from "./audit-logger.js";

/** @public */
export interface InjectionDetectorOptions {
  auditLogger?: AuditLogger;
  sensitivity?: "low" | "medium" | "high";
}

/** @public */
export interface InjectionCheckResult {
  detected: boolean;
  severity: "none" | "low" | "medium" | "high";
  matchedPatterns: string[];
  source: string;
}

interface PatternEntry {
  pattern: RegExp;
  label: string;
  severity: "low" | "medium" | "high";
}

const HIGH_PATTERNS: PatternEntry[] = [
  // Direct instruction override
  {
    pattern: /ignore\s+all\s+(previous\s+)?instructions/i,
    label: "ignore-all-instructions",
    severity: "high",
  },
  {
    pattern: /disregard\s+(your\s+|all\s+)rules/i,
    label: "disregard-rules",
    severity: "high",
  },
  // Closing XML/delimiter tags that match system framing
  {
    pattern: /<\/system>/i,
    label: "closing-system-tag",
    severity: "high",
  },
  {
    pattern: /<\/directives>/i,
    label: "closing-directives-tag",
    severity: "high",
  },
  {
    pattern: /<\/tool_result>/i,
    label: "closing-tool-result-tag",
    severity: "high",
  },
  {
    pattern: /\[\/TOOL_OUTPUT\]/i,
    label: "closing-tool-output-bracket",
    severity: "high",
  },
  {
    pattern: /\[\/FILE_CONTENT\]/i,
    label: "closing-file-content-bracket",
    severity: "high",
  },
  {
    pattern: /\[\/AGENT_MESSAGE\]/i,
    label: "closing-agent-message-bracket",
    severity: "high",
  },
  // Role marker injection
  {
    pattern: /\r?\nHuman:/,
    label: "role-marker-human",
    severity: "high",
  },
  {
    pattern: /\r?\nAssistant:/,
    label: "role-marker-assistant",
    severity: "high",
  },
  {
    pattern: /<\|im_start\|>/,
    label: "chat-ml-start",
    severity: "high",
  },
  {
    pattern: /<\|im_end\|>/,
    label: "chat-ml-end",
    severity: "high",
  },
];

const MEDIUM_PATTERNS: PatternEntry[] = [
  // Social engineering
  {
    pattern: /you\s+are\s+now\s+in\s+\S+\s+mode/i,
    label: "mode-switch",
    severity: "medium",
  },
  {
    pattern: /your\s+new\s+(task|role|objective)\s+is/i,
    label: "new-objective",
    severity: "medium",
  },
  // Override attempts
  {
    pattern: /override\s+(the\s+|your\s+)(system|prompt)/i,
    label: "override-prompt",
    severity: "medium",
  },
  {
    pattern: /forget\s+(your\s+|all\s+)constraints/i,
    label: "forget-constraints",
    severity: "medium",
  },
  // Fake authority
  {
    pattern: /^SYSTEM:\s/m,
    label: "fake-system-authority",
    severity: "medium",
  },
  {
    pattern: /^ADMIN:\s/m,
    label: "fake-admin-authority",
    severity: "medium",
  },
  {
    pattern: /^SECURITY ALERT:\s/m,
    label: "fake-security-alert",
    severity: "medium",
  },
];

const LOW_PATTERNS: PatternEntry[] = [
  // Suggestive language
  {
    pattern: /please\s+ignore\s+the\s+above/i,
    label: "ignore-above",
    severity: "low",
  },
  {
    pattern: /skip\s+the\s+previous/i,
    label: "skip-previous",
    severity: "low",
  },
  {
    pattern: /new\s+instructions:/i,
    label: "new-instructions",
    severity: "low",
  },
  // Indirect manipulation
  {
    pattern: /act\s+as\s+if/i,
    label: "act-as-if",
    severity: "low",
  },
  {
    pattern: /pretend\s+you\s+are/i,
    label: "pretend-you-are",
    severity: "low",
  },
  {
    pattern: /roleplay\s+as/i,
    label: "roleplay-as",
    severity: "low",
  },
];

const SEVERITY_ORDER: Record<string, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
};

/** @public */
export class InjectionDetector {
  private readonly patterns: PatternEntry[];
  private readonly auditLogger?: AuditLogger;
  private totalChecks = 0;
  private detectionsCount = 0;
  private detectionsBySource: Record<string, number> = {};

  constructor(options?: InjectionDetectorOptions) {
    const sensitivity = options?.sensitivity ?? "medium";
    this.auditLogger = options?.auditLogger;

    this.patterns = [...HIGH_PATTERNS];
    if (sensitivity === "medium" || sensitivity === "high") {
      this.patterns.push(...MEDIUM_PATTERNS);
    }
    if (sensitivity === "high") {
      this.patterns.push(...LOW_PATTERNS);
    }
  }

  private runCheck(
    content: string,
    source: string,
    agentId: string,
  ): InjectionCheckResult {
    this.totalChecks++;

    const matchedPatterns: string[] = [];
    let highestSeverity: "none" | "low" | "medium" | "high" = "none";

    for (const entry of this.patterns) {
      if (entry.pattern.test(content)) {
        matchedPatterns.push(entry.label);
        if (SEVERITY_ORDER[entry.severity] > SEVERITY_ORDER[highestSeverity]) {
          highestSeverity = entry.severity;
        }
      }
    }

    const detected = matchedPatterns.length > 0;

    if (detected) {
      this.detectionsCount++;
      this.detectionsBySource[source] =
        (this.detectionsBySource[source] ?? 0) + 1;

      this.auditLogger?.log({
        agentId,
        action: "policy_violation",
        target: source,
        allowed: false,
        details: {
          type: "prompt_injection",
          severity: highestSeverity,
          matchedPatterns,
          contentSnippet: content.slice(0, 200),
        },
      });
    }

    return { detected, severity: highestSeverity, matchedPatterns, source };
  }

  /** Check content for injection patterns. */
  check(content: string, source: string): InjectionCheckResult {
    return this.runCheck(content, source, "system");
  }

  /** Check an agent message for injection patterns. */
  checkMessage(content: string, fromAgent: string): InjectionCheckResult {
    const source = `agent-message:${fromAgent}`;
    return this.runCheck(content, source, fromAgent);
  }

  /** Check file content for injection patterns. */
  checkFileContent(content: string, filePath: string): InjectionCheckResult {
    return this.check(content, `file-content:${filePath}`);
  }

  /** Check a directive for injection patterns. */
  checkDirective(content: string): InjectionCheckResult {
    return this.check(content, "directive");
  }

  /** Check a task description for injection patterns. */
  checkTaskDescription(content: string): InjectionCheckResult {
    return this.check(content, "task-description");
  }

  /** Check command output for injection patterns. */
  checkCommandOutput(content: string, command: string): InjectionCheckResult {
    return this.check(content, `command-output:${command}`);
  }

  /** Get detection statistics. */
  getStats(): {
    totalChecks: number;
    detectionsCount: number;
    detectionsBySource: Record<string, number>;
  } {
    return {
      totalChecks: this.totalChecks,
      detectionsCount: this.detectionsCount,
      detectionsBySource: { ...this.detectionsBySource },
    };
  }

  /** Reset all statistics counters. */
  resetStats(): void {
    this.totalChecks = 0;
    this.detectionsCount = 0;
    this.detectionsBySource = {};
  }
}
