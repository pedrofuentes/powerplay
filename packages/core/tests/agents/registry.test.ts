import { describe, it, expect, beforeEach } from "vitest";
import { ZodError } from "zod";
import { AgentRegistry } from "../../src/agents/registry.js";
import type { AgentDefinition } from "../../src/agents/types.js";

/** Helper: builds a valid AgentDefinition input (without id, so the registry can auto-generate one). */
function makeAgent(
  overrides: Partial<AgentDefinition> = {},
): Omit<AgentDefinition, "id"> & { id?: string } {
  return {
    name: "test-agent",
    role: {
      id: "role-dev",
      title: "Developer",
      domain: "engineering",
      responsibilities: ["write code", "review PRs"],
      systemPrompt: "You are a developer agent.",
    },
    skills: [
      { name: "typescript", level: "senior", description: "TypeScript expertise" },
    ],
    personality: "Helpful and thorough",
    tools: ["read_file", "write_file"],
    model: "claude-sonnet" as const,
    ...overrides,
  };
}

describe("AgentRegistry", () => {
  let registry: AgentRegistry;

  beforeEach(() => {
    registry = new AgentRegistry();
  });

  // ── Adding agents ────────────────────────────────────────────────────

  describe("add", () => {
    it("adds a valid agent and returns it with an auto-generated id", () => {
      const agent = registry.add(makeAgent());
      expect(agent.id).toBeDefined();
      expect(agent.id.length).toBeGreaterThan(0);
      expect(agent.name).toBe("test-agent");
      expect(registry.size).toBe(1);
    });

    it("uses the provided id when one is given", () => {
      const agent = registry.add(makeAgent({ id: "custom-id" }));
      expect(agent.id).toBe("custom-id");
    });

    it("rejects adding an agent with a duplicate id", () => {
      registry.add(makeAgent({ id: "dup-id" }));
      expect(() => registry.add(makeAgent({ id: "dup-id" }))).toThrow(
        'Agent with id "dup-id" already exists',
      );
    });

    it("allows adding multiple agents with different auto-generated ids", () => {
      const a1 = registry.add(makeAgent());
      const a2 = registry.add(makeAgent({ name: "agent-two" }));
      expect(a1.id).not.toBe(a2.id);
      expect(registry.size).toBe(2);
    });
  });

  // ── Getting agents ───────────────────────────────────────────────────

  describe("get", () => {
    it("returns the agent when found", () => {
      registry.add(makeAgent({ id: "found-id" }));
      const agent = registry.get("found-id");
      expect(agent).toBeDefined();
      expect(agent!.id).toBe("found-id");
    });

    it("returns undefined when not found", () => {
      expect(registry.get("nonexistent")).toBeUndefined();
    });
  });

  describe("getOrThrow", () => {
    it("returns the agent when found", () => {
      registry.add(makeAgent({ id: "exists" }));
      const agent = registry.getOrThrow("exists");
      expect(agent.id).toBe("exists");
    });

    it("throws when the agent is not found", () => {
      expect(() => registry.getOrThrow("missing")).toThrow(
        'Agent "missing" not found',
      );
    });
  });

  // ── Listing agents ───────────────────────────────────────────────────

  describe("list", () => {
    it("returns an empty array when the registry is empty", () => {
      expect(registry.list()).toEqual([]);
    });

    it("returns all agents in the registry", () => {
      registry.add(makeAgent({ id: "a1" }));
      registry.add(makeAgent({ id: "a2", name: "agent-two" }));
      registry.add(makeAgent({ id: "a3", name: "agent-three" }));
      const all = registry.list();
      expect(all).toHaveLength(3);
      const ids = all.map((a) => a.id);
      expect(ids).toContain("a1");
      expect(ids).toContain("a2");
      expect(ids).toContain("a3");
    });
  });

  // ── Finding agents ───────────────────────────────────────────────────

  describe("findByRole", () => {
    it("returns agents matching the role id", () => {
      registry.add(makeAgent({ id: "a1" }));
      registry.add(
        makeAgent({
          id: "a2",
          role: {
            id: "role-qa",
            title: "QA Engineer",
            domain: "quality",
            responsibilities: ["test"],
            systemPrompt: "You are a QA agent.",
          },
        }),
      );
      expect(registry.findByRole("role-dev")).toHaveLength(1);
      expect(registry.findByRole("role-qa")).toHaveLength(1);
      expect(registry.findByRole("role-nonexistent")).toHaveLength(0);
    });
  });

  describe("findByDomain", () => {
    it("returns agents matching the domain", () => {
      registry.add(makeAgent({ id: "a1" }));
      registry.add(
        makeAgent({
          id: "a2",
          role: {
            id: "role-design",
            title: "Designer",
            domain: "design",
            responsibilities: ["mockups"],
            systemPrompt: "You are a design agent.",
          },
        }),
      );
      expect(registry.findByDomain("engineering")).toHaveLength(1);
      expect(registry.findByDomain("design")).toHaveLength(1);
      expect(registry.findByDomain("marketing")).toHaveLength(0);
    });
  });

  describe("findBySkill", () => {
    it("returns agents that possess the given skill", () => {
      registry.add(makeAgent({ id: "a1" }));
      registry.add(
        makeAgent({
          id: "a2",
          skills: [
            { name: "python", level: "mid", description: "Python scripting" },
          ],
        }),
      );
      registry.add(
        makeAgent({
          id: "a3",
          skills: [
            { name: "typescript", level: "junior", description: "TS basics" },
            { name: "python", level: "senior", description: "Python expert" },
          ],
        }),
      );
      expect(registry.findBySkill("typescript")).toHaveLength(2); // a1, a3
      expect(registry.findBySkill("python")).toHaveLength(2); // a2, a3
      expect(registry.findBySkill("rust")).toHaveLength(0);
    });
  });

  describe("findByCategory", () => {
    it("returns agents matching the category", () => {
      registry.add(makeAgent({ id: "eng1" }));
      registry.add(
        makeAgent({
          id: "res1",
          role: {
            id: "researcher",
            title: "Researcher",
            domain: "research",
            category: "research",
            responsibilities: ["research"],
            systemPrompt: "You are a researcher.",
          },
        }),
      );
      expect(registry.findByCategory("engineering")).toHaveLength(1);
      expect(registry.findByCategory("research")).toHaveLength(1);
      expect(registry.findByCategory("marketing")).toHaveLength(0);
    });
  });

  // ── Updating agents ──────────────────────────────────────────────────

  describe("update", () => {
    it("updates an existing agent and returns the updated version", () => {
      registry.add(makeAgent({ id: "upd" }));
      const updated = registry.update("upd", { name: "updated-agent" });
      expect(updated.name).toBe("updated-agent");
      expect(updated.id).toBe("upd");
      // Confirm it is persisted
      expect(registry.get("upd")!.name).toBe("updated-agent");
    });

    it("allows updating the model", () => {
      registry.add(makeAgent({ id: "upd2" }));
      const updated = registry.update("upd2", { model: "claude-opus" });
      expect(updated.model).toBe("claude-opus");
    });

    it("allows updating temperature", () => {
      registry.add(makeAgent({ id: "upd3" }));
      const updated = registry.update("upd3", { temperature: 1.5 });
      expect(updated.temperature).toBe(1.5);
    });

    it("throws when updating a non-existent agent", () => {
      expect(() => registry.update("ghost", { name: "nope" })).toThrow(
        'Agent "ghost" not found',
      );
    });

    it("validates the merged result (rejects invalid updates)", () => {
      registry.add(makeAgent({ id: "upd4" }));
      expect(() => registry.update("upd4", { name: "" })).toThrow(ZodError);
    });
  });

  // ── Removing agents ──────────────────────────────────────────────────

  describe("remove", () => {
    it("returns true when an existing agent is removed", () => {
      registry.add(makeAgent({ id: "rem" }));
      expect(registry.remove("rem")).toBe(true);
      expect(registry.size).toBe(0);
    });

    it("returns false when trying to remove a non-existent agent", () => {
      expect(registry.remove("nope")).toBe(false);
    });

    it("makes the agent no longer retrievable", () => {
      registry.add(makeAgent({ id: "rem2" }));
      registry.remove("rem2");
      expect(registry.get("rem2")).toBeUndefined();
    });
  });

  // ── Clearing registry ────────────────────────────────────────────────

  describe("clear", () => {
    it("removes all agents from the registry", () => {
      registry.add(makeAgent({ id: "c1" }));
      registry.add(makeAgent({ id: "c2" }));
      registry.add(makeAgent({ id: "c3" }));
      expect(registry.size).toBe(3);
      registry.clear();
      expect(registry.size).toBe(0);
      expect(registry.list()).toEqual([]);
    });
  });

  // ── Size property ────────────────────────────────────────────────────

  describe("size", () => {
    it("returns 0 for an empty registry", () => {
      expect(registry.size).toBe(0);
    });

    it("tracks additions", () => {
      registry.add(makeAgent({ id: "s1" }));
      expect(registry.size).toBe(1);
      registry.add(makeAgent({ id: "s2" }));
      expect(registry.size).toBe(2);
    });

    it("tracks removals", () => {
      registry.add(makeAgent({ id: "s3" }));
      registry.add(makeAgent({ id: "s4" }));
      registry.remove("s3");
      expect(registry.size).toBe(1);
    });
  });

  // ── Validation errors ────────────────────────────────────────────────

  describe("validation", () => {
    it("rejects an agent with missing required name", () => {
      expect(() =>
        registry.add(makeAgent({ name: undefined as unknown as string })),
      ).toThrow(ZodError);
    });

    it("rejects an agent with an empty name", () => {
      expect(() => registry.add(makeAgent({ name: "" }))).toThrow(ZodError);
    });

    it("rejects an agent with an empty model string", () => {
      expect(() =>
        registry.add(makeAgent({ model: "" })),
      ).toThrow(ZodError);
    });

    it("rejects an agent with an invalid skill level", () => {
      expect(() =>
        registry.add(
          makeAgent({
            skills: [
              {
                name: "ts",
                level: "wizard" as unknown as "senior",
                description: "magic",
              },
            ],
          }),
        ),
      ).toThrow(ZodError);
    });

    it("rejects temperature below 0", () => {
      expect(() => registry.add(makeAgent({ temperature: -0.1 }))).toThrow(
        ZodError,
      );
    });

    it("rejects temperature above 2", () => {
      expect(() => registry.add(makeAgent({ temperature: 2.1 }))).toThrow(
        ZodError,
      );
    });

    it("rejects a role with an empty id", () => {
      expect(() =>
        registry.add(
          makeAgent({
            role: {
              id: "",
              title: "Dev",
              domain: "eng",
              responsibilities: [],
              systemPrompt: "prompt",
            },
          }),
        ),
      ).toThrow(ZodError);
    });

    it("rejects a role with an empty title", () => {
      expect(() =>
        registry.add(
          makeAgent({
            role: {
              id: "r",
              title: "",
              domain: "eng",
              responsibilities: [],
              systemPrompt: "prompt",
            },
          }),
        ),
      ).toThrow(ZodError);
    });

    it("rejects a role with an empty domain", () => {
      expect(() =>
        registry.add(
          makeAgent({
            role: {
              id: "r",
              title: "Dev",
              domain: "",
              responsibilities: [],
              systemPrompt: "prompt",
            },
          }),
        ),
      ).toThrow(ZodError);
    });

    it("rejects a skill with an empty name", () => {
      expect(() =>
        registry.add(
          makeAgent({
            skills: [{ name: "", level: "senior", description: "desc" }],
          }),
        ),
      ).toThrow(ZodError);
    });

    it("rejects invalid types for tools (not an array)", () => {
      expect(() =>
        registry.add(makeAgent({ tools: "read_file" as unknown as string[] })),
      ).toThrow(ZodError);
    });
  });

  // ── Edge cases ───────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("handles special characters in agent names", () => {
      const agent = registry.add(
        makeAgent({ id: "special", name: "agent-@#$%^&*()_+=[]{}|\\:\"'<>,./?" }),
      );
      expect(agent.name).toBe("agent-@#$%^&*()_+=[]{}|\\:\"'<>,./?" );
    });

    it("handles very long strings", () => {
      const longName = "a".repeat(10_000);
      const agent = registry.add(makeAgent({ id: "long", name: longName }));
      expect(agent.name).toBe(longName);
      expect(agent.name.length).toBe(10_000);
    });

    it("accepts temperature at boundary 0", () => {
      const agent = registry.add(makeAgent({ id: "t0", temperature: 0 }));
      expect(agent.temperature).toBe(0);
    });

    it("accepts temperature at boundary 2", () => {
      const agent = registry.add(makeAgent({ id: "t2", temperature: 2 }));
      expect(agent.temperature).toBe(2);
    });

    it("accepts temperature as undefined (optional)", () => {
      const agent = registry.add(makeAgent({ id: "topt" }));
      expect(agent.temperature).toBeUndefined();
    });

    it("handles empty arrays for responsibilities, skills, and tools", () => {
      const agent = registry.add(
        makeAgent({
          id: "empty-arrays",
          role: {
            id: "role-empty",
            title: "Empty",
            domain: "test",
            responsibilities: [],
            systemPrompt: "prompt",
          },
          skills: [],
          tools: [],
        }),
      );
      expect(agent.role.responsibilities).toEqual([]);
      expect(agent.skills).toEqual([]);
      expect(agent.tools).toEqual([]);
    });

    it("handles all valid skill levels", () => {
      const levels = ["junior", "mid", "senior", "staff", "principal"] as const;
      for (const level of levels) {
        const agent = registry.add(
          makeAgent({
            id: `level-${level}`,
            skills: [{ name: "test", level, description: `${level} level` }],
          }),
        );
        expect(agent.skills[0].level).toBe(level);
      }
    });

    it("handles both valid model values", () => {
      const a1 = registry.add(makeAgent({ id: "m1", model: "claude-sonnet" }));
      const a2 = registry.add(makeAgent({ id: "m2", model: "claude-opus" }));
      expect(a1.model).toBe("claude-sonnet");
      expect(a2.model).toBe("claude-opus");
    });

    it("preserves data integrity after multiple operations", () => {
      registry.add(makeAgent({ id: "op1", name: "first" }));
      registry.add(makeAgent({ id: "op2", name: "second" }));
      registry.update("op1", { name: "first-updated" });
      registry.remove("op2");
      registry.add(makeAgent({ id: "op3", name: "third" }));

      expect(registry.size).toBe(2);
      expect(registry.get("op1")!.name).toBe("first-updated");
      expect(registry.get("op2")).toBeUndefined();
      expect(registry.get("op3")!.name).toBe("third");
    });
  });
});
