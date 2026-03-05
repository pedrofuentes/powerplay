import { loadConfig, saveConfig, getTeamStore } from "../../utils/config.js";
import { header, success, error, info, warn, dim } from "../../utils/output.js";
import {
  TeamBuilder,
  loadTeamPreset,
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadPresetsForCategory,
  loadRolesForCategory,
  generateAgentName,
  type RoleCategory,
  type NamingStrategy,
} from "@powerplay/core";
import type { createInterface } from "node:readline/promises";

// ── Domain choices ──────────────────────────────────────────────────────────

const DOMAIN_CHOICES: Array<{
  key: string;
  label: string;
  category: RoleCategory | "custom";
  description: string;
}> = [
  { key: "1", label: "Engineering", category: "engineering", description: "Software development" },
  { key: "2", label: "Research", category: "research", description: "Analysis & investigation" },
  { key: "3", label: "Content", category: "content", description: "Writing & editorial" },
  { key: "4", label: "Design", category: "design", description: "Visual & UX" },
  { key: "5", label: "Marketing", category: "marketing", description: "Campaigns & growth" },
  { key: "6", label: "Custom", category: "custom", description: "Pick any roles" },
];

// ── Team setup helper ───────────────────────────────────────────────────────

/**
 * Interactive team setup: domain selection and team creation.
 * Returns the team name and selected category if successful, undefined otherwise.
 */
