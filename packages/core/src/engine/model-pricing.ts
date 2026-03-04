/**
 * Model pricing data and cost estimation utilities.
 *
 * Three-tier pricing resolution:
 * 1. User overrides (from config)
 * 2. Built-in defaults (hardcoded for major models)
 * 3. null (unknown model, no pricing available)
 *
 * @public
 */

/** Pricing per 1 million tokens (in USD). */
export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
}

/** Cost breakdown for a usage operation. */
export interface CostEstimate {
  inputCost: number;
  outputCost: number;
  totalCost: number;
}

/**
 * Default pricing for major models (USD per 1M tokens).
 * These are approximate and may become outdated — use user overrides for accuracy.
 */
export const DEFAULT_PRICING: ReadonlyMap<string, ModelPricing> = new Map([
  // Anthropic
  ["claude-sonnet", { inputPer1M: 3.0, outputPer1M: 15.0 }],
  ["claude-opus", { inputPer1M: 15.0, outputPer1M: 75.0 }],
  ["claude-haiku", { inputPer1M: 0.8, outputPer1M: 4.0 }],
  // OpenAI
  ["gpt-4o", { inputPer1M: 2.5, outputPer1M: 10.0 }],
  ["gpt-4o-mini", { inputPer1M: 0.15, outputPer1M: 0.6 }],
  ["gpt-4-turbo", { inputPer1M: 10.0, outputPer1M: 30.0 }],
  ["o1", { inputPer1M: 15.0, outputPer1M: 60.0 }],
  ["o1-mini", { inputPer1M: 3.0, outputPer1M: 12.0 }],
  ["o3-mini", { inputPer1M: 1.1, outputPer1M: 4.4 }],
]);

/**
 * Calculate the estimated dollar cost for a token usage operation.
 */
export function calculateCost(
  inputTokens: number,
  outputTokens: number,
  pricing: ModelPricing,
): CostEstimate {
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPer1M;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPer1M;
  return { inputCost, outputCost, totalCost: inputCost + outputCost };
}

/**
 * Resolve pricing for a model. User overrides take precedence over defaults.
 * Returns null if the model is not found in either source.
 */
export function resolveModelPricing(
  modelId: string,
  userPricing?: Record<string, ModelPricing>,
): ModelPricing | null {
  if (userPricing?.[modelId]) return userPricing[modelId];
  return DEFAULT_PRICING.get(modelId) ?? null;
}
