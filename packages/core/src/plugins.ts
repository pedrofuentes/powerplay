/**
 * Plugin architecture interfaces for extending Powerplay.
 *
 * Defines extension points that allow third-party code to add
 * custom providers, tools, and role templates.
 *
 * @public
 */

import type { AIProvider } from "./engine/providers/types.js";
import type { ToolDefinition } from "./engine/types.js";
import type { AgentRole } from "./agents/types.js";
import { InvalidConfigError } from "./errors.js";

/**
 * Plugin metadata.
 *
 * @public
 */
export interface PluginMeta {
  /** Unique plugin identifier (e.g. "my-org/my-plugin"). */
  name: string;
  /** SemVer version string. */
  version: string;
  /** Human-readable description. */
  description?: string;
}

/**
 * Plugin hook context provided to lifecycle hooks.
 *
 * @public
 */
export interface PluginContext {
  /** Register a custom AI provider. */
  registerProvider(name: string, factory: ProviderFactory): void;
  /** Register a custom tool available to agents. */
  registerTool(tool: ToolDefinition, handler: ToolHandler): void;
  /** Register a custom role template. */
  registerRole(role: AgentRole): void;
}

/**
 * Factory function that creates an AI provider instance.
 *
 * @public
 */
export type ProviderFactory = (config: Record<string, unknown>) => AIProvider;

/**
 * Handler function for a custom tool.
 *
 * @public
 */
export type ToolHandler = (
  input: Record<string, unknown>,
) => Promise<string> | string;

/**
 * Plugin interface that third-party extensions implement.
 *
 * @public
 */
export interface PowerplayPlugin {
  /** Plugin metadata. */
  meta: PluginMeta;

  /**
   * Called when the plugin is loaded.
   * Use the context to register providers, tools, and roles.
   */
  activate(context: PluginContext): void | Promise<void>;

  /**
   * Called when the plugin is unloaded (optional).
   */
  deactivate?(): void | Promise<void>;
}

/**
 * Plugin registry that manages plugin lifecycle.
 *
 * @public
 */
export class PluginRegistry {
  private plugins = new Map<string, PowerplayPlugin>();
  private providers = new Map<string, ProviderFactory>();
  private tools = new Map<string, { definition: ToolDefinition; handler: ToolHandler }>();
  private roles = new Map<string, AgentRole>();

  /**
   * Load and activate a plugin.
   */
  async load(plugin: PowerplayPlugin): Promise<void> {
    if (this.plugins.has(plugin.meta.name)) {
      throw new InvalidConfigError(`Plugin "${plugin.meta.name}" is already loaded`);
    }

    const context: PluginContext = {
      registerProvider: (name, factory) => {
        this.providers.set(name, factory);
      },
      registerTool: (tool, handler) => {
        this.tools.set(tool.name, { definition: tool, handler });
      },
      registerRole: (role) => {
        this.roles.set(role.id, role);
      },
    };

    await plugin.activate(context);
    this.plugins.set(plugin.meta.name, plugin);
  }

  /**
   * Unload and deactivate a plugin.
   */
  async unload(name: string): Promise<void> {
    const plugin = this.plugins.get(name);
    if (!plugin) return;
    await plugin.deactivate?.();
    this.plugins.delete(name);
  }

  /** Get all registered provider factories. */
  getProviders(): ReadonlyMap<string, ProviderFactory> {
    return this.providers;
  }

  /** Get all registered tools. */
  getTools(): ReadonlyMap<string, { definition: ToolDefinition; handler: ToolHandler }> {
    return this.tools;
  }

  /** Get all registered roles. */
  getRoles(): ReadonlyMap<string, AgentRole> {
    return this.roles;
  }

  /** Get loaded plugins. */
  getLoadedPlugins(): readonly PluginMeta[] {
    return Array.from(this.plugins.values()).map((p) => p.meta);
  }
}