export async function setupTeam(
  rl: ReturnType<typeof createInterface>,
): Promise<{ teamName: string; category: RoleCategory | "custom" } | undefined> {
  try {
    // Step 1: Ask domain
    info("What kind of team are you building?");
    for (const choice of DOMAIN_CHOICES) {
      dim(`  ${choice.key}. ${choice.label} — ${choice.description}`);
    }

    const domainInput = (await rl.question("Choose a domain (1-6): ")).trim().toLowerCase();

    const domainChoice =
      DOMAIN_CHOICES.find((c) => c.key === domainInput || c.label.toLowerCase() === domainInput) ??
      DOMAIN_CHOICES[0];

    const selectedCategory = domainChoice.category;

    console.log();

    // Step 2: Recommend a team preset or go custom
    let recommendedPreset: string | undefined;

    if (selectedCategory !== "custom") {
      // Get presets for the selected category
      let presets: Array<{ id?: string; name: string; description: string }> = [];
      try {
        presets = loadPresetsForCategory(selectedCategory);
      } catch {
        // No presets available for this category
      }

      if (presets.length > 0) {
        header("Choose a team preset");
        for (let i = 0; i < presets.length; i++) {
          const marker = i === 0 ? " (recommended)" : "";
          dim(`  ${i + 1}. ${presets[i].name}${marker} — ${presets[i].description}`);
        }
        dim(`  ${presets.length + 1}. Custom — Pick individual roles`);

        console.log();
        const presetInput = (
          await rl.question(`Choose a preset (1-${presets.length + 1}, default=1): `)
        ).trim();

        const presetIdx = presetInput ? parseInt(presetInput, 10) - 1 : 0;
        if (presetIdx >= 0 && presetIdx < presets.length) {
          recommendedPreset = presets[presetIdx].id ?? presets[presetIdx].name;
        } else {
          recommendedPreset = undefined;
        }
      }
    }

    // Step 3: Create and save team
    let teamName = (await rl.question("Team name: ")).trim() || "my-team";

    // Check for name conflicts
    while (getTeamStore().findByName(teamName)) {
      warn(`A team named "${teamName}" already exists (names are case-insensitive).`);
      const answer = (
        await rl.question("Enter a different name (or press Enter to cancel): ")
      ).trim();
      if (!answer) {
        info("Team creation cancelled.");
        return undefined;
      }
      teamName = answer;
    }

    console.log();

    // Step 4: Ask naming strategy
    const namingStrategy = await promptNamingStrategy(rl);
    console.log();

    if (recommendedPreset) {
      await createTeamFromPreset(teamName, recommendedPreset, namingStrategy);
    } else if (selectedCategory !== "custom") {
      await createCategoryTeam(rl, teamName, selectedCategory, namingStrategy);
    } else {
      await createCustomTeam(rl, teamName, namingStrategy);
    }

    return { teamName, category: selectedCategory };
  } catch (err) {
    error(`Team setup failed: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

// ── Naming Strategy ──────────────────────────────────────────────────────────

const NAMING_CHOICES: Array<{
  key: string;
  strategy: NamingStrategy;
  label: string;
  example: string;
}> = [
  { key: "1", strategy: "role-title", label: "Role titles", example: "Frontend Lead, QA Engineer" },
  { key: "2", strategy: "phonetic", label: "Phonetic alphabet", example: "Alpha, Bravo, Charlie" },
  { key: "3", strategy: "celestial", label: "Celestial bodies", example: "Mercury, Venus, Mars" },
  { key: "4", strategy: "numbered", label: "Numbered", example: "Agent 1, Agent 2, Agent 3" },
  { key: "5", strategy: "custom", label: "Custom names", example: "You name each agent" },
];

async function promptNamingStrategy(
  rl: ReturnType<typeof createInterface>,
): Promise<NamingStrategy> {
  info("How should agents be identified?");
  for (const choice of NAMING_CHOICES) {
    const marker = choice.key === "1" ? " (default)" : "";
    dim(`  ${choice.key}. ${choice.label}${marker} — e.g. ${choice.example}`);
  }

  const input = (await rl.question("Choose naming style (1-5, default=1): ")).trim();
  const choice = NAMING_CHOICES.find((c) => c.key === input);
  return choice?.strategy ?? "role-title";
}

// ── Helpers ─────────────────────────────────────────────────────────────────

async function createTeamFromPreset(
  teamName: string,
  presetId: string,
  namingStrategy: NamingStrategy,
): Promise<void> {
  const preset = loadTeamPreset(presetId);

  info(`Creating team "${teamName}" from preset "${preset.name}"...`);

  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(preset.description).setNamingStrategy(namingStrategy);

  let managerSet = false;
  let agentIndex = 0;
  for (const entry of preset.roles) {
    const role = loadRoleTemplate(entry.role);
    for (let i = 0; i < entry.count; i++) {
      const name = generateAgentName(namingStrategy, agentIndex, role.title);
      const agent = createAgentFromRole(role, { name });
      if (!managerSet) {
        builder.setManager(agent);
        managerSet = true;
      } else {
        builder.addMember(agent);
      }
      agentIndex++;
    }
  }

  const team = builder.build();
  getTeamStore().save(team);

  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(
    `Team "${teamName}" created with ${preset.roles.reduce((sum, r) => sum + r.count, 0)} agent(s).`,
  );
}

async function createCategoryTeam(
  rl: ReturnType<typeof createInterface>,
  teamName: string,
  category: RoleCategory,
  namingStrategy: NamingStrategy,
): Promise<void> {
  let roles: Array<{ id: string; title: string; domain: string; category: string }> = [];
  try {
    roles = loadRolesForCategory(category) as Array<{
      id: string;
      title: string;
      domain: string;
      category: string;
    }>;
  } catch {
    // No role templates available
  }

  // Also include general roles (like manager) alongside category-specific roles
  try {
    const generalRoles = loadRolesForCategory("general") as Array<{
      id: string;
      title: string;
      domain: string;
      category: string;
    }>;
    roles = [...generalRoles, ...roles];
  } catch {
    // No general roles available
  }

  if (roles.length === 0) {
    warn("No role templates found for this category.");
    return;
  }

  info(`Select roles for your ${category} team:`);
  for (let i = 0; i < roles.length; i++) {
    dim(`  ${i + 1}. ${roles[i].title} (${roles[i].domain})`);
  }

  const selection = (
    await rl.question("Enter role numbers (comma-separated, first becomes manager): ")
  ).trim();

  const indices = selection
    .split(",")
    .map((s) => parseInt(s.trim(), 10) - 1)
    .filter((i) => i >= 0 && i < roles.length);

  if (indices.length === 0) {
    error("No valid roles selected.");
    return;
  }

  const description = `${category} team`;
  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(description).setNamingStrategy(namingStrategy);

  for (let i = 0; i < indices.length; i++) {
    const role = loadRoleTemplate(roles[indices[i]].id);
    const name = generateAgentName(namingStrategy, i, role.title);
    const agent = createAgentFromRole(role, { name });
    if (i === 0) {
      builder.setManager(agent);
    } else {
      builder.addMember(agent);
    }
  }

  const team = builder.build();
  getTeamStore().save(team);

  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(`Team "${teamName}" created with ${indices.length} agent(s).`);
}

async function createCustomTeam(
  rl: ReturnType<typeof createInterface>,
  teamName: string,
  namingStrategy: NamingStrategy,
): Promise<void> {
  let roles: Array<{ id: string; title: string; domain: string; category: string }> = [];
  try {
    roles = loadAllRoleTemplates() as Array<{
      id: string;
      title: string;
      domain: string;
      category: string;
    }>;
  } catch {
    // No role templates available
  }

  if (roles.length === 0) {
    warn("No role templates found. Creating a minimal team with default roles.");

    const config = loadConfig();
    config.defaultTeam = teamName;
    saveConfig(config);

    warn("Add role templates to templates/roles/ and recreate: powerplay team create");
    return;
  }

  // Group roles by category for display
  const categories = new Map<string, typeof roles>();
  for (const role of roles) {
    const cat = role.category || "engineering";
    if (!categories.has(cat)) {
      categories.set(cat, []);
    }
    categories.get(cat)!.push(role);
  }

  info("Select roles for your team (grouped by category):");
  let index = 0;
  for (const [cat, catRoles] of categories) {
    dim(`  [${cat}]`);
    for (const role of catRoles) {
      index++;
      dim(`    ${index}. ${role.title} (${role.domain})`);
    }
  }

  const selection = (
    await rl.question("Enter role numbers (comma-separated, first becomes manager): ")
  ).trim();

  const flatRoles = Array.from(categories.values()).flat();
  const indices = selection
    .split(",")
    .map((s) => parseInt(s.trim(), 10) - 1)
    .filter((i) => i >= 0 && i < flatRoles.length);

  if (indices.length === 0) {
    error("No valid roles selected.");
    return;
  }

  const description = `Custom team`;
  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(description).setNamingStrategy(namingStrategy);

  for (let i = 0; i < indices.length; i++) {
    const role = loadRoleTemplate(flatRoles[indices[i]].id);
    const name = generateAgentName(namingStrategy, i, role.title);
    const agent = createAgentFromRole(role, { name });
    if (i === 0) {
      builder.setManager(agent);
    } else {
      builder.addMember(agent);
    }
  }

  const team = builder.build();
  getTeamStore().save(team);

  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(`Team "${teamName}" created with ${indices.length} agent(s).`);
}
