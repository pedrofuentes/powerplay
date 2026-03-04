import { describe, it, expect, beforeEach } from "vitest";
import { Scratchpad } from "../../src/collaboration/scratchpad.js";

describe("Scratchpad", () => {
  let pad: Scratchpad;

  beforeEach(() => {
    pad = new Scratchpad();
  });

  // ── Write ──────────────────────────────────────────────────────────────

  describe("write", () => {
    it("creates a new section", () => {
      pad.write("api-design", "REST endpoints", "architect");
      const section = pad.read("api-design");
      expect(section).toBeDefined();
      expect(section!.content).toBe("REST endpoints");
      expect(section!.author).toBe("architect");
    });

    it("overwrites an existing section", () => {
      pad.write("api-design", "REST v1", "architect");
      pad.write("api-design", "REST v2", "dev-1");
      const section = pad.read("api-design");
      expect(section!.content).toBe("REST v2");
      expect(section!.author).toBe("dev-1");
    });

    it("increments version on each write", () => {
      pad.write("notes", "v1", "agent-a");
      expect(pad.read("notes")!.version).toBe(1);

      pad.write("notes", "v2", "agent-b");
      expect(pad.read("notes")!.version).toBe(2);

      pad.write("notes", "v3", "agent-c");
      expect(pad.read("notes")!.version).toBe(3);
    });

    it("allows empty content", () => {
      pad.write("empty", "", "agent-a");
      expect(pad.read("empty")!.content).toBe("");
    });
  });

  // ── Read ───────────────────────────────────────────────────────────────

  describe("read", () => {
    it("returns section content with metadata", () => {
      pad.write("design", "Component tree", "frontend-dev");
      const section = pad.read("design");
      expect(section).toBeDefined();
      expect(section!.content).toBe("Component tree");
      expect(section!.author).toBe("frontend-dev");
      expect(section!.version).toBe(1);
      expect(section!.updatedAt).toBeInstanceOf(Date);
    });

    it("returns undefined for non-existent section", () => {
      expect(pad.read("nonexistent")).toBeUndefined();
    });

    it("section names are case-insensitive", () => {
      pad.write("API-Design", "endpoints", "architect");
      expect(pad.read("api-design")).toBeDefined();
      expect(pad.read("API-DESIGN")).toBeDefined();
      expect(pad.read("Api-Design")).toBeDefined();
    });
  });

  // ── Read All ───────────────────────────────────────────────────────────

  describe("readAll", () => {
    it("returns all sections", () => {
      pad.write("design", "Design notes", "architect");
      pad.write("testing", "Test plan", "tester");
      const all = pad.readAll();
      expect(all).toHaveLength(2);
    });

    it("returns empty array when no sections exist", () => {
      expect(pad.readAll()).toHaveLength(0);
    });
  });

  // ── Append ─────────────────────────────────────────────────────────────

  describe("append", () => {
    it("appends to existing section", () => {
      pad.write("notes", "Line 1", "agent-a");
      pad.append("notes", "\nLine 2", "agent-b");
      expect(pad.read("notes")!.content).toBe("Line 1\nLine 2");
    });

    it("creates section if it does not exist", () => {
      pad.append("new-section", "First content", "agent-a");
      expect(pad.read("new-section")).toBeDefined();
      expect(pad.read("new-section")!.content).toBe("First content");
    });

    it("increments version on append", () => {
      pad.write("log", "Entry 1", "agent-a");
      expect(pad.read("log")!.version).toBe(1);
      pad.append("log", "\nEntry 2", "agent-b");
      expect(pad.read("log")!.version).toBe(2);
    });

    it("updates author to last appender", () => {
      pad.write("doc", "Start", "agent-a");
      pad.append("doc", " + more", "agent-b");
      expect(pad.read("doc")!.author).toBe("agent-b");
    });
  });

  // ── List ───────────────────────────────────────────────────────────────

  describe("list", () => {
    it("returns section metadata", () => {
      pad.write("design", "Design notes", "architect");
      pad.write("testing", "Test plan", "tester");
      const list = pad.list();
      expect(list).toHaveLength(2);
      expect(list[0].name).toBeDefined();
      expect(list[0].author).toBeDefined();
      expect(list[0].version).toBeDefined();
      expect(list[0].updatedAt).toBeDefined();
    });

    it("returns empty array when no sections exist", () => {
      expect(pad.list()).toHaveLength(0);
    });
  });

  // ── Concurrent writes ─────────────────────────────────────────────────

  it("concurrent writes use last-write-wins", () => {
    pad.write("shared", "Writer A", "agent-a");
    pad.write("shared", "Writer B", "agent-b");
    expect(pad.read("shared")!.content).toBe("Writer B");
  });

  // ── Limits ─────────────────────────────────────────────────────────────

  it("enforces max section count", () => {
    const limitedPad = new Scratchpad({ maxSections: 3 });
    limitedPad.write("a", "content", "agent-1");
    limitedPad.write("b", "content", "agent-1");
    limitedPad.write("c", "content", "agent-1");
    expect(() => limitedPad.write("d", "content", "agent-1")).toThrow();
  });

  it("updating existing section does not count against limit", () => {
    const limitedPad = new Scratchpad({ maxSections: 2 });
    limitedPad.write("a", "v1", "agent-1");
    limitedPad.write("b", "v1", "agent-1");
    // Overwrite existing section should work
    expect(() => limitedPad.write("a", "v2", "agent-1")).not.toThrow();
  });

  it("enforces max content size per section", () => {
    const limitedPad = new Scratchpad({ maxContentSize: 100 });
    const longContent = "x".repeat(101);
    expect(() => limitedPad.write("big", longContent, "agent-1")).toThrow();
  });

  it("enforces max content size on append", () => {
    const limitedPad = new Scratchpad({ maxContentSize: 10 });
    limitedPad.write("small", "12345", "agent-1");
    expect(() => limitedPad.append("small", "678901", "agent-1")).toThrow();
  });

  // ── Clear ──────────────────────────────────────────────────────────────

  it("clear removes all sections", () => {
    pad.write("a", "content", "agent-1");
    pad.write("b", "content", "agent-1");
    pad.clear();
    expect(pad.list()).toHaveLength(0);
  });
});
