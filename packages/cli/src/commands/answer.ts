import { Command } from "commander";
import chalk from "chalk";
import { createInterface } from "node:readline/promises";
import { QuestionStore, type Question } from "@powerplay/core";
import { getTeamStore } from "../utils/config.js";
import { header, success, error, info, dim } from "../utils/output.js";
import { buildQuestionIndex, resolveQuestionRef } from "../utils/numbered-refs.js";

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatTimeAgo(date: Date): string {
  const now = Date.now();
  const diff = now - new Date(date).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function displayQuestion(q: Question, index?: number): void {
  const label = index !== undefined ? `  Q${index + 1}. ` : "  ";
  console.log(
    chalk.magenta(`${label}🤔 ${chalk.bold(q.agentName)} asks: ${chalk.white(q.question)}`),
  );
  if (q.context) {
    dim(`      Context: ${q.context}`);
  }
  if (q.options && q.options.length > 0) {
    dim(`      Options: ${q.options.join(", ")}`);
  }
  dim(`      Task: ${q.taskId.slice(0, 8)}  |  Asked: ${formatTimeAgo(q.askedAt)}`);
}

// ── Command ─────────────────────────────────────────────────────────────────

export function createAnswerCommand(): Command {
  return new Command("answer")
    .description("Answer pending questions from agents")
    .argument("[questionId]", "Question reference (Q1, Q2...), ID, or ID prefix")
    .argument("[response]", "Your answer (quote if multi-word)")
    .option("-t, --team <name>", "Filter to a specific team's questions")
    .action(
      async (
        questionId: string | undefined,
        response: string | undefined,
        opts: { team?: string },
      ) => {
        try {
          const questionStore = new QuestionStore();

          // Direct answer mode: powerplay answer <id> "response"
          if (questionId && response) {
            const answered = answerByPrefix(questionStore, questionId, response);
            if (answered) {
              success(`Answered question from ${answered.agentName}: "${response}"`);
            } else {
              error(`No pending question found matching "${questionId}".`);
            }
            return;
          }

          // If questionId is provided without response, find and prompt
          if (questionId) {
            const question = findByPrefix(questionStore, questionId);
            if (!question) {
              error(`No pending question found matching "${questionId}".`);
              return;
            }
            displayQuestion(question);
            const answer = await promptForAnswer(question);
            if (answer === null) {
              questionStore.skip(question.id);
              dim("Skipped — agent will proceed with best judgment.");
            } else {
              questionStore.answer(question.id, answer);
              success(`Answered: "${answer}"`);
            }
            return;
          }

          // Interactive mode: list all pending questions and let user answer them
          let teamId: string | undefined;
          if (opts.team) {
            const teamStore = getTeamStore();
            const team = teamStore.findByName(opts.team);
            if (!team) {
              error(`Team "${opts.team}" not found.`);
              return;
            }
            teamId = team.id;
          }

          const pending = questionStore.listPending(teamId);

          if (pending.length === 0) {
            info("No pending questions from agents.");
            return;
          }

          header(`Pending Questions (${pending.length})`);
          console.log();

          for (let i = 0; i < pending.length; i++) {
            displayQuestion(pending[i], i);
            console.log();
          }

          // Let user answer each one
          for (const q of pending) {
            console.log(chalk.magenta(`🤔 ${chalk.bold(q.agentName)}: ${chalk.white(q.question)}`));
            const answer = await promptForAnswer(q);
            if (answer === null) {
              questionStore.skip(q.id);
              dim("  Skipped.");
            } else {
              questionStore.answer(q.id, answer);
              success(`  Answered: "${answer}"`);
            }
            console.log();
          }

          success("All pending questions addressed.");
        } catch (err) {
          error(err instanceof Error ? err.message : String(err));
        }
      },
    );
}

// ── Internal Helpers ─────────────────────────────────────────────────────────

function findByPrefix(store: QuestionStore, ref: string): Question | null {
  const pending = store.listPending();

  // Try QN-style reference first
  const index = buildQuestionIndex(pending.map((q) => ({ id: q.id, question: q.question })));
  const resolvedId = resolveQuestionRef(ref, index);
  if (resolvedId) {
    return pending.find((q) => q.id === resolvedId) ?? null;
  }

  // Fall back to exact match
  const exact = pending.find((q) => q.id === ref);
  if (exact) return exact;

  // Fall back to prefix match
  const matches = pending.filter((q) => q.id.startsWith(ref));
  if (matches.length === 1) return matches[0];
  return null;
}

function answerByPrefix(store: QuestionStore, prefix: string, response: string): Question | null {
  const question = findByPrefix(store, prefix);
  if (!question) return null;
  return store.answer(question.id, response);
}

async function promptForAnswer(question: Question): Promise<string | null> {
  if (question.options && question.options.length > 0) {
    for (let i = 0; i < question.options.length; i++) {
      dim(`     [${i + 1}] ${question.options[i]}`);
    }
    dim(`     [s] Skip`);
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const raw = await rl.question(chalk.cyan("  > Your answer: "));
    const trimmed = raw.trim();

    if (!trimmed || trimmed.toLowerCase() === "s") {
      return null;
    }

    if (question.options && question.options.length > 0) {
      const num = parseInt(trimmed, 10);
      if (!isNaN(num) && num >= 1 && num <= question.options.length) {
        return question.options[num - 1];
      }
    }

    return trimmed;
  } finally {
    rl.close();
  }
}
