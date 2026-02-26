import { Command } from "commander";
import {
  loadConfig,
  saveConfig,
  resolveProviderConfig,
  getTeamStore,
  loadProjectConfig,
  saveProjectConfig,
  hasProjectConfig,
  getProjectConfigPath,
  type ProjectConfig,
} from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../utils/output.js";
import { validateModel } from "./config.js";
import {
  TeamBuilder,
  loadTeamPreset,
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadPresetsForCategory,
  loadRolesForCategory,
  createProvider,
  CF_UPSTREAM_PROVIDERS,
  CopilotProvider,
  type RoleCategory,
} from "@powerplay/core";
import { createInterface } from "node:readline/promises";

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

// ── Model setup helper ──────────────────────────────────────────────────────

/**
 * Interactive model selection and validation.
 * Returns true if a model was successfully configured, false otherwise.
 */
async function setupModel(rl: ReturnType<typeof createInterface>): Promise<boolean> {
  try {
    const providerConfig = resolveProviderConfig();
    const provider = createProvider(providerConfig);
    
    // Fetch available models from API if supported (e.g., Copilot)
    let models = provider.models;
    if (provider.fetchAvailableModels) {
      try {
        info("Fetching available models from your subscription...");
        models = await provider.fetchAvailableModels();
      } catch (err) {
        warn(`Could not fetch models: ${err instanceof Error ? err.message : String(err)}`);
        warn("Showing default model catalog instead.");
      }
    }

    if (models.length === 0) {
      warn("No models available for this provider.");
      return false;
    }

    info("Available models:");
    for (let i = 0; i < models.length; i++) {
      dim(`  ${i + 1}. ${models[i].id} — ${models[i].description}`);
    }
    dim(`  ${models.length + 1}. [Custom] — Enter a custom model ID`);

    const modelInput = (
      await rl.question(`Choose a default model (1-${models.length + 1}, default=1): `)
    ).trim();

    const modelIdx = parseInt(modelInput, 10) - 1;
    let selectedModelId: string;
    
    if (modelIdx === models.length) {
      // Custom model selected
      const customModel = (
        await rl.question("Enter custom model ID: ")
      ).trim();
      
      if (!customModel) {
        warn("No model entered, using default.");
        selectedModelId = models[0].id;
      } else {
        selectedModelId = customModel;
      }
    } else {
      selectedModelId = (models[modelIdx] ?? models[0]).id;
    }
    
    // Validate the model
    info(`Validating model "${selectedModelId}"...`);
    const validation = await validateModel(selectedModelId);
    
    if (!validation.valid) {
      error(`Model validation failed: ${validation.error}`);
      warn("Using default model instead.");
      selectedModelId = models[0].id;
      
      // Validate the fallback too
      const fallbackValidation = await validateModel(selectedModelId);
      if (!fallbackValidation.valid) {
        error(`Default model also failed: ${fallbackValidation.error}`);
        warn("You can set a model later: powerplay config set default-model <model>");
        return false;
      }
    }
    
    const config = loadConfig();
    config.defaultModel = selectedModelId;
    saveConfig(config);
    success(`Default model set to "${selectedModelId}".`);
    return true;
  } catch (err) {
    warn(`Could not configure model: ${err instanceof Error ? err.message : String(err)}`);
    warn("You can set one later: powerplay config set default-model <model>");
    return false;
  }
}

// ── Team setup helper ───────────────────────────────────────────────────────

/**
 * Interactive team setup: domain selection, project info, and team creation.
 * Returns the team name if successful, undefined otherwise.
 */
