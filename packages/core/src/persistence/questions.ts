import { z } from "zod";
import { JsonStore } from "./store.js";

// ── Schema ──────────────────────────────────────────────────────────────────

export const QuestionStatus = z.enum(["pending", "answered", "timed_out", "skipped"]);
export type QuestionStatus = z.infer<typeof QuestionStatus>;

export const QuestionSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().min(1),
  taskId: z.string().min(1),
  agentId: z.string().min(1),
  agentName: z.string().min(1),
  question: z.string().min(1),
  context: z.string().optional(),
  options: z.array(z.string()).optional(),
  status: QuestionStatus.default("pending"),
  answer: z.string().optional(),
  askedAt: z.date(),
  answeredAt: z.date().optional(),
  timeoutMs: z.number().optional(),
});
export type Question = z.infer<typeof QuestionSchema>;

// ── Store ───────────────────────────────────────────────────────────────────

export class QuestionStore {
  private store: JsonStore<Question>;

  constructor(basePath?: string) {
    this.store = new JsonStore<Question>("questions", basePath);
  }

  save(question: Question): void {
    this.store.save(question);
  }

  get(id: string, options?: { forceRefresh?: boolean }): Question | null {
    return this.store.get(id, options);
  }

  list(): Question[] {
    return this.store.list();
  }

  listPending(teamId?: string): Question[] {
    return this.store
      .list()
      .filter((q) => q.status === "pending" && (!teamId || q.teamId === teamId));
  }

  listByTask(taskId: string): Question[] {
    return this.store.list().filter((q) => q.taskId === taskId);
  }

  listByTeam(teamId: string): Question[] {
    return this.store.list().filter((q) => q.teamId === teamId);
  }

  listByAgent(agentId: string): Question[] {
    return this.store.list().filter((q) => q.agentId === agentId);
  }

  answer(id: string, response: string): Question | null {
    const question = this.store.get(id);
    if (!question || question.status !== "pending") return null;

    const updated: Question = {
      ...question,
      status: "answered",
      answer: response,
      answeredAt: new Date(),
    };
    this.store.save(updated);
    return updated;
  }

  timeout(id: string): Question | null {
    const question = this.store.get(id);
    if (!question || question.status !== "pending") return null;

    const updated: Question = {
      ...question,
      status: "timed_out",
      answeredAt: new Date(),
    };
    this.store.save(updated);
    return updated;
  }

  skip(id: string): Question | null {
    const question = this.store.get(id);
    if (!question || question.status !== "pending") return null;

    const updated: Question = {
      ...question,
      status: "skipped",
      answeredAt: new Date(),
    };
    this.store.save(updated);
    return updated;
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  clearByTeam(teamId: string): void {
    const questions = this.store.list().filter((q) => q.teamId === teamId);
    for (const question of questions) {
      this.store.delete(question.id);
    }
  }

  clear(): void {
    this.store.clear();
  }
}
