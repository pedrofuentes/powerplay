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

/**
 * Parse an AI model's text response into a pricing map.
 * Expects lines like: `model-id: input/output` (e.g., `claude-sonnet: 3.00/15.00`).
 * Returns only entries that parse successfully.
 */
export function parsePricingResponse(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split("\n")) {
    // Match patterns like "claude-sonnet: 3.00/15.00" or "gpt-4o: 2.50/10.00"
    const match = line.match(/^\s*([a-zA-Z0-9._-]+)\s*:\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
    if (match) {
      const [, modelId, input, output] = match;
      result[modelId!] = `${input}/${output}`;
    }
  }
  return result;
}

/** Build the prompt that asks the AI for current model pricing. */
export function buildPricingPrompt(modelIds: string[]): string {
  return `What are the current API pricing rates (in USD per 1 million tokens) for these AI models?

Models:
${modelIds.map((id) => `- ${id}`).join("\n")}

Respond with ONLY the pricing data in this exact format, one model per line:
model-id: input_price/output_price

For example:
claude-sonnet: 3.00/15.00
gpt-4o: 2.50/10.00

If you don't know the exact pricing for a model, skip it. Do not include any other text.`;
}
