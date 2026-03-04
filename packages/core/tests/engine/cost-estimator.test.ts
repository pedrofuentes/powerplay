import { describe, it, expect } from "vitest";
import {
  estimateExecutionCost,
  computeHistoricalAverages,
  type CostEstimationOptions,
  type ExecutionCostEstimate,
  DEFAULT_TOKENS_PER_TASK,
  DEFAULT_INPUT_OUTPUT_RATIO,
} from "../../src/engine/cost-estimator.js";
import type { Task } from "../../src/tasks/types.js";
import type { ModelPricing } from "../../src/engine/model-pricing.js";
import { makeTask } from "../helpers/factories.js";

// ── Helpers ──────────────────────────────────────────────────────────────────

const SONNET_PRICING: ModelPricing = { inputPer1M: 3.0, outputPer1M: 15.0 };

function makeApprovedTask(overrides: Partial<Task> = {}): Task {
  return makeTask({ status: "approved", ...overrides });
}

function makeCompletedTaskWithUsage(
  inputTokens: number,
  outputTokens: number,
  overrides: Partial<Task> = {},
): Task {
  return makeTask({
    status: "completed",
    tokenUsage: { inputTokens, outputTokens },
    ...overrides,
  });
}

// ── estimateExecutionCost ────────────────────────────────────────────────────

describe("estimateExecutionCost", () => {
  // ── Happy path ──────────────────────────────────────────────────────

  describe("happy path", () => {
    it("estimates cost for tasks using default tokens when no history", () => {
      const tasks = [
        makeApprovedTask({ id: "t1", title: "Task 1" }),
        makeApprovedTask({ id: "t2", title: "Task 2" }),
      ];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
      });

      expect(result.tasks).toHaveLength(2);
      expect(result.total.totalCost).toBeGreaterThan(0);
      expect(result.totalTokens).toBeGreaterThan(0);
      expect(result.confidence).toBe("low");
      expect(result.historicalTaskCount).toBe(0);
      // Each task uses default tokens
      for (const t of result.tasks) {
        expect(t.basis).toBe("default");
        expect(t.estimatedInputTokens).toBeGreaterThan(0);
        expect(t.estimatedOutputTokens).toBeGreaterThan(0);
      }
    });

    it("estimates cost using historical averages when available", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [
        makeCompletedTaskWithUsage(2000, 1000, { id: "h1" }),
        makeCompletedTaskWithUsage(4000, 2000, { id: "h2" }),
        makeCompletedTaskWithUsage(3000, 1500, { id: "h3" }),
        makeCompletedTaskWithUsage(3000, 1500, { id: "h4" }),
        makeCompletedTaskWithUsage(3000, 1500, { id: "h5" }),
        makeCompletedTaskWithUsage(3000, 1500, { id: "h6" }),
      ];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      expect(result.tasks[0].basis).toBe("historical");
      // Average: (2000+4000+3000*4)/6 = 3000 input, (1000+2000+1500*4)/6 = 1500 output
      expect(result.tasks[0].estimatedInputTokens).toBe(3000);
      expect(result.tasks[0].estimatedOutputTokens).toBe(1500);
      expect(result.confidence).toBe("high");
      expect(result.historicalTaskCount).toBe(6);
    });

    it("returns medium confidence with 1-5 historical tasks", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [
        makeCompletedTaskWithUsage(5000, 2500, { id: "h1" }),
        makeCompletedTaskWithUsage(5000, 2500, { id: "h2" }),
      ];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      expect(result.confidence).toBe("medium");
      expect(result.historicalTaskCount).toBe(2);
    });

    it("calculates correct dollar cost based on pricing", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [makeCompletedTaskWithUsage(1_000_000, 500_000, { id: "h1" })];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      // 1M input * $3.00/1M = $3.00, 500K output * $15.00/1M = $7.50
      expect(result.tasks[0].estimatedCost.inputCost).toBeCloseTo(3.0);
      expect(result.tasks[0].estimatedCost.outputCost).toBeCloseTo(7.5);
      expect(result.tasks[0].estimatedCost.totalCost).toBeCloseTo(10.5);
      expect(result.total.totalCost).toBeCloseTo(10.5);
    });

    it("sums cost across multiple tasks", () => {
      const tasks = [
        makeApprovedTask({ id: "t1" }),
        makeApprovedTask({ id: "t2" }),
        makeApprovedTask({ id: "t3" }),
      ];
      const history = [makeCompletedTaskWithUsage(10000, 5000, { id: "h1" })];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      expect(result.tasks).toHaveLength(3);
      // Total should be 3x single task
      const singleCost = result.tasks[0].estimatedCost.totalCost;
      expect(result.total.totalCost).toBeCloseTo(singleCost * 3);
      expect(result.totalTokens).toBe(3 * (10000 + 5000));
    });
  });

  // ── Edge cases ──────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("returns zero-cost estimate for empty task list", () => {
      const result = estimateExecutionCost([], {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
      });

      expect(result.tasks).toHaveLength(0);
      expect(result.total.totalCost).toBe(0);
      expect(result.total.inputCost).toBe(0);
      expect(result.total.outputCost).toBe(0);
      expect(result.totalTokens).toBe(0);
      expect(result.confidence).toBe("low");
      expect(result.historicalTaskCount).toBe(0);
    });

    it("ignores historical tasks without tokenUsage", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [
        makeTask({ id: "h1", status: "completed" }), // no tokenUsage
        makeCompletedTaskWithUsage(6000, 3000, { id: "h2" }),
      ];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      // Only h2 counts
      expect(result.historicalTaskCount).toBe(1);
      expect(result.tasks[0].estimatedInputTokens).toBe(6000);
      expect(result.tasks[0].estimatedOutputTokens).toBe(3000);
    });

    it("ignores non-completed historical tasks", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [
        makeTask({
          id: "h1",
          status: "in_progress",
          tokenUsage: { inputTokens: 999, outputTokens: 999 },
        }),
        makeCompletedTaskWithUsage(4000, 2000, { id: "h2" }),
      ];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      expect(result.historicalTaskCount).toBe(1);
      expect(result.tasks[0].estimatedInputTokens).toBe(4000);
    });

    it("uses custom defaultTokensPerTask when provided", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        defaultTokensPerTask: 20000,
      });

      const expectedInput = Math.round(20000 * DEFAULT_INPUT_OUTPUT_RATIO);
      const expectedOutput = 20000 - expectedInput;
      expect(result.tasks[0].estimatedInputTokens).toBe(expectedInput);
      expect(result.tasks[0].estimatedOutputTokens).toBe(expectedOutput);
    });

    it("handles single historical task (medium confidence)", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [makeCompletedTaskWithUsage(8000, 4000, { id: "h1" })];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      expect(result.confidence).toBe("medium");
      expect(result.historicalTaskCount).toBe(1);
      expect(result.tasks[0].estimatedInputTokens).toBe(8000);
      expect(result.tasks[0].estimatedOutputTokens).toBe(4000);
    });

    it("handles zero-token historical tasks gracefully", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const history = [makeCompletedTaskWithUsage(0, 0, { id: "h1" })];

      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
        historicalTasks: history,
      });

      // With zero historical average, still returns valid estimate
      expect(result.tasks[0].estimatedInputTokens).toBe(0);
      expect(result.tasks[0].estimatedOutputTokens).toBe(0);
      expect(result.total.totalCost).toBe(0);
    });
  });

  // ── Default fallback behavior ───────────────────────────────────────

  describe("default fallback", () => {
    it("uses DEFAULT_TOKENS_PER_TASK constant for fallback", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
      });

      const expectedInput = Math.round(DEFAULT_TOKENS_PER_TASK * DEFAULT_INPUT_OUTPUT_RATIO);
      const expectedOutput = DEFAULT_TOKENS_PER_TASK - expectedInput;
      expect(result.tasks[0].estimatedInputTokens).toBe(expectedInput);
      expect(result.tasks[0].estimatedOutputTokens).toBe(expectedOutput);
      expect(result.totalTokens).toBe(DEFAULT_TOKENS_PER_TASK);
    });

    it("uses 60/40 input/output ratio for defaults", () => {
      const tasks = [makeApprovedTask({ id: "t1" })];
      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
      });

      const ratio =
        result.tasks[0].estimatedInputTokens /
        (result.tasks[0].estimatedInputTokens + result.tasks[0].estimatedOutputTokens);
      expect(ratio).toBeCloseTo(0.6, 1);
    });
  });

  // ── Task metadata ───────────────────────────────────────────────────

  describe("task metadata in estimates", () => {
    it("includes taskId and title in per-task estimates", () => {
      const tasks = [makeApprovedTask({ id: "t1", title: "Build the widget" })];
      const result = estimateExecutionCost(tasks, {
        modelId: "claude-sonnet",
        pricing: SONNET_PRICING,
      });

      expect(result.tasks[0].taskId).toBe("t1");
      expect(result.tasks[0].title).toBe("Build the widget");
    });
  });
});

