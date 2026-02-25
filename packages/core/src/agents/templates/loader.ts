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

// ── Template Caches (loaded once, reused on subsequent calls) ───────────────
const roleCache = new Map<string, AgentRole>();
const fullRoleCache = new Map<string, RoleTemplate>();
const teamPresetCache = new Map<string, TeamPreset>();
let allRolesCache: AgentRole[] | null = null;
let allPresetsCache: TeamPreset[] | null = null;

// ── Resolve templates directory ─────────────────────────────────────────────

function getTemplatesDir(): string {
  // Walk up from packages/core/src/agents/templates/ to repo root, then into templates/
  const __dirname = dirname(fileURLToPath(import.meta.url));
  return join(__dirname, "..", "..", "..", "..", "..", "templates");
}

import { TemplateNotFoundError } from "../../errors.js";

// ── Internal helpers ────────────────────────────────────────────────────────

function loadFullRoleTemplate(roleId: string): RoleTemplate {
  // Check cache first
  const cached = fullRoleCache.get(roleId);
  if (cached) return cached;

  const filePath = join(getTemplatesDir(), "roles", `${roleId}.yaml`);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    throw new TemplateNotFoundError(roleId, filePath);
  }
  const parsed = YAML.parse(content);
  const template = RoleTemplateSchema.parse(parsed);
  fullRoleCache.set(roleId, template);
  return template;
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
 * Results are cached for subsequent calls.
 */
export function loadRoleTemplate(roleId: string): AgentRole {
  // Check cache first
  const cached = roleCache.get(roleId);
  if (cached) return cached;

  const filePath = join(getTemplatesDir(), "roles", `${roleId}.yaml`);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    throw new TemplateNotFoundError(roleId, filePath);
  }
  const parsed = YAML.parse(content);
  const role = AgentRoleSchema.parse(parsed);
  roleCache.set(roleId, role);
  return role;
}

/**
 * Load all role templates from the templates/roles/ directory.
 * Results are cached; individual roles also populate the role cache.
 */
export function loadAllRoleTemplates(): AgentRole[] {
  // Return cached result if available
  if (allRolesCache) return allRolesCache;

  const rolesDir = join(getTemplatesDir(), "roles");
  const ids = listYamlFiles(rolesDir);
  const roles = ids.map((id) => loadRoleTemplate(id));
  allRolesCache = roles;
  return roles;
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
 * Results are cached for subsequent calls.
 */
export function loadTeamPreset(presetId: string): TeamPreset {
  // Check cache first
  const cached = teamPresetCache.get(presetId);
  if (cached) return cached;

  const filePath = join(getTemplatesDir(), "teams", `${presetId}.yaml`);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    throw new Error(`Team preset "${presetId}" not found at ${filePath}`);
  }
  const parsed = YAML.parse(content);
  const preset = TeamPresetSchema.parse(parsed);
  teamPresetCache.set(presetId, preset);
  return preset;
}

/**
 * Load all team presets from the templates/teams/ directory.
 * Results are cached; individual presets also populate the preset cache.
 */
export function loadAllTeamPresets(): TeamPreset[] {
  // Return cached result if available
  if (allPresetsCache) return allPresetsCache;

  const teamsDir = join(getTemplatesDir(), "teams");
  const ids = listYamlFiles(teamsDir);
  const presets = ids.map((id) => ({ ...loadTeamPreset(id), id }));
  allPresetsCache = presets;
  return presets;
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
