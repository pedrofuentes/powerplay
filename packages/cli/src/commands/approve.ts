import { Command } from "commander";
import { loadConfig, loadEffectiveConfig } from "../utils/config.js";
import {
  success,
  error,
  header,
  info,
  taskStatus as formatTaskStatus,
  table,
} from "../utils/output.js";
import { resolveActiveTeam, resolveProviderOrWarn } from "../utils/resolve.js";
import { renderStream } from "../utils/stream-renderer.js";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  createProvider,
  type Task,
} from "@powerplay/core";

// ── Approve command ─────────────────────────────────────────────────────────
// Note: approve/reject don't need an AI provider - they're just task state changes

export function createApproveCommand(): Command {
  return new Command("approve")
    .argument("[taskId]", "Specific task ID to approve (default: all planned)")
    .description("Approve a pending plan or task")
    .action(async (taskId?: string) => {
      try {
        const config = loadConfig();
        const team = resolveActiveTeam(config);
        if (!team) return;

        const taskStore = new TaskStore();
        const orchestrator = new Orchestrator({
          team,
          taskStore,
        });

        if (taskId) {
          orchestrator.approveTask(taskId);
          success(`Task ${taskId} approved.`);
          info(
            'Run "powerplay run" to start execution when ready. Use --budget <tokens> to set a spending limit.',
          );
        } else {
          await orchestrator.approvePlan();
          success("All planned tasks approved.");
          info(
            'Run "powerplay run" to start execution, or "powerplay run --dry-run" to preview. Use --budget <tokens> to set a spending limit.',
          );
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Reject command ──────────────────────────────────────────────────────────

export function createRejectCommand(): Command {
  return new Command("reject")
    .argument("[taskId]", "Specific task ID to reject")
    .option("-r, --reason <reason>", "Reason for rejection")
    .option("--replan", "Automatically create a revised plan after rejection")
    .description("Reject a pending plan or task")
    .action(async (taskId?: string, opts?: { reason?: string; replan?: boolean }) => {
      try {
        if (opts?.replan && !opts?.reason) {
          error(
            "--replan requires a reason (-r). Provide feedback so the manager knows what to fix.",
          );
          return;
        }

        const config = loadConfig();
        const team = resolveActiveTeam(config);
        if (!team) return;

        const reason = opts?.reason ?? "Rejected by user";

        const taskStore = new TaskStore();
        const orchestratorOpts: ConstructorParameters<typeof Orchestrator>[0] = { team, taskStore };

        if (opts?.replan) {
          const effectiveConfig = loadEffectiveConfig();
          const providerConfig = resolveProviderOrWarn(effectiveConfig);
          if (!providerConfig) return;
          orchestratorOpts.provider = createProvider(providerConfig);
          orchestratorOpts.defaultModel = effectiveConfig.defaultModel;
          orchestratorOpts.sessionStore = new SessionStore();
          orchestratorOpts.knowledgeStore = new KnowledgeStore();
        }

        const orchestrator = new Orchestrator(orchestratorOpts);

        if (taskId) {
          orchestrator.rejectTask(taskId, reason);
          success(`Task ${taskId} rejected.`);
          info('Run "powerplay plan" to create a new plan.');
        } else {
          await orchestrator.rejectPlan(reason);
          success("All planned tasks rejected.");
          info(
            'Run "powerplay reject --replan -r \'<feedback>\'" to create a revised plan, or "powerplay plan" to start fresh.',
          );
        }

        if (opts?.replan) {
          const replanMessage = `The previous plan was rejected. Reason: ${reason}. Please create a revised plan addressing this feedback.`;
          console.log();
          await renderStream(orchestrator.streamPlan(replanMessage));
          console.log();

          const tasks = orchestrator.listAllTasks();
          displayRevisedPlan(tasks);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function displayRevisedPlan(tasks: Task[]): void {
  if (!tasks || tasks.length === 0) return;

  header("Revised Plan");

  const headers = ["#", "Task", "Assignee", "Status", "Priority"];
  const rows = tasks.map((task, idx) => [
    String(idx + 1),
    task.title,
    task.assignee ?? "unassigned",
    formatTaskStatus(task.status),
    task.priority ?? "medium",
  ]);

  table(headers, rows);
  console.log();
  info(
    `${tasks.length} task(s) planned. Run "powerplay approve" to approve or "powerplay reject" to reject.`,
  );
}
