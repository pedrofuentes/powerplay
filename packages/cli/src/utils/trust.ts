import { createInterface } from "node:readline/promises";
import {
  isDirectoryTrusted,
  getDirectoryTrustInfo,
  trustDirectory,
  wouldTrustHomeDirectory,
} from "./config.js";
import { detectProjectRoot } from "@powerplay/core";
import { warn, info, success, dim } from "./output.js";

/** Result of a directory trust check, including the trust mode. */
export interface TrustCheckResult {
  /** Whether the directory has any level of trust (full or read-only). */
  trusted: boolean;
  /** The trust mode: "full" for all tools, "read-only" for read-only tools only, null if untrusted. */
  mode: "full" | "read-only" | null;
}

// Session-level trust (cleared when CLI exits)
const sessionTrustedDirs = new Map<string, "full" | "read-only">();

/**
 * Add a directory to the session trust set (valid until CLI exits).
 */
export function addSessionTrust(dir: string, mode: "full" | "read-only" = "full"): void {
  sessionTrustedDirs.set(dir, mode);
}

/**
 * Clear all session-level trust entries. Useful for testing.
 */
export function clearSessionTrust(): void {
  sessionTrustedDirs.clear();
}

/**
 * Check directory trust and prompt user if needed.
 * Returns a TrustCheckResult with the trust level.
 */
export async function checkDirectoryTrust(dir: string = process.cwd()): Promise<TrustCheckResult> {
  // Already trusted permanently — return with stored mode
  if (isDirectoryTrusted(dir)) {
    const trustInfo = getDirectoryTrustInfo(dir);
    return { trusted: true, mode: trustInfo.mode ?? "full" };
  }

  // Already trusted for this session
  const sessionMode = sessionTrustedDirs.get(dir);
  if (sessionMode) {
    return { trusted: true, mode: sessionMode };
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
  info("Trusting allows agents to read/write files and run commands in this directory.");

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
    const answer = await rl.question(
      "Trust this directory? [y]es / [a]lways / [r]ead-only / [n]o: ",
    );
    const choice = answer.toLowerCase().trim();

    if (choice === "y" || choice === "yes") {
      sessionTrustedDirs.set(dir, "full");
      return { trusted: true, mode: "full" };
    }

    if (choice === "a" || choice === "always") {
      trustDirectory(dir);
      success(`Trusted: ${dir}`);
      return { trusted: true, mode: "full" };
    }

    if (choice === "r" || choice === "read-only" || choice === "readonly") {
      sessionTrustedDirs.set(dir, "read-only");
      dim("Agents can read files but cannot write or run commands.");
      return { trusted: true, mode: "read-only" };
    }

    // Denied
    return { trusted: false, mode: null };
  } finally {
    rl.close();
  }
}
