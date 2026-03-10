import { Command } from "commander";
import { loadEffectiveConfig, loadProjectConfig, getTeamStore } from "../utils/config.js";
import { resolveActiveTeam } from "../utils/resolve.js";
import {
  header,
  error,
  info,
  dim,
  table,
  taskStatus as formatTaskStatus,
  progressBar,
} from "../utils/output.js";
import chalk from "chalk";
import {
  TaskStore,
  QuestionStore,
  Orchestrator,
  resolveModelPricing,
  calculateCost,
  type Task,
  type TeamConfig,
} from "@powerplay/core";
import { resolveAgentDisplay } from "../utils/agent-resolver.js";
import { buildTaskIndex, buildQuestionIndex } from "../utils/numbered-refs.js";

// ── Status command ──────────────────────────────────────────────────────────

export function createStatusCommand(): Command {
  return new Command("status")
    .description("Show team and task status")
    .option("-w, --watch", "Live dashboard mode (auto-refreshes)")
    .option("-i, --interval <seconds>", "Refresh interval in seconds (default: 3)", "3")
    .option("-t, --team <name>", "Use a specific team instead of the active team")
    .option("-v, --verbose", "Show additional details including security stats")
    .action(
      async (opts: { watch?: boolean; interval?: string; team?: string; verbose?: boolean }) => {
        try {
          const config = loadEffectiveConfig();

          let team: TeamConfig | null;
          if (opts.team) {
            team = getTeamStore().findByName(opts.team);
            if (!team) {
              error(`Team "${opts.team}" not found.`);
              return;
            }
          } else {
            team = resolveActiveTeam(config, { useProjectConfig: true });
            if (!team) return;
          }

          if (opts.watch) {
            await runDashboard(
              team,
              opts.team ?? config.defaultTeam!,
              parseInt(opts.interval ?? "3", 10),
            );
          } else {
            displayStatus(team, opts.verbose);
          }
        } catch (err) {
          error(err instanceof Error ? err.message : String(err));
        }
      },
    );
}

// ── Live Dashboard ──────────────────────────────────────────────────────────

