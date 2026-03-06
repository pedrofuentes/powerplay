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
  isDirectoryTrusted,
  trustDirectory,
  type ProjectConfig,
} from "../../utils/config.js";
import { header, success, error, info, warn, dim } from "../../utils/output.js";
import {
  CopilotProvider,
  DirectiveStore,
  resolveModelPricing,
  calculateCost,
  type RoleCategory,
  type ModelPricing,
} from "@powerplay/core";
import { createInterface } from "node:readline/promises";
import { setupProvider } from "./provider.js";
import { setupModel } from "./model.js";
import { setupTeam } from "./team.js";
import { nanoid } from "nanoid";

// ── Domain-specific prompt examples ─────────────────────────────────────────

const DOMAIN_EXAMPLES: Record<
  string,
  { projectTypes: string; toolsLabel: string; toolsExamples: string }
> = {
  engineering: {
    projectTypes: "web app, API, mobile app",
    toolsLabel: "Tools or tech stack",
    toolsExamples: "React, TypeScript, Node.js",
  },
  research: {
    projectTypes: "market analysis, user research, competitive audit",
    toolsLabel: "Tools or methodologies",
    toolsExamples: "surveys, data analytics, Python",
  },
  content: {
    projectTypes: "blog series, documentation, social media content",
    toolsLabel: "Tools or platforms",
    toolsExamples: "WordPress, Medium, Notion",
  },
  design: {
    projectTypes: "brand identity, UI redesign, marketing materials",
    toolsLabel: "Tools or platforms",
    toolsExamples: "Figma, Adobe Creative Suite, Sketch",
  },
  marketing: {
    projectTypes: "product launch, ad campaign, SEO strategy",
    toolsLabel: "Tools or platforms",
    toolsExamples: "HubSpot, Google Ads, Mailchimp",
  },
};

// ── Shared helpers ──────────────────────────────────────────────────────────

/**
 * Show team picker: existing teams + "Create new team" option.
 * Returns the selected team name and optional category, or undefined if creation failed.
 */
async function selectOrCreateTeam(
  rl: ReturnType<typeof createInterface>,
): Promise<{ teamName: string; category?: RoleCategory | "custom" } | undefined> {
  const teamStore = getTeamStore();
  const existingTeams = teamStore.list();

  if (existingTeams.length > 0) {
    info("Available teams:");
    existingTeams.forEach((t, i) => dim(`  ${i + 1}. ${t.name}`));
    dim(`  ${existingTeams.length + 1}. Create new team`);
    console.log();

    const choice = await rl.question(`Select team (1-${existingTeams.length + 1}): `);
    const idx = parseInt(choice, 10) - 1;

    if (idx >= 0 && idx < existingTeams.length) {
      const teamName = existingTeams[idx].name;
      const config = loadConfig();
      config.defaultTeam = teamName;
      config.activeTeamId = existingTeams[idx].id;
      saveConfig(config);
      success(`Using team "${teamName}".`);

      // Infer category from the team's manager role
      const team = existingTeams[idx];
      const category = (team.manager?.role?.category as RoleCategory) ?? undefined;
      return { teamName, category };
    }
    // Fall through to create new team
  }

  return setupTeam(rl);
}

const BUDGET_PRESETS = [1_000_000, 5_000_000, 10_000_000];

function formatTokens(tokens: number): string {
  return `${tokens / 1_000_000}M tokens`;
}

