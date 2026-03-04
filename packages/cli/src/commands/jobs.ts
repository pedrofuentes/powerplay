import { Command } from "commander";
import { readFileSync, existsSync } from "node:fs";
import { header, error, info, warn, dim, success, table } from "../utils/output.js";
import { JobStore } from "../utils/jobs.js";
import chalk from "chalk";

// ── Jobs command ────────────────────────────────────────────────────────────

export function createJobsCommand(): Command {
  const jobs = new Command("jobs").description("Manage background jobs");

  // Default action: list
  jobs.action(() => {
    listJobs();
  });

  // Subcommands
  jobs
    .command("list")
    .description("List all background jobs")
    .action(() => {
      listJobs();
    });

  jobs
    .command("show <id>")
    .description("Show job details and recent log output")
    .action((id: string) => {
      showJob(id);
    });

  jobs
    .command("watch <id>")
    .description("Watch a job until it completes or fails")
    .action(async (id: string) => {
      await watchJob(id);
    });

  jobs
    .command("clean")
    .description("Remove completed and failed jobs")
    .action(() => {
      cleanJobs();
    });

  return jobs;
}

// ── Handlers ────────────────────────────────────────────────────────────────

function listJobs(): void {
  const store = new JobStore();

  // Auto-detect stale jobs (dead worker PIDs)
  const staleCount = store.detectStaleJobs();
  if (staleCount > 0) {
    warn(`Detected ${staleCount} stale job(s) with dead worker processes — marked as failed.`);
  }

  const jobs = store.list();

  if (jobs.length === 0) {
    info("No background jobs.");
    return;
  }

  header("Background Jobs");

  const headers = ["ID", "Command", "Status", "Started", "Duration"];
  const rows = jobs.map((job) => {
    const started = new Date(job.startedAt);
    const elapsed = job.completedAt
      ? formatDuration(new Date(job.completedAt).getTime() - started.getTime())
      : formatDuration(Date.now() - started.getTime());

    return [job.id, job.command, formatStatus(job.status), formatTime(started), elapsed];
  });

  table(headers, rows);
}

function showJob(id: string): void {
  const store = new JobStore();
  const job = store.get(id);

  if (!job) {
    error(`Job "${id}" not found.`);
    return;
  }

  header(`Job ${job.id}`);
  info(`Command: ${job.command}`);
  info(`Status: ${formatStatus(job.status)}`);
  info(`Started: ${job.startedAt}`);

  if (job.completedAt) {
    info(`Completed: ${job.completedAt}`);
  }
  if (job.pid) {
    dim(`PID: ${job.pid}`);
  }
  if (job.error) {
    error(`Error: ${job.error}`);
  }

  console.log();

  // Show last 30 lines of log
  if (existsSync(job.logFile)) {
    dim(`Log file: ${job.logFile}`);
    dim("─".repeat(60));
    try {
      const content = readFileSync(job.logFile, "utf-8");
      const lines = content.split("\n");
      const tail = lines.slice(-30);
      for (const line of tail) {
        console.log(line);
      }
    } catch {
      warn("Could not read log file.");
    }
  } else {
    dim("No log file found.");
  }
}

function cleanJobs(): void {
  const store = new JobStore();
  const removed = store.clean();

  if (removed > 0) {
    success(`Removed ${removed} finished job(s).`);
  } else {
    info("No finished jobs to clean.");
  }
}

const WATCH_POLL_MS = 2000;

async function watchJob(id: string): Promise<void> {
  const store = new JobStore();
  const job = store.get(id);

  if (!job) {
    error(`Job "${id}" not found.`);
    return;
  }

  // If already finished, report immediately
  if (job.status === "completed") {
    success(`✓ Job ${id} completed`);
    return;
  }
  if (job.status === "failed") {
    error(`✗ Job ${id} failed${job.error ? `: ${job.error}` : ""}`);
    return;
  }

  dim(`Watching job ${id}… (Ctrl+C to stop)`);

  return new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const current = store.get(id);
      if (!current || current.status === "completed") {
        clearInterval(timer);
        success(`✓ Job ${id} completed`);
        resolve();
        return;
      }
      if (current.status === "failed") {
        clearInterval(timer);
        error(`✗ Job ${id} failed${current.error ? `: ${current.error}` : ""}`);
        resolve();
        return;
      }
    }, WATCH_POLL_MS);
  });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function formatStatus(status: string): string {
  switch (status) {
    case "running":
      return chalk.yellow("running");
    case "completed":
      return chalk.green("completed");
    case "failed":
      return chalk.red("failed");
    default:
      return status;
  }
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDuration(ms: number): string {
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remainSecs = secs % 60;
  if (mins < 60) return `${mins}m ${remainSecs}s`;
  const hours = Math.floor(mins / 60);
  const remainMins = mins % 60;
  return `${hours}h ${remainMins}m`;
}
