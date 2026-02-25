import { describe, it, expect, vi } from "vitest";
import { PluginRegistry, type PowerplayPlugin } from "../src/plugins.js";

describe("PluginRegistry", () => {
  function makePlugin(name = "test-plugin"): PowerplayPlugin {
    return {
      meta: { name, version: "1.0.0", description: "Test" },
      activate: vi.fn(),
      deactivate: vi.fn(),
    };
  }

  it("loads and activates a plugin", async () => {
    const registry = new PluginRegistry();
    const plugin = makePlugin();

    await registry.load(plugin);

    expect(plugin.activate).toHaveBeenCalledTimes(1);
    expect(registry.getLoadedPlugins()).toHaveLength(1);
    expect(registry.getLoadedPlugins()[0]!.name).toBe("test-plugin");
  });

  it("prevents duplicate plugin loading", async () => {
    const registry = new PluginRegistry();
    const plugin = makePlugin();

    await registry.load(plugin);

    await expect(registry.load(plugin)).rejects.toThrow("already loaded");
  });

  it("unloads and deactivates a plugin", async () => {
    const registry = new PluginRegistry();
    const plugin = makePlugin();

    await registry.load(plugin);
    await registry.unload("test-plugin");

    expect(plugin.deactivate).toHaveBeenCalledTimes(1);
    expect(registry.getLoadedPlugins()).toHaveLength(0);
  });

  it("registers providers via plugin context", async () => {
    const registry = new PluginRegistry();
    const factory = vi.fn();

    const plugin: PowerplayPlugin = {
      meta: { name: "provider-plugin", version: "1.0.0" },
      activate: (ctx) => ctx.registerProvider("custom", factory),
    };

    await registry.load(plugin);

    expect(registry.getProviders().get("custom")).toBe(factory);
  });

  it("registers tools via plugin context", async () => {
    const registry = new PluginRegistry();
    const handler = vi.fn();
    const toolDef = {
      name: "my_tool",
      description: "A tool",
      input_schema: { type: "object" as const, properties: {} },
    };

    const plugin: PowerplayPlugin = {
      meta: { name: "tool-plugin", version: "1.0.0" },
      activate: (ctx) => ctx.registerTool(toolDef, handler),
    };

    await registry.load(plugin);

    const tools = registry.getTools();
    expect(tools.has("my_tool")).toBe(true);
    expect(tools.get("my_tool")!.handler).toBe(handler);
  });

  it("registers roles via plugin context", async () => {
    const registry = new PluginRegistry();
    const role = {
      id: "custom-role",
      title: "Custom Role",
      domain: "engineering",
      category: "engineering" as const,
      responsibilities: ["coding"],
      systemPrompt: "You are a custom agent.",
    };

    const plugin: PowerplayPlugin = {
      meta: { name: "role-plugin", version: "1.0.0" },
      activate: (ctx) => ctx.registerRole(role),
    };

    await registry.load(plugin);

    expect(registry.getRoles().get("custom-role")).toEqual(role);
  });

  it("handles unload of non-existent plugin gracefully", async () => {
    const registry = new PluginRegistry();
    await expect(registry.unload("missing")).resolves.toBeUndefined();
  });
});
