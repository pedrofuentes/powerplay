/**
 * Token usage tracking and budget controls.
 *
 * Tracks cumulative token usage across tasks and sessions, and enforces
 * budget limits when configured.
 *
 * @public
 */

import { BudgetExceededError, ValidationError } from "../errors.js";

/** Record of token usage for a single operation. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  timestamp: Date;
  taskId?: string;
  agentId?: string;
  sessionId?: string;
}

/** Aggregated usage summary. */
export interface UsageSummary {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  operationCount: number;
  byAgent: Map<string, { inputTokens: number; outputTokens: number }>;
  byTask: Map<string, { inputTokens: number; outputTokens: number }>;
}

/**
 * Token usage tracker with optional budget enforcement.
 *
 * @public
 */
export class TokenTracker {
  private records: TokenUsage[] = [];
  private budgetTokens: number | undefined;

  constructor(budgetTokens?: number) {
    this.budgetTokens = budgetTokens;
  }

  /**
   * Record token usage from an operation. Throws if budget would be exceeded.
   */
  record(usage: TokenUsage): void {
    if (usage.inputTokens < 0 || usage.outputTokens < 0) {
      throw new ValidationError("Token counts must be non-negative");
    }

    const totalAfter = this.totalTokens + usage.inputTokens + usage.outputTokens;

    if (this.budgetTokens !== undefined && totalAfter > this.budgetTokens) {
      throw new BudgetExceededError(this.budgetTokens, totalAfter);
    }

    this.records.push(usage);
  }

  /** Get total tokens consumed so far. */
  get totalTokens(): number {
    return this.records.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0);
  }

  /** Get total input tokens. */
  get totalInputTokens(): number {
    return this.records.reduce((sum, r) => sum + r.inputTokens, 0);
  }

  /** Get total output tokens. */
  get totalOutputTokens(): number {
    return this.records.reduce((sum, r) => sum + r.outputTokens, 0);
  }

  /** Get remaining budget (undefined if no budget set). */
  get remainingBudget(): number | undefined {
    if (this.budgetTokens === undefined) return undefined;
    return Math.max(0, this.budgetTokens - this.totalTokens);
  }

  /** Get budget utilization as a percentage (undefined if no budget set). */
  get budgetUtilization(): number | undefined {
    if (this.budgetTokens === undefined) return undefined;
    if (this.budgetTokens === 0) return this.totalTokens === 0 ? 0 : 100;
    return (this.totalTokens / this.budgetTokens) * 100;
  }

  /** Set or update the budget. */
  setBudget(tokens: number | undefined): void {
    this.budgetTokens = tokens;
  }

  /** Get all usage records. */
  getRecords(): readonly TokenUsage[] {
    return this.records;
  }

  /** Get aggregated usage summary. */
  getSummary(): UsageSummary {
    const byAgent = new Map<string, { inputTokens: number; outputTokens: number }>();
    const byTask = new Map<string, { inputTokens: number; outputTokens: number }>();

    for (const record of this.records) {
      if (record.agentId) {
        const existing = byAgent.get(record.agentId) ?? { inputTokens: 0, outputTokens: 0 };
        existing.inputTokens += record.inputTokens;
        existing.outputTokens += record.outputTokens;
        byAgent.set(record.agentId, existing);
      }

      if (record.taskId) {
        const existing = byTask.get(record.taskId) ?? { inputTokens: 0, outputTokens: 0 };
        existing.inputTokens += record.inputTokens;
        existing.outputTokens += record.outputTokens;
        byTask.set(record.taskId, existing);
      }
    }

    return {
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalTokens: this.totalTokens,
      operationCount: this.records.length,
      byAgent,
      byTask,
    };
  }

  /** Check whether the budget has already been exceeded. */
  isOverBudget(): boolean {
    if (this.budgetTokens === undefined) return false;
    return this.totalTokens >= this.budgetTokens;
  }

  /** Get the configured budget (undefined if none). */
  getBudget(): number | undefined {
    return this.budgetTokens;
  }

  /** Reset all tracked usage. */
  reset(): void {
    this.records = [];
  }
}
