/**
 * Credentials management command.
 *
 * Commands for securely storing and managing API keys and tokens
 * in the system keychain.
 */

import { Command } from "commander";
import chalk from "chalk";
import { createInterface } from "node:readline/promises";
import { loadConfig, saveConfig } from "../utils/config.js";
import {
  isKeychainAvailable,
  setCredential,
  getCredential,
  deleteCredential,
  listCredentials,
  getAllCredentials,
  CREDENTIAL_NAMES,
  CREDENTIAL_CONFIG_KEYS,
  type CredentialKey,
} from "../utils/credentials.js";

/**
 * Map config keys to credential keys.
 */
const CONFIG_TO_CREDENTIAL: Record<string, CredentialKey> = {
  anthropicKey: "anthropic-key",
  githubToken: "github-token",
  copilotAccessToken: "copilot-access-token",
  cloudflareApiToken: "cloudflare-api-token",
  cfUpstreamApiKey: "cf-upstream-api-key",
};

/**
 * Create the credentials command.
 */
export function createCredentialsCommand(): Command {
  const credentials = new Command("credentials")
    .description("Manage API keys and tokens in the system keychain");

  // ── status ────────────────────────────────────────────────────────────────
  credentials
    .command("status")
    .description("Show credential storage status")
    .action(async () => {
      const available = await isKeychainAvailable();

      console.log(chalk.bold("\nCredential Storage\n"));

      if (available) {
        console.log(
          chalk.green("✓") + " System keychain is available\n"
        );
      } else {
        console.log(
          chalk.red("✗") +
            " System keychain is " +
            chalk.red("not available") +
            "\n"
        );
        console.log(
          chalk.dim(
            "Credentials will be stored in plain text in config.json.\n"
          )
        );
      }

      const config = loadConfig();
      const keychainCreds = await listCredentials();

      console.log(chalk.cyan("Credentials:\n"));

      const credentialKeys: CredentialKey[] = [
        "anthropic-key",
        "github-token",
        "copilot-access-token",
        "cloudflare-api-token",
        "cf-upstream-api-key",
      ];

      for (const key of credentialKeys) {
        const name = CREDENTIAL_NAMES[key];
        const configKey = CREDENTIAL_CONFIG_KEYS[key];
        const inKeychain = keychainCreds.includes(key);
        const inConfig = !!(config as Record<string, unknown>)[configKey];
        const envVar = getEnvVarForKey(key);
        const inEnv = envVar ? !!process.env[envVar] : false;

        let status: string;
        let icon: string;

        if (inEnv) {
          status = chalk.green("environment variable");
          icon = chalk.green("✓");
        } else if (inKeychain) {
          status = chalk.green("keychain");
          icon = chalk.green("✓");
        } else if (inConfig) {
          status = chalk.yellow("config (plaintext)");
          icon = chalk.yellow("⚠");
        } else {
          status = chalk.dim("not set");
          icon = chalk.dim("○");
        }

        console.log(`  ${icon} ${name}: ${status}`);
      }

      console.log("");
    });

  // ── set ───────────────────────────────────────────────────────────────────
  credentials
    .command("set <key>")
    .description("Store a credential in the system keychain")
    .argument("[value]", "The credential value (will prompt if not provided)")
    .action(async (key: string, value?: string) => {
      const credKey = normalizeKey(key);
      if (!credKey) {
        console.log(chalk.red(`Unknown credential: ${key}`));
        console.log(chalk.dim("Valid keys: " + Object.keys(CREDENTIAL_NAMES).join(", ")));
        return;
      }

      const available = await isKeychainAvailable();
      if (!available) {
        console.log(chalk.red("System keychain is not available."));
        console.log(
          chalk.dim("Falling back to config file storage (less secure).")
        );

        // Fall back to config
        if (!value) {
          const rl = createInterface({
            input: process.stdin,
            output: process.stdout,
          });
          try {
            value = await rl.question(
              `Enter ${CREDENTIAL_NAMES[credKey]}: `
            );
          } finally {
            rl.close();
          }
        }

        if (!value) {
          console.log(chalk.red("No value provided."));
          return;
        }

        const config = loadConfig();
        const configKey = CREDENTIAL_CONFIG_KEYS[credKey];
        (config as Record<string, unknown>)[configKey] = value;
        saveConfig(config);
        console.log(chalk.yellow(`⚠ Stored in config file (plaintext): ${CREDENTIAL_NAMES[credKey]}`));
        return;
      }

      // Prompt for value if not provided
      if (!value) {
        const rl = createInterface({
          input: process.stdin,
          output: process.stdout,
        });
        try {
          value = await rl.question(
            `Enter ${CREDENTIAL_NAMES[credKey]}: `
          );
        } finally {
          rl.close();
        }
      }

      if (!value) {
        console.log(chalk.red("No value provided."));
        return;
      }

      const stored = await setCredential(credKey, value);
      if (stored) {
        console.log(chalk.green(`✓ Stored in keychain: ${CREDENTIAL_NAMES[credKey]}`));

        // Remove from config if present
        const config = loadConfig();
        const configKey = CREDENTIAL_CONFIG_KEYS[credKey];
        if ((config as Record<string, unknown>)[configKey]) {
          delete (config as Record<string, unknown>)[configKey];
          saveConfig(config);
          console.log(chalk.dim("  Removed plaintext copy from config.json"));
        }
      } else {
        console.log(chalk.red(`Failed to store credential.`));
      }
    });

  // ── get ───────────────────────────────────────────────────────────────────
  credentials
    .command("get <key>")
    .description("Retrieve a credential (shows source, not value)")
    .option("--show", "Show the actual value (use with caution)")
    .action(async (key: string, options: { show?: boolean }) => {
      const credKey = normalizeKey(key);
      if (!credKey) {
        console.log(chalk.red(`Unknown credential: ${key}`));
        return;
      }

      const config = loadConfig();
      const configKey = CREDENTIAL_CONFIG_KEYS[credKey];
      const envVar = getEnvVarForKey(credKey);

      // Check sources in priority order
      if (envVar && process.env[envVar]) {
        console.log(chalk.green(`Source: environment variable (${envVar})`));
        if (options.show) {
          console.log(chalk.dim(`Value: ${maskValue(process.env[envVar]!)}`));
        }
        return;
      }

      const keychainValue = await getCredential(credKey);
      if (keychainValue) {
        console.log(chalk.green("Source: system keychain"));
        if (options.show) {
          console.log(chalk.dim(`Value: ${maskValue(keychainValue)}`));
        }
        return;
      }

      const configValue = (config as Record<string, unknown>)[configKey] as
        | string
        | undefined;
      if (configValue) {
        console.log(chalk.yellow("Source: config file (plaintext)"));
        if (options.show) {
          console.log(chalk.dim(`Value: ${maskValue(configValue)}`));
        }
        return;
      }

      console.log(chalk.dim("Not set"));
    });

  // ── delete ────────────────────────────────────────────────────────────────
  credentials
    .command("delete <key>")
    .description("Delete a credential from the keychain")
    .option("--all", "Also remove from config file if present")
    .action(async (key: string, options: { all?: boolean }) => {
      const credKey = normalizeKey(key);
      if (!credKey) {
        console.log(chalk.red(`Unknown credential: ${key}`));
        return;
      }

      const deleted = await deleteCredential(credKey);
      if (deleted) {
        console.log(chalk.green(`✓ Deleted from keychain: ${CREDENTIAL_NAMES[credKey]}`));
      } else {
        console.log(chalk.dim("Not found in keychain."));
      }

      if (options.all) {
        const config = loadConfig();
        const configKey = CREDENTIAL_CONFIG_KEYS[credKey];
        if ((config as Record<string, unknown>)[configKey]) {
          delete (config as Record<string, unknown>)[configKey];
          saveConfig(config);
          console.log(chalk.green(`✓ Deleted from config file`));
        }
      }
    });

  // ── migrate ───────────────────────────────────────────────────────────────
  credentials
    .command("migrate")
    .description("Migrate plaintext credentials from config to keychain")
    .option("--dry-run", "Show what would be migrated without making changes")
    .action(async (options: { dryRun?: boolean }) => {
      const available = await isKeychainAvailable();
      if (!available) {
        console.log(chalk.red("System keychain is not available."));
        console.log(
          chalk.dim(
            "Cannot migrate credentials. They will remain in config.json."
          )
        );
        return;
      }

      const config = loadConfig();
      let migrated = 0;
      let skipped = 0;

      console.log(chalk.bold("\nMigrating credentials to system keychain\n"));

      for (const [configKey, credKey] of Object.entries(CONFIG_TO_CREDENTIAL)) {
        const value = (config as Record<string, unknown>)[configKey] as
          | string
          | undefined;

        if (!value) continue;

        const name = CREDENTIAL_NAMES[credKey];

        if (options.dryRun) {
          console.log(chalk.cyan(`  Would migrate: ${name}`));
          migrated++;
          continue;
        }

        // Check if already in keychain
        const existing = await getCredential(credKey);
        if (existing) {
          console.log(chalk.dim(`  Skipped (already in keychain): ${name}`));
          skipped++;
          continue;
        }

        // Store in keychain
        const stored = await setCredential(credKey, value);
        if (stored) {
          // Remove from config
          delete (config as Record<string, unknown>)[configKey];
          console.log(chalk.green(`  ✓ Migrated: ${name}`));
          migrated++;
        } else {
          console.log(chalk.red(`  ✗ Failed: ${name}`));
        }
      }

      if (!options.dryRun && migrated > 0) {
        saveConfig(config);
      }

      console.log("");
      if (options.dryRun) {
        console.log(chalk.cyan(`Would migrate ${migrated} credential(s).`));
      } else if (migrated > 0) {
        console.log(
          chalk.green(`✓ Migrated ${migrated} credential(s) to keychain.`)
        );
        if (skipped > 0) {
          console.log(chalk.dim(`  Skipped ${skipped} (already in keychain).`));
        }
      } else if (skipped > 0) {
        console.log(chalk.dim("All credentials already in keychain."));
      } else {
        console.log(chalk.dim("No credentials found in config.json to migrate."));
      }
      console.log("");
    });

  // ── list ──────────────────────────────────────────────────────────────────
  credentials
    .command("list")
    .description("List all stored credentials")
    .action(async () => {
      const keychainCreds = await listCredentials();

      if (keychainCreds.length === 0) {
        console.log(chalk.dim("\nNo credentials stored in keychain.\n"));
        return;
      }

      console.log(chalk.bold("\nCredentials in keychain:\n"));
      for (const key of keychainCreds) {
        console.log(`  ${chalk.green("✓")} ${CREDENTIAL_NAMES[key]}`);
      }
      console.log("");
    });

  return credentials;
}

/**
 * Normalize a credential key to the standard format.
 */
function normalizeKey(key: string): CredentialKey | null {
  // Check if it's already a valid key
  if (key in CREDENTIAL_NAMES) {
    return key as CredentialKey;
  }

  // Check config key format
  const fromConfig = CONFIG_TO_CREDENTIAL[key];
  if (fromConfig) {
    return fromConfig;
  }

  // Check with different formats
  const normalized = key.toLowerCase().replace(/_/g, "-");
  if (normalized in CREDENTIAL_NAMES) {
    return normalized as CredentialKey;
  }

  return null;
}

/**
 * Get the environment variable name for a credential key.
 */
function getEnvVarForKey(key: CredentialKey): string | undefined {
  switch (key) {
    case "anthropic-key":
      return "ANTHROPIC_API_KEY";
    case "github-token":
      return "GITHUB_TOKEN";
    case "cloudflare-api-token":
      return "CLOUDFLARE_API_TOKEN";
    default:
      return undefined;
  }
}

/**
 * Mask a credential value for display.
 */
function maskValue(value: string): string {
  if (value.length <= 8) {
    return "****";
  }
  return value.slice(0, 4) + "..." + value.slice(-4);
}
