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
} from "../../utils/config.js";
import { header, success, error, info, warn, dim } from "../../utils/output.js";
import { CopilotProvider, DirectiveStore } from "@powerplay/core";
import { createInterface } from "node:readline/promises";
import { setupProvider } from "./provider.js";
import { setupModel } from "./model.js";
import { setupTeam } from "./team.js";
import { nanoid } from "nanoid";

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

        // Optional: override model
        let projectModel: string | undefined;
        const overrideModel = await rl.question(
          `Override model? (current: ${globalConfig.defaultModel ?? "default"}) (y/N): `,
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
      const teamStore = getTeamStore();
      const existingTeams = teamStore.list();
      let teamName: string | undefined;

      if (existingTeams.length > 0) {
        console.log();
        info("Available teams:");
        existingTeams.forEach((t, i) => dim(`  ${i + 1}. ${t.name}`));
        dim(`  ${existingTeams.length + 1}. Create new team`);
        console.log();

        const choice = await rl.question(`Select team (1-${existingTeams.length + 1}): `);
        const idx = parseInt(choice, 10) - 1;

        if (idx >= 0 && idx < existingTeams.length) {
          teamName = existingTeams[idx].name;
          const config = loadConfig();
          config.defaultTeam = teamName;
          config.activeTeamId = existingTeams[idx].id;
          saveConfig(config);
          success(`Using team "${teamName}".`);
        } else {
          teamName = await setupTeam(rl);
        }
      } else {
        teamName = await setupTeam(rl);
      }

      if (teamName) {
        console.log();

        // Step 3: Project config — create .powerplay.json
        if (hasProjectConfig()) {
          const existing = loadProjectConfig();
          info(`Existing .powerplay.json found (team: ${existing?.team})`);
          const overwrite = (await rl.question("Overwrite? (y/N): ")).trim().toLowerCase();
          if (overwrite !== "y" && overwrite !== "yes") {
            dim("Keeping existing project configuration.");
          } else {
            saveProjectConfig({ team: teamName });
            success(`Updated ${getProjectConfigPath()}`);
          }
        } else {
          saveProjectConfig({ team: teamName });
          success(`Created ${getProjectConfigPath()}`);
        }

        // Step 4: Directives — project type & tech stack
        console.log();
        const projectType = (
          await rl.question("What type of project? (e.g., web app, API, mobile app): ")
        ).trim();
        const techStack = (
          await rl.question("Tools or tech stack? (e.g., React, TypeScript, Node.js): ")
        ).trim();

        const team = getTeamStore().findByName(teamName);
        if (team && (projectType || techStack)) {
          const directiveStore = new DirectiveStore();
          if (projectType) {
            directiveStore.save({
              id: nanoid(),
              teamId: team.id,
              content: `Project type: ${projectType}`,
              createdAt: new Date().toISOString(),
            });
          }
          if (techStack) {
            directiveStore.save({
              id: nanoid(),
              teamId: team.id,
              content: `Tech stack: ${techStack}`,
              createdAt: new Date().toISOString(),
            });
          }
          success("Project context saved as team directives.");
        }

        // Step 5: Done
        console.log();
        header("Setup Complete");
        success(`Team "${teamName}" is ready.`);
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
