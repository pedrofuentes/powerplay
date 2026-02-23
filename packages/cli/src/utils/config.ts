import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

// ── Paths ───────────────────────────────────────────────────────────────────

const CONFIG_DIR = join(homedir(), ".copilot-leader");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");
const TEAMS_DIR = join(CONFIG_DIR, "teams");

// ── CLI Config ──────────────────────────────────────────────────────────────

export interface CliConfig {
  anthropicKey?: string;
  defaultTeam?: string;
  activeTeamId?: string;
}

// ── Serialized team (JSON-safe, no Date objects) ────────────────────────────

export interface SerializedTeamConfig {
  id: string;
  name: string;
  description: string;
  leader: Record<string, unknown>;
  members: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

// ── Config directory ────────────────────────────────────────────────────────

export function getConfigDir(): string {
  return CONFIG_DIR;
}

export function ensureConfigDir(): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
}

// ── Config read/write ───────────────────────────────────────────────────────

export function loadConfig(): CliConfig {
  ensureConfigDir();
  if (!existsSync(CONFIG_FILE)) {
    return {};
  }
  try {
    const content = readFileSync(CONFIG_FILE, "utf-8");
    return JSON.parse(content) as CliConfig;
  } catch {
    return {};
  }
}

export function saveConfig(config: CliConfig): void {
  ensureConfigDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
}

// ── API Key ─────────────────────────────────────────────────────────────────

export function getApiKey(): string {
  const envKey = process.env["ANTHROPIC_API_KEY"];
  if (envKey) return envKey;

  const config = loadConfig();
  if (config.anthropicKey) return config.anthropicKey;

  throw new Error(
    "No API key found. Set ANTHROPIC_API_KEY env var or run: leader config set anthropic-key <key>",
  );
}

// ── Team file storage ───────────────────────────────────────────────────────

function ensureTeamsDir(): void {
  mkdirSync(TEAMS_DIR, { recursive: true });
}

export function saveTeamFile(team: SerializedTeamConfig): void {
  ensureTeamsDir();
  const filePath = join(TEAMS_DIR, `${team.name}.json`);
  writeFileSync(filePath, JSON.stringify(team, null, 2), "utf-8");
}

export function loadTeamFile(name: string): SerializedTeamConfig | undefined {
  ensureTeamsDir();
  const filePath = join(TEAMS_DIR, `${name}.json`);
  if (!existsSync(filePath)) return undefined;
  try {
    const content = readFileSync(filePath, "utf-8");
    return JSON.parse(content) as SerializedTeamConfig;
  } catch {
    return undefined;
  }
}

export function listTeamFiles(): string[] {
  ensureTeamsDir();
  try {
    const files = readdirSync(TEAMS_DIR);
    return files
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(/\.json$/, ""));
  } catch {
    return [];
  }
}

export function loadAllTeamFiles(): SerializedTeamConfig[] {
  const names = listTeamFiles();
  const teams: SerializedTeamConfig[] = [];
  for (const name of names) {
    const team = loadTeamFile(name);
    if (team) teams.push(team);
  }
  return teams;
}

export function deleteTeamFile(name: string): boolean {
  ensureTeamsDir();
  const filePath = join(TEAMS_DIR, `${name}.json`);
  if (!existsSync(filePath)) return false;
  unlinkSync(filePath);
  return true;
}
