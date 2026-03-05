/**
 * Security management command.
 *
 * Commands for managing security policy, viewing audit logs,
 * and configuring agent guardrails.
 */

import { Command } from "commander";
import {
  SecurityManager,
  getDefaultSecurityPolicy,
  createDevSecurityManager,
  createStrictSecurityManager,
  type SecurityPolicy,
  type AuditEntry,
} from "@powerplay/core";
import chalk from "chalk";
import {
  loadConfig,
  saveConfig,
  loadEffectiveConfig,
  getTeamStore,
  getTrustedDirectories,
  getAllTrustedDirectories,
  trustDirectory,
  untrustDirectory,
  wouldTrustHomeDirectory,
  getDirectoryTrustInfo,
  cleanupExpiredTrust,
  isFileProtected,
  unprotectFile,
  protectFile,
  DEFAULT_PROTECTED_PATTERNS,
} from "../utils/config.js";
import { table } from "../utils/output.js";
import { resolveAgentDisplay, findAgent } from "../utils/agent-resolver.js";
import type { TeamConfig } from "@powerplay/core";

/**
 * Format an audit entry for display, resolving agent IDs to names when team is available.
 */
function formatAuditEntry(entry: AuditEntry, team?: TeamConfig | null): string[] {
  const timestamp = entry.timestamp.toISOString().replace("T", " ").slice(0, 19);
  const status = entry.allowed ? chalk.green("✓") : chalk.red("✗");
  const action = entry.action.replace(/_/g, " ");
  const target = entry.target.length > 50 ? entry.target.slice(0, 47) + "..." : entry.target;
  const agentDisplay = team ? resolveAgentDisplay(entry.agentId, team) : entry.agentId;
  return [timestamp, status, agentDisplay, action, target];
}

/**
 * Create the security command.
 */
