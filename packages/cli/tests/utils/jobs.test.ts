import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { JobStore, type JobMetadata } from "../../src/utils/jobs.js";

// ── Test helpers ─────────────────────────────────────────────────────────────

let testDir: string;
let store: JobStore;

beforeEach(() => {
  testDir = mkdtempSync(join(tmpdir(), "powerplay-jobs-test-"));
  store = new JobStore(testDir);
});

afterEach(() => {
  rmSync(testDir, { recursive: true, force: true });
});

function sampleJob(overrides: Partial<JobMetadata> = {}): JobMetadata {
  return {
    id: "abc1234567",
    command: "plan",
    args: { objective: "Build auth" },
    status: "running",
    logFile: join(testDir, "abc1234567.log"),
    startedAt: new Date().toISOString(),
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("JobStore", () => {
  describe("save and get", () => {
    it("saves and retrieves a job", () => {
      const job = sampleJob();
      store.save(job);

      const retrieved = store.get(job.id);
      expect(retrieved).toBeDefined();
      expect(retrieved!.id).toBe(job.id);
      expect(retrieved!.command).toBe("plan");
      expect(retrieved!.status).toBe("running");
    });

    it("returns undefined for nonexistent job", () => {
      const retrieved = store.get("nonexistent");
      expect(retrieved).toBeUndefined();
    });

    it("overwrites existing job on save", () => {
      const job = sampleJob();
      store.save(job);

      job.status = "completed";
      job.completedAt = new Date().toISOString();
      store.save(job);

      const retrieved = store.get(job.id);
      expect(retrieved!.status).toBe("completed");
      expect(retrieved!.completedAt).toBeDefined();
    });
  });

  describe("list", () => {
    it("returns empty array when no jobs", () => {
      const jobs = store.list();
      expect(jobs).toEqual([]);
    });

    it("lists all saved jobs", () => {
      store.save(sampleJob({ id: "job-1", startedAt: "2025-01-01T00:00:00.000Z" }));
      store.save(sampleJob({ id: "job-2", startedAt: "2025-01-02T00:00:00.000Z" }));

      const jobs = store.list();
      expect(jobs).toHaveLength(2);
    });

    it("sorts by startedAt descending", () => {
      store.save(sampleJob({ id: "older", startedAt: "2025-01-01T00:00:00.000Z" }));
      store.save(sampleJob({ id: "newer", startedAt: "2025-01-02T00:00:00.000Z" }));

      const jobs = store.list();
      expect(jobs[0].id).toBe("newer");
      expect(jobs[1].id).toBe("older");
    });
  });

  describe("delete", () => {
    it("deletes a job and its log file", () => {
      const job = sampleJob();
      store.save(job);
      writeFileSync(job.logFile, "test log output");

      const result = store.delete(job.id);
      expect(result).toBe(true);
      expect(store.get(job.id)).toBeUndefined();
      expect(existsSync(job.logFile)).toBe(false);
    });

    it("returns false for nonexistent job", () => {
      const result = store.delete("nonexistent");
      expect(result).toBe(false);
    });
  });

  describe("clean", () => {
    it("removes completed and failed jobs", () => {
      store.save(sampleJob({ id: "running-1", status: "running" }));
      store.save(sampleJob({ id: "completed-1", status: "completed" }));
      store.save(sampleJob({ id: "failed-1", status: "failed" }));

      const removed = store.clean();
      expect(removed).toBe(2);

      const remaining = store.list();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].id).toBe("running-1");
    });

    it("returns 0 when nothing to clean", () => {
      store.save(sampleJob({ id: "running-1", status: "running" }));
      const removed = store.clean();
      expect(removed).toBe(0);
    });
  });

  describe("logPath", () => {
    it("returns path in jobs directory", () => {
      const path = store.logPath("test-id");
      expect(path).toBe(join(testDir, "test-id.log"));
    });
  });
});