async function runDashboard(
  team: TeamConfig,
  teamName: string,
  intervalSec: number,
): Promise<void> {
  const interval = Math.max(1, intervalSec) * 1000;

  // Handle Ctrl+C gracefully
  const cleanup = () => {
    process.stdout.write("\x1B[?25h"); // Show cursor
    console.log(chalk.dim("\n\nDashboard stopped."));
    process.exit(0);
  };
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  // Hide cursor for cleaner display
  process.stdout.write("\x1B[?25h");

  const render = () => {
    // Clear screen and move cursor to top-left
    process.stdout.write("\x1B[2J\x1B[H");

    // Dashboard header
    const now = new Date().toLocaleTimeString();
    console.log(
      chalk.bold.blue("╔══════════════════════════════════════════════════════════════╗"),
    );
    console.log(
      chalk.bold.blue("║") +
        chalk.bold.white("  ⚡ POWERPLAY DASHBOARD") +
        " ".repeat(37) +
        chalk.bold.blue("║"),
    );
    console.log(
      chalk.bold.blue("║") +
        chalk.dim(`  ${teamName} • ${now} • refreshing every ${intervalSec}s`) +
        " ".repeat(
          Math.max(0, 61 - `  ${teamName} • ${now} • refreshing every ${intervalSec}s`.length),
        ) +
        chalk.bold.blue("║"),
    );
    console.log(
      chalk.bold.blue("╚══════════════════════════════════════════════════════════════╝"),
    );
    console.log();

    // Reload tasks fresh from disk each render (team-scoped)
    const taskStore = new TaskStore();
    const tasks = taskStore.listByTeam(team.id);

    // Task summary bar
    const statusCounts: Record<string, number> = {};
    for (const t of tasks) {
      statusCounts[t.status] = (statusCounts[t.status] ?? 0) + 1;
    }

    const pending = statusCounts["pending"] ?? 0;
    const planned = statusCounts["planned"] ?? 0;
    const approved = statusCounts["approved"] ?? 0;
    const inProgress = statusCounts["in_progress"] ?? 0;
    const review = statusCounts["review"] ?? 0;
    const completed = statusCounts["completed"] ?? 0;
    const rejected = statusCounts["rejected"] ?? 0;
    const total = tasks.length;

    if (total > 0) {
      console.log(
        chalk.dim("○") +
          chalk.dim(` Pending: ${pending}`) +
          "  " +
          chalk.blue("◐") +
          chalk.blue(` Planned: ${planned}`) +
          "  " +
          chalk.cyan("●") +
          chalk.cyan(` Approved: ${approved}`) +
          "  " +
          chalk.yellow("◉") +
          chalk.yellow(` In Progress: ${inProgress}`) +
          "  " +
          chalk.magenta("◎") +
          chalk.magenta(` Review: ${review}`) +
          "  " +
          chalk.green("✓") +
          chalk.green(` Done: ${completed}`) +
          (rejected > 0 ? "  " + chalk.red("✗") + chalk.red(` Rejected: ${rejected}`) : ""),
      );
      console.log(chalk.dim(`  Progress: ${progressBar(completed, total, 40)}`));
    } else {
      dim("  No tasks yet. Run: powerplay plan <objective>");
    }

    // Agents section
    displayDashboardAgents(team, tasks);
    console.log();

    // Tasks section
    displayDashboardTasks(tasks, team);

    // Usage section
    const projectConfig = loadProjectConfig();
    const usage = projectConfig?.tokenUsage ?? 0;
    if (projectConfig) {
      const config = loadEffectiveConfig();
      const modelId = config.defaultModel ?? projectConfig?.defaultModel;
      const userPricing = parseModelPricingConfig(config.modelPricing);
      const pricing = modelId ? resolveModelPricing(modelId, userPricing) : null;
      let costStr = "";
      if (pricing && usage > 0) {
        const estimate = calculateCost(Math.round(usage * 0.6), Math.round(usage * 0.4), pricing);
        costStr = ` ~$${estimate.totalCost.toFixed(2)}`;
      }

      console.log();
      if (projectConfig.tokenBudget) {
        const remaining = Math.max(0, projectConfig.tokenBudget - usage);
        const pct = Math.round((usage / projectConfig.tokenBudget) * 100);
        console.log(
          chalk.dim("  Budget: ") +
            chalk.white(
              `${usage.toLocaleString()} / ${projectConfig.tokenBudget.toLocaleString()} tokens (${pct}%)`,
            ) +
            chalk.dim(` — ${remaining.toLocaleString()} remaining`) +
            (costStr ? chalk.dim(costStr) : ""),
        );
      } else {
        console.log(
          chalk.dim("  Budget: ") +
            chalk.white("unlimited") +
            (usage > 0
              ? chalk.dim(` — ${usage.toLocaleString()} tokens used`) +
                (costStr ? chalk.dim(costStr) : "")
              : ""),
        );
      }
    }

    // Footer
    console.log();
    dim("  Press Ctrl+C to exit");
  };

  // Initial render
  render();

  // Refresh loop
  await new Promise<void>(() => {
    setInterval(render, interval);
  });
}

function displayDashboardAgents(team: TeamConfig, _tasks: Task[]): void {
  console.log();
  header("Agents");

  // Use Orchestrator to compute statuses from task state
  const taskStore = new TaskStore();
  const orchestrator = new Orchestrator({ team, taskStore });
  const agentStatuses = orchestrator.getAgentStatuses();

  const agentHeaders = ["Agent", "Role", "Status", "Details"];
  const agentRows: string[][] = [];

  // Manager row
  const managerStatus = agentStatuses.get(team.manager.id);
  agentRows.push([
    team.manager.name,
    team.manager.role.title,
    formatAgentStatusCell(managerStatus?.status ?? "active"),
    managerStatus?.waitingOn ?? "—",
  ]);

  // Member rows
  for (const member of team.members) {
    const computed = agentStatuses.get(member.agent.id);
    const status = computed?.status ?? member.status;
    const details = computed?.waitingOn
      ? computed.waitingOn
      : computed?.currentTask
        ? computed.currentTask.slice(0, 35)
        : (member.currentTask ?? "—");

    agentRows.push([
      member.agent.name,
      member.agent.role.title,
      formatAgentStatusCell(status),
      details,
    ]);
  }

  table(agentHeaders, agentRows);
}