async function setupTeam(rl: ReturnType<typeof createInterface>): Promise<string | undefined> {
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

// ── Init command ────────────────────────────────────────────────────────────

export function createInitCommand(): Command {
  const cmd = new Command("init")
    .description("AI-assisted onboarding");

  // ── init model subcommand ─────────────────────────────────────────────────
  cmd.command("model")
    .description("Configure or change the default AI model")
    .action(async () => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      try {
        header("Model Configuration");
        console.log();
        
        // Show current provider and offer to change it
        const config = loadConfig();
        try {
          const existingConfig = resolveProviderConfig();
          info(`Current provider: ${existingConfig.type}`);
          if (config.defaultModel) {
            info(`Current model: ${config.defaultModel}`);
          }
          console.log();
          
          const changeProvider = (
            await rl.question("Change provider? (y/N): ")
          ).trim().toLowerCase();
          
          if (changeProvider === "y" || changeProvider === "yes") {
            console.log();
            await setupProvider(rl);
            console.log();
          }
        } catch {
          // No provider configured — set one up first
          warn("No provider configured. Let's set one up first.");
          console.log();
          await setupProvider(rl);
          console.log();
        }
        
        await setupModel(rl);
      } finally {
        rl.close();
      }
    });

  // ── init team subcommand ──────────────────────────────────────────────────
  cmd.command("team")
    .description("Create or reconfigure your AI agent team")
    .action(async () => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      try {
        header("Team Configuration");
        console.log();
        
        // Show current team if configured
        const config = loadConfig();
        if (config.defaultTeam) {
          info(`Current team: ${config.defaultTeam}`);
          const reconfigure = (
            await rl.question("Create a new team? (y/N): ")
          ).trim().toLowerCase();
          if (reconfigure !== "y" && reconfigure !== "yes") {
            dim("Keeping current team.");
            return;
          }
          console.log();
        }
        
        const teamName = await setupTeam(rl);
        
        if (teamName) {
          console.log();
          success(`Team "${teamName}" is ready.`);
          console.log();
          info("Next steps:");
          dim("  powerplay status          — View your team");
          dim('  powerplay plan "..."      — Create a task plan');
          dim("  powerplay chat            — Chat with the manager");
        }
      } finally {
        rl.close();
      }
    });

  // ── init copilot subcommand ───────────────────────────────────────────────
  cmd.command("copilot")
    .description("Authenticate with GitHub Copilot (premium models)")
    .action(async () => {
      try {
        header("GitHub Copilot Authentication");
        console.log();
        info("This will authenticate Powerplay with your GitHub Copilot subscription.");
        info("You'll need an active GitHub Copilot subscription.");
        console.log();

        dim("Starting device code authentication flow...");
        console.log();

        const deviceFlow = await CopilotProvider.startDeviceFlow();

        // Display the code prominently
        success(`Your verification code: ${deviceFlow.userCode}`);
        console.log();
        info(`Open: ${deviceFlow.verificationUri}`);
        info("Enter the code above to authorize Powerplay.");
        console.log();
        dim("Waiting for authorization...");

        const accessToken = await deviceFlow.pollForToken();

        // Save the token
        const config = loadConfig();
        config.copilotAccessToken = accessToken;
        config.provider = "copilot";
        saveConfig(config);

        console.log();
        success("GitHub Copilot authenticated successfully!");
        console.log();
        
        // Fetch and display available models from the API
        info("Fetching available models from your subscription...");
        try {
          const provider = new CopilotProvider({ accessToken });
          const availableModels = await provider.fetchAvailableModels();
          
          console.log();
          info(`Available models (${availableModels.length}):`);
          for (const model of availableModels) {
            dim(`  • ${model.id} — ${model.description}`);
          }
        } catch (err) {
          warn(`Could not fetch models: ${err instanceof Error ? err.message : String(err)}`);
          info("Default model catalog:");
          for (const model of CopilotProvider.MODEL_CATALOG) {
            dim(`  • ${model.id} — ${model.description}`);
          }
        }
        
        console.log();
        dim("Set your default model: powerplay config set default-model <model>");
        dim("Or run: powerplay init model");
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── init project subcommand ───────────────────────────────────────────────
  cmd.command("project")
    .description("Initialize project-local configuration (.powerplay.json)")
    .action(async () => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      try {
        header("Project Initialization");
        console.log();
        
        // Check if project config already exists
        if (hasProjectConfig()) {
          const existing = loadProjectConfig();
          info(`Existing .powerplay.json found with team: ${existing?.team}`);
          const overwrite = await rl.question("Overwrite? (y/N): ");
          if (overwrite.toLowerCase() !== "y") {
            dim("Keeping existing configuration.");
            return;
          }
        }

        // List available teams
        const teamStore = getTeamStore();
        const teams = teamStore.list();
        
        if (teams.length === 0) {
          warn("No teams found. Run: powerplay init team");
          return;
        }

        info("Available teams:");
        teams.forEach((t, i) => {
          dim(`  ${i + 1}. ${t.name}`);
        });
        console.log();

        // Select team
        const teamChoice = await rl.question(`Select team (1-${teams.length}): `);
        const teamIndex = parseInt(teamChoice, 10) - 1;
        if (isNaN(teamIndex) || teamIndex < 0 || teamIndex >= teams.length) {
          error("Invalid selection.");
          return;
        }
        const selectedTeam = teams[teamIndex];

        // Optional: override provider
        const globalConfig = loadConfig();
        let projectProvider: ProjectConfig["provider"];
        
        const overrideProvider = await rl.question(
          `Override provider? (current: ${globalConfig.provider ?? "anthropic"}) (y/N): `
        );
        if (overrideProvider.toLowerCase() === "y") {
          const providers = ["anthropic", "cloudflare-gateway", "github-models", "copilot"];
          info("Available providers:");
          providers.forEach((p, i) => dim(`  ${i + 1}. ${p}`));
          const providerChoice = await rl.question("Select provider: ");
          const providerIndex = parseInt(providerChoice, 10) - 1;
          if (providerIndex >= 0 && providerIndex < providers.length) {
            projectProvider = providers[providerIndex] as ProjectConfig["provider"];
          }
        }

        // Optional: override model
        let projectModel: string | undefined;
        const overrideModel = await rl.question(
          `Override model? (current: ${globalConfig.defaultModel ?? "default"}) (y/N): `
        );
        if (overrideModel.toLowerCase() === "y") {
          projectModel = (await rl.question("Model ID: ")).trim() || undefined;
        }

        // Create project config
        const projectConfig: ProjectConfig = {
          team: selectedTeam.name,
          ...(projectProvider && { provider: projectProvider }),
          ...(projectModel && { defaultModel: projectModel }),
        };

        saveProjectConfig(projectConfig);
        console.log();
        success(`Created ${getProjectConfigPath()}`);
        dim(`Team: ${selectedTeam.name}`);
        if (projectProvider) dim(`Provider: ${projectProvider}`);
        if (projectModel) dim(`Model: ${projectModel}`);
        console.log();
        dim("Run: powerplay plan \"<your objective>\"");
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      } finally {
        rl.close();
      }
    });

  // ── Main init command ─────────────────────────────────────────────────────
  cmd.action(async () => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      try {
        header("Welcome to Powerplay");
        dim(
          "This wizard will help you set up your AI agent team.\n",
        );

        // Step 1: Provider & model configuration
        let skipProviderSetup = false;
        try {
          const existingConfig = resolveProviderConfig();
          const config = loadConfig();
          const modelName = config.defaultModel ?? "claude-sonnet";
          success(`Provider already configured: ${existingConfig.type} (model: ${modelName})`);
          const reconfigure = (
            await rl.question("Reconfigure provider? (y/N): ")
          ).trim().toLowerCase();
          if (reconfigure !== "y" && reconfigure !== "yes") {
            skipProviderSetup = true;
          }
        } catch {
          // No provider configured — proceed with setup
        }

        if (!skipProviderSetup) {
          await setupProvider(rl);

          // Step 1b: Model selection
          console.log();
          await setupModel(rl);
        }

        console.log();

        // Step 2: Team setup (domain, project info, team creation)
        const teamName = await setupTeam(rl);

        if (teamName) {
          console.log();
          header("Setup Complete");
          success(`Team "${teamName}" is ready.`);
          console.log();
          info("Next steps:");
          dim("  powerplay status          — View your team");
          dim('  powerplay plan "..."      — Create a task plan');
          dim("  powerplay chat            — Chat with the manager");
          dim("  powerplay chat <agent>    — Chat with a specific agent");
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      } finally {
        rl.close();
      }
    });

  return cmd;
}

// ── Provider setup helper ───────────────────────────────────────────────────

/**
 * Interactive provider selection and configuration.
 * Returns true if a provider was successfully configured.
 */
async function setupProvider(rl: ReturnType<typeof createInterface>): Promise<boolean> {
  // Choose provider
  info("Select your AI provider:");
  dim("  1. Anthropic (direct) — Claude models via Anthropic API");
  dim("  2. Cloudflare AI Gateway — Route through Cloudflare to any provider");
  dim("  3. GitHub Models — GPT-4o, Llama, Mistral, DeepSeek & more via GitHub token");
  dim("  4. GitHub Copilot — Premium models via your Copilot subscription");

  const providerInput = (
    await rl.question("Choose a provider (1-4, default=1): ")
  ).trim();

  const config = loadConfig();

  if (providerInput === "4") {
    // GitHub Copilot
    console.log();
    info("This will authenticate Powerplay with your GitHub Copilot subscription.");
    info("You'll need an active GitHub Copilot subscription.");
    console.log();

    dim("Starting device code authentication flow...");
    console.log();

    const deviceFlow = await CopilotProvider.startDeviceFlow();

    // Display the code prominently
    success(`Your verification code: ${deviceFlow.userCode}`);
    console.log();
    info(`Open: ${deviceFlow.verificationUri}`);
    info("Enter the code above to authorize Powerplay.");
    console.log();
    dim("Waiting for authorization...");

    const accessToken = await deviceFlow.pollForToken();
    config.copilotAccessToken = accessToken;
    config.provider = "copilot";
  } else if (providerInput === "3") {
    // GitHub Models
    config.provider = "github-models";
    const token = (
      await rl.question("Enter your GitHub Personal Access Token: ")
    ).trim();
    if (!token) {
      error("GitHub token is required to continue.");
      return false;
    }
    config.githubToken = token;
  } else if (providerInput === "2") {
    // Cloudflare AI Gateway
    config.provider = "cloudflare-gateway";
    const accountId = (
      await rl.question("Enter your Cloudflare Account ID: ")
    ).trim();
    if (!accountId) {
      error("Cloudflare Account ID is required.");
      return false;
    }
    config.cloudflareAccountId = accountId;

    const gatewayId = (
      await rl.question("Enter your Cloudflare Gateway ID: ")
    ).trim();
    if (!gatewayId) {
      error("Cloudflare Gateway ID is required.");
      return false;
    }
    config.cloudflareGatewayId = gatewayId;

    // Choose upstream provider
    console.log();
    info("Which AI provider do you want to route through Cloudflare?");
    for (let i = 0; i < CF_UPSTREAM_PROVIDERS.length; i++) {
      dim(`  ${i + 1}. ${CF_UPSTREAM_PROVIDERS[i].label}`);
    }

    const upstreamInput = (
      await rl.question(`Choose upstream provider (1-${CF_UPSTREAM_PROVIDERS.length}, default=1): `)
    ).trim();

    const upstreamIdx = parseInt(upstreamInput, 10) - 1;
    const selectedUpstream = CF_UPSTREAM_PROVIDERS[upstreamIdx] ?? CF_UPSTREAM_PROVIDERS[0];
    config.cfUpstream = selectedUpstream.slug;

    console.log();
    info("How do you want to authenticate?");
    dim("  1. Upstream provider API key (pass-through)");
    dim("  2. Cloudflare API token (unified billing)");

    const authChoice = (
      await rl.question("Choose auth method (1-2, default=1): ")
    ).trim();

    if (authChoice === "2") {
      const cfToken = (
        await rl.question("Enter your Cloudflare API token: ")
      ).trim();
      if (!cfToken) {
        error("Cloudflare API token is required.");
        return false;
      }
      config.cloudflareApiToken = cfToken;
    } else {
      const keyLabel = selectedUpstream.slug === "anthropic"
        ? "Anthropic API key"
        : `${selectedUpstream.label} API key`;
      const upstreamKey = (
        await rl.question(`Enter your ${keyLabel}: `)
      ).trim();
      if (!upstreamKey) {
        error(`${keyLabel} is required.`);
        return false;
      }
      if (selectedUpstream.slug === "anthropic") {
        config.anthropicKey = upstreamKey;
      } else {
        config.cfUpstreamApiKey = upstreamKey;
      }
    }
  } else {
    // Anthropic (default)
    config.provider = "anthropic";
    const apiKey = (
      await rl.question("Enter your Anthropic API key: ")
    ).trim();
    if (!apiKey) {
      error("API key is required to continue.");
      return false;
    }
    config.anthropicKey = apiKey;
  }

  saveConfig(config);
  success(`Provider "${config.provider}" configured.`);
  return true;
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
