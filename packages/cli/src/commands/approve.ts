import { Command } from "commander";
import { loadEffectiveConfig, getTeamStore } from "../utils/config.js";
import {
  success,
  error,
  header,
  info,
  taskStatus as formatTaskStatus,
  table,
} from "../utils/output.js";
import { resolveActiveTeam, resolveProviderOrWarn } from "../utils/resolve.js";
import { resolveAgentDisplay } from "../utils/agent-resolver.js";
import { renderStream } from "../utils/stream-renderer.js";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  createProvider,
  type Task,
  type TeamConfig,
} from "@powerplay/core";

// ── Approve command ─────────────────────────────────────────────────────────
// Note: approve/reject don't need an AI provider - they're just task state changes

export function createApproveCommand(): Command {
  return new Command("approve")
    .argument("[taskId]", "Specific task ID to approve (default: all planned)")
    .description("Approve a pending plan or task")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .action(async (taskId?: string, opts?: { team?: string }) => {
      try {
        const config = loadEffectiveConfig();

        let team;
        if (opts?.team) {
          team = getTeamStore().findByName(opts.team);
          if (!team) {
            error(`Team "${opts.team}" not found.`);
            return;
          }
        } else {
          team = resolveActiveTeam(config, { useProjectConfig: true });
          if (!team) return;
        }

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
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .description("Reject a pending plan or task")
    .action(
      async (taskId?: string, opts?: { reason?: string; replan?: boolean; team?: string }) => {
        try {
          if (opts?.replan && !opts?.reason) {
            error(
              "--replan requires a reason (-r). Provide feedback so the manager knows what to fix.",
            );
            return;
          }

          const config = loadEffectiveConfig();

          let team;
          if (opts?.team) {
            team = getTeamStore().findByName(opts.team);
            if (!team) {
              error(`Team "${opts.team}" not found.`);
              return;
            }
          } else {
            team = resolveActiveTeam(config, { useProjectConfig: true });
            if (!team) return;
          }

          const reason = opts?.reason ?? "Rejected by user";

          const taskStore = new TaskStore();
          const orchestratorOpts: ConstructorParameters<typeof Orchestrator>[0] = {
            team,
            taskStore,
          };

          if (opts?.replan) {
            const providerConfig = resolveProviderOrWarn(config);
            if (!providerConfig) return;
            orchestratorOpts.provider = createProvider(providerConfig);
            orchestratorOpts.defaultModel = config.defaultModel;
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
            displayRevisedPlan(tasks, team);
          }
        } catch (err) {
          error(err instanceof Error ? err.message : String(err));
        }
      },
    );
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function displayRevisedPlan(tasks: Task[], team: TeamConfig): void {
  if (!tasks || tasks.length === 0) return;

  header("Revised Plan");

  const headers = ["#", "ID", "Task", "Assignee", "Status", "Priority"];
  const rows = tasks.map((task, idx) => [
    String(idx + 1),
    task.id.slice(0, 8),
    task.title,
    task.assignee ? resolveAgentDisplay(task.assignee, team) : "unassigned",
    formatTaskStatus(task.status),
    task.priority ?? "medium",
  ]);

  table(headers, rows);
  console.log();
  info(
    `${tasks.length} task(s) planned. Run "powerplay approve" to approve or "powerplay reject" to reject.`,
  );
}
