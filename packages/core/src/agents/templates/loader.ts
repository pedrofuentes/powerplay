import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { z } from "zod";
import { nanoid } from "nanoid";
import {
  AgentRoleSchema,
  AgentSkillSchema,
  AgentModel,
  AgentDefinitionSchema,
  RoleCategory,
  type AgentRole,
  type AgentDefinition,
} from "../types.js";

// ── Internal schema for full role template YAML ─────────────────────────────
// Role template files contain the core AgentRole fields plus additional
// fields (skills, tools, model) that are used when creating an AgentDefinition.

const RoleTemplateSchema = AgentRoleSchema.extend({
  skills: z.array(AgentSkillSchema).optional(),
  tools: z.array(z.string()).optional(),
  model: AgentModel.optional(),
});
type RoleTemplate = z.infer<typeof RoleTemplateSchema>;

// ── Team preset schema ──────────────────────────────────────────────────────

const TeamPresetRoleSchema = z.object({
  role: z.string().min(1),
  count: z.number().int().positive(),
});

const TeamPresetSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  category: RoleCategory.optional(),
  roles: z.array(TeamPresetRoleSchema).min(1),
});

export interface TeamPreset {
  id?: string;
  name: string;
  description: string;
  category?: RoleCategory;
  roles: Array<{ role: string; count: number }>;
}

// ── Resolve templates directory ─────────────────────────────────────────────

function getTemplatesDir(): string {
  // Walk up from packages/core/src/agents/templates/ to repo root, then into templates/
  const __dirname = dirname(fileURLToPath(import.meta.url));
  return join(__dirname, "..", "..", "..", "..", "..", "templates");
}

import { TemplateNotFoundError } from "../../errors.js";

// ── Internal helpers ────────────────────────────────────────────────────────

function loadFullRoleTemplate(roleId: string): RoleTemplate {
  const filePath = join(getTemplatesDir(), "roles", `${roleId}.yaml`);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    throw new TemplateNotFoundError(roleId, filePath);
  }
  const parsed = YAML.parse(content);
  return RoleTemplateSchema.parse(parsed);
}

function listYamlFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .map((f) => f.replace(/\.ya?ml$/, ""));
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Load a single role template by its ID (filename without extension).
 * Returns only the AgentRole portion, validated against AgentRoleSchema.
 */
export function loadRoleTemplate(roleId: string): AgentRole {
  const filePath = join(getTemplatesDir(), "roles", `${roleId}.yaml`);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    throw new TemplateNotFoundError(roleId, filePath);
  }
  const parsed = YAML.parse(content);
  return AgentRoleSchema.parse(parsed);
}

/**
 * Load all role templates from the templates/roles/ directory.
 */
export function loadAllRoleTemplates(): AgentRole[] {
  const rolesDir = join(getTemplatesDir(), "roles");
  const ids = listYamlFiles(rolesDir);
  return ids.map((id) => loadRoleTemplate(id));
}

/**
 * Create a full AgentDefinition from a role template.
 * Loads the complete template YAML (including skills, tools, model) and
 * merges in any provided overrides.
 */
export function createAgentFromRole(
  role: AgentRole,
  overrides?: { name?: string; model?: string },
): AgentDefinition {
  const template = loadFullRoleTemplate(role.id);

  return AgentDefinitionSchema.parse({
    id: nanoid(),
    name: overrides?.name ?? role.title,
    role: {
      id: role.id,
      title: role.title,
      domain: role.domain,
      category: role.category,
      responsibilities: role.responsibilities,
      systemPrompt: role.systemPrompt,
    },
    skills: template.skills ?? [],
    personality: `Professional ${role.title} specializing in ${role.domain}. Brings deep expertise and a collaborative mindset to every engagement.`,
    tools: template.tools ?? [],
    model: overrides?.model ?? template.model ?? "claude-sonnet",
  });
}

/**
 * Load a team preset by its ID (filename without extension).
 */
export function loadTeamPreset(presetId: string): TeamPreset {
  const filePath = join(getTemplatesDir(), "teams", `${presetId}.yaml`);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    throw new Error(`Team preset "${presetId}" not found at ${filePath}`);
  }
  const parsed = YAML.parse(content);
  return TeamPresetSchema.parse(parsed);
}

/**
 * Load all team presets from the templates/teams/ directory.
 */
export function loadAllTeamPresets(): TeamPreset[] {
  const teamsDir = join(getTemplatesDir(), "teams");
  const ids = listYamlFiles(teamsDir);
  return ids.map((id) => ({ ...loadTeamPreset(id), id }));
}

/**
 * Load role templates filtered by category.
 */
export function loadRolesForCategory(category: RoleCategory): AgentRole[] {
  return loadAllRoleTemplates().filter((r) => r.category === category);
}

/**
 * Load team presets filtered by category.
 */
export function loadPresetsForCategory(category: RoleCategory): TeamPreset[] {
  return loadAllTeamPresets().filter((p) => p.category === category);
}
