/**
 * Pre-execution cost estimation.
 *
 * Estimates the total cost of executing a set of tasks based on
 * historical token usage averages and model pricing.
 *
 * @public
 */

import type { Task } from "../tasks/types.js";
import { calculateCost, type CostEstimate, type ModelPricing } from "./model-pricing.js";

// ── Constants ───────────────────────────────────────────────────────────────

/** Default total tokens per task when no history is available (input + output). */
export const DEFAULT_TOKENS_PER_TASK = 10_000;

/** Default input/output token ratio (60% input, 40% output). */
export const DEFAULT_INPUT_OUTPUT_RATIO = 0.6;

/** Minimum historical task count for "high" confidence. */
export const HIGH_CONFIDENCE_THRESHOLD = 6;

/** Minimum historical task count for "medium" confidence. */
export const MEDIUM_CONFIDENCE_THRESHOLD = 1;

// ── Types ───────────────────────────────────────────────────────────────────

export interface CostEstimationOptions {
  /** Model ID for pricing resolution. */
  modelId: string;
  /** Resolved pricing for the model. */
  pricing: ModelPricing;
  /** Completed tasks from prior executions (same team) for computing averages. */
  historicalTasks?: Task[];
  /** Override default tokens-per-task fallback. */
  defaultTokensPerTask?: number;
}

export interface TaskCostEstimate {
  taskId: string;
  title: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCost: CostEstimate;
  basis: "historical" | "default";
}

export interface ExecutionCostEstimate {
  tasks: TaskCostEstimate[];
  total: CostEstimate;
  totalTokens: number;
  /** Confidence based on historical data (thresholds: HIGH_CONFIDENCE_THRESHOLD, MEDIUM_CONFIDENCE_THRESHOLD). */
  confidence: "high" | "medium" | "low";
  historicalTaskCount: number;
}

export interface HistoricalAverages {
  avgInputTokens: number;
  avgOutputTokens: number;
  taskCount: number;
}

// ── Functions ───────────────────────────────────────────────────────────────

/**
 * Compute average input/output tokens from completed historical tasks.
 * Only considers tasks that are completed AND have tokenUsage data.
 * Returns null if no qualifying tasks exist.
 */
export function computeHistoricalAverages(tasks: Task[]): HistoricalAverages | null {
  const qualifying = tasks.filter((t) => t.status === "completed" && t.tokenUsage);
  if (qualifying.length === 0) return null;

  const totalInput = qualifying.reduce((sum, t) => sum + t.tokenUsage!.inputTokens, 0);
  const totalOutput = qualifying.reduce((sum, t) => sum + t.tokenUsage!.outputTokens, 0);

  return {
    avgInputTokens: Math.round(totalInput / qualifying.length),
    avgOutputTokens: Math.round(totalOutput / qualifying.length),
    taskCount: qualifying.length,
  };
}

/**
 * Estimate the total execution cost for a set of tasks.
 *
 * Uses historical token averages when available; falls back to configurable defaults.
 */
export function estimateExecutionCost(
  tasks: Task[],
  options: CostEstimationOptions,
): ExecutionCostEstimate {
  const { pricing, historicalTasks, defaultTokensPerTask = DEFAULT_TOKENS_PER_TASK } = options;

  const averages = historicalTasks ? computeHistoricalAverages(historicalTasks) : null;
  const historicalTaskCount = averages?.taskCount ?? 0;

  // Determine per-task token estimates
  const useHistorical = averages !== null;
  const inputPerTask = useHistorical
    ? averages.avgInputTokens
    : Math.round(defaultTokensPerTask * DEFAULT_INPUT_OUTPUT_RATIO);
  const outputPerTask = useHistorical
    ? averages.avgOutputTokens
    : defaultTokensPerTask - Math.round(defaultTokensPerTask * DEFAULT_INPUT_OUTPUT_RATIO);

  // Build per-task estimates
  const taskEstimates: TaskCostEstimate[] = tasks.map((task) => ({
    taskId: task.id,
    title: task.title,
    estimatedInputTokens: inputPerTask,
    estimatedOutputTokens: outputPerTask,
    estimatedCost: calculateCost(inputPerTask, outputPerTask, pricing),
    basis: useHistorical ? "historical" : "default",
  }));

  // Aggregate totals
  const totalInput = taskEstimates.reduce((sum, t) => sum + t.estimatedInputTokens, 0);
  const totalOutput = taskEstimates.reduce((sum, t) => sum + t.estimatedOutputTokens, 0);
  const total = calculateCost(totalInput, totalOutput, pricing);
  const totalTokens = totalInput + totalOutput;

  // Confidence based on historical data
  let confidence: "high" | "medium" | "low";
  if (historicalTaskCount >= HIGH_CONFIDENCE_THRESHOLD) {
    confidence = "high";
  } else if (historicalTaskCount >= MEDIUM_CONFIDENCE_THRESHOLD) {
    confidence = "medium";
  } else {
    confidence = "low";
  }

  return {
    tasks: taskEstimates,
    total,
    totalTokens,
    confidence,
    historicalTaskCount,
  };
}
