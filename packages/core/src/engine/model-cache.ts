import type { AIProvider, ModelInfo } from "./providers/types.js";

// ── Model Lookup Cache (O(1) lookups) ───────────────────────────────────────
// WeakMap allows provider instances to be garbage collected when no longer used

const MODEL_ID_CACHE = new WeakMap<AIProvider, Map<string, ModelInfo>>();
const MODEL_COMBINED_CACHE = new WeakMap<AIProvider, Map<string, ModelInfo>>();

/**
 * Get a Map for looking up models by their friendly id.
 * O(1) lookups after first access for a provider.
 */
export function getModelMapById(provider: AIProvider): Map<string, ModelInfo> {
  let modelMap = MODEL_ID_CACHE.get(provider);
  if (!modelMap) {
    modelMap = new Map(provider.models.map((m) => [m.id, m]));
    MODEL_ID_CACHE.set(provider, modelMap);
  }
  return modelMap;
}

/**
 * Get a Map for looking up models by either id or apiId.
 * Used by MemoryManager to find context windows.
 */
export function getModelLookupMap(provider: AIProvider): Map<string, ModelInfo> {
  let modelMap = MODEL_COMBINED_CACHE.get(provider);
  if (!modelMap) {
    modelMap = new Map();
    for (const m of provider.models) {
      modelMap.set(m.id, m);
      modelMap.set(m.apiId, m);
    }
    MODEL_COMBINED_CACHE.set(provider, modelMap);
  }
  return modelMap;
}