function formatAgentStatusCell(status: string): string {
  const map: Record<string, string> = {
    idle: chalk.dim("idle"),
    busy: chalk.yellow("busy"),
    active: chalk.green("active"),
    offline: chalk.red("offline"),
    "waiting-on-user": chalk.magenta("⏳ waiting on you"),
    "waiting-on-agent": chalk.cyan("⏳ waiting on agent"),
    blocked: chalk.redBright("⛔ blocked"),
  };
  return map[status] ?? status;
}

function displayDashboardTasks(tasks: Task[], team: TeamConfig): void {
  header("Tasks");

  if (tasks.length === 0) {
    dim("  No active tasks.");
    return;
  }

  const index = buildTaskIndex(tasks.map((t) => ({ id: t.id, title: t.title })));
  const taskHeaders = ["#", "ID", "Task", "Status", "Assignee", "Priority"];
  const taskRows = tasks.map((t: Task, i: number) => [
    index.entries[i].ref,
    t.id.slice(0, 8),
    t.title.length > 40 ? t.title.slice(0, 37) + "..." : t.title,
    formatTaskStatus(t.status),
    t.assignee ? resolveAgentDisplay(t.assignee, team) : "unassigned",
    t.priority ?? "medium",
  ]);

  table(taskHeaders, taskRows);
}

// ── Display helpers ─────────────────────────────────────────────────────────

function displayStatus(team: TeamConfig, verbose?: boolean): void {
  // Team overview
  header(`Team: ${team.name}`);

  const memberCount = team.members.length + 1; // +1 for manager
  info(`Agents: ${memberCount}`);
  info(`Created: ${team.createdAt.toLocaleString()}`);
  console.log();

  // Compute agent statuses from task state
  const taskStore = new TaskStore();
  const orchestrator = new Orchestrator({ team, taskStore });
  const agentStatuses = orchestrator.getAgentStatuses();

  // Agent table
  header("Agents");
  const agentHeaders = ["Agent", "Role", "Status", "Details"];
  const agentRows: string[][] = [];

  // Manager row
  const managerStatus = agentStatuses.get(team.manager.id);
  agentRows.push([
    team.manager.name,
    team.manager.role.title,
    formatAgentStatusCell(managerStatus?.status ?? "active"),
    managerStatus?.waitingOn ?? "—",
  ]);

  // Member rows
  for (const member of team.members) {
    const computed = agentStatuses.get(member.agent.id);
    const status = computed?.status ?? member.status;
    const details = computed?.waitingOn
      ? computed.waitingOn
      : computed?.currentTask
        ? computed.currentTask.slice(0, 35)
        : (member.currentTask ?? "—");

    agentRows.push([
      member.agent.name,
      member.agent.role.title,
      formatAgentStatusCell(status),
      details,
    ]);
  }

  table(agentHeaders, agentRows);
  console.log();

  // Task status from persistent store (team-scoped)
  displayTaskStatus(team);

  // Pending questions from agents
  displayPendingQuestions(team.id);

  // Show usage & budget (always, independent of tasks)
  displayBudget();

  // Injection detection stats (verbose only)
  if (verbose) {
    displayInjectionStats(orchestrator.getInjectionDetectionStats());
  }
}

function displayPendingQuestions(teamId: string): void {
  const questionStore = new QuestionStore();
  const pending = questionStore.listPending(teamId);

  if (pending.length === 0) return;

  const index = buildQuestionIndex(pending.map((q) => ({ id: q.id, question: q.question })));

  header(`Pending Questions (${pending.length})`);
  for (let i = 0; i < pending.length; i++) {
    const q = pending[i];
    const ref = index.entries[i].ref;
    const ago = formatQuestionTimeAgo(q.askedAt);
    console.log(chalk.magenta(`  ${ref}. 🤔 ${chalk.bold(q.agentName)}: ${q.question}`));
    dim(`      Task: ${q.taskId.slice(0, 8)}  |  ${ago}`);
  }

  // Action hints
  if (pending.length > 0) {
    console.log();
    dim(`  → powerplay answer ${index.entries[0].ref} "your response"`);
    dim("  → powerplay answer       (interactive mode)");
  }
  console.log();
}