// ── computeHistoricalAverages ────────────────────────────────────────────────

describe("computeHistoricalAverages", () => {
  it("returns null when no valid historical tasks", () => {
    const result = computeHistoricalAverages([]);
    expect(result).toBeNull();
  });

  it("returns null when tasks have no tokenUsage", () => {
    const tasks = [
      makeTask({ id: "h1", status: "completed" }),
      makeTask({ id: "h2", status: "completed" }),
    ];
    const result = computeHistoricalAverages(tasks);
    expect(result).toBeNull();
  });

  it("computes correct averages from completed tasks with tokenUsage", () => {
    const tasks = [
      makeCompletedTaskWithUsage(1000, 500, { id: "h1" }),
      makeCompletedTaskWithUsage(3000, 1500, { id: "h2" }),
    ];
    const result = computeHistoricalAverages(tasks);
    expect(result).not.toBeNull();
    expect(result!.avgInputTokens).toBe(2000);
    expect(result!.avgOutputTokens).toBe(1000);
    expect(result!.taskCount).toBe(2);
  });

  it("rounds averages to integers", () => {
    const tasks = [
      makeCompletedTaskWithUsage(1000, 500, { id: "h1" }),
      makeCompletedTaskWithUsage(2000, 800, { id: "h2" }),
      makeCompletedTaskWithUsage(1500, 700, { id: "h3" }),
    ];
    const result = computeHistoricalAverages(tasks);
    expect(result!.avgInputTokens).toBe(1500);
    expect(result!.avgOutputTokens).toBe(667); // (500+800+700)/3 = 666.67 → 667
  });

  it("filters out non-completed tasks", () => {
    const tasks = [
      makeCompletedTaskWithUsage(4000, 2000, { id: "h1" }),
      makeTask({
        id: "h2",
        status: "in_progress",
        tokenUsage: { inputTokens: 999, outputTokens: 999 },
      }),
    ];
    const result = computeHistoricalAverages(tasks);
    expect(result!.taskCount).toBe(1);
    expect(result!.avgInputTokens).toBe(4000);
  });

  it("filters out tasks without tokenUsage", () => {
    const tasks = [
      makeCompletedTaskWithUsage(6000, 3000, { id: "h1" }),
      makeTask({ id: "h2", status: "completed" }), // no tokenUsage
    ];
    const result = computeHistoricalAverages(tasks);
    expect(result!.taskCount).toBe(1);
    expect(result!.avgInputTokens).toBe(6000);
  });
});
