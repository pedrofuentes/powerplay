import { createInterface } from "node:readline/promises";
import { isDirectoryTrusted, trustDirectory, wouldTrustHomeDirectory } from "./config.js";
import { detectProjectRoot } from "@powerplay/core";
import { warn, info, success } from "./output.js";

// Session-level trust (cleared when CLI exits)
const sessionTrustedDirs = new Set<string>();

/**
 * Add a directory to the session trust set (valid until CLI exits).
 */
export function addSessionTrust(dir: string): void {
  sessionTrustedDirs.add(dir);
}

/**
 * Clear all session-level trust entries. Useful for testing.
 */
export function clearSessionTrust(): void {
  sessionTrustedDirs.clear();
}

/**
 * Check directory trust and prompt user if needed.
 * Returns true if trusted (or user approved), false if denied.
 */
export async function checkDirectoryTrust(dir: string = process.cwd()): Promise<boolean> {
  // Already trusted permanently
  if (isDirectoryTrusted(dir)) {
    return true;
  }

  // Already trusted for this session
  if (sessionTrustedDirs.has(dir)) {
    return true;
  }

  // Warn if it's the home directory
  if (wouldTrustHomeDirectory(dir)) {
    warn("⚠️  Running from your home directory is not recommended.");
    warn("   Agents could access all your personal files.");
    console.log();
  }

  // Prompt user
  console.log();
  warn(`Directory not trusted: ${dir}`);
  info("Agents will have read/write access to files in this directory.");

  // Suggest project root if different from cwd
  const projectRoot = detectProjectRoot(dir);
  if (projectRoot && projectRoot !== dir) {
    console.log();
    info(`Detected project root: ${projectRoot}. Trust this directory?`);
  }

  console.log();

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question("Trust this directory? [y]es / [a]lways / [n]o: ");
    const choice = answer.toLowerCase().trim();

    if (choice === "y" || choice === "yes") {
      sessionTrustedDirs.add(dir);
      return true;
    }

    if (choice === "a" || choice === "always") {
      trustDirectory(dir);
      success(`Trusted: ${dir}`);
      return true;
    }

    // Denied
    return false;
  } finally {
    rl.close();
  }
}