function parseModelPricingConfig(
  raw?: Record<string, string>,
): Record<string, ModelPricing> | undefined {
  if (!raw) return undefined;
  const result: Record<string, ModelPricing> = {};
  for (const [model, value] of Object.entries(raw)) {
    const parts = value.split("/");
    if (parts.length === 2) {
      const inputPer1M = parseFloat(parts[0]);
      const outputPer1M = parseFloat(parts[1]);
      if (!isNaN(inputPer1M) && !isNaN(outputPer1M)) {
        result[model] = { inputPer1M, outputPer1M };
      }
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Prompt the user to set a project-level token budget.
 * Returns the budget or undefined for unlimited.
 */
async function promptTokenBudget(
  rl: ReturnType<typeof createInterface>,
  projectModel?: string,
): Promise<number | undefined> {
  const setBudget = (await rl.question("Set a project token budget? (y/N): ")).trim().toLowerCase();

  if (setBudget !== "y" && setBudget !== "yes") return undefined;

  const config = loadConfig();
  const modelId = projectModel ?? config.defaultModel ?? "claude-sonnet";
  const userPricing = parseModelPricingConfig(config.modelPricing);
  const pricing = resolveModelPricing(modelId, userPricing);

  console.log();
  info("Preset budgets" + (pricing ? ` (estimated cost based on ${modelId} pricing*):` : ":"));
  for (let i = 0; i < BUDGET_PRESETS.length; i++) {
    const tokens = BUDGET_PRESETS[i];
    const label = formatTokens(tokens);
    if (pricing) {
      const estimate = calculateCost(Math.round(tokens * 0.6), Math.round(tokens * 0.4), pricing);
      dim(`  ${i + 1}. ${label}   (~$${estimate.totalCost.toFixed(2)})`);
    } else {
      dim(`  ${i + 1}. ${label}`);
    }
  }
  dim("  4. Custom");
  dim("  5. Unlimited (no budget)");

  if (pricing) {
    console.log();
    dim("* Costs are referential only — actual costs depend on input/output ratio and model used.");
    dim("  Run 'powerplay config update-pricing' to refresh model prices.");
  }

  const choice = (await rl.question("Select budget [5]: ")).trim();

  if (choice === "1") return BUDGET_PRESETS[0];
  if (choice === "2") return BUDGET_PRESETS[1];
  if (choice === "3") return BUDGET_PRESETS[2];
  if (choice === "4") {
    const custom = (await rl.question("Enter token budget: ")).trim();
    const parsed = parseInt(custom, 10);
    if (parsed > 0) return parsed;
    warn("Invalid budget. Leaving unlimited.");
    return undefined;
  }
  // "5", empty, or anything else → unlimited
  return undefined;
}

/**
 * Create or update .powerplay.json for the current directory.
 * Supports optional provider/model overrides.
 */
async function setupProjectConfig(
  rl: ReturnType<typeof createInterface>,
  teamName: string,
  options?: { offerOverrides?: boolean },
): Promise<void> {
  if (hasProjectConfig()) {
    const existing = loadProjectConfig();
    info(`Existing .powerplay.json found (team: ${existing?.team})`);
    const overwrite = (await rl.question("Overwrite? (y/N): ")).trim().toLowerCase();
    if (overwrite !== "y" && overwrite !== "yes") {
      dim("Keeping existing project configuration.");
      return;
    }
  }

  let projectProvider: ProjectConfig["provider"];
  let projectModel: string | undefined;

  if (options?.offerOverrides) {
    const globalConfig = loadConfig();

    const overrideProvider = await rl.question(
      `Override provider? (current: ${globalConfig.provider ?? "anthropic"}) (y/N): `,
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

    const overrideModel = await rl.question(
      `Override model? (current: ${globalConfig.defaultModel ?? "default"}) (y/N): `,
    );
    if (overrideModel.toLowerCase() === "y") {
      projectModel = (await rl.question("Model ID: ")).trim() || undefined;
    }
  }

  // Token budget prompt
  const tokenBudget = await promptTokenBudget(rl, projectModel);

  const projectConfig: ProjectConfig = {
    team: teamName,
    ...(projectProvider && { provider: projectProvider }),
    ...(projectModel && { defaultModel: projectModel }),
    ...(tokenBudget && { tokenBudget }),
  };

  saveProjectConfig(projectConfig);
  success(`Created ${getProjectConfigPath()}`);
  dim(`Team: ${teamName}`);
  if (projectProvider) dim(`Provider: ${projectProvider}`);
  if (projectModel) dim(`Model: ${projectModel}`);
}

/**
 * Offer to trust the current directory for agent file operations.
 * Two-step flow: full trust → read-only fallback → no access (with warning).
 */
async function offerDirectoryTrust(rl: ReturnType<typeof createInterface>): Promise<void> {
  const cwd = process.cwd();
  if (isDirectoryTrusted(cwd)) return;

  console.log();
  const trust = (
    await rl.question("Trust this directory for agent file & terminal operations? (Y/n): ")
  )
    .trim()
    .toLowerCase();
  if (trust !== "n" && trust !== "no") {
    trustDirectory(cwd);
    success(`Directory trusted: ${cwd}`);
    return;
  }

  // User declined full trust — offer read-only fallback
  const readOnly = (
    await rl.question(
      "Allow read-only access? Agents can read files but not write or run commands. (Y/n): ",
    )
  )
    .trim()
    .toLowerCase();
  if (readOnly !== "n" && readOnly !== "no") {
    trustDirectory(cwd, { mode: "read-only" });
    success(`Read-only trust granted: ${cwd}`);
    dim("Agents can read files but cannot write or run commands.");
    dim("Grant full trust later: powerplay security trust " + cwd);
    return;
  }

  // User declined all trust — warn about consequences
  console.log();
  warn("⚠ Without trust, agents cannot read, write, or run commands in this directory.");
  dim("You can trust it later: powerplay security trust " + cwd);
}

/**
 * Ask project type & tools, save as team directives.
 * Uses domain-specific examples when category is provided.
 */
async function setupProjectDirectives(
  rl: ReturnType<typeof createInterface>,
  teamName: string,
  category?: string,
): Promise<void> {
  const examples = category ? DOMAIN_EXAMPLES[category] : undefined;

  const projectTypePrompt = examples
    ? `What type of project? (e.g., ${examples.projectTypes}): `
    : "What type of project? ";
  const projectType = (await rl.question(projectTypePrompt)).trim();

  const toolsLabel = examples?.toolsLabel ?? "Tools or platforms";
  const toolsPrompt = examples
    ? `${toolsLabel}? (e.g., ${examples.toolsExamples}): `
    : `${toolsLabel}? `;
  const tools = (await rl.question(toolsPrompt)).trim();

  const team = getTeamStore().findByName(teamName);
  if (team && (projectType || tools)) {
    const directiveStore = new DirectiveStore();
    if (projectType) {
      directiveStore.save({
        id: nanoid(),
        teamId: team.id,
        content: `Project type: ${projectType}`,
        createdAt: new Date().toISOString(),
      });
    }
    if (tools) {
      directiveStore.save({
        id: nanoid(),
        teamId: team.id,
        content: `${examples?.toolsLabel ?? "Tools"}: ${tools}`,
        createdAt: new Date().toISOString(),
      });
    }
    success("Project context saved as team directives.");
  }
}

// ── Init command ────────────────────────────────────────────────────────────

export function createInitCommand(): Command {
  const cmd = new Command("init").description("AI-assisted onboarding");

  // ── init model subcommand ─────────────────────────────────────────────────
  cmd
    .command("model")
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

          const changeProvider = (await rl.question("Change provider? (y/N): "))
            .trim()
            .toLowerCase();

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
  cmd
    .command("team")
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
          const reconfigure = (await rl.question("Create a new team? (y/N): "))
            .trim()
            .toLowerCase();
          if (reconfigure !== "y" && reconfigure !== "yes") {
            dim("Keeping current team.");
            return;
          }
          console.log();
        }

        const result = await setupTeam(rl);

        if (result) {
          console.log();
          success(`Team "${result.teamName}" is ready.`);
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
  cmd
    .command("copilot")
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
  cmd
    .command("project")
    .description("Initialize project-local configuration (.powerplay.json)")
    .action(async () => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      try {
        header("Project Initialization");
        console.log();

        // Select or create team
        const result = await selectOrCreateTeam(rl);
        if (!result) return;

        console.log();

        // Create .powerplay.json with provider/model override options
        await setupProjectConfig(rl, result.teamName, { offerOverrides: true });

        // Trust — offer to trust directory for agent operations
        await offerDirectoryTrust(rl);

        console.log();

        // Project directives
        await setupProjectDirectives(rl, result.teamName, result.category);

        console.log();
        dim('Run: powerplay plan "<your objective>"');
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
      dim("This wizard will help you set up your AI agent team.\n");

      // Step 1: Provider & model configuration
      let skipProviderSetup = false;
      try {
        const existingConfig = resolveProviderConfig();
        const config = loadConfig();
        const modelName = config.defaultModel ?? "claude-sonnet";
        success(`Provider already configured: ${existingConfig.type} (model: ${modelName})`);
        const reconfigure = (await rl.question("Reconfigure provider? (y/N): "))
          .trim()
          .toLowerCase();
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

      // Step 2: Team setup — pick existing or create new
      const result = await selectOrCreateTeam(rl);

      if (result) {
        console.log();

        // Step 3: Project config — create .powerplay.json
        await setupProjectConfig(rl, result.teamName);

        // Step 4: Trust — offer to trust directory for agent operations
        await offerDirectoryTrust(rl);

        // Step 5: Directives — project type & tools
        console.log();
        await setupProjectDirectives(rl, result.teamName, result.category);

        // Step 6: Done
        console.log();
        header("Setup Complete");
        success(`Team "${result.teamName}" is ready.`);
        console.log();
        info("Next steps:");
        dim("  powerplay status          — View your team");
        dim('  powerplay plan "..."      — Create a task plan');
        dim("  powerplay chat            — Chat with the manager");
        dim("  powerplay chat <agent>    — Chat with a specific agent");
        dim("  powerplay directive list  — View project directives");
      }
    } catch (err) {
      error(err instanceof Error ? err.message : String(err));
    } finally {
      rl.close();
    }
  });

  return cmd;
}
