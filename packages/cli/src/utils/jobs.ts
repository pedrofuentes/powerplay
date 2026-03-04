import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { info, success, dim } from "./output.js";
import { logger } from "@powerplay/core";

// ── Job metadata ────────────────────────────────────────────────────────────

export interface JobMetadata {
  id: string;
  command: string;
  args: Record<string, unknown>;
  status: "running" | "completed" | "failed";
  pid?: number;
  logFile: string;
  startedAt: string;
  completedAt?: string;
  error?: string;
}

// ── Job Store ───────────────────────────────────────────────────────────────

const JOBS_DIR = join(homedir(), ".powerplay", "jobs");

export class JobStore {
  private dir: string;

  constructor(dir?: string) {
    this.dir = dir ?? JOBS_DIR;
    mkdirSync(this.dir, { recursive: true });
  }

  private metaPath(id: string): string {
    return join(this.dir, `${id}.json`);
  }

  logPath(id: string): string {
    return join(this.dir, `${id}.log`);
  }

  save(job: JobMetadata): void {
    writeFileSync(this.metaPath(job.id), JSON.stringify(job, null, 2), "utf-8");
  }

  get(id: string): JobMetadata | undefined {
    const path = this.metaPath(id);
    if (!existsSync(path)) return undefined;
    try {
      return JSON.parse(readFileSync(path, "utf-8")) as JobMetadata;
    } catch {
      return undefined;
    }
  }

  list(): JobMetadata[] {
    if (!existsSync(this.dir)) return [];
    const files = readdirSync(this.dir).filter((f) => f.endsWith(".json"));
    const jobs: JobMetadata[] = [];
    for (const file of files) {
      try {
        const content = readFileSync(join(this.dir, file), "utf-8");
        jobs.push(JSON.parse(content) as JobMetadata);
      } catch (err) {
        logger.warn("Skipping corrupt job file", { file, error: String(err) });
      }
    }
    // Sort by startedAt descending
    jobs.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    return jobs;
  }

  delete(id: string): boolean {
    let deleted = false;
    const meta = this.metaPath(id);
    const log = this.logPath(id);
    if (existsSync(meta)) {
      unlinkSync(meta);
      deleted = true;
    }
    if (existsSync(log)) {
      unlinkSync(log);
    }
    return deleted;
  }

  clean(): number {
    const jobs = this.list();
    let removed = 0;
    for (const job of jobs) {
      if (job.status === "completed" || job.status === "failed") {
        this.delete(job.id);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Detect stale "running" jobs whose worker process has died.
   * Marks them as failed and returns the count of stale jobs found.
   */
  detectStaleJobs(): number {
    const jobs = this.list();
    let staleCount = 0;
    for (const job of jobs) {
      if (job.status === "running" && job.pid && !isProcessAlive(job.pid)) {
        job.status = "failed";
        job.error = "Worker process died unexpectedly";
        job.completedAt = new Date().toISOString();
        this.save(job);
        staleCount++;
      }
    }
    return staleCount;
  }
}

// ── Process utilities ───────────────────────────────────────────────────────

/**
 * Check if a process with the given PID is still alive.
 * Cross-platform: uses kill(0) signal probe on all platforms.
 */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ── Delegate to Worker ──────────────────────────────────────────────────────

export async function delegateToWorker(
  command: string,
  args: Record<string, unknown>,
): Promise<void> {
  const store = new JobStore();
  const id = randomUUID().slice(0, 10);
  const logFile = store.logPath(id);

  // Resolve worker script path relative to this file
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);
  const workerScript = join(__dirname, "..", "worker.js");

  const job: JobMetadata = {
    id,
    command,
    args,
    status: "running",
    logFile,
    startedAt: new Date().toISOString(),
  };

  const child = fork(workerScript, [], {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    env: {
      ...process.env,
      POWERPLAY_JOB_ID: id,
      POWERPLAY_JOB_COMMAND: command,
      POWERPLAY_JOB_ARGS: JSON.stringify(args),
      POWERPLAY_JOB_LOG: logFile,
    },
  });

  job.pid = child.pid;
  store.save(job);

  child.unref();
  child.disconnect();

  success(`Job ${id} started in background.`);
  info(`Log: ${logFile}`);
  dim(`Check status: powerplay jobs show ${id}`);
}
