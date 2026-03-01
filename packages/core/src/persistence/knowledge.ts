import { JsonStore } from "./store.js";

// ── Knowledge Types ──────────────────────────────────────────────────────────

export type KnowledgeType = "decision" | "fact" | "task_result" | "pattern";

export interface KnowledgeEntry {
  id: string;
  teamId: string;
  scope: "team" | "agent";
  scopeId: string;
  type: KnowledgeType;
  content: string;
  source: string;
  tags: string[];
  importance: number;
  createdAt: Date;
}

export interface RelevanceQuery {
  text: string;
  teamId: string;
  limit?: number;
}

export interface ScoredEntry {
  entry: KnowledgeEntry;
  score: number;
}

// ── Stop Words ───────────────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "shall",
  "can",
  "to",
  "of",
  "in",
  "for",
  "on",
  "with",
  "at",
  "by",
  "from",
  "as",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "between",
  "and",
  "but",
  "or",
  "not",
  "no",
  "nor",
  "so",
  "yet",
  "both",
  "either",
  "neither",
  "each",
  "every",
  "all",
  "any",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "than",
  "too",
  "very",
  "just",
  "that",
  "this",
  "these",
  "those",
  "it",
  "its",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "he",
  "she",
  "they",
  "them",
  "his",
  "her",
  "their",
]);

// ── KnowledgeStore ───────────────────────────────────────────────────────────

export class KnowledgeStore {
  private store: JsonStore<KnowledgeEntry>;
  private queryCache: Map<string, { result: ScoredEntry[]; timestamp: number }> = new Map();
  private static readonly CACHE_TTL_MS = 30_000; // 30 seconds

  constructor(basePath?: string) {
    this.store = new JsonStore<KnowledgeEntry>("knowledge", basePath);
  }

  save(entry: KnowledgeEntry): void {
    this.queryCache.clear();
    this.store.save(entry);
  }

  get(id: string): KnowledgeEntry | null {
    return this.store.get(id);
  }

  list(): KnowledgeEntry[] {
    return this.store.list();
  }

  listByTeam(teamId: string): KnowledgeEntry[] {
    return this.store.list().filter((e) => e.teamId === teamId);
  }

  listByType(type: KnowledgeType): KnowledgeEntry[] {
    return this.store.list().filter((e) => e.type === type);
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  clear(): void {
    this.store.clear();
  }

  // ── Relevance-based Retrieval ──────────────────────────────────────────

  /**
   * Retrieves the most relevant knowledge entries for a query.
   * Scoring: keywordOverlap * 0.4 + recencyScore * 0.3 + importance * 0.3
   */
  query(query: RelevanceQuery): ScoredEntry[] {
    const cacheKey = `${query.teamId}:${query.text}:${query.limit ?? 5}`;
    const cached = this.queryCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < KnowledgeStore.CACHE_TTL_MS) {
      return cached.result;
    }

    const entries = this.listByTeam(query.teamId);
    const limit = query.limit ?? 5;
    const queryWords = this.extractKeywords(query.text);

    const scored: ScoredEntry[] = entries.map((entry) => {
      const entryWords = this.extractKeywords(`${entry.content} ${entry.tags.join(" ")}`);
      const keywordOverlap = this.computeKeywordOverlap(queryWords, entryWords);
      const recencyScore = this.computeRecencyScore(entry.createdAt);
      const importance = entry.importance;

      const score = keywordOverlap * 0.4 + recencyScore * 0.3 + importance * 0.3;

      return { entry, score };
    });

    const topResults = scored
      .filter((s) => s.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    this.queryCache.set(cacheKey, { result: topResults, timestamp: Date.now() });

    return topResults;
  }

  // ── Scoring Helpers (public for testability) ───────────────────────────

  extractKeywords(text: string): Set<string> {
    return new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP_WORDS.has(w)),
    );
  }

  computeKeywordOverlap(queryWords: Set<string>, entryWords: Set<string>): number {
    if (queryWords.size === 0 || entryWords.size === 0) return 0;
    let intersection = 0;
    for (const word of queryWords) {
      if (entryWords.has(word)) intersection++;
    }
    return intersection / Math.min(queryWords.size, entryWords.size);
  }

  computeRecencyScore(createdAt: Date): number {
    const ts = createdAt.getTime();
    if (isNaN(ts)) return 0;
    const now = Date.now();
    const daysSinceCreation = (now - ts) / (1000 * 60 * 60 * 24);
    return 1 / (1 + daysSinceCreation / 30);
  }
}
