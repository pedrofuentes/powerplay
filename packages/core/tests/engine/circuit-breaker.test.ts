import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CircuitBreaker } from "../../src/engine/circuit-breaker.js";
import { CircuitOpenError } from "../../src/errors.js";

describe("CircuitBreaker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not throw when no failures recorded", () => {
    const cb = new CircuitBreaker({ threshold: 3 });
    expect(() => cb.check("default")).not.toThrow();
  });

  it("does not throw when failures are below threshold", () => {
    const cb = new CircuitBreaker({ threshold: 3 });
    cb.recordFailure("default");
    cb.recordFailure("default");
    expect(() => cb.check("default")).not.toThrow();
  });

  it("throws CircuitOpenError after reaching threshold", () => {
    const cb = new CircuitBreaker({ threshold: 3 });
    cb.recordFailure("default");
    cb.recordFailure("default");
    cb.recordFailure("default");
    expect(() => cb.check("default")).toThrow(CircuitOpenError);
  });

  it("resets failure count on success", () => {
    const cb = new CircuitBreaker({ threshold: 2 });
    cb.recordFailure("default");
    cb.reset("default");

    // After reset, one more failure should not open
    cb.recordFailure("default");
    expect(() => cb.check("default")).not.toThrow();
  });

  it("disabled when threshold=0 — check never throws", () => {
    const cb = new CircuitBreaker({ threshold: 0 });
    for (let i = 0; i < 100; i++) {
      cb.recordFailure("default");
    }
    expect(() => cb.check("default")).not.toThrow();
  });

  it("uses exponential cooldown", () => {
    const cb = new CircuitBreaker({
      threshold: 2,
      baseCooldownMs: 1000,
      maxCooldownMs: 10_000,
    });

    // First open: 2 failures -> cooldown = 1000 * 2^0 = 1000ms
    cb.recordFailure("default");
    cb.recordFailure("default");
    expect(() => cb.check("default")).toThrow(CircuitOpenError);

    // Advance past first cooldown
    vi.advanceTimersByTime(1001);
    expect(() => cb.check("default")).not.toThrow(); // half-open

    // 3rd failure -> cooldown = 1000 * 2^1 = 2000ms
    cb.recordFailure("default");
    expect(() => cb.check("default")).toThrow(CircuitOpenError);

    // Not enough time
    vi.advanceTimersByTime(1500);
    expect(() => cb.check("default")).toThrow(CircuitOpenError);

    // Enough time
    vi.advanceTimersByTime(501);
    expect(() => cb.check("default")).not.toThrow(); // half-open again
  });

  it("caps cooldown at maxCooldownMs", () => {
    const cb = new CircuitBreaker({
      threshold: 1,
      baseCooldownMs: 10_000,
      maxCooldownMs: 20_000,
    });

    // Many failures to push exponential way beyond max
    for (let i = 0; i < 20; i++) {
      cb.recordFailure("default");
    }

    // Should still be open
    expect(() => cb.check("default")).toThrow(CircuitOpenError);

    // Advance by maxCooldownMs + 1 — should be half-open
    vi.advanceTimersByTime(20_001);
    expect(() => cb.check("default")).not.toThrow();
  });

  it("allows half-open probe after cooldown expires", () => {
    const cb = new CircuitBreaker({
      threshold: 1,
      baseCooldownMs: 500,
      maxCooldownMs: 5000,
    });

    cb.recordFailure("provider-a");
    expect(() => cb.check("provider-a")).toThrow(CircuitOpenError);

    // Advance past cooldown
    vi.advanceTimersByTime(501);

    // Half-open: should not throw
    expect(() => cb.check("provider-a")).not.toThrow();
  });

  it("tracks providers independently", () => {
    const cb = new CircuitBreaker({ threshold: 2 });

    cb.recordFailure("provider-a");
    cb.recordFailure("provider-a");
    cb.recordFailure("provider-b");

    // provider-a should be open, provider-b should not
    expect(() => cb.check("provider-a")).toThrow(CircuitOpenError);
    expect(() => cb.check("provider-b")).not.toThrow();
  });

  it("uses defaults when no options provided", () => {
    const cb = new CircuitBreaker();

    // Default threshold is 5
    for (let i = 0; i < 4; i++) {
      cb.recordFailure("default");
    }
    expect(() => cb.check("default")).not.toThrow();

    cb.recordFailure("default");
    expect(() => cb.check("default")).toThrow(CircuitOpenError);
  });

  it("CircuitOpenError contains provider and cooldown info", () => {
    const cb = new CircuitBreaker({
      threshold: 1,
      baseCooldownMs: 5000,
      maxCooldownMs: 5000,
    });

    cb.recordFailure("my-provider");

    try {
      cb.check("my-provider");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CircuitOpenError);
      const coe = err as CircuitOpenError;
      expect(coe.provider).toBe("my-provider");
      expect(coe.cooldownMs).toBeGreaterThan(0);
      expect(coe.cooldownMs).toBeLessThanOrEqual(5000);
    }
  });
});
