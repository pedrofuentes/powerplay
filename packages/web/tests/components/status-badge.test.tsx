import { describe, it, expect } from "vitest";

import {
  getStatusBadgeInfo,
  memberStatusClasses,
  taskStatusClasses,
  priorityClasses,
  skillLevelClasses,
} from "@/components/status-badge";

describe("getStatusBadgeInfo", () => {
  describe("task variant (default)", () => {
    it("returns correct class for each task status", () => {
      for (const [status, expected] of Object.entries(taskStatusClasses)) {
        const { bgClass } = getStatusBadgeInfo(status);
        expect(bgClass).toBe(expected);
      }
    });

    it("defaults to task variant when no variant specified", () => {
      const { bgClass } = getStatusBadgeInfo("pending");
      expect(bgClass).toBe("bg-gray-500");
    });

    it("returns bg-gray-500 for unknown task status", () => {
      const { bgClass } = getStatusBadgeInfo("unknown_status");
      expect(bgClass).toBe("bg-gray-500");
    });
  });

  describe("member variant", () => {
    it("returns correct class for each member status", () => {
      for (const [status, expected] of Object.entries(memberStatusClasses)) {
        const { bgClass } = getStatusBadgeInfo(status, "member");
        expect(bgClass).toBe(expected);
      }
    });

    it("returns bg-gray-500 for unknown member status", () => {
      const { bgClass } = getStatusBadgeInfo("nonexistent", "member");
      expect(bgClass).toBe("bg-gray-500");
    });
  });

  describe("priority variant", () => {
    it("returns correct class for each priority level", () => {
      for (const [status, expected] of Object.entries(priorityClasses)) {
        const { bgClass } = getStatusBadgeInfo(status, "priority");
        expect(bgClass).toBe(expected);
      }
    });

    it("returns bg-gray-500 for unknown priority", () => {
      const { bgClass } = getStatusBadgeInfo("urgent", "priority");
      expect(bgClass).toBe("bg-gray-500");
    });
  });

  describe("skill variant", () => {
    it("returns correct class for each skill level", () => {
      for (const [status, expected] of Object.entries(skillLevelClasses)) {
        const { bgClass } = getStatusBadgeInfo(status, "skill");
        expect(bgClass).toBe(expected);
      }
    });

    it("returns bg-gray-500 for unknown skill level", () => {
      const { bgClass } = getStatusBadgeInfo("intern", "skill");
      expect(bgClass).toBe("bg-gray-500");
    });
  });

  describe("label formatting", () => {
    it("replaces underscores with spaces", () => {
      const { label } = getStatusBadgeInfo("in_progress");
      expect(label).toBe("in progress");
    });

    it("handles multiple underscores", () => {
      const { label } = getStatusBadgeInfo("a_b_c");
      expect(label).toBe("a b c");
    });

    it("returns status as-is when no underscores", () => {
      const { label } = getStatusBadgeInfo("pending");
      expect(label).toBe("pending");
    });

    it("handles empty string status", () => {
      const { bgClass, label } = getStatusBadgeInfo("");
      expect(bgClass).toBe("bg-gray-500");
      expect(label).toBe("");
    });
  });
});

describe("class map completeness", () => {
  it("taskStatusClasses covers all task lifecycle states", () => {
    const expected = [
      "pending",
      "planned",
      "approved",
      "in_progress",
      "review",
      "completed",
      "rejected",
    ];
    for (const status of expected) {
      expect(taskStatusClasses[status]).toBeDefined();
    }
  });

  it("memberStatusClasses covers standard member statuses", () => {
    const expected = ["idle", "busy", "active", "offline"];
    for (const status of expected) {
      expect(memberStatusClasses[status]).toBeDefined();
    }
  });

  it("priorityClasses covers all priority levels", () => {
    const expected = ["low", "medium", "high", "critical"];
    for (const status of expected) {
      expect(priorityClasses[status]).toBeDefined();
    }
  });

  it("skillLevelClasses covers all skill levels", () => {
    const expected = ["junior", "mid", "senior", "staff", "principal"];
    for (const status of expected) {
      expect(skillLevelClasses[status]).toBeDefined();
    }
  });
});
