import { Command } from "commander";
import {
  loadConfig,
  saveConfig,
  getApiKey,
  saveTeamFile,
} from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../utils/output.js";
import {
  TeamBuilder,
  loadTeamPreset,
  loadAllTeamPresets,
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
} from "@copilot-leader/core";
import { createInterface } from "node:readline/promises";

// ── Init command ────────────────────────────────────────────────────────────

export function createInitCommand(): Command {
  return new Command("init")
    .description("AI-assisted onboarding")
    .action(async () => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      try {
        header("Welcome to Copilot Leader");
        dim(
          "This wizard will help you set up your AI agent team.\n",
        );

        // Step 1: Check for API key
        let apiKey: string | undefined;
        try {
          apiKey = getApiKey();
          success("API key found.");
        } catch {
          warn("No API key configured.");
          const key = (
            await rl.question("Enter your Anthropic API key: ")
          ).trim();
          if (!key) {
            error("API key is required to continue.");
            return;
          }
          const config = loadConfig();
          config.anthropicKey = key;
          saveConfig(config);
          apiKey = key;
          success("API key saved.");
        }

        console.log();

        // Step 2: Ask about project
        info("Tell us about your project.");
        const projectType = (
          await rl.question(
            "What type of project? (web app, API, mobile, CLI, library, other): ",
          )
        ).trim();

        const techStack = (
          await rl.question(
            "Tech stack? (e.g., React + Node.js, Python + FastAPI): ",
          )
        ).trim();

        const teamSize = (
          await rl.question(
            "Team size preference? (small=2-3, medium=4-5, large=6+): ",
          )
        ).trim();

        console.log();

        // Step 3: Recommend a team preset
        let presets: Array<{ name: string; description: string }> = [];
        try {
          presets = loadAllTeamPresets();
        } catch {
          // No presets available
        }

        let recommendedPreset: string | undefined;

        if (presets.length > 0) {
          // Simple heuristic to recommend a preset
          recommendedPreset = recommendPreset(
            projectType,
            teamSize,
            presets,
          );

          header("Recommended Team");
          if (recommendedPreset) {
            const preset = loadTeamPreset(recommendedPreset);
            info(`Preset: ${preset.name}`);
            dim(preset.description);
          } else {
            info("Available presets:");
            for (const p of presets) {
              dim(`  ${p.name} — ${p.description}`);
            }
          }

          console.log();
          const useRecommendation = (
            await rl.question(
              recommendedPreset
                ? `Use the "${recommendedPreset}" preset? (yes/no): `
                : "Choose a preset (type name or 'custom'): ",
            )
          )
            .trim()
            .toLowerCase();

          if (
            useRecommendation === "yes" ||
            useRecommendation === "y"
          ) {
            // Use recommended preset
          } else if (
            useRecommendation === "no" ||
            useRecommendation === "n" ||
            useRecommendation === "custom"
          ) {
            recommendedPreset = undefined;
          } else {
            // Try to find the preset by name
            const found = presets.find(
              (p) => p.name.toLowerCase() === useRecommendation,
            );
            if (found) {
              recommendedPreset = found.name;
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
        } else {
          await createCustomTeam(rl, teamName, projectType, techStack);
        }

        console.log();
        header("Setup Complete");
        success(`Team "${teamName}" is ready.`);
        console.log();
        info("Next steps:");
        dim("  leader status          — View your team");
        dim('  leader plan "..."      — Create a task plan');
        dim("  leader chat            — Chat with the leader");
        dim("  leader chat <agent>    — Chat with a specific agent");
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      } finally {
        rl.close();
      }
    });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function recommendPreset(
  projectType: string,
  teamSize: string,
  presets: Array<{ name: string; description: string }>,
): string | undefined {
  const lower = projectType.toLowerCase();
  const size = teamSize.toLowerCase();

  // Simple heuristic matching
  if (size.includes("small") || size.includes("solo")) {
    const solo = presets.find((p) => p.name.toLowerCase().includes("solo"));
    if (solo) return solo.name;
  }

  if (size.includes("large") || lower.includes("enterprise")) {
    const enterprise = presets.find((p) =>
      p.name.toLowerCase().includes("enterprise"),
    );
    if (enterprise) return enterprise.name;
  }

  // Default to startup for most web/API projects
  if (
    lower.includes("web") ||
    lower.includes("api") ||
    lower.includes("app")
  ) {
    const startup = presets.find((p) =>
      p.name.toLowerCase().includes("startup"),
    );
    if (startup) return startup.name;
  }

  // Return the first preset as fallback
  return presets.length > 0 ? presets[0].name : undefined;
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

  let leaderSet = false;
  for (const entry of preset.roles) {
    const role = loadRoleTemplate(entry.role);
    for (let i = 0; i < entry.count; i++) {
      const agent = createAgentFromRole(role);
      if (!leaderSet) {
        builder.setLeader(agent);
        leaderSet = true;
      } else {
        builder.addMember(agent);
      }
    }
  }

  const team = builder.build();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const serialized = JSON.parse(JSON.stringify(team)) as any;
  saveTeamFile(serialized);

  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(
    `Team "${teamName}" created with ${preset.roles.reduce((sum, r) => sum + r.count, 0)} agent(s).`,
  );
}

async function createCustomTeam(
  rl: ReturnType<typeof createInterface>,
  teamName: string,
  projectType: string,
  techStack: string,
): Promise<void> {
  let roles: Array<{ id: string; title: string; domain: string }> = [];
  try {
    roles = loadAllRoleTemplates() as Array<{
      id: string;
      title: string;
      domain: string;
    }>;
  } catch {
    // No role templates available
  }

  if (roles.length === 0) {
    warn(
      "No role templates found. Creating a minimal team with default roles.",
    );

    // Create a fallback team description
    const config = loadConfig();
    config.defaultTeam = teamName;
    saveConfig(config);

    warn(
      "Add role templates to templates/roles/ and recreate: leader team create",
    );
    return;
  }

  info("Select roles for your team:");
  for (let i = 0; i < roles.length; i++) {
    dim(`  ${i + 1}. ${roles[i].title} (${roles[i].domain})`);
  }

  const selection = (
    await rl.question(
      "Enter role numbers (comma-separated, first becomes leader): ",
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

  const description = `Custom team | Project: ${projectType} | Stack: ${techStack}`;
  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(description);

  for (let i = 0; i < indices.length; i++) {
    const role = loadRoleTemplate(roles[indices[i]].id);
    const agent = createAgentFromRole(role);
    if (i === 0) {
      builder.setLeader(agent);
    } else {
      builder.addMember(agent);
    }
  }

  const team = builder.build();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const serialized = JSON.parse(JSON.stringify(team)) as any;
  saveTeamFile(serialized);

  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(`Team "${teamName}" created with ${indices.length} agent(s).`);
}