function formatQuestionTimeAgo(date: Date): string {
  const diff = Date.now() - new Date(date).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function displayBudget(): void {
  const projectConfig = loadProjectConfig();
  const config = loadEffectiveConfig();
  const usage = projectConfig?.tokenUsage ?? 0;

  if (projectConfig) {
    header("Usage");

    // Estimated cost
    const modelId = config.defaultModel ?? projectConfig?.defaultModel;
    const userPricing = parseModelPricingConfig(config.modelPricing);
    const pricing = modelId ? resolveModelPricing(modelId, userPricing) : null;
    let costStr = "";
    if (pricing && usage > 0) {
      // Rough split: assume 60% input / 40% output (typical for agent workloads)
      const estimate = calculateCost(Math.round(usage * 0.6), Math.round(usage * 0.4), pricing);
      costStr = ` (~$${estimate.totalCost.toFixed(2)})`;
    }

    if (projectConfig.tokenBudget) {
      const remaining = Math.max(0, projectConfig.tokenBudget - usage);
      const pct = Math.round((usage / projectConfig.tokenBudget) * 100);
      info(
        `Project: ${usage.toLocaleString()} / ${projectConfig.tokenBudget.toLocaleString()} tokens used (${pct}%)${costStr}`,
      );
      dim(`Remaining: ${remaining.toLocaleString()} tokens`);
    } else {
      info(
        `Budget: unlimited${usage > 0 ? ` — ${usage.toLocaleString()} tokens used${costStr}` : ""}`,
      );
    }
    if (costStr) {
      dim("Dollar estimate is approximate — verify on your provider's billing dashboard.");
    }
    console.log();
  }
}

function displayTaskStatus(team: TeamConfig): void {
  header("Tasks");

  const taskStore = new TaskStore();
  const tasks = taskStore.listByTeam(team.id);

  if (tasks.length === 0) {
    dim("No active tasks. Run: powerplay plan <objective>");
    console.log();
    return;
  }

  // Count tasks by status
  const statusCounts: Record<string, number> = {};
  for (const t of tasks) {
    statusCounts[t.status] = (statusCounts[t.status] ?? 0) + 1;
  }

  const completed = statusCounts["completed"] ?? 0;
  const total = tasks.length;

  info(`Total: ${total} | Completed: ${completed}`);
  dim(`Progress: ${progressBar(completed, total)}`);
  console.log();

  // Task table with numbered refs and resolved assignees
  const index = buildTaskIndex(tasks.map((t) => ({ id: t.id, title: t.title })));
  const taskHeaders = ["#", "ID", "Task", "Status", "Assignee", "Priority"];
  const taskRows = tasks.map((t: Task, i: number) => [
    index.entries[i].ref,
    t.id.slice(0, 8),
    t.title.length > 40 ? t.title.slice(0, 37) + "..." : t.title,
    formatTaskStatus(t.status),
    t.assignee ? resolveAgentDisplay(t.assignee, team) : "unassigned",
    t.priority ?? "medium",
  ]);

  table(taskHeaders, taskRows);
  console.log();
}

/** Parse config modelPricing strings into ModelPricing objects for resolveModelPricing. */
function parseModelPricingConfig(
  raw?: Record<string, string>,
): Record<string, { inputPer1M: number; outputPer1M: number }> | undefined {
  if (!raw) return undefined;
  const result: Record<string, { inputPer1M: number; outputPer1M: number }> = {};
  for (const [model, value] of Object.entries(raw)) {
    const parts = value.split("/");
    if (parts.length === 2) {
      const inputPer1M = parseFloat(parts[0]);
      const outputPer1M = parseFloat(parts[1]);
      if (!isNaN(inputPer1M) && !isNaN(outputPer1M)) {
        result[model] = { inputPer1M, outputPer1M };
      }
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

// ── Injection Detection Stats ───────────────────────────────────────────────

function displayInjectionStats(stats: {
  totalChecks: number;
  detectionsCount: number;
  detectionsBySource: Record<string, number>;
}): void {
  header("🛡️  Injection Detection");

  if (stats.detectionsCount === 0) {
    dim("No injection attempts detected");
  } else {
    info(`Total checks: ${stats.totalChecks}`);
    info(`Detections: ${stats.detectionsCount}`);
    const sources = Object.entries(stats.detectionsBySource)
      .map(([source, count]) => `${source} (${count})`)
      .join(", ");
    info(`By source: ${sources}`);
  }
  console.log();
}
