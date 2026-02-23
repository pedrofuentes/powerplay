import { Command } from "commander";
import {
  loadConfig,
  saveConfig,
  saveTeamFile,
  loadTeamFile,
  loadAllTeamFiles,
  deleteTeamFile,
  type SerializedTeamConfig,
} from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
  table,
  agentStatus,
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

// ── Team command ────────────────────────────────────────────────────────────

export function createTeamCommand(): Command {
  const cmd = new Command("team").description("Manage your agent team");

  // ── create ──────────────────────────────────────────────────────────────

  cmd
    .command("create")
    .description("Create a new team")
    .option("-n, --name <name>", "Team name")
    .option(
      "-p, --preset <preset>",
      "Use a team preset (startup, enterprise, solo)",
    )
    .action(async (opts: { name?: string; preset?: string }) => {
      try {
        if (opts.preset) {
          // Non-interactive: create from preset
          const teamName = opts.name ?? `${opts.preset}-team`;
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
        const teams = loadAllTeamFiles();
        const config = loadConfig();

        if (teams.length === 0) {
          warn("No teams found. Run: leader team create");
          return;
        }

        header("Teams");
        const headers = ["Name", "Members", "Created", "Active"];
        const rows = teams.map((t) => [
          t.name,
          String((t.members?.length ?? 0) + 1), // +1 for leader
          new Date(t.createdAt).toLocaleDateString(),
          config.defaultTeam === t.name ? "  *" : "",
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
          warn(
            "No team specified and no active team set. Run: leader team use <name>",
          );
          return;
        }

        const team = loadTeamFile(teamName);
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
        const team = loadTeamFile(name);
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

  // ── delete ──────────────────────────────────────────────────────────────

  cmd
    .command("delete <name>")
    .description("Delete a team")
    .action((name: string) => {
      try {
        const deleted = deleteTeamFile(name);
        if (!deleted) {
          error(`Team "${name}" not found.`);
          return;
        }

        // Clear active team if it was the deleted one
        const config = loadConfig();
        if (config.defaultTeam === name) {
          config.defaultTeam = undefined;
          config.activeTeamId = undefined;
          saveConfig(config);
        }

        success(`Team "${name}" deleted.`);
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

function showTeamDetails(team: SerializedTeamConfig): void {
  header(team.name);

  if (team.description) {
    dim(team.description);
    console.log();
  }

  info(`ID: ${team.id}`);
  info(`Created: ${new Date(team.createdAt).toLocaleString()}`);
  info(`Updated: ${new Date(team.updatedAt).toLocaleString()}`);
  console.log();

  // Agents table
  const leader = team.leader as Record<string, unknown>;
  const leaderRole = leader["role"] as Record<string, unknown>;

  const headers = ["Agent", "Role", "Status"];
  const rows: string[][] = [];

  // Leader row
  rows.push([
    agentStatus(
      String(leader["name"] ?? "Leader"),
      "active",
    ),
    String(leaderRole?.["title"] ?? "Leader"),
    "leader",
  ]);

  // Member rows
  for (const member of team.members ?? []) {
    const agent = member["agent"] as Record<string, unknown>;
    const role = agent?.["role"] as Record<string, unknown>;
    const status = String(member["status"] ?? "idle");
    const currentTask = member["currentTask"] as string | undefined;

    rows.push([
      agentStatus(
        String(agent?.["name"] ?? "Agent"),
        status,
        currentTask,
      ),
      String(role?.["title"] ?? "Unknown"),
      status,
    ]);
  }

  table(headers, rows);
}

async function createTeamFromPreset(
  teamName: string,
  presetId: string,
): Promise<void> {
  let preset;
  try {
    preset = loadTeamPreset(presetId);
  } catch {
    // Show available presets
    const available = loadAllTeamPresets();
    error(`Preset "${presetId}" not found.`);
    if (available.length > 0) {
      info(
        `Available presets: ${available.map((p) => p.name).join(", ")}`,
      );
    }
    return;
  }

  info(`Creating team "${teamName}" from preset "${preset.name}"...`);
  dim(preset.description);

  const builder = new TeamBuilder();
  builder.setName(teamName).setDescription(preset.description);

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
  const serialized = serializeTeam(team);
  saveTeamFile(serialized);

  // Set as active team
  const config = loadConfig();
  config.defaultTeam = teamName;
  config.activeTeamId = team.id;
  saveConfig(config);

  success(`Team "${teamName}" created with ${preset.roles.length} role(s).`);
  showTeamDetails(serialized);
}

async function createTeamInteractive(
  providedName?: string,
): Promise<void> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    // Ask for team name
    const teamName =
      providedName ??
      (await rl.question("Team name: ")).trim();

    if (!teamName) {
      error("Team name is required.");
      return;
    }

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

      const choice = (
        await rl.question(`Select an option [1-${presets.length + 1}]: `)
      ).trim();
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
        warn(
          "No role templates found. Create role templates in templates/roles/ first.",
        );
        rl.close();
        return;
      }

      header("Available roles");
      for (let i = 0; i < roles.length; i++) {
        info(`${i + 1}. ${roles[i].title} (${roles[i].domain})`);
      }

      const selectedIndices = (
        await rl.question(
          "Select roles (comma-separated numbers, first becomes leader): ",
        )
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

      const description = (
        await rl.question("Team description (optional): ")
      ).trim();

      const builder = new TeamBuilder();
      builder.setName(teamName).setDescription(description || `Team ${teamName}`);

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
      const serialized = serializeTeam(team);
      saveTeamFile(serialized);

      // Set as active team
      const config = loadConfig();
      config.defaultTeam = teamName;
      config.activeTeamId = team.id;
      saveConfig(config);

      success(`Team "${teamName}" created with ${indices.length} agent(s).`);
      showTeamDetails(serialized);
    }
  } finally {
    rl.close();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeTeam(team: any): SerializedTeamConfig {
  return JSON.parse(JSON.stringify(team)) as SerializedTeamConfig;
}
