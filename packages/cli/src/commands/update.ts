import { Command } from "commander";
import { execSync, spawn } from "node:child_process";
import { loadConfig, saveConfig } from "../utils/config.js";
import {
  header,
  success,
  error,
  info,
  warn,
  dim,
} from "../utils/output.js";
import { VERSION } from "@powerplay/core";

// ── Release Channels ────────────────────────────────────────────────────────

export type ReleaseChannel = "stable" | "beta" | "edge";

const CHANNEL_TO_NPM_TAG: Record<ReleaseChannel, string> = {
  stable: "latest",
  beta: "beta",
  edge: "next",
};

const NPM_PACKAGE = "@powerplay/cli";

// ── Version Info ────────────────────────────────────────────────────────────

interface VersionInfo {
  current: string;
  latest: string;
  channel: ReleaseChannel;
  updateAvailable: boolean;
}

async function getLatestVersion(channel: ReleaseChannel): Promise<string | null> {
  const tag = CHANNEL_TO_NPM_TAG[channel];
  try {
    const result = execSync(`npm view ${NPM_PACKAGE}@${tag} version`, {
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    return result.trim();
  } catch {
    // Package not published yet or network error
    return null;
  }
}

async function checkForUpdates(channel: ReleaseChannel): Promise<VersionInfo> {
  const current = VERSION;
  const latest = await getLatestVersion(channel);

  return {
    current,
    latest: latest ?? current,
    channel,
    updateAvailable: latest !== null && latest !== current && isNewerVersion(latest, current),
  };
}

function isNewerVersion(latest: string, current: string): boolean {
  // Simple semver comparison (handles x.y.z and x.y.z-beta.n)
  const parseVersion = (v: string) => {
    const [main, pre] = v.split("-");
    const [major, minor, patch] = main!.split(".").map(Number);
    return { major: major ?? 0, minor: minor ?? 0, patch: patch ?? 0, pre };
  };

  const l = parseVersion(latest);
  const c = parseVersion(current);

  if (l.major !== c.major) return l.major > c.major;
  if (l.minor !== c.minor) return l.minor > c.minor;
  if (l.patch !== c.patch) return l.patch > c.patch;

  // Pre-release comparison (no pre > has pre, e.g., 1.0.0 > 1.0.0-beta.1)
  if (!l.pre && c.pre) return true;
  if (l.pre && !c.pre) return false;
  if (l.pre && c.pre) {
    // Compare pre-release versions (beta.2 > beta.1)
    return l.pre > c.pre;
  }

  return false;
}

// ── Install Update ──────────────────────────────────────────────────────────

async function installUpdate(channel: ReleaseChannel): Promise<boolean> {
  const tag = CHANNEL_TO_NPM_TAG[channel];
  const packageSpec = `${NPM_PACKAGE}@${tag}`;

  info(`Installing ${packageSpec}...`);
  console.log();

  return new Promise((resolve) => {
    // Detect package manager
    const pm = detectPackageManager();
    const args =
      pm === "pnpm"
        ? ["add", "-g", packageSpec]
        : pm === "yarn"
          ? ["global", "add", packageSpec]
          : ["install", "-g", packageSpec];

    const child = spawn(pm, args, {
      stdio: "inherit",
      shell: true,
    });

    child.on("close", (code) => {
      resolve(code === 0);
    });

    child.on("error", () => {
      resolve(false);
    });
  });
}

function detectPackageManager(): "npm" | "pnpm" | "yarn" {
  try {
    execSync("pnpm --version", { stdio: "pipe" });
    return "pnpm";
  } catch {
    try {
      execSync("yarn --version", { stdio: "pipe" });
      return "yarn";
    } catch {
      return "npm";
    }
  }
}

// ── Post-Update Tasks ───────────────────────────────────────────────────────

async function runPostUpdateTasks(): Promise<void> {
  info("Running post-update tasks...");

  // Data migrations are applied automatically when stores are loaded
  // (via the migration system we built earlier)
  // Just need to trigger a config load to run any pending migrations
  try {
    loadConfig();
    dim("  ✓ Configuration validated");
  } catch (err) {
    warn(`  Config validation: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Future: could run more tasks here (cache cleanup, etc.)
}

// ── Update Command ──────────────────────────────────────────────────────────

export function createUpdateCommand(): Command {
  const cmd = new Command("update")
    .description("Check for and install updates")
    .option("--check", "Only check for updates without installing")
    .option("--channel <channel>", "Release channel (stable, beta, edge)")
    .action(async (opts: { check?: boolean; channel?: string }) => {
      try {
        header("Powerplay Update");

        // Resolve channel
        const config = loadConfig();
        let channel: ReleaseChannel = config.releaseChannel ?? "stable";

        if (opts.channel) {
          if (!["stable", "beta", "edge"].includes(opts.channel)) {
            error(`Invalid channel "${opts.channel}". Use: stable, beta, edge`);
            return;
          }
          channel = opts.channel as ReleaseChannel;
        }

        dim(`Channel: ${channel}`);
        dim(`Current version: ${VERSION}`);
        console.log();

        // Check for updates
        info("Checking for updates...");
        const versionInfo = await checkForUpdates(channel);

        if (!versionInfo.updateAvailable) {
          success(`You're on the latest version (${versionInfo.current})`);
          return;
        }

        info(`Update available: ${versionInfo.current} → ${versionInfo.latest}`);
        console.log();

        // Check-only mode
        if (opts.check) {
          info("Run `powerplay update` to install the update.");
          return;
        }

        // Confirm and install
        const installed = await installUpdate(channel);

        if (!installed) {
          error("Update failed. Try manually: npm install -g @powerplay/cli");
          return;
        }

        console.log();

        // Run post-update tasks
        await runPostUpdateTasks();

        console.log();
        success(`Updated to ${versionInfo.latest}!`);
        dim("Run `powerplay --version` to verify.");
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
      }
    });

  // ── channel subcommand ──────────────────────────────────────────────────

  cmd
    .command("channel [name]")
    .description("Get or set the release channel (stable, beta, edge)")
    .action((name?: string) => {
      const config = loadConfig();

      if (!name) {
        const current = config.releaseChannel ?? "stable";
        info(`Current channel: ${current}`);
        console.log();
        dim("Available channels:");
        dim("  stable — Production-ready releases");
        dim("  beta   — Release candidates, may have bugs");
        dim("  edge   — Latest development, may be unstable");
        console.log();
        dim("Change with: powerplay update channel <name>");
        return;
      }

      if (!["stable", "beta", "edge"].includes(name)) {
        error(`Invalid channel "${name}". Use: stable, beta, edge`);
        return;
      }

      saveConfig({ ...config, releaseChannel: name as ReleaseChannel });
      success(`Release channel set to: ${name}`);
      dim("Run `powerplay update` to switch to this channel.");
    });

  return cmd;
}

// ── Exports for programmatic use ────────────────────────────────────────────

export { checkForUpdates, installUpdate, runPostUpdateTasks, getLatestVersion };
