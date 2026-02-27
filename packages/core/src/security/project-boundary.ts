import { existsSync } from "node:fs";
import { join, dirname } from "node:path";

const PROJECT_MARKERS = [
  ".git",
  "package.json",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "pom.xml",
  "build.gradle",
  ".powerplay.json",
];

export function detectProjectRoot(startDir: string): string | null {
  let current = startDir;
  while (true) {
    for (const marker of PROJECT_MARKERS) {
      if (existsSync(join(current, marker))) {
        return current;
      }
    }
    const parent = dirname(current);
    if (parent === current) return null; // reached filesystem root
    current = parent;
  }
}

export function getProjectMarkers(): string[] {
  return [...PROJECT_MARKERS];
}
