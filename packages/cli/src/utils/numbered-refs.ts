export interface RefEntry {
  ref: string;
  id: string;
  label: string;
}

export interface RefIndex {
  type: "task" | "question";
  entries: RefEntry[];
  createdAt: number;
}

/**
 * Build a numbered reference index for tasks.
 * Tasks get #1, #2, #3, etc. based on their order.
 */
export function buildTaskIndex(tasks: Array<{ id: string; title: string }>): RefIndex {
  return {
    type: "task",
    entries: tasks.map((t, i) => ({
      ref: `#${i + 1}`,
      id: t.id,
      label: t.title,
    })),
    createdAt: Date.now(),
  };
}

/**
 * Build a numbered reference index for questions.
 * Questions get Q1, Q2, Q3, etc. based on their order.
 */
export function buildQuestionIndex(questions: Array<{ id: string; question: string }>): RefIndex {
  return {
    type: "question",
    entries: questions.map((q, i) => ({
      ref: `Q${i + 1}`,
      id: q.id,
      label: q.question,
    })),
    createdAt: Date.now(),
  };
}

/**
 * Resolve a task reference (#N, bare number, or raw ID) to a task ID.
 */
export function resolveTaskRef(ref: string, index: RefIndex): string | null {
  if (!ref) return null;

  // Check if it's a raw ID that matches an entry
  const byId = index.entries.find((e) => e.id === ref);
  if (byId) return byId.id;

  // Parse #N or bare N
  const num = parseRefNumber(ref, "#");
  if (num === null) return null;

  const entry = index.entries[num - 1];
  return entry?.id ?? null;
}

/**
 * Resolve a question reference (QN, bare number, or raw ID) to a question ID.
 */
export function resolveQuestionRef(ref: string, index: RefIndex): string | null {
  if (!ref) return null;

  // Check if it's a raw ID that matches an entry
  const byId = index.entries.find((e) => e.id === ref);
  if (byId) return byId.id;

  // Parse QN, qN, or bare N
  const num = parseRefNumber(ref, "Q");
  if (num === null) return null;

  const entry = index.entries[num - 1];
  return entry?.id ?? null;
}

function parseRefNumber(ref: string, prefix: string): number | null {
  const stripped =
    ref.startsWith(prefix) || ref.startsWith(prefix.toLowerCase()) ? ref.slice(prefix.length) : ref;

  const num = parseInt(stripped, 10);
  if (isNaN(num) || num < 1) return null;
  return num;
}
