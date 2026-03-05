import { readFileSync, writeFileSync } from "node:fs";
import { Command } from "commander";
import { loadConfig, saveConfig, getTeamStore } from "../utils/config.js";
import { header, success, error, info, warn, dim, table } from "../utils/output.js";
import chalk from "chalk";
import {
  TeamBuilder,
  loadTeamPreset,
  loadAllTeamPresets,
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  TeamConfigSchema,
  type TeamConfig,
} from "@powerplay/core";
import { createInterface } from "node:readline/promises";
import { findAgent } from "../utils/agent-resolver.js";

// ── Team command ────────────────────────────────────────────────────────────

export function createTeamCommand(): Command {
  const cmd = new Command("team").description("Manage your agent team");

  // ── create ──────────────────────────────────────────────────────────────

  cmd
    .command("create")
    .description("Create a new team")
    .option("-n, --name <name>", "Team name")
    .option("-p, --preset <preset>", "Use a team preset (startup, enterprise, solo)")
    .action(async (opts: { name?: string; preset?: string }) => {
      try {
        if (opts.preset) {
          // Non-interactive: create from preset
          let teamName = opts.name ?? `${opts.preset}-team`;
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          try {
            const resolved = await resolveUniqueTeamName(teamName, rl);
            if (!resolved) {
              info("Team creation cancelled.");
              return;
            }
            teamName = resolved;
          } finally {
            rl.close();
          }
          await createTeamFromPreset(teamName, opts.preset);
        } else {
          // Interactive: prompt the user
          await createTeamInteractive(opts.name);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── list ────────────────────────────────────────────────────────────────

  cmd
    .command("list")
    .description("List all teams")
    .action(() => {
      try {
        const teams = getTeamStore().list();
        const config = loadConfig();

        if (teams.length === 0) {
          warn("No teams found. Run: powerplay team create");
          return;
        }

        header("Teams");
        const headers = ["Name", "Members", "Created", "Active"];
        const rows = teams.map((t) => [
          t.name,
          String(t.members.length + 1), // +1 for manager
          t.createdAt.toLocaleDateString(),
          config.defaultTeam?.toLowerCase() === t.name.toLowerCase() ? "  *" : "",
        ]);
        table(headers, rows);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── show ────────────────────────────────────────────────────────────────

  cmd
    .command("show [name]")
    .description("Show team details")
    .action((name?: string) => {
      try {
        const teamName = name ?? getActiveTeamName();
        if (!teamName) {
          warn("No team specified and no active team set. Run: powerplay team use <name>");
          return;
        }

        const team = getTeamStore().findByName(teamName);
        if (!team) {
          error(`Team "${teamName}" not found.`);
          return;
        }

        showTeamDetails(team);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── use ─────────────────────────────────────────────────────────────────

  cmd
    .command("use <name>")
    .description("Set active team")
    .action((name: string) => {
      try {
        const team = getTeamStore().findByName(name);
        if (!team) {
          error(`Team "${name}" not found.`);
          return;
        }

        const config = loadConfig();
        config.defaultTeam = name;
        config.activeTeamId = team.id;
        saveConfig(config);
        success(`Active team set to "${name}".`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── export ──────────────────────────────────────────────────────────────

  cmd
    .command("export <name> [file]")
    .description("Export a team to JSON")
    .action((name: string, file?: string) => {
      try {
        const team = getTeamStore().findByName(name);
        if (!team) {
          error(`Team "${name}" not found.`);
          return;
        }

        const json = JSON.stringify(team, null, 2);

        if (file) {
          writeFileSync(file, json, "utf-8");
          success(`Team "${name}" exported to ${file}`);
        } else {
          console.log(json);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── import ──────────────────────────────────────────────────────────────

  cmd
    .command("import <file>")
    .description("Import a team from JSON")
    .action((file: string) => {
      try {
        const raw = readFileSync(file, "utf-8");
        const data = JSON.parse(raw);

        // Coerce date strings to Date objects before validation
        if (typeof data.createdAt === "string") data.createdAt = new Date(data.createdAt);
        if (typeof data.updatedAt === "string") data.updatedAt = new Date(data.updatedAt);

        const team = TeamConfigSchema.parse(data);
        getTeamStore().save(team);
        success(`Team "${team.name}" imported with ${team.members.length} member(s).`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── delete ──────────────────────────────────────────────────────────────

  cmd
    .command("delete <name>")
    .description("Delete a team")
    .action((name: string) => {
      try {
        const team = getTeamStore().findByName(name);
        if (!team) {
          error(`Team "${name}" not found.`);
          return;
        }

        getTeamStore().delete(team.id);

        // Clear active team if it was the deleted one
        const config = loadConfig();
        if (config.defaultTeam?.toLowerCase() === name.toLowerCase()) {
          config.defaultTeam = undefined;
          config.activeTeamId = undefined;
          saveConfig(config);
        }

        success(`Team "${name}" deleted.`);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── edit ───────────────────────────────────────────────────────────────

  cmd
    .command("edit <name>")
    .description("Edit a team (add/remove agents)")
    .option("--add-role <roleId>", "Add agent from role template")
    .option("--remove-agent <query>", "Remove agent by name, role, or ID")
    .action((name: string, opts: { addRole?: string; removeAgent?: string }) => {
      try {
        const team = getTeamStore().findByName(name);
        if (!team) {
          error(`Team "${name}" not found.`);
          return;
        }

        if (opts.addRole) {
          let role;
          try {
            role = loadRoleTemplate(opts.addRole);
          } catch {
            error(`Role template "${opts.addRole}" not found.`);
            return;
          }
          const agent = createAgentFromRole(role);
          team.members.push({ agent, status: "idle" });
          team.updatedAt = new Date();
          getTeamStore().save(team);
          success(`Added agent "${agent.name}" (${opts.addRole}) to team "${name}".`);
        }

        if (opts.removeAgent) {
          // Support name, role, or ID for flexible lookup
          const resolved = findAgent(team, opts.removeAgent);
          const idx = resolved ? team.members.findIndex((m) => m.agent.id === resolved.id) : -1;
          if (idx === -1) {
            error(`Agent "${opts.removeAgent}" not found in team "${name}".`);
            return;
          }
          const removed = team.members.splice(idx, 1)[0];
          team.updatedAt = new Date();
          getTeamStore().save(team);
          success(`Removed agent "${removed.agent.name}" from team "${name}".`);
        }
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  return cmd;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function getActiveTeamName(): string | undefined {
  const config = loadConfig();
  return config.defaultTeam;
}

/**
 * Checks if a team name already exists (case-insensitive). If it does,
 * warns the user and prompts for a different name using the provided readline.
 * Returns the resolved unique name, or undefined if the user cancels.
 */
async function resolveUniqueTeamName(
  candidateName: string,
  rl: ReturnType<typeof createInterface>,
): Promise<string | undefined> {
  let name = candidateName;
  while (getTeamStore().findByName(name)) {
    warn(`A team named "${name}" already exists (names are case-insensitive).`);
    const answer = (
      await rl.question("Enter a different name (or press Enter to cancel): ")
    ).trim();
    if (!answer) return undefined;
    name = answer;
  }
  return name;
}

function showTeamDetails(team: TeamConfig): void {
  header(team.name);

  if (team.description) {
    dim(team.description);
    console.log();
  }

  info(`ID: ${team.id}`);
  info(`Created: ${team.createdAt.toLocaleString()}`);
  info(`Updated: ${team.updatedAt.toLocaleString()}`);
  console.log();

  // Agents table
  const headers = ["Agent", "Role", "Status"];
  const rows: string[][] = [];

  // Manager row
  rows.push([team.manager.name, team.manager.role.title, "manager"]);

  // Member rows
  for (const member of team.members) {
    const status = member.status;
    const nameWithTask = member.currentTask
      ? `${member.agent.name} ${chalk.dim(`→ ${member.currentTask}`)}`
      : member.agent.name;
    rows.push([nameWithTask, member.agent.role.title, status]);
  }

  table(headers, rows);
}

async function createTeamFromPreset(teamName: string, presetId: string): Promise<void> {
  let preset;
  try {
    preset = loadTeamPreset(presetId);
  } catch {
    // Show available presets
    const available = loadAllTeamPresets();
    error(`Preset "${presetId}" not found.`);
    if (available.length > 0) {
      info(`Available presets: ${available.map((p) => p.name).join(", ")}`);
    }
    return;
  }

  info(`Creating team "${teamName}" from preset "${preset.name}"...`);
  dim(preset.description);

  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(preset.description);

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

  // Set as active team
  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(`Team "${teamName}" created with ${preset.roles.length} role(s).`);
  showTeamDetails(team);
}

async function createTeamInteractive(providedName?: string): Promise<void> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    // Ask for team name
    let teamName = providedName ?? (await rl.question("Team name: ")).trim();

    if (!teamName) {
      error("Team name is required.");
      return;
    }

    // Check for name conflicts
    const resolved = await resolveUniqueTeamName(teamName, rl);
    if (!resolved) {
      info("Team creation cancelled.");
      return;
    }
    teamName = resolved;

    // Show available presets
    let presets: Array<{ name: string; description: string }> = [];
    try {
      presets = loadAllTeamPresets();
    } catch {
      // No presets available
    }

    let usePreset = false;
    if (presets.length > 0) {
      header("Available presets");
      for (let i = 0; i < presets.length; i++) {
        info(`${i + 1}. ${presets[i].name} — ${presets[i].description}`);
      }
      dim(`${presets.length + 1}. Custom (choose roles manually)`);
      console.log();

      const choice = (await rl.question(`Select an option [1-${presets.length + 1}]: `)).trim();
      const choiceNum = parseInt(choice, 10);

      if (choiceNum >= 1 && choiceNum <= presets.length) {
        usePreset = true;
        rl.close();
        await createTeamFromPreset(teamName, presets[choiceNum - 1].name);
        return;
      }
    }

    if (!usePreset) {
      // Custom role selection
      let roles: Array<{ id: string; title: string; domain: string }> = [];
      try {
        roles = loadAllRoleTemplates();
      } catch {
        // No role templates available
      }

      if (roles.length === 0) {
        warn("No role templates found. Create role templates in templates/roles/ first.");
        rl.close();
        return;
      }

      header("Available roles");
      for (let i = 0; i < roles.length; i++) {
        info(`${i + 1}. ${roles[i].title} (${roles[i].domain})`);
      }

      const selectedIndices = (
        await rl.question("Select roles (comma-separated numbers, first becomes manager): ")
      ).trim();

      const indices = selectedIndices
        .split(",")
        .map((s) => parseInt(s.trim(), 10) - 1)
        .filter((i) => i >= 0 && i < roles.length);

      if (indices.length === 0) {
        error("No valid roles selected.");
        rl.close();
        return;
      }

      const description = (await rl.question("Team description (optional): ")).trim();

      const builder = new TeamBuilder();
      builder.setName(teamName).setDescription(description || `Team ${teamName}`);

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

      // Set as active team
      const config = loadConfig();
      config.defaultTeam = teamName;
      config.activeTeamId = team.id;
      saveConfig(config);

      success(`Team "${teamName}" created with ${indices.length} agent(s).`);
      showTeamDetails(team);
    }
  } finally {
    rl.close();
  }
}
