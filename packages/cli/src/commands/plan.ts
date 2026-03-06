import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, unlinkSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { loadEffectiveConfig } from "../utils/config.js";
import { resolveActiveTeam, resolveProviderOrWarn } from "../utils/resolve.js";
import { resolveAgentDisplay } from "../utils/agent-resolver.js";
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
import { delegateToWorker, JobStore, isProcessAlive } from "../utils/jobs.js";
import { checkDirectoryTrust } from "../utils/trust.js";
import {
  Orchestrator,
  TaskStore,
  SessionStore,
  KnowledgeStore,
  DirectiveStore,
  createProvider,
  SecurityManager,
  getDefaultSecurityPolicy,
  type Task,
  type TeamConfig,
} from "@powerplay/core";

// ── Input Helpers ───────────────────────────────────────────────────────────

/**
 * Read multi-line input from terminal. Ends on empty line (press Enter twice).
 */
async function readMultiLineInput(): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  info("Enter your objective (press Enter twice to submit):");
  console.log();

  const lines: string[] = [];
  try {
    for await (const line of rl) {
      if (line === "") break;
      lines.push(line);
    }
  } finally {
    rl.close();
  }

  return lines.join("\n").trim();
}

/**
 * Open $EDITOR (or platform default) to compose the objective.
 */
function readFromEditor(): string {
  const tmpFile = join(tmpdir(), `powerplay-plan-${Date.now()}.txt`);
  writeFileSync(tmpFile, "");

  const editorCmd =
    process.env["EDITOR"] ||
    process.env["VISUAL"] ||
    (process.platform === "win32" ? "notepad" : "vi");

  info(`Opening editor: ${editorCmd}`);

  spawnSync(editorCmd, [tmpFile], { stdio: "inherit" });

  let content = "";
  try {
    content = readFileSync(tmpFile, "utf-8").trim();
  } finally {
    try {
      unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup errors
    }
  }

  return content;
}

// ── Plan command ────────────────────────────────────────────────────────────

export function createPlanCommand(): Command {
  return new Command("plan")
    .argument("[objective]", "The objective to plan (prompts if omitted)")
    .description("Ask the manager to decompose an objective into tasks")
    .option("--no-stream", "Disable streaming (wait for full response)")
    .option("-e, --editor", "Open text editor for objective input")
    .option("--fresh", "Clear existing tasks before planning")
    .option("--delegate", "Run in background and exit immediately")
    .action(
      async (
        objective: string | undefined,
        opts: { stream: boolean; delegate?: boolean; editor?: boolean; fresh?: boolean },
      ) => {
        try {
          // Resolve objective from interactive input if not provided inline
          if (!objective) {
            if (opts.editor) {
              objective = readFromEditor();
            } else {
              objective = await readMultiLineInput();
            }

            if (!objective) {
              error("No objective provided. Nothing to plan.");
              return;
            }
          }

          const config = loadEffectiveConfig();
          const providerConfig = resolveProviderOrWarn(config);
          if (!providerConfig) return;

          const team = resolveActiveTeam(config, { useProjectConfig: true });
          if (!team) return;

          // Background delegation
          if (opts.delegate) {
            await delegateToWorker("plan", { objective, teamName: config.defaultTeam! });
            return;
          }

          header(`Planning: ${objective}`);
          info(
            `Team: ${team.name}${config.teamSource === "project" ? " (from .powerplay.json)" : ""}`,
          );

          // Warn if another plan or run job is active for this team
          const jobStore = new JobStore();
          jobStore.detectStaleJobs();
          const activeJob = jobStore
            .list()
            .find(
              (j) =>
                j.status === "running" &&
                (j.command === "plan" || j.command === "run") &&
                (j.args as Record<string, unknown>).teamName === config.defaultTeam &&
                j.pid != null &&
                isProcessAlive(j.pid),
            );
          if (activeJob) {
            warn(
              `A background ${activeJob.command} job is running for team "${team.name}" (job ${activeJob.id}). Planning concurrently may cause conflicts.`,
            );
          }

          dim("Asking the manager to decompose the objective into tasks...");
          console.log();

          const taskStore = new TaskStore();

          if (opts.fresh) {
            taskStore.clearByTeam(team.id);
            dim("Cleared existing tasks for a fresh plan.");
          }

          // Check directory trust
          let trustMode: "full" | "read-only" = "full";
          if (!config.devMode) {
            const trustResult = await checkDirectoryTrust(process.cwd());
            if (!trustResult.trusted) {
              error("Directory not trusted. Use 'powerplay security trust <path>' to trust it.");
              return;
            }
            trustMode = trustResult.mode ?? "full";
          }

          // Security setup
          const defaultPolicy = getDefaultSecurityPolicy();
          const securityPolicy = config.security ?? defaultPolicy;
          let workingDirectory = process.cwd();
          if (config.devMode) {
            const sandboxPath = config.sandboxPath
              ? resolve(config.sandboxPath)
              : resolve(process.cwd(), "sandbox");
            if (!existsSync(sandboxPath)) {
              mkdirSync(sandboxPath, { recursive: true });
            }
            workingDirectory = sandboxPath;
          }
          const policyWithCwd = {
            ...securityPolicy,
            fileSystemPolicy: {
              ...securityPolicy.fileSystemPolicy,
              workingDirectory,
            },
          };
          const securityManager = new SecurityManager({ policy: policyWithCwd });

          const sessionStore = new SessionStore();
          const knowledgeStore = new KnowledgeStore();
          const directiveStore = new DirectiveStore();
          const provider = createProvider(providerConfig);
          const orchestrator = new Orchestrator({
            team,
            provider,
            defaultModel: config.defaultModel,
            taskStore,
            sessionStore,
            knowledgeStore,
            directiveStore,
            securityManager,
            workingDirectory,
            trustMode,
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
          displayPlan(tasks, team);
        } catch (err) {
          error(err instanceof Error ? err.message : String(err));
        }
      },
    );
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function displayPlan(tasks: Task[], team: TeamConfig): void {
  if (!tasks || tasks.length === 0) {
    warn("The manager returned an empty plan.");
    return;
  }

  header("Task Plan");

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