export function createSecurityCommand(): Command {
  const security = new Command("security").description(
    "Manage security policy and view audit logs",
  );

  // ── status ────────────────────────────────────────────────────────────────
  security
    .command("status")
    .description("Show current security configuration")
    .action(async () => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      console.log(chalk.bold("\nSecurity Configuration\n"));

      // Command policy
      console.log(chalk.cyan("Command Policy:"));
      console.log(`  Mode: ${chalk.yellow(policy.commandPolicy.mode)}`);
      console.log(`  Allowlist: ${policy.commandPolicy.allowlist.length} rules`);
      console.log(`  Denylist: ${policy.commandPolicy.denylist.length} rules`);
      console.log(`  Require Approval: ${policy.commandPolicy.requireApproval.length} patterns`);
      console.log(
        `  Permanently Approved: ${policy.commandPolicy.permanentlyApproved.length} commands`,
      );

      // File system policy
      console.log(chalk.cyan("\nFile System Policy:"));
      console.log(`  Working Directory: ${policy.fileSystemPolicy.workingDirectory}`);
      console.log(
        `  Allow Parent Access: ${policy.fileSystemPolicy.allowParentAccess ? chalk.yellow("Yes") : chalk.green("No")}`,
      );
      console.log(`  Blocked Paths: ${policy.fileSystemPolicy.blockedPaths.length} patterns`);
      console.log(`  Read-Only: ${policy.fileSystemPolicy.readOnlyPatterns.length} patterns`);
      console.log(`  Max File Size: ${formatSize(policy.fileSystemPolicy.maxFileSize)}`);

      // Tool policy
      console.log(chalk.cyan("\nTool Policy:"));
      console.log(
        `  External Plugins: ${policy.toolPolicy.allowExternalPlugins ? chalk.yellow("Allowed") : chalk.green("Blocked")}`,
      );
      console.log(
        `  Network Access: ${policy.toolPolicy.allowNetworkAccess ? "Allowed" : "Blocked"}`,
      );
      console.log(
        `  Subprocesses: ${policy.toolPolicy.allowSubprocesses ? chalk.yellow("Allowed") : chalk.green("Blocked")}`,
      );

      // Audit log
      console.log(chalk.cyan("\nAudit Log:"));
      console.log(`  Enabled: ${policy.auditLog.enabled ? chalk.green("Yes") : chalk.dim("No")}`);
      console.log(`  Retention: ${policy.auditLog.retentionDays} days`);
      console.log(`  Path: ${policy.auditLog.logPath}`);

      // Directory trust
      const trustedDirs = getTrustedDirectories();
      const currentDir = process.cwd();
      const trustInfo = getDirectoryTrustInfo(currentDir);

      console.log(chalk.cyan("\nDirectory Trust:"));
      console.log(`  Current Directory: ${currentDir}`);

      if (trustInfo.trusted) {
        const modeLabel =
          trustInfo.mode === "read-only" ? chalk.cyan("read-only") : chalk.green("full");
        let reasonLabel: string;
        switch (trustInfo.reason) {
          case "trusted-dir":
            reasonLabel = "explicitly trusted";
            break;
          case "temp-dir":
            reasonLabel = "system temp directory";
            break;
          case "project-config":
            reasonLabel = "has .powerplay.json";
            break;
          case "sandbox":
            reasonLabel = "sandbox (dev mode)";
            break;
          default:
            reasonLabel = "unknown";
        }
        console.log(`  Status: ${chalk.green("Trusted")} (${reasonLabel})`);
        console.log(`  Access: ${modeLabel}`);
        if (trustInfo.expiresAt) {
          console.log(`  Expires: ${new Date(trustInfo.expiresAt).toLocaleString()}`);
        }
      } else {
        console.log(`  Status: ${chalk.yellow("Not trusted")}`);
      }

      console.log(`  Trusted Directories: ${trustedDirs.length}`);
      if (trustedDirs.length > 0 && trustedDirs.length <= 5) {
        for (const entry of trustedDirs) {
          const mode = entry.mode === "read-only" ? chalk.cyan(" [R]") : "";
          console.log(`    ${chalk.green("✓")} ${entry.path}${mode}`);
        }
      } else if (trustedDirs.length > 5) {
        for (const entry of trustedDirs.slice(0, 3)) {
          const mode = entry.mode === "read-only" ? chalk.cyan(" [R]") : "";
          console.log(`    ${chalk.green("✓")} ${entry.path}${mode}`);
        }
        console.log(chalk.dim(`    ... and ${trustedDirs.length - 3} more`));
      }

      console.log("");
    });

  // ── permissions ───────────────────────────────────────────────────────────
  security
    .command("permissions")
    .description("List all permission rules")
    .option("-t, --type <type>", "Filter by type: command, file", "all")
    .action(async (options) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      if (options.type === "all" || options.type === "command") {
        console.log(chalk.bold("\nCommand Rules\n"));

        if (policy.commandPolicy.permanentlyApproved.length > 0) {
          console.log(chalk.green("Permanently Approved:"));
          for (const cmd of policy.commandPolicy.permanentlyApproved) {
            console.log(`  ${chalk.green("✓")} ${cmd}`);
          }
        }

        console.log(chalk.cyan("\nRequire Approval:"));
        for (const cmd of policy.commandPolicy.requireApproval) {
          console.log(`  ${chalk.yellow("?")} ${cmd}`);
        }

        if (policy.commandPolicy.denylist.length > 0) {
          console.log(chalk.red("\nDenied (sample):"));
          for (const cmd of policy.commandPolicy.denylist.slice(0, 10)) {
            console.log(`  ${chalk.red("✗")} ${cmd}`);
          }
          if (policy.commandPolicy.denylist.length > 10) {
            console.log(chalk.dim(`  ... and ${policy.commandPolicy.denylist.length - 10} more`));
          }
        }
      }

      if (options.type === "all" || options.type === "file") {
        console.log(chalk.bold("\nFile Rules\n"));

        console.log(chalk.red("Blocked Paths (sample):"));
        for (const path of policy.fileSystemPolicy.blockedPaths.slice(0, 10)) {
          console.log(`  ${chalk.red("✗")} ${path}`);
        }
        if (policy.fileSystemPolicy.blockedPaths.length > 10) {
          console.log(
            chalk.dim(`  ... and ${policy.fileSystemPolicy.blockedPaths.length - 10} more`),
          );
        }

        console.log(chalk.yellow("\nRead-Only:"));
        for (const path of policy.fileSystemPolicy.readOnlyPatterns) {
          console.log(`  ${chalk.yellow("R")} ${path}`);
        }
      }

      console.log("");
    });

  // ── allow ─────────────────────────────────────────────────────────────────
  security
    .command("allow <command>")
    .description("Add a command to the permanent allowlist")
    .action(async (command: string) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      if (!policy.commandPolicy.permanentlyApproved.includes(command)) {
        policy.commandPolicy.permanentlyApproved.push(command);
        await saveConfig({ ...config, security: policy });
        console.log(chalk.green(`✓ Added "${command}" to permanent allowlist`));
      } else {
        console.log(chalk.yellow(`"${command}" is already in the allowlist`));
      }
    });

  // ── deny ──────────────────────────────────────────────────────────────────
  security
    .command("deny <command>")
    .description("Add a command to the denylist")
    .action(async (command: string) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      if (!policy.commandPolicy.denylist.includes(command)) {
        policy.commandPolicy.denylist.push(command);
        await saveConfig({ ...config, security: policy });
        console.log(chalk.red(`✗ Added "${command}" to denylist`));
      } else {
        console.log(chalk.yellow(`"${command}" is already in the denylist`));
      }
    });

  // ── remove ────────────────────────────────────────────────────────────────
  security
    .command("remove <rule>")
    .description("Remove a rule from allowlist or denylist")
    .action(async (rule: string) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      let removed = false;

      // Check permanent approvals
      const permIdx = policy.commandPolicy.permanentlyApproved.indexOf(rule);
      if (permIdx !== -1) {
        policy.commandPolicy.permanentlyApproved.splice(permIdx, 1);
        removed = true;
      }

      // Check denylist
      const denyIdx = policy.commandPolicy.denylist.indexOf(rule);
      if (denyIdx !== -1) {
        policy.commandPolicy.denylist.splice(denyIdx, 1);
        removed = true;
      }

      if (removed) {
        await saveConfig({ ...config, security: policy });
        console.log(chalk.green(`✓ Removed "${rule}"`));
      } else {
        console.log(chalk.yellow(`Rule "${rule}" not found`));
      }
    });

  // ── mode ──────────────────────────────────────────────────────────────────
  security
    .command("mode [mode]")
    .description("Get or set the command policy mode (strict, permissive, interactive, disabled)")
    .action(async (mode?: string) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      if (!mode) {
        console.log(`Current mode: ${chalk.cyan(policy.commandPolicy.mode)}`);
        console.log("\nAvailable modes:");
        console.log(`  ${chalk.yellow("strict")}      - Only allowlisted commands can run`);
        console.log(`  ${chalk.yellow("permissive")}  - All commands except denylisted can run`);
        console.log(`  ${chalk.yellow("interactive")} - Prompt for unknown commands`);
        console.log(`  ${chalk.yellow("disabled")}    - No command execution allowed`);
        return;
      }

      const validModes = ["strict", "permissive", "interactive", "disabled"];
      if (!validModes.includes(mode)) {
        console.error(chalk.red(`Invalid mode. Choose from: ${validModes.join(", ")}`));
        process.exit(1);
      }

      policy.commandPolicy.mode = mode as "strict" | "permissive" | "interactive" | "disabled";
      await saveConfig({ ...config, security: policy });
      console.log(chalk.green(`✓ Security mode set to "${mode}"`));
    });

  // ── audit ─────────────────────────────────────────────────────────────────
  security
    .command("audit")
    .description("View audit log entries")
    .option("-n, --count <n>", "Number of entries to show", "20")
    .option("-a, --agent <id>", "Filter by agent (name, role, or ID)")
    .option("--action <action>", "Filter by action type")
    .option("--denied", "Show only denied actions")
    .option("--format <format>", "Output format: table, json, csv", "table")
    .action(async (options) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      // Try to load team for agent name resolution (best-effort, no error output)
      let team: TeamConfig | null = null;
      try {
        const effConfig = loadEffectiveConfig();
        if (effConfig.defaultTeam) {
          team = getTeamStore().findByName(effConfig.defaultTeam);
        }
      } catch {
        // No team available — fall back to raw IDs
      }

      const manager = new SecurityManager({ policy });
      let entries = manager.getAuditLog(parseInt(options.count, 10) || 20);

      // Apply filters
      if (options.agent) {
        // Support name/role lookup in addition to raw ID
        const resolvedAgent = team ? findAgent(team, options.agent) : undefined;
        const filterAgentId = resolvedAgent?.id ?? options.agent;
        entries = entries.filter((e) => e.agentId === filterAgentId);
      }
      if (options.action) {
        entries = entries.filter((e) => e.action === options.action);
      }
      if (options.denied) {
        entries = entries.filter((e) => !e.allowed);
      }

      if (entries.length === 0) {
        console.log(chalk.dim("No audit entries found"));
        return;
      }

      if (options.format === "json") {
        console.log(JSON.stringify(entries, null, 2));
        return;
      }

      if (options.format === "csv") {
        console.log(manager.exportAuditLog("csv"));
        return;
      }

      // Table format
      console.log(chalk.bold("\nAudit Log\n"));
      const headers = ["Timestamp", "", "Agent", "Action", "Target"];
      const rows = entries.map((e) => formatAuditEntry(e, team));
      table(headers, rows);
      console.log("");
    });

  // ── summary ───────────────────────────────────────────────────────────────
  security
    .command("summary")
    .description("Show audit log summary")
    .option("--since <date>", "Show summary since date (ISO format)")
    .action(async (options) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      const manager = new SecurityManager({ policy });
      const since = options.since ? new Date(options.since) : undefined;
      const summary = manager.getAuditSummary(since);

      console.log(chalk.bold("\nAudit Summary\n"));
      console.log(`Total events: ${summary.total}`);
      console.log(`Allowed: ${chalk.green(summary.allowed)}`);
      console.log(`Denied: ${chalk.red(summary.denied)}`);

      if (Object.keys(summary.byAction).length > 0) {
        console.log(chalk.cyan("\nBy Action:"));
        for (const [action, count] of Object.entries(summary.byAction)) {
          console.log(`  ${action}: ${count}`);
        }
      }

      if (Object.keys(summary.byAgent).length > 0) {
        console.log(chalk.cyan("\nBy Agent:"));
        for (const [agent, count] of Object.entries(summary.byAgent)) {
          console.log(`  ${agent}: ${count}`);
        }
      }

      console.log("");
    });

  // ── reset ─────────────────────────────────────────────────────────────────
  security
    .command("reset")
    .description("Reset security policy to defaults")
    .option("-y, --yes", "Skip confirmation")
    .action(async (options) => {
      if (!options.yes) {
        console.log(chalk.yellow("This will reset all security settings to defaults."));
        console.log("Run with --yes to confirm.");
        return;
      }

      const config = await loadConfig();
      const defaultPolicy = getDefaultSecurityPolicy();
      await saveConfig({ ...config, security: defaultPolicy });
      console.log(chalk.green("✓ Security policy reset to defaults"));
    });

  // ── preset ────────────────────────────────────────────────────────────────
  security
    .command("preset <name>")
    .description("Apply a security preset (dev, strict)")
    .action(async (name: string) => {
      const config = await loadConfig();
      let policy: SecurityPolicy;

      switch (name) {
        case "dev":
        case "development":
          policy = createDevSecurityManager().getPolicy();
          break;
        case "strict":
        case "production":
          policy = createStrictSecurityManager().getPolicy();
          break;
        default:
          console.error(chalk.red(`Unknown preset: ${name}`));
          console.log("Available presets: dev, strict");
          process.exit(1);
      }

      await saveConfig({ ...config, security: policy });
      console.log(chalk.green(`✓ Applied "${name}" security preset`));
    });

  // ── block-path ────────────────────────────────────────────────────────────
  security
    .command("block-path <pattern>")
    .description("Add a path pattern to the blocked list")
    .action(async (pattern: string) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      if (!policy.fileSystemPolicy.blockedPaths.includes(pattern)) {
        policy.fileSystemPolicy.blockedPaths.push(pattern);
        await saveConfig({ ...config, security: policy });
        console.log(chalk.red(`✗ Added "${pattern}" to blocked paths`));
      } else {
        console.log(chalk.yellow(`"${pattern}" is already blocked`));
      }
    });

  // ── read-only ─────────────────────────────────────────────────────────────
  security
    .command("read-only <pattern>")
    .description("Mark a file pattern as read-only")
    .action(async (pattern: string) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      if (!policy.fileSystemPolicy.readOnlyPatterns.includes(pattern)) {
        policy.fileSystemPolicy.readOnlyPatterns.push(pattern);
        await saveConfig({ ...config, security: policy });
        console.log(chalk.yellow(`R Added "${pattern}" as read-only`));
      } else {
        console.log(chalk.yellow(`"${pattern}" is already read-only`));
      }
    });

  // ── trust ─────────────────────────────────────────────────────────────────
  security
    .command("trust [directory]")
    .description("Permanently trust a directory for agent file operations")
    .option("--read-only", "Grant read-only access (no write/delete)")
    .option("--expires <hours>", "Trust expires after N hours", parseInt)
    .action(
      async (directory: string | undefined, options: { readOnly?: boolean; expires?: number }) => {
        const dir = directory ?? process.cwd();
        const mode = options.readOnly ? "read-only" : "full";

        // Warn if trusting home directory
        if (wouldTrustHomeDirectory(dir)) {
          console.log(chalk.red.bold("\n⚠️  WARNING: Trusting your home directory is dangerous!"));
          console.log(chalk.red("   Agents would have access to ALL your personal files."));
          console.log(chalk.dim("   Consider trusting specific project directories instead.\n"));
          return;
        }

        // Check current trust status
        const trustInfo = getDirectoryTrustInfo(dir);
        if (trustInfo.trusted && trustInfo.mode === "full" && mode === "read-only") {
          console.log(chalk.yellow(`Directory already has full trust: ${dir}`));
          console.log(
            chalk.dim("  Use 'powerplay security untrust' first to downgrade to read-only."),
          );
          return;
        }

        const added = trustDirectory(dir, {
          mode,
          expiresInHours: options.expires,
        });

        if (!added) {
          console.log(chalk.yellow(`Directory already trusted: ${dir}`));
          return;
        }

        const modeLabel = mode === "read-only" ? chalk.cyan("read-only") : chalk.green("full");
        console.log(chalk.green(`✓ Trusted: ${dir}`));
        console.log(chalk.dim(`  Mode: ${modeLabel}`));
        if (options.expires) {
          const expiry = new Date();
          expiry.setHours(expiry.getHours() + options.expires);
          console.log(chalk.dim(`  Expires: ${expiry.toLocaleString()}`));
        }
      },
    );

  // ── untrust ───────────────────────────────────────────────────────────────
  security
    .command("untrust <directory>")
    .description("Remove trust from a directory")
    .action(async (directory: string) => {
      const removed = untrustDirectory(directory);

      if (removed) {
        console.log(chalk.green(`✓ Untrusted: ${directory}`));
      } else {
        console.log(chalk.yellow(`Directory not in trust list: ${directory}`));
      }
    });

  // ── list-trusted ──────────────────────────────────────────────────────────
  security
    .command("list-trusted")
    .description("List all permanently trusted directories")
    .option("--all", "Include expired entries")
    .option("--cleanup", "Remove expired entries")
    .action(async (options: { all?: boolean; cleanup?: boolean }) => {
      if (options.cleanup) {
        const removed = cleanupExpiredTrust();
        if (removed > 0) {
          console.log(chalk.green(`✓ Removed ${removed} expired trust entries`));
        } else {
          console.log(chalk.dim("No expired entries to remove."));
        }
        return;
      }

      const trusted = options.all ? getAllTrustedDirectories() : getTrustedDirectories();

      if (trusted.length === 0) {
        console.log(chalk.dim("\nNo directories are permanently trusted."));
        console.log(chalk.dim("Trust a directory with: powerplay security trust <path>\n"));
        return;
      }

      console.log(chalk.bold("\nTrusted Directories\n"));
      for (const entry of trusted) {
        const isCurrent = entry.path === process.cwd();
        const currentMark = isCurrent ? chalk.green(" (current)") : "";
        const mode = entry.mode === "read-only" ? chalk.cyan(" [read-only]") : "";
        const expired = (entry as any).expired ? chalk.red(" [EXPIRED]") : "";
        let expiresInfo = "";
        if (entry.expiresAt && !(entry as any).expired) {
          const expiry = new Date(entry.expiresAt);
          expiresInfo = chalk.dim(` (expires: ${expiry.toLocaleDateString()})`);
        }
        console.log(
          `  ${chalk.green("✓")} ${entry.path}${mode}${currentMark}${expiresInfo}${expired}`,
        );
      }
      console.log("");
    });

  // ── unprotect ─────────────────────────────────────────────────────────────
  security
    .command("unprotect <file>")
    .description("Allow agent access to a protected file")
    .action(async (file: string) => {
      if (!isFileProtected(file)) {
        console.log(chalk.yellow(`File is not protected: ${file}`));
        return;
      }

      unprotectFile(file);
      console.log(chalk.green(`✓ Unprotected: ${file}`));
      console.log(chalk.yellow("  Be careful! This file may contain sensitive data."));
    });

  // ── protect ───────────────────────────────────────────────────────────────
  security
    .command("protect <file>")
    .description("Re-protect a file that was unprotected")
    .action(async (file: string) => {
      const reprotected = protectFile(file);

      if (reprotected) {
        console.log(chalk.green(`✓ Re-protected: ${file}`));
      } else {
        console.log(chalk.yellow(`File is not in the unprotected list: ${file}`));
      }
    });

  // ── protected-files ───────────────────────────────────────────────────────
  security
    .command("protected-files")
    .description("List protected file patterns and overrides")
    .action(async () => {
      const config = loadConfig();
      const unprotected = config.unprotectedFiles ?? [];

      console.log(chalk.bold("\nProtected File Patterns\n"));
      console.log(chalk.dim("These files are protected even within trusted directories.\n"));

      for (const pattern of DEFAULT_PROTECTED_PATTERNS) {
        console.log(`  ${chalk.red("🔒")} ${pattern}`);
      }

      if (unprotected.length > 0) {
        console.log(chalk.bold("\n\nUnprotected Overrides\n"));
        console.log(chalk.dim("These files have been explicitly unprotected.\n"));
        for (const file of unprotected) {
          console.log(`  ${chalk.yellow("⚠")} ${file}`);
        }
      }

      console.log("");
    });

  // ── git-protect ───────────────────────────────────────────────────────────
  security
    .command("git-protect")
    .description("Toggle extra protection for git-tracked files")
    .option("--on", "Enable git-tracked file protection")
    .option("--off", "Disable git-tracked file protection")
    .action(async (options: { on?: boolean; off?: boolean }) => {
      const config = loadConfig();

      if (options.on) {
        config.protectGitTracked = true;
        saveConfig(config);
        console.log(chalk.green("✓ Git-tracked file protection enabled"));
        console.log(chalk.dim("  Agents will need extra confirmation to modify tracked files."));
      } else if (options.off) {
        config.protectGitTracked = false;
        saveConfig(config);
        console.log(chalk.yellow("✓ Git-tracked file protection disabled"));
      } else {
        // Show current status
        const enabled = config.protectGitTracked === true;
        console.log(chalk.bold("\nGit-Tracked File Protection\n"));
        console.log(`  Status: ${enabled ? chalk.green("Enabled") : chalk.dim("Disabled")}`);
        console.log("");
        console.log(chalk.dim("When enabled, agents are more careful with files in git repos."));
        console.log(chalk.dim("Use --on or --off to change the setting."));
        console.log("");
      }
    });

  return security;
}

/**
 * Format bytes to human-readable size.
 */
function formatSize(bytes: number): string {
  if (bytes === 0) return "unlimited";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}
