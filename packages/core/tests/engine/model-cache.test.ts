import { describe, it, expect, vi } from "vitest";
import { getModelMapById, getModelLookupMap } from "../../src/engine/model-cache.js";
import type { AIProvider, ModelInfo } from "../../src/engine/providers/types.js";

// ── Mock Provider Factory ───────────────────────────────────────────────────

function createMockProvider(models: ModelInfo[]): AIProvider {
  return {
    name: "test",
    models,
    chat: vi.fn(),
    stream: vi.fn() as unknown as AIProvider["stream"],
  };
}

describe("model-cache", () => {
  describe("getModelMapById", () => {
    it("returns a Map keyed by model id", () => {
      const models: ModelInfo[] = [
        { id: "model-a", apiId: "api-a", description: "A", contextWindow: 100000 },
        { id: "model-b", apiId: "api-b", description: "B", contextWindow: 200000 },
      ];
      const provider = createMockProvider(models);

      const map = getModelMapById(provider);

      expect(map.get("model-a")).toEqual(models[0]);
      expect(map.get("model-b")).toEqual(models[1]);
      expect(map.get("api-a")).toBeUndefined(); // Only keyed by id, not apiId
    });

    it("returns cached Map on subsequent calls", () => {
      const models: ModelInfo[] = [
        { id: "model-x", apiId: "api-x", description: "X", contextWindow: 100000 },
      ];
      const provider = createMockProvider(models);

      const map1 = getModelMapById(provider);
      const map2 = getModelMapById(provider);

      expect(map1).toBe(map2); // Same instance
    });

    it("caches per provider instance", () => {
      const models: ModelInfo[] = [
        { id: "model-y", apiId: "api-y", description: "Y", contextWindow: 100000 },
      ];
      const provider1 = createMockProvider(models);
      const provider2 = createMockProvider(models);

      const map1 = getModelMapById(provider1);
      const map2 = getModelMapById(provider2);

      expect(map1).not.toBe(map2); // Different providers get different caches
    });
  });

  describe("getModelLookupMap", () => {
    it("returns a Map keyed by both id and apiId", () => {
      const models: ModelInfo[] = [
        { id: "model-a", apiId: "api-a", description: "A", contextWindow: 100000 },
        { id: "model-b", apiId: "api-b", description: "B", contextWindow: 200000 },
      ];
      const provider = createMockProvider(models);

      const map = getModelLookupMap(provider);

      // Can lookup by id
      expect(map.get("model-a")).toEqual(models[0]);
      expect(map.get("model-b")).toEqual(models[1]);
      // Can also lookup by apiId
      expect(map.get("api-a")).toEqual(models[0]);
      expect(map.get("api-b")).toEqual(models[1]);
    });

    it("returns cached Map on subsequent calls", () => {
      const models: ModelInfo[] = [
        { id: "model-z", apiId: "api-z", description: "Z", contextWindow: 100000 },
      ];
      const provider = createMockProvider(models);

      const map1 = getModelLookupMap(provider);
      const map2 = getModelLookupMap(provider);

      expect(map1).toBe(map2); // Same instance
    });

    it("caches per provider instance", () => {
      const models: ModelInfo[] = [
        { id: "model-w", apiId: "api-w", description: "W", contextWindow: 100000 },
      ];
      const provider1 = createMockProvider(models);
      const provider2 = createMockProvider(models);

      const map1 = getModelLookupMap(provider1);
      const map2 = getModelLookupMap(provider2);

      expect(map1).not.toBe(map2); // Different providers get different caches
    });
  });
});
