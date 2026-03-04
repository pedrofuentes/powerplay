import { describe, it, expect } from "vitest";
import {
  DEFAULT_PRICING,
  calculateCost,
  resolveModelPricing,
  parsePricingResponse,
  buildPricingPrompt,
  type ModelPricing,
} from "../../src/engine/model-pricing.js";

// ── DEFAULT_PRICING ────────────────────────────────────────────────────────

describe("DEFAULT_PRICING", () => {
  it("includes pricing for claude-sonnet", () => {
    expect(DEFAULT_PRICING.get("claude-sonnet")).toBeDefined();
    const pricing = DEFAULT_PRICING.get("claude-sonnet")!;
    expect(pricing.inputPer1M).toBeGreaterThan(0);
    expect(pricing.outputPer1M).toBeGreaterThan(0);
  });

  it("includes pricing for claude-opus", () => {
    expect(DEFAULT_PRICING.get("claude-opus")).toBeDefined();
  });

  it("includes pricing for claude-haiku", () => {
    expect(DEFAULT_PRICING.get("claude-haiku")).toBeDefined();
  });

  it("includes pricing for gpt-4o", () => {
    expect(DEFAULT_PRICING.get("gpt-4o")).toBeDefined();
  });

  it("includes pricing for gpt-4o-mini", () => {
    expect(DEFAULT_PRICING.get("gpt-4o-mini")).toBeDefined();
  });

  it("all entries have positive input and output prices", () => {
    for (const [_model, pricing] of DEFAULT_PRICING) {
      expect(pricing.inputPer1M).toBeGreaterThan(0);
      expect(pricing.outputPer1M).toBeGreaterThan(0);
    }
  });

  it("output pricing is generally higher than input pricing", () => {
    for (const [_model, pricing] of DEFAULT_PRICING) {
      expect(pricing.outputPer1M).toBeGreaterThanOrEqual(pricing.inputPer1M);
    }
  });
});

// ── calculateCost ──────────────────────────────────────────────────────────

describe("calculateCost", () => {
  const pricing: ModelPricing = { inputPer1M: 3.0, outputPer1M: 15.0 };

  it("calculates cost correctly for given token counts", () => {
    const result = calculateCost(1_000_000, 1_000_000, pricing);
    expect(result.inputCost).toBeCloseTo(3.0);
    expect(result.outputCost).toBeCloseTo(15.0);
    expect(result.totalCost).toBeCloseTo(18.0);
  });

  it("calculates cost for small token counts", () => {
    const result = calculateCost(1000, 500, pricing);
    expect(result.inputCost).toBeCloseTo(0.003);
    expect(result.outputCost).toBeCloseTo(0.0075);
    expect(result.totalCost).toBeCloseTo(0.0105);
  });

  it("returns zero cost for zero tokens", () => {
    const result = calculateCost(0, 0, pricing);
    expect(result.inputCost).toBe(0);
    expect(result.outputCost).toBe(0);
    expect(result.totalCost).toBe(0);
  });

  it("handles input-only usage", () => {
    const result = calculateCost(500_000, 0, pricing);
    expect(result.inputCost).toBeCloseTo(1.5);
    expect(result.outputCost).toBe(0);
    expect(result.totalCost).toBeCloseTo(1.5);
  });

  it("handles output-only usage", () => {
    const result = calculateCost(0, 100_000, pricing);
    expect(result.inputCost).toBe(0);
    expect(result.outputCost).toBeCloseTo(1.5);
    expect(result.totalCost).toBeCloseTo(1.5);
  });
});

// ── resolveModelPricing ────────────────────────────────────────────────────

describe("resolveModelPricing", () => {
  it("returns default pricing for known model", () => {
    const result = resolveModelPricing("claude-sonnet");
    expect(result).not.toBeNull();
    expect(result!.inputPer1M).toBeGreaterThan(0);
  });

  it("returns null for unknown model with no overrides", () => {
    const result = resolveModelPricing("unknown-model-xyz");
    expect(result).toBeNull();
  });

  it("returns user override when provided", () => {
    const userPricing = { "my-model": { inputPer1M: 1.5, outputPer1M: 7.5 } };
    const result = resolveModelPricing("my-model", userPricing);
    expect(result).toEqual({ inputPer1M: 1.5, outputPer1M: 7.5 });
  });

  it("user override takes precedence over defaults", () => {
    const userPricing = { "claude-sonnet": { inputPer1M: 99.0, outputPer1M: 199.0 } };
    const result = resolveModelPricing("claude-sonnet", userPricing);
    expect(result).toEqual({ inputPer1M: 99.0, outputPer1M: 199.0 });
  });

  it("falls back to defaults when user override doesn't have the model", () => {
    const userPricing = { "other-model": { inputPer1M: 1.0, outputPer1M: 2.0 } };
    const result = resolveModelPricing("claude-sonnet", userPricing);
    expect(result).not.toBeNull();
    expect(result).toEqual(DEFAULT_PRICING.get("claude-sonnet"));
  });

  it("returns null when model not in defaults or overrides", () => {
    const userPricing = { "other-model": { inputPer1M: 1.0, outputPer1M: 2.0 } };
    const result = resolveModelPricing("unknown-model", userPricing);
    expect(result).toBeNull();
  });
});

// ── parsePricingResponse ───────────────────────────────────────────────────

describe("parsePricingResponse", () => {
  it("parses valid pricing lines", () => {
    const text = `claude-sonnet: 3.00/15.00
gpt-4o: 2.50/10.00`;
    const result = parsePricingResponse(text);
    expect(result).toEqual({
      "claude-sonnet": "3.00/15.00",
      "gpt-4o": "2.50/10.00",
    });
  });

  it("ignores lines without valid pricing format", () => {
    const text = `Here are the prices:
claude-sonnet: 3.00/15.00
This is not a valid line
gpt-4o: 2.50/10.00
Some other text`;
    const result = parsePricingResponse(text);
    expect(Object.keys(result)).toHaveLength(2);
    expect(result["claude-sonnet"]).toBe("3.00/15.00");
    expect(result["gpt-4o"]).toBe("2.50/10.00");
  });

  it("returns empty object for empty input", () => {
    expect(parsePricingResponse("")).toEqual({});
  });

  it("returns empty object for text with no pricing", () => {
    expect(parsePricingResponse("No pricing available")).toEqual({});
  });

  it("handles integer prices", () => {
    const result = parsePricingResponse("claude-opus: 15/75");
    expect(result["claude-opus"]).toBe("15/75");
  });

  it("handles leading whitespace", () => {
    const result = parsePricingResponse("  claude-sonnet: 3.00/15.00");
    expect(result["claude-sonnet"]).toBe("3.00/15.00");
  });

  it("handles model IDs with dots and underscores", () => {
    const result = parsePricingResponse("gpt-4.5_preview: 5.00/25.00");
    expect(result["gpt-4.5_preview"]).toBe("5.00/25.00");
  });
});

// ── buildPricingPrompt ─────────────────────────────────────────────────────

describe("buildPricingPrompt", () => {
  it("includes all model IDs in the prompt", () => {
    const prompt = buildPricingPrompt(["claude-sonnet", "gpt-4o"]);
    expect(prompt).toContain("claude-sonnet");
    expect(prompt).toContain("gpt-4o");
  });

  it("includes formatting instructions", () => {
    const prompt = buildPricingPrompt(["claude-sonnet"]);
    expect(prompt).toContain("input_price/output_price");
  });

  it("works with empty model list", () => {
    const prompt = buildPricingPrompt([]);
    expect(prompt).toContain("Models:");
  });
});
