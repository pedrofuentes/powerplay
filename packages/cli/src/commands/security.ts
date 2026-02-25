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
import { loadConfig, saveConfig, type CliConfig } from "../utils/config.js";
import { table } from "../utils/output.js";

/**
 * Format an audit entry for display.
 */
function formatAuditEntry(entry: AuditEntry): string[] {
  const timestamp = entry.timestamp.toISOString().replace("T", " ").slice(0, 19);
  const status = entry.allowed ? chalk.green("✓") : chalk.red("✗");
  const action = entry.action.replace(/_/g, " ");
  const target = entry.target.length > 50 ? entry.target.slice(0, 47) + "..." : entry.target;
  return [timestamp, status, entry.agentId, action, target];
}

/**
 * Create the security command.
 */
export function createSecurityCommand(): Command {
  const security = new Command("security")
    .description("Manage security policy and view audit logs");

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
      console.log(`  Permanently Approved: ${policy.commandPolicy.permanentlyApproved.length} commands`);

      // File system policy
      console.log(chalk.cyan("\nFile System Policy:"));
      console.log(`  Working Directory: ${policy.fileSystemPolicy.workingDirectory}`);
      console.log(`  Allow Parent Access: ${policy.fileSystemPolicy.allowParentAccess ? chalk.yellow("Yes") : chalk.green("No")}`);
      console.log(`  Blocked Paths: ${policy.fileSystemPolicy.blockedPaths.length} patterns`);
      console.log(`  Read-Only: ${policy.fileSystemPolicy.readOnlyPatterns.length} patterns`);
      console.log(`  Max File Size: ${formatSize(policy.fileSystemPolicy.maxFileSize)}`);

      // Tool policy
      console.log(chalk.cyan("\nTool Policy:"));
      console.log(`  External Plugins: ${policy.toolPolicy.allowExternalPlugins ? chalk.yellow("Allowed") : chalk.green("Blocked")}`);
      console.log(`  Network Access: ${policy.toolPolicy.allowNetworkAccess ? "Allowed" : "Blocked"}`);
      console.log(`  Subprocesses: ${policy.toolPolicy.allowSubprocesses ? chalk.yellow("Allowed") : chalk.green("Blocked")}`);

      // Audit log
      console.log(chalk.cyan("\nAudit Log:"));
      console.log(`  Enabled: ${policy.auditLog.enabled ? chalk.green("Yes") : chalk.dim("No")}`);
      console.log(`  Retention: ${policy.auditLog.retentionDays} days`);
      console.log(`  Path: ${policy.auditLog.logPath}`);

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
          console.log(chalk.dim(`  ... and ${policy.fileSystemPolicy.blockedPaths.length - 10} more`));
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
    .option("-a, --agent <id>", "Filter by agent ID")
    .option("--action <action>", "Filter by action type")
    .option("--denied", "Show only denied actions")
    .option("--format <format>", "Output format: table, json, csv", "table")
    .action(async (options) => {
      const config = await loadConfig();
      const policy = config.security ?? getDefaultSecurityPolicy();

      const manager = new SecurityManager({ policy });
      let entries = manager.getAuditLog(parseInt(options.count, 10) || 20);

      // Apply filters
      if (options.agent) {
        entries = entries.filter((e) => e.agentId === options.agent);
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
      const rows = entries.map(formatAuditEntry);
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
