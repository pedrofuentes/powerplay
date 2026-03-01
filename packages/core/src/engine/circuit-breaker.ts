import { CircuitOpenError } from "../errors.js";
import { logger } from "../logger.js";

export interface CircuitBreakerOptions {
  /** Consecutive failures before circuit opens. 0 = disabled. Default: 5 */
  threshold?: number;
  /** Base cooldown in ms. Default: 30000 */
  baseCooldownMs?: number;
  /** Max cooldown in ms. Default: 300000 */
  maxCooldownMs?: number;
}

interface CircuitState {
  failures: number;
  lastFailure: Date;
  openUntil?: Date;
}

/**
 * Circuit breaker that prevents repeated calls to a failing provider.
 * Opens after consecutive failures with exponential cooldown.
 * @public
 */
export class CircuitBreaker {
  private readonly threshold: number;
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;
  private state: Map<string, CircuitState> = new Map();

  constructor(options?: CircuitBreakerOptions) {
    this.threshold = options?.threshold ?? 5;
    this.baseCooldownMs = options?.baseCooldownMs ?? 30_000;
    this.maxCooldownMs = options?.maxCooldownMs ?? 300_000;
  }

  /** Check if the circuit is open for a provider. Throws CircuitOpenError if so. */
  check(providerName: string): void {
    if (this.threshold === 0) return;

    const state = this.state.get(providerName);
    if (!state?.openUntil) return;

    if (new Date() < state.openUntil) {
      const remainingMs = state.openUntil.getTime() - Date.now();
      throw new CircuitOpenError(providerName, remainingMs);
    }

    // Cooldown expired: allow a probe (half-open)
    state.openUntil = undefined;
  }

  /** Record a failure for a provider. May open the circuit. */
  recordFailure(providerName: string): void {
    if (this.threshold === 0) return;

    const state = this.state.get(providerName) ?? { failures: 0, lastFailure: new Date() };
    state.failures++;
    state.lastFailure = new Date();

    if (state.failures >= this.threshold) {
      const cooldownMs = Math.min(
        this.baseCooldownMs * Math.pow(2, state.failures - this.threshold),
        this.maxCooldownMs,
      );
      state.openUntil = new Date(Date.now() + cooldownMs);
      logger.warn("Circuit breaker opened", {
        provider: providerName,
        failures: state.failures,
        cooldownMs,
      });
    }

    this.state.set(providerName, state);
  }

  /** Reset the circuit breaker for a provider (on success). */
  reset(providerName: string): void {
    this.state.delete(providerName);
  }
}
