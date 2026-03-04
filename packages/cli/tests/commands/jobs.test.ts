import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// ── Mock jobs store ─────────────────────────────────────────────────────────

const mockJobs: Array<Record<string, unknown>> = [];
const mockJobStore = {
  list: vi.fn(() => [...mockJobs]),
  get: vi.fn((id: string) => mockJobs.find((j) => j.id === id) ?? undefined),
  delete: vi.fn(() => true),
  clean: vi.fn(() => {
    const count = mockJobs.filter((j) => j.status === "completed" || j.status === "failed").length;
    return count;
  }),
  detectStaleJobs: vi.fn(() => 0),
  logPath: vi.fn((id: string) => `/tmp/powerplay-jobs/${id}.log`),
};

vi.mock("../../src/utils/jobs.js", () => ({
  JobStore: vi.fn(() => mockJobStore),
}));

// ── Mock output ─────────────────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  warn: [],
  info: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
  table: vi.fn(),
}));

// ── Mock fs.readFileSync and existsSync ─────────────────────────────────────

vi.mock("node:fs", async () => {
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  return {
    ...actual,
    readFileSync: vi.fn(() => "line1\nline2\nline3\n"),
    existsSync: vi.fn(() => true),
  };
});

// ── Import after mocks ─────────────────────────────────────────────────────

import { createJobsCommand } from "../../src/commands/jobs.js";

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("jobs command", () => {
  beforeEach(() => {
    clearCaptured();
    mockJobs.length = 0;
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  describe("jobs (list)", () => {
    it("shows info when no jobs", () => {
      const cmd = createJobsCommand();
      cmd.parse(["node", "test"]);

      expect(captured.info.some((i) => i.includes("No background jobs"))).toBe(true);
    });

    it("shows header and table when jobs exist", () => {
      mockJobs.push({
        id: "abc123",
        command: "plan",
        status: "running",
        startedAt: new Date().toISOString(),
      });

      const cmd = createJobsCommand();
      cmd.parse(["node", "test"]);

      expect(captured.header.some((h) => h.includes("Background Jobs"))).toBe(true);
    });
  });

  describe("jobs show", () => {
    it("shows error for nonexistent job", () => {
      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "show", "nonexistent"]);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("shows job details when job exists", () => {
      mockJobs.push({
        id: "abc123",
        command: "plan",
        status: "completed",
        startedAt: "2025-06-01T00:00:00.000Z",
        completedAt: "2025-06-01T00:01:00.000Z",
        logFile: "/tmp/abc123.log",
      });

      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "show", "abc123"]);

      expect(captured.header.some((h) => h.includes("abc123"))).toBe(true);
      expect(captured.info.some((i) => i.includes("plan"))).toBe(true);
    });
  });

  describe("jobs clean", () => {
    it("reports number of removed jobs", () => {
      mockJobs.push(
        { id: "1", status: "completed", startedAt: new Date().toISOString() },
        { id: "2", status: "failed", startedAt: new Date().toISOString() },
      );

      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "clean"]);

      expect(captured.success.some((s) => s.includes("2"))).toBe(true);
    });

    it("reports when nothing to clean", () => {
      mockJobStore.clean.mockReturnValueOnce(0);

      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "clean"]);

      expect(captured.info.some((i) => i.includes("No finished jobs"))).toBe(true);
    });
  });

  describe("jobs watch", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows error for nonexistent job", async () => {
      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "watch", "nonexistent"]);

      // Allow the async action to settle
      await vi.advanceTimersByTimeAsync(0);

      expect(captured.error.some((e) => e.includes("not found"))).toBe(true);
    });

    it("polls until job completes and shows success", async () => {
      mockJobs.push({
        id: "job-1",
        command: "plan",
        status: "running",
        startedAt: "2025-06-01T00:00:00.000Z",
        logFile: "/tmp/job-1.log",
      });

      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "watch", "job-1"]);

      // First poll: still running
      await vi.advanceTimersByTimeAsync(2000);
      expect(captured.error).toHaveLength(0);

      // Update status to completed
      mockJobs[0].status = "completed";
      mockJobs[0].completedAt = "2025-06-01T00:01:00.000Z";

      // Second poll: completed
      await vi.advanceTimersByTimeAsync(2000);

      expect(captured.success.some((s) => s.includes("job-1") && s.includes("completed"))).toBe(
        true,
      );
    });

    it("polls until job fails and shows error", async () => {
      mockJobs.push({
        id: "job-2",
        command: "run",
        status: "running",
        startedAt: "2025-06-01T00:00:00.000Z",
        logFile: "/tmp/job-2.log",
      });

      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "watch", "job-2"]);

      // Update status to failed
      mockJobs[0].status = "failed";
      mockJobs[0].error = "Task execution error";

      // Poll picks up failure
      await vi.advanceTimersByTimeAsync(2000);

      expect(captured.error.some((e) => e.includes("job-2") && e.includes("failed"))).toBe(true);
    });

    it("shows already-completed job immediately", async () => {
      mockJobs.push({
        id: "job-done",
        command: "plan",
        status: "completed",
        startedAt: "2025-06-01T00:00:00.000Z",
        completedAt: "2025-06-01T00:01:00.000Z",
        logFile: "/tmp/job-done.log",
      });

      const cmd = createJobsCommand();
      cmd.parse(["node", "test", "watch", "job-done"]);

      await vi.advanceTimersByTimeAsync(0);

      expect(captured.success.some((s) => s.includes("job-done") && s.includes("completed"))).toBe(
        true,
      );
    });
  });
});
