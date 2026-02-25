import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SessionStore } from "../../src/persistence/sessions.js";
import type { PersistedSession } from "../../src/persistence/sessions.js";
import type { ConversationMessage } from "../../src/engine/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = join(__dirname, "..", "..", ".tmp");

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeMessage(
  overrides: Partial<ConversationMessage> = {},
): ConversationMessage {
  return {
    role: overrides.role ?? "user",
    content: overrides.content ?? "Hello",
  };
}

function makeSession(
  overrides: Partial<PersistedSession> = {},
): PersistedSession {
  return {
    id: overrides.id ?? "session-1",
    agentId: overrides.agentId ?? "agent-1",
    teamId: overrides.teamId ?? "team-1",
    messages: overrides.messages ?? [makeMessage()],
    summary: overrides.summary,
    totalTokensEstimate: overrides.totalTokensEstimate,
    status: overrides.status ?? "active",
    createdAt: overrides.createdAt ?? new Date("2025-06-01T10:00:00.000Z"),
    updatedAt: overrides.updatedAt ?? new Date("2025-06-01T12:00:00.000Z"),
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("SessionStore", () => {
  let tmpDir: string;
  let store: SessionStore;

  beforeEach(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
    tmpDir = mkdtempSync(join(TMP_ROOT, "sessions-"));
    store = new SessionStore(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── save & get ───────────────────────────────────────────────────────

  describe("save & get", () => {
    it("saves and retrieves a session", () => {
      const session = makeSession();
      store.save(session);

      const retrieved = store.get("session-1");
      expect(retrieved).not.toBeNull();
      expect(retrieved!.id).toBe("session-1");
      expect(retrieved!.agentId).toBe("agent-1");
      expect(retrieved!.teamId).toBe("team-1");
      expect(retrieved!.status).toBe("active");
    });

    it("returns null for non-existent session", () => {
      expect(store.get("nonexistent")).toBeNull();
    });

    it("overwrites session on re-save", () => {
      const session = makeSession({ status: "active" });
      store.save(session);

      const updated = makeSession({
        status: "completed",
        updatedAt: new Date("2025-06-02T10:00:00.000Z"),
      });
      store.save(updated);

      const retrieved = store.get("session-1");
      expect(retrieved!.status).toBe("completed");
    });

    it("preserves messages in session", () => {
      const messages: ConversationMessage[] = [
        makeMessage({ role: "user", content: "Hello" }),
        makeMessage({ role: "assistant", content: "Hi there!" }),
      ];
      const session = makeSession({ messages });
      store.save(session);

      const retrieved = store.get("session-1");
      expect(retrieved!.messages).toHaveLength(2);
      expect(retrieved!.messages[0].role).toBe("user");
      expect(retrieved!.messages[0].content).toBe("Hello");
      expect(retrieved!.messages[1].role).toBe("assistant");
      expect(retrieved!.messages[1].content).toBe("Hi there!");
    });
  });

  // ── summary and totalTokensEstimate ─────────────────────────────────

  describe("summary and totalTokensEstimate", () => {
    it("persists summary field", () => {
      const session = makeSession({
        summary: "[CONVERSATION SUMMARY]\nUser discussed auth implementation.",
      });
      store.save(session);

      const retrieved = store.get("session-1");
      expect(retrieved!.summary).toBe(
        "[CONVERSATION SUMMARY]\nUser discussed auth implementation.",
      );
    });

    it("persists totalTokensEstimate field", () => {
      const session = makeSession({ totalTokensEstimate: 45_000 });
      store.save(session);

      const retrieved = store.get("session-1");
      expect(retrieved!.totalTokensEstimate).toBe(45_000);
    });

    it("handles undefined summary and totalTokensEstimate", () => {
      const session = makeSession();
      store.save(session);

      const retrieved = store.get("session-1");
      expect(retrieved!.summary).toBeUndefined();
      expect(retrieved!.totalTokensEstimate).toBeUndefined();
    });
  });

  // ── list ─────────────────────────────────────────────────────────────

  describe("list", () => {
    it("lists all sessions", () => {
      store.save(makeSession({ id: "s1" }));
      store.save(makeSession({ id: "s2" }));
      store.save(makeSession({ id: "s3" }));

      const sessions = store.list();
      expect(sessions).toHaveLength(3);
    });

    it("returns empty array when no sessions", () => {
      expect(store.list()).toEqual([]);
    });
  });

  // ── listByTeam ───────────────────────────────────────────────────────

  describe("listByTeam", () => {
    it("filters sessions by teamId", () => {
      store.save(makeSession({ id: "s1", teamId: "team-a" }));
      store.save(makeSession({ id: "s2", teamId: "team-b" }));
      store.save(makeSession({ id: "s3", teamId: "team-a" }));

      const teamA = store.listByTeam("team-a");
      expect(teamA).toHaveLength(2);
      expect(teamA.every((s) => s.teamId === "team-a")).toBe(true);
    });

    it("returns empty array when no sessions match", () => {
      store.save(makeSession({ id: "s1", teamId: "team-a" }));
      expect(store.listByTeam("team-z")).toEqual([]);
    });
  });

  // ── listByAgent ──────────────────────────────────────────────────────

  describe("listByAgent", () => {
    it("filters sessions by agentId", () => {
      store.save(makeSession({ id: "s1", agentId: "agent-x" }));
      store.save(makeSession({ id: "s2", agentId: "agent-y" }));
      store.save(makeSession({ id: "s3", agentId: "agent-x" }));

      const agentX = store.listByAgent("agent-x");
      expect(agentX).toHaveLength(2);
      expect(agentX.every((s) => s.agentId === "agent-x")).toBe(true);
    });

    it("returns empty array when no sessions match", () => {
      store.save(makeSession({ id: "s1", agentId: "agent-x" }));
      expect(store.listByAgent("agent-z")).toEqual([]);
    });
  });

  // ── delete ───────────────────────────────────────────────────────────

  describe("delete", () => {
    it("deletes a session and returns true", () => {
      store.save(makeSession({ id: "s1" }));
      expect(store.delete("s1")).toBe(true);
      expect(store.get("s1")).toBeNull();
    });

    it("returns false when deleting non-existent session", () => {
      expect(store.delete("nonexistent")).toBe(false);
    });
  });

  // ── clear ────────────────────────────────────────────────────────────

  describe("clear", () => {
    it("removes all sessions", () => {
      store.save(makeSession({ id: "s1" }));
      store.save(makeSession({ id: "s2" }));

      store.clear();
      expect(store.list()).toEqual([]);
    });

    it("does nothing on empty store", () => {
      store.clear();
      expect(store.list()).toEqual([]);
    });
  });

  // ── persistence across instances ─────────────────────────────────────

  describe("persistence", () => {
    it("data survives across store instances", () => {
      store.save(makeSession({ id: "s1", status: "active" }));

      const store2 = new SessionStore(tmpDir);
      const session = store2.get("s1");
      expect(session).not.toBeNull();
      expect(session!.status).toBe("active");
    });

    it("multiple sessions persist across instances", () => {
      store.save(makeSession({ id: "s1", teamId: "team-a", agentId: "agent-1" }));
      store.save(makeSession({ id: "s2", teamId: "team-a", agentId: "agent-2" }));
      store.save(makeSession({ id: "s3", teamId: "team-b", agentId: "agent-1" }));

      const store2 = new SessionStore(tmpDir);
      expect(store2.list()).toHaveLength(3);
      expect(store2.listByTeam("team-a")).toHaveLength(2);
      expect(store2.listByAgent("agent-1")).toHaveLength(2);
    });
  });

  // ── session status values ────────────────────────────────────────────

  describe("status values", () => {
    it.each(["active", "paused", "completed", "aborted"] as const)(
      "handles %s status",
      (status) => {
        store.save(makeSession({ id: `s-${status}`, status }));
        const retrieved = store.get(`s-${status}`);
        expect(retrieved!.status).toBe(status);
      },
    );
  });
});
