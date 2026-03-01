import { describe, it, expect } from "vitest";
import { TokenTracker } from "../../src/engine/token-tracker.js";
import { BudgetExceededError } from "../../src/errors.js";

describe("TokenTracker", () => {
  it("tracks token usage", () => {
    const tracker = new TokenTracker();
    tracker.record({
      inputTokens: 100,
      outputTokens: 50,
      timestamp: new Date(),
      agentId: "agent-1",
      taskId: "task-1",
    });

    expect(tracker.totalInputTokens).toBe(100);
    expect(tracker.totalOutputTokens).toBe(50);
    expect(tracker.totalTokens).toBe(150);
  });

  it("accumulates across multiple records", () => {
    const tracker = new TokenTracker();
    tracker.record({ inputTokens: 100, outputTokens: 50, timestamp: new Date() });
    tracker.record({ inputTokens: 200, outputTokens: 100, timestamp: new Date() });

    expect(tracker.totalTokens).toBe(450);
    expect(tracker.getRecords()).toHaveLength(2);
  });

  it("enforces budget limits", () => {
    const tracker = new TokenTracker(200);
    tracker.record({ inputTokens: 100, outputTokens: 50, timestamp: new Date() });

    expect(() =>
      tracker.record({ inputTokens: 100, outputTokens: 50, timestamp: new Date() }),
    ).toThrow(BudgetExceededError);
  });

  it("reports remaining budget", () => {
    const tracker = new TokenTracker(1000);
    tracker.record({ inputTokens: 100, outputTokens: 100, timestamp: new Date() });

    expect(tracker.remainingBudget).toBe(800);
    expect(tracker.budgetUtilization).toBe(20);
  });

  it("returns undefined budget info when no budget set", () => {
    const tracker = new TokenTracker();
    expect(tracker.remainingBudget).toBeUndefined();
    expect(tracker.budgetUtilization).toBeUndefined();
  });

  it("allows updating budget", () => {
    const tracker = new TokenTracker(100);
    tracker.setBudget(500);
    tracker.record({ inputTokens: 200, outputTokens: 100, timestamp: new Date() });
    expect(tracker.remainingBudget).toBe(200);
  });

  it("generates usage summary by agent and task", () => {
    const tracker = new TokenTracker();
    tracker.record({
      inputTokens: 100,
      outputTokens: 50,
      timestamp: new Date(),
      agentId: "a1",
      taskId: "t1",
    });
    tracker.record({
      inputTokens: 200,
      outputTokens: 100,
      timestamp: new Date(),
      agentId: "a1",
      taskId: "t2",
    });
    tracker.record({
      inputTokens: 50,
      outputTokens: 25,
      timestamp: new Date(),
      agentId: "a2",
      taskId: "t1",
    });

    const summary = tracker.getSummary();
    expect(summary.totalTokens).toBe(525);
    expect(summary.operationCount).toBe(3);

    const a1 = summary.byAgent.get("a1");
    expect(a1?.inputTokens).toBe(300);
    expect(a1?.outputTokens).toBe(150);

    const t1 = summary.byTask.get("t1");
    expect(t1?.inputTokens).toBe(150);
    expect(t1?.outputTokens).toBe(75);
  });

  it("resets tracked data", () => {
    const tracker = new TokenTracker();
    tracker.record({ inputTokens: 100, outputTokens: 50, timestamp: new Date() });
    tracker.reset();
    expect(tracker.totalTokens).toBe(0);
    expect(tracker.getRecords()).toHaveLength(0);
  });

  it("rejects negative inputTokens", () => {
    const tracker = new TokenTracker(1000);
    expect(() =>
      tracker.record({ inputTokens: -100, outputTokens: 50, timestamp: new Date() }),
    ).toThrow();
  });

  it("rejects negative outputTokens", () => {
    const tracker = new TokenTracker(1000);
    expect(() =>
      tracker.record({ inputTokens: 50, outputTokens: -100, timestamp: new Date() }),
    ).toThrow();
  });

  it("does not accept negative tokens to reduce total and bypass budget", () => {
    const tracker = new TokenTracker(200);
    tracker.record({ inputTokens: 150, outputTokens: 0, timestamp: new Date() });
    // Without validation, a malicious -100 would reduce total to 50, allowing more usage
    expect(() =>
      tracker.record({ inputTokens: -100, outputTokens: 0, timestamp: new Date() }),
    ).toThrow();
    expect(tracker.totalTokens).toBe(150);
  });

  it("returns finite budgetUtilization when budget is zero", () => {
    const tracker = new TokenTracker(0);
    const util = tracker.budgetUtilization;
    expect(util).toBeDefined();
    expect(Number.isFinite(util!)).toBe(true);
  });

  it("isOverBudget returns true immediately with zero budget", () => {
    const tracker = new TokenTracker(0);
    expect(tracker.isOverBudget()).toBe(true);
  });

  it("throws on any record when budget is zero", () => {
    const tracker = new TokenTracker(0);
    expect(() =>
      tracker.record({ inputTokens: 1, outputTokens: 0, timestamp: new Date() }),
    ).toThrow(BudgetExceededError);
  });
});
