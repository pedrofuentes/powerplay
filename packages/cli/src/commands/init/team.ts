import {
  loadConfig,
  saveConfig,
  getTeamStore,
} from "../../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../../utils/output.js";
import {
  TeamBuilder,
  loadTeamPreset,
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadPresetsForCategory,
  loadRolesForCategory,
  type RoleCategory,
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
 * Interactive team setup: domain selection, project info, and team creation.
 * Returns the team name if successful, undefined otherwise.
 */
export async function setupTeam(rl: ReturnType<typeof createInterface>): Promise<string | undefined> {
  try {
    // Step 1: Ask domain
    info("What kind of team are you building?");
    for (const choice of DOMAIN_CHOICES) {
      dim(`  ${choice.key}. ${choice.label} — ${choice.description}`);
    }

    const domainInput = (
      await rl.question("Choose a domain (1-6): ")
    ).trim().toLowerCase();

    const domainChoice = DOMAIN_CHOICES.find(
      (c) => c.key === domainInput || c.label.toLowerCase() === domainInput,
    ) ?? DOMAIN_CHOICES[0];

    const selectedCategory = domainChoice.category;

    console.log();

    // Step 2: Ask about project
    info("Tell us about your project.");
    const projectType = (
      await rl.question(
        "What type of project? ",
      )
    ).trim();

    const techStack = (
      await rl.question(
        "Tools or tech stack? ",
      )
    ).trim();

    const teamSize = (
      await rl.question(
        "Team size preference? (small=2-3, medium=4-5, large=6+): ",
      )
    ).trim();

    console.log();

    // Step 3: Recommend a team preset or go custom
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
        const recommended = recommendPreset(teamSize, presets);

        header("Choose a team preset");
        for (let i = 0; i < presets.length; i++) {
          const presetId = presets[i].id ?? presets[i].name;
          const marker = presetId === recommended ? " (recommended)" : "";
          dim(`  ${i + 1}. ${presets[i].name}${marker} — ${presets[i].description}`);
        }
        dim(`  ${presets.length + 1}. Custom — Pick individual roles`);

        const defaultIdx = recommended
          ? presets.findIndex((p) => (p.id ?? p.name) === recommended) + 1
          : 1;

        console.log();
        const presetInput = (
          await rl.question(
            `Choose a preset (1-${presets.length + 1}, default=${defaultIdx}): `,
          )
        ).trim();

        const presetIdx = presetInput ? parseInt(presetInput, 10) - 1 : defaultIdx - 1;
        if (presetIdx >= 0 && presetIdx < presets.length) {
          recommendedPreset = presets[presetIdx].id ?? presets[presetIdx].name;
        } else {
          recommendedPreset = undefined;
        }
      }
    }

    // Step 4: Create and save team
    const teamName = (
      await rl.question("Team name: ")
    ).trim() || "my-team";

    console.log();

    if (recommendedPreset) {
      await createTeamFromPreset(teamName, recommendedPreset, projectType, techStack);
    } else if (selectedCategory !== "custom") {
      await createCategoryTeam(rl, teamName, selectedCategory, projectType, techStack);
    } else {
      await createCustomTeam(rl, teamName, projectType, techStack);
    }

    return teamName;
  } catch (err) {
    error(`Team setup failed: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function recommendPreset(
  teamSize: string,
  presets: Array<{ id?: string; name: string; description: string }>,
): string | undefined {
  const size = teamSize.toLowerCase();

  function presetId(p: { id?: string; name: string }): string {
    return p.id ?? p.name;
  }

  // Simple heuristic matching by team size
  if (size.includes("small") || size.includes("solo")) {
    const solo = presets.find((p) => p.name.toLowerCase().includes("solo"));
    if (solo) return presetId(solo);
  }

  if (size.includes("large")) {
    const enterprise = presets.find((p) =>
      p.name.toLowerCase().includes("enterprise"),
    );
    if (enterprise) return presetId(enterprise);
  }

  // Return the first preset as default for the category
  return presets.length > 0 ? presetId(presets[0]) : undefined;
}

async function createTeamFromPreset(
  teamName: string,
  presetId: string,
  projectType: string,
  techStack: string,
): Promise<void> {
  const preset = loadTeamPreset(presetId);

  info(`Creating team "${teamName}" from preset "${preset.name}"...`);

  const description = `${preset.description} | Project: ${projectType} | Stack: ${techStack}`;
  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(description);

  let managerSet = false;
  for (const entry of preset.roles) {
    const role = loadRoleTemplate(entry.role);
    for (let i = 0; i < entry.count; i++) {
      const agent = createAgentFromRole(role);
      if (!managerSet) {
        builder.setManager(agent);
        managerSet = true;
      } else {
        builder.addMember(agent);
      }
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
  projectType: string,
  techStack: string,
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
    await rl.question(
      "Enter role numbers (comma-separated, first becomes manager): ",
    )
  ).trim();

  const indices = selection
    .split(",")
    .map((s) => parseInt(s.trim(), 10) - 1)
    .filter((i) => i >= 0 && i < roles.length);

  if (indices.length === 0) {
    error("No valid roles selected.");
    return;
  }

  const description = `${category} team | Project: ${projectType} | Stack: ${techStack}`;
  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(description);

  for (let i = 0; i < indices.length; i++) {
    const role = loadRoleTemplate(roles[indices[i]].id);
    const agent = createAgentFromRole(role);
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
  projectType: string,
  techStack: string,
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
    warn(
      "No role templates found. Creating a minimal team with default roles.",
    );

    const config = loadConfig();
    config.defaultTeam = teamName;
    saveConfig(config);

    warn(
      "Add role templates to templates/roles/ and recreate: powerplay team create",
    );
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
    await rl.question(
      "Enter role numbers (comma-separated, first becomes manager): ",
    )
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

  const description = `Custom team | Project: ${projectType} | Stack: ${techStack}`;
  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(description);

  for (let i = 0; i < indices.length; i++) {
    const role = loadRoleTemplate(flatRoles[indices[i]].id);
    const agent = createAgentFromRole(role);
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
