import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI_PATH = join(__dirname, "../../dist/index.js");

let tempHome: string;

function run(args: string[], env?: Record<string, string>) {
  return execFileSync("node", [CLI_PATH, ...args], {
    encoding: "utf8",
    timeout: 10000,
    env: { ...process.env, HOME: tempHome, USERPROFILE: tempHome, ...env },
  });
}

describe("CLI smoke tests", () => {
  beforeAll(() => {
    if (!existsSync(CLI_PATH)) {
      throw new Error(
        `CLI binary not found at ${CLI_PATH}. Run 'pnpm build' first.`,
      );
    }
    tempHome = mkdtempSync(join(tmpdir(), "powerplay-e2e-"));
  });

  afterAll(() => {
    if (tempHome) {
      rmSync(tempHome, { recursive: true, force: true });
    }
  });

  it("powerplay --version should output version string", () => {
    const output = run(["--version"]);
    expect(output.trim()).toMatch(/\d+\.\d+\.\d+/);
  });

  it("powerplay --help should list available commands", () => {
    const output = run(["--help"]);
    expect(output).toContain("Usage:");
  });

  it("powerplay config path should output a path", () => {
    const output = run(["config", "path"]);
    expect(output.trim().length).toBeGreaterThan(0);
  });

  it("powerplay team list should work (empty list)", () => {
    const output = run(["team", "list"]);
    expect(output).toBeDefined();
  });

  it("powerplay team create --preset solo --name e2e-test should create team", () => {
    const output = run(["team", "create", "--preset", "solo", "--name", "e2e-test"]);
    expect(output).toBeDefined();
  });

  it("powerplay team show e2e-test should show created team", () => {
    const output = run(["team", "show", "e2e-test"]);
    expect(output).toContain("e2e-test");
  });

  it("powerplay team delete e2e-test should delete", () => {
    const output = run(["team", "delete", "e2e-test"]);
    expect(output).toBeDefined();
  });

  it("powerplay team show nonexistent should fail with error", () => {
    try {
      run(["team", "show", "nonexistent"]);
      expect.fail("Expected command to fail");
    } catch (err: unknown) {
      const error = err as { status: number };
      expect(error.status).not.toBe(0);
    }
  });
});
