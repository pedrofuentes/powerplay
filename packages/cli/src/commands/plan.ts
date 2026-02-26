import { Command } from "commander";
import {
  loadEffectiveConfig,
  getTeamStore,
  resolveProviderConfig,
  hasProjectConfig,
} from "../utils/config.js";
import {
  header,
  error,
  info,
  warn,
  dim,
  taskStatus as formatTaskStatus,
  table,
} from "../utils/output.js";
import { renderStream } from "../utils/stream-renderer.js";
import { delegateToWorker } from "../utils/jobs.js";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  createProvider,
  type Task,
} from "@powerplay/core";

// ── Plan command ────────────────────────────────────────────────────────────

export function createPlanCommand(): Command {
  return new Command("plan")
    .argument("<objective>", "The objective to plan")
    .description("Ask the manager to decompose an objective into tasks")
    .option("--no-stream", "Disable streaming (wait for full response)")
    .option("--delegate", "Run in background and exit immediately")
    .action(async (objective: string, opts: { stream: boolean; delegate?: boolean }) => {
      try {
        // Resolve provider
        const config = loadEffectiveConfig();
        let providerConfig;
        try {
          providerConfig = resolveProviderConfig(config);
        } catch {
          error(
            "No API key configured. Set ANTHROPIC_API_KEY or run: powerplay config set anthropic-key <key>",
          );
          return;
        }

        // Load active team
        const teamName = config.defaultTeam;
        if (!teamName) {
          if (hasProjectConfig()) {
            error("Project .powerplay.json is missing 'team' field.");
          } else {
            warn("No team configured. Run: powerplay init project");
          }
          return;
        }

        const team = getTeamStore().findByName(teamName);
        if (!team) {
          error(`Team "${teamName}" not found.`);
          return;
        }

        // Background delegation
        if (opts.delegate) {
          await delegateToWorker("plan", { objective, teamName: teamName! });
          return;
        }

        header(`Planning: ${objective}`);
        info(`Team: ${team.name}${config.teamSource === "project" ? " (from .powerplay.json)" : ""}`);
        dim("Asking the manager to decompose the objective into tasks...");
        console.log();

        const taskStore = new TaskStore();
        const sessionStore = new SessionStore();
        const knowledgeStore = new KnowledgeStore();
        const provider = createProvider(providerConfig);
        const orchestrator = new Orchestrator({
          team,
          provider,
          defaultModel: config.defaultModel,
          taskStore,
          sessionStore,
          knowledgeStore,
        });

        if (opts.stream) {
          // Stream the planning process in real-time
          await renderStream(orchestrator.streamPlan(objective));
          console.log();
        } else {
          // Non-streaming: wait for full response
          await orchestrator.plan(objective);
        }

        const tasks = orchestrator.listAllTasks();
        displayPlan(tasks);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function displayPlan(tasks: Task[]): void {
  if (!tasks || tasks.length === 0) {
    warn("The manager returned an empty plan.");
    return;
  }

  header("Task Plan");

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
