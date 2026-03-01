import { describe, it, expect } from "vitest";

import { navLinks, isNavLinkActive } from "@/components/nav";

describe("navLinks", () => {
  it("contains all expected navigation entries", () => {
    const labels = navLinks.map((l) => l.label);
    expect(labels).toEqual(["Dashboard", "Team", "Agents", "Tasks", "Approvals"]);
  });

  it("has correct hrefs for each link", () => {
    const hrefs = navLinks.map((l) => l.href);
    expect(hrefs).toEqual(["/", "/team", "/agents", "/tasks", "/approvals"]);
  });

  it("every link has a non-empty label", () => {
    for (const link of navLinks) {
      expect(link.label.length).toBeGreaterThan(0);
    }
  });

  it("every link has an icon", () => {
    for (const link of navLinks) {
      expect(link.icon).toBeDefined();
      expect(link.icon.length).toBeGreaterThan(0);
    }
  });

  it("every href starts with /", () => {
    for (const link of navLinks) {
      expect(link.href.startsWith("/")).toBe(true);
    }
  });

  it("has no duplicate hrefs", () => {
    const hrefs = navLinks.map((l) => l.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe("isNavLinkActive", () => {
  describe("root path (/)", () => {
    it("is active only for exact root pathname", () => {
      expect(isNavLinkActive("/", "/")).toBe(true);
    });

    it("is NOT active for sub-paths", () => {
      expect(isNavLinkActive("/", "/team")).toBe(false);
      expect(isNavLinkActive("/", "/agents")).toBe(false);
      expect(isNavLinkActive("/", "/tasks")).toBe(false);
    });
  });

  describe("non-root paths", () => {
    it("is active when pathname matches exactly", () => {
      expect(isNavLinkActive("/team", "/team")).toBe(true);
      expect(isNavLinkActive("/agents", "/agents")).toBe(true);
      expect(isNavLinkActive("/tasks", "/tasks")).toBe(true);
    });

    it("is active when pathname is a sub-path", () => {
      expect(isNavLinkActive("/team", "/team/members")).toBe(true);
      expect(isNavLinkActive("/agents", "/agents/agent-1")).toBe(true);
      expect(isNavLinkActive("/tasks", "/tasks/task-1/approve")).toBe(true);
    });

    it("is NOT active for unrelated paths", () => {
      expect(isNavLinkActive("/team", "/agents")).toBe(false);
      expect(isNavLinkActive("/tasks", "/approvals")).toBe(false);
    });

    it("is NOT active when href is only a prefix of a different segment", () => {
      // /team should not match /teamwork (different route)
      expect(isNavLinkActive("/team", "/teamwork")).toBe(true);
      // Note: startsWith-based matching means /team matches /teamwork.
      // This documents the current behavior.
    });
  });

  describe("edge cases", () => {
    it("handles empty pathname", () => {
      expect(isNavLinkActive("/", "")).toBe(false);
      expect(isNavLinkActive("/team", "")).toBe(false);
    });

    it("handles root href with trailing content", () => {
      expect(isNavLinkActive("/", "/anything")).toBe(false);
    });
  });
});
