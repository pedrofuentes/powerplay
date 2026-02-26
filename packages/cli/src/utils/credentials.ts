/**
 * Secure credential storage using the system keychain.
 *
 * Uses the OS credential manager:
 * - Windows: Credential Manager
 * - macOS: Keychain
 * - Linux: Secret Service (libsecret)
 *
 * Falls back to config file storage if keychain is unavailable.
 */

import keytar from "keytar";

// Service name for all powerplay credentials
const SERVICE_NAME = "powerplay";

/**
 * Credential keys that can be stored securely.
 */
export type CredentialKey =
  | "anthropic-key"
  | "github-token"
  | "copilot-access-token"
  | "cloudflare-api-token"
  | "cf-upstream-api-key";

/**
 * Map credential keys to human-readable names.
 */
export const CREDENTIAL_NAMES: Record<CredentialKey, string> = {
  "anthropic-key": "Anthropic API Key",
  "github-token": "GitHub Token",
  "copilot-access-token": "GitHub Copilot Access Token",
  "cloudflare-api-token": "Cloudflare API Token",
  "cf-upstream-api-key": "Cloudflare Upstream API Key",
};

/**
 * Map credential keys to their config.json field names.
 */
export const CREDENTIAL_CONFIG_KEYS: Record<CredentialKey, string> = {
  "anthropic-key": "anthropicKey",
  "github-token": "githubToken",
  "copilot-access-token": "copilotAccessToken",
  "cloudflare-api-token": "cloudflareApiToken",
  "cf-upstream-api-key": "cfUpstreamApiKey",
};

/**
 * Check if keychain is available on this system.
 */
let keychainAvailable: boolean | null = null;

export async function isKeychainAvailable(): Promise<boolean> {
  if (keychainAvailable !== null) {
    return keychainAvailable;
  }

  try {
    // Try to access the keychain with a test operation
    await keytar.findCredentials(SERVICE_NAME);
    keychainAvailable = true;
  } catch {
    keychainAvailable = false;
  }

  return keychainAvailable;
}

/**
 * Store a credential securely in the system keychain.
 *
 * @param key - The credential key
 * @param value - The credential value (API key, token, etc.)
 * @returns true if stored successfully, false if keychain unavailable
 */
export async function setCredential(
  key: CredentialKey,
  value: string
): Promise<boolean> {
  if (!(await isKeychainAvailable())) {
    return false;
  }

  try {
    await keytar.setPassword(SERVICE_NAME, key, value);
    return true;
  } catch (error) {
    console.error(`Failed to store credential in keychain: ${error}`);
    return false;
  }
}

/**
 * Retrieve a credential from the system keychain.
 *
 * @param key - The credential key
 * @returns The credential value, or null if not found
 */
export async function getCredential(
  key: CredentialKey
): Promise<string | null> {
  if (!(await isKeychainAvailable())) {
    return null;
  }

  try {
    return await keytar.getPassword(SERVICE_NAME, key);
  } catch (error) {
    console.error(`Failed to retrieve credential from keychain: ${error}`);
    return null;
  }
}

/**
 * Delete a credential from the system keychain.
 *
 * @param key - The credential key
 * @returns true if deleted, false if not found or error
 */
export async function deleteCredential(key: CredentialKey): Promise<boolean> {
  if (!(await isKeychainAvailable())) {
    return false;
  }

  try {
    return await keytar.deletePassword(SERVICE_NAME, key);
  } catch (error) {
    console.error(`Failed to delete credential from keychain: ${error}`);
    return false;
  }
}

/**
 * List all stored credentials (keys only, not values).
 *
 * @returns Array of credential keys that have values stored
 */
export async function listCredentials(): Promise<CredentialKey[]> {
  if (!(await isKeychainAvailable())) {
    return [];
  }

  try {
    const credentials = await keytar.findCredentials(SERVICE_NAME);
    return credentials
      .map((c) => c.account as CredentialKey)
      .filter((key) => key in CREDENTIAL_NAMES);
  } catch (error) {
    console.error(`Failed to list credentials: ${error}`);
    return [];
  }
}

/**
 * Check if a credential exists in the keychain.
 *
 * @param key - The credential key
 * @returns true if the credential exists
 */
export async function hasCredential(key: CredentialKey): Promise<boolean> {
  const value = await getCredential(key);
  return value !== null;
}

/**
 * Get all credentials as a map (for migration or config merging).
 *
 * @returns Map of credential keys to values
 */
export async function getAllCredentials(): Promise<
  Partial<Record<CredentialKey, string>>
> {
  if (!(await isKeychainAvailable())) {
    return {};
  }

  try {
    const credentials = await keytar.findCredentials(SERVICE_NAME);
    const result: Partial<Record<CredentialKey, string>> = {};

    for (const cred of credentials) {
      const key = cred.account as CredentialKey;
      if (key in CREDENTIAL_NAMES) {
        result[key] = cred.password;
      }
    }

    return result;
  } catch (error) {
    console.error(`Failed to get all credentials: ${error}`);
    return {};
  }
}

/**
 * Migrate a credential from plaintext config to keychain.
 *
 * @param key - The credential key
 * @param value - The plaintext value from config
 * @returns true if migrated successfully
 */
export async function migrateCredential(
  key: CredentialKey,
  value: string
): Promise<boolean> {
  const stored = await setCredential(key, value);
  return stored;
}

/**
 * Get credential storage status for display.
 */
export interface CredentialStatus {
  key: CredentialKey;
  name: string;
  inKeychain: boolean;
  inConfig: boolean;
  source: "keychain" | "config" | "env" | "none";
}

/**
 * Check where a credential is stored (for status display).
 */
export async function getCredentialStatus(
  key: CredentialKey,
  configValue: string | undefined,
  envVarName?: string
): Promise<CredentialStatus> {
  const inKeychain = await hasCredential(key);
  const inConfig = !!configValue;
  const inEnv = envVarName ? !!process.env[envVarName] : false;

  let source: CredentialStatus["source"] = "none";
  if (inEnv) {
    source = "env";
  } else if (inKeychain) {
    source = "keychain";
  } else if (inConfig) {
    source = "config";
  }

  return {
    key,
    name: CREDENTIAL_NAMES[key],
    inKeychain,
    inConfig,
    source,
  };
}
