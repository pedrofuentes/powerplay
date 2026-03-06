import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock config ─────────────────────────────────────────────────────────────

const mockConfigData: Record<string, unknown> = {};

vi.mock("../../src/utils/config.js", () => ({
  loadConfig: vi.fn(() => ({ ...mockConfigData })),
  saveConfig: vi.fn((cfg: Record<string, unknown>) => {
    Object.assign(mockConfigData, cfg);
  }),
  resolveProviderConfig: vi.fn(() => ({
    type: "anthropic",
    apiKey: "test-key",
  })),
  getTeamStore: vi.fn(() => mockTeamStore),
  loadProjectConfig: vi.fn(() => ({ team: "existing-team" })),
  saveProjectConfig: vi.fn(),
  hasProjectConfig: vi.fn(() => false),
  getProjectConfigPath: vi.fn(() => ".powerplay.json"),
  isDirectoryTrusted: vi.fn(() => true),
  trustDirectory: vi.fn(() => true),
}));

// ── Mock output ─────────────────────────────────────────────────────────────

const captured: Record<string, string[]> = {
  header: [],
  success: [],
  error: [],
  info: [],
  warn: [],
  dim: [],
};

vi.mock("../../src/utils/output.js", () => ({
  header: vi.fn((msg: string) => captured.header.push(msg)),
  success: vi.fn((msg: string) => captured.success.push(msg)),
  error: vi.fn((msg: string) => captured.error.push(msg)),
  info: vi.fn((msg: string) => captured.info.push(msg)),
  warn: vi.fn((msg: string) => captured.warn.push(msg)),
  dim: vi.fn((msg: string) => captured.dim.push(msg)),
  table: vi.fn(),
}));

// ── Mock @powerplay/core ────────────────────────────────────────────────────

const mockDeviceFlow = {
  userCode: "ABCD-1234",
  verificationUri: "https://github.com/login/device",
  pollForToken: vi.fn(async () => "test-access-token"),
};

const mockDirectiveStore = {
  save: vi.fn(),
  list: vi.fn(() => []),
  listByTeam: vi.fn(() => []),
  get: vi.fn(),
  delete: vi.fn(),
  clear: vi.fn(),
};

vi.mock("@powerplay/core", () => ({
  CopilotProvider: Object.assign(
    vi.fn(() => ({
      fetchAvailableModels: vi.fn(async () => [{ id: "gpt-4o", description: "GPT-4o" }]),
    })),
    {
      startDeviceFlow: vi.fn(async () => mockDeviceFlow),
      MODEL_CATALOG: [{ id: "gpt-4o", description: "GPT-4o" }],
    },
  ),
  DirectiveStore: vi.fn(() => mockDirectiveStore),
  resolveModelPricing: vi.fn(() => ({ inputPer1M: 3.0, outputPer1M: 15.0 })),
  calculateCost: vi.fn(
    (input: number, output: number, pricing: { inputPer1M: number; outputPer1M: number }) => ({
      inputCost: (input / 1_000_000) * pricing.inputPer1M,
      outputCost: (output / 1_000_000) * pricing.outputPer1M,
      totalCost:
        (input / 1_000_000) * pricing.inputPer1M + (output / 1_000_000) * pricing.outputPer1M,
    }),
  ),
}));

// ── Mock nanoid ─────────────────────────────────────────────────────────────

let nanoidCounter = 0;
vi.mock("nanoid", () => ({
  nanoid: vi.fn(() => `mock-id-${++nanoidCounter}`),
}));

// ── Mock readline ───────────────────────────────────────────────────────────

let mockRlAnswers: string[] = [];
let rlIdx = 0;
const mockRl = {
  question: vi.fn(async () => mockRlAnswers[rlIdx++] ?? ""),
  close: vi.fn(),
};

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => mockRl),
}));

// ── Mock init submodules ────────────────────────────────────────────────────

vi.mock("../../src/commands/init/provider.js", () => ({
  setupProvider: vi.fn(async () => true),
}));

vi.mock("../../src/commands/init/model.js", () => ({
  setupModel: vi.fn(async () => true),
}));

vi.mock("../../src/commands/init/team.js", () => ({
  setupTeam: vi.fn(async () => ({ teamName: "test-team", category: "engineering" })),
}));

// ── Imports after mocks ─────────────────────────────────────────────────────

import { createInitCommand } from "../../src/commands/init/index.js";
import { setupProvider } from "../../src/commands/init/provider.js";
import { setupModel } from "../../src/commands/init/model.js";
import { setupTeam } from "../../src/commands/init/team.js";
import { saveProjectConfig, isDirectoryTrusted, trustDirectory } from "../../src/utils/config.js";
import {
  saveConfig,
  resolveProviderConfig,
  hasProjectConfig,
  saveProjectConfig,
  loadProjectConfig,
  getTeamStore,
} from "../../src/utils/config.js";
import { resolveModelPricing } from "@powerplay/core";

// ── Mock team store ─────────────────────────────────────────────────────────

const mockTeamStore = {
  list: vi.fn(() => [{ name: "team-a" }, { name: "team-b" }]),
  findByName: vi.fn(),
  save: vi.fn(),
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function clearCaptured(): void {
  for (const key of Object.keys(captured)) {
    captured[key] = [];
  }
}

function clearMockConfig(): void {
  for (const key of Object.keys(mockConfigData)) {
    delete mockConfigData[key];
  }
}

function setRlAnswers(answers: string[]): void {
  mockRlAnswers = answers;
  rlIdx = 0;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("init command (index.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCaptured();
    clearMockConfig();
    setRlAnswers([]);
    nanoidCounter = 0;
    vi.spyOn(console, "log").mockImplementation(() => {});
    // Reset mocks that may have their implementation changed per-test
    vi.mocked(resolveProviderConfig).mockReturnValue({
      type: "anthropic",
      apiKey: "test-key",
    } as never);
    vi.mocked(setupTeam).mockResolvedValue({ teamName: "test-team", category: "engineering" });
    vi.mocked(hasProjectConfig).mockReturnValue(false);
    vi.mocked(isDirectoryTrusted).mockReturnValue(true);
    mockTeamStore.list.mockReturnValue([
      { id: "id-a", name: "team-a", manager: { role: { category: "engineering" } } },
      { id: "id-b", name: "team-b", manager: { role: { category: "marketing" } } },
    ]);
    mockTeamStore.findByName.mockImplementation((name: string) => {
      if (name === "team-a")
        return { id: "id-a", name: "team-a", manager: { role: { category: "engineering" } } };
      if (name === "team-b")
        return { id: "id-b", name: "team-b", manager: { role: { category: "marketing" } } };
      if (name === "test-team") return { id: "id-test", name: "test-team" };
      return null;
    });
  });

  // ── Main init action ──────────────────────────────────────────────────

  describe("init (main action)", () => {
    it("skips provider setup when already configured and user declines", async () => {
      // answers: decline reconfig, pick team 1, project type, tech stack
      setRlAnswers(["n", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(setupProvider).not.toHaveBeenCalled();
      expect(setupModel).not.toHaveBeenCalled();
    });

    it("runs full setup when no provider configured", async () => {
      vi.mocked(resolveProviderConfig).mockImplementation(() => {
        throw new Error("no provider");
      });
      // answers: pick team 1, project type, tech stack
      setRlAnswers(["1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(setupProvider).toHaveBeenCalled();
      expect(setupModel).toHaveBeenCalled();
    });

    it("reconfigures provider when user says yes", async () => {
      // answers: reconfigure yes, pick team 1, project type, tech stack
      setRlAnswers(["y", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(setupProvider).toHaveBeenCalled();
      expect(setupModel).toHaveBeenCalled();
    });

    it("no Setup Complete when setupTeam returns undefined", async () => {
      mockTeamStore.list.mockReturnValueOnce([]);
      vi.mocked(setupTeam).mockResolvedValueOnce(undefined as never);
      // answers: decline reconfig
      setRlAnswers(["n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.header.some((m) => m.includes("Setup Complete"))).toBe(false);
    });

    it("shows Setup Complete when setupTeam returns team name", async () => {
      mockTeamStore.list.mockReturnValueOnce([]);
      vi.mocked(setupTeam).mockResolvedValueOnce({ teamName: "my-team", category: "engineering" });
      mockTeamStore.findByName.mockReturnValue({ id: "id-my", name: "my-team" });
      // answers: decline reconfig, project type, tech stack
      setRlAnswers(["n", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.header.some((m) => m.includes("Setup Complete"))).toBe(true);
      expect(captured.success.some((m) => m.includes("my-team"))).toBe(true);
    });

    // ── Team picker tests ────────────────────────────────────────────────

    it("selects existing team instead of creating new one", async () => {
      // answers: decline reconfig, pick team 1, project type, tech stack
      setRlAnswers(["n", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(setupTeam).not.toHaveBeenCalled();
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({ defaultTeam: "team-a", activeTeamId: "id-a" }),
      );
      expect(captured.success.some((m) => m.includes('Using team "team-a"'))).toBe(true);
    });

    it("creates new team when user chooses 'Create new team'", async () => {
      // answers: decline reconfig, pick option 3 (create new), project type, tech stack
      setRlAnswers(["n", "3", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(setupTeam).toHaveBeenCalled();
    });

    // ── Project config tests ─────────────────────────────────────────────

    it("creates .powerplay.json with selected team", async () => {
      // answers: decline reconfig, pick team 1, project type, tech stack
      setRlAnswers(["n", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith({ team: "team-a" });
      expect(captured.success.some((m) => m.includes(".powerplay.json"))).toBe(true);
    });

    it("skips .powerplay.json overwrite when user declines", async () => {
      vi.mocked(hasProjectConfig).mockReturnValue(true);
      // answers: decline reconfig, pick team 1, decline overwrite, project type, tech stack
      setRlAnswers(["n", "1", "n", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).not.toHaveBeenCalled();
      expect(captured.dim.some((m) => m.includes("Keeping existing"))).toBe(true);
    });

    it("overwrites .powerplay.json when user confirms", async () => {
      vi.mocked(hasProjectConfig).mockReturnValue(true);
      // answers: decline reconfig, pick team 1, confirm overwrite, project type, tech stack
      setRlAnswers(["n", "1", "y", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith({ team: "team-a" });
      expect(captured.success.some((m) => m.includes("Created"))).toBe(true);
    });

    // ── Directive tests ──────────────────────────────────────────────────

    it("saves project type and tools as directives", async () => {
      // answers: decline reconfig, pick team 1, decline budget, project type, tools
      setRlAnswers(["n", "1", "n", "web app", "React, TypeScript"]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(mockDirectiveStore.save).toHaveBeenCalledTimes(2);
      expect(mockDirectiveStore.save).toHaveBeenCalledWith(
        expect.objectContaining({ teamId: "id-a", content: "Project type: web app" }),
      );
      expect(mockDirectiveStore.save).toHaveBeenCalledWith(
        expect.objectContaining({
          teamId: "id-a",
          content: "Tools or tech stack: React, TypeScript",
        }),
      );
      expect(captured.success.some((m) => m.includes("directives"))).toBe(true);
    });

    it("skips directives when both answers are empty", async () => {
      // answers: decline reconfig, pick team 1, empty project type, empty tech stack
      setRlAnswers(["n", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(mockDirectiveStore.save).not.toHaveBeenCalled();
    });

    it("saves only project type directive when tools are empty", async () => {
      // answers: decline reconfig, pick team 1, decline budget, project type, empty tools
      setRlAnswers(["n", "1", "n", "API", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(mockDirectiveStore.save).toHaveBeenCalledTimes(1);
      expect(mockDirectiveStore.save).toHaveBeenCalledWith(
        expect.objectContaining({ content: "Project type: API" }),
      );
    });

    it("runs setupTeam directly when no teams exist", async () => {
      mockTeamStore.list.mockReturnValueOnce([]);
      vi.mocked(setupTeam).mockResolvedValueOnce({ teamName: "new-team", category: "engineering" });
      // answers: decline reconfig, project type, tech stack
      setRlAnswers(["n", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(setupTeam).toHaveBeenCalled();
      expect(saveProjectConfig).toHaveBeenCalledWith({ team: "new-team" });
    });

    // ── Budget prompt tests ─────────────────────────────────────────────

    it("skips budget when user declines", async () => {
      // answers: decline reconfig, pick team 1, decline budget, project type, tech stack
      setRlAnswers(["n", "1", "n", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith({ team: "team-a" });
      expect(saveProjectConfig).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenBudget: expect.anything() }),
      );
    });

    it("sets 1M token budget when user selects preset 1", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "1", project type, tech stack
      setRlAnswers(["n", "1", "y", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({ team: "team-a", tokenBudget: 1_000_000 }),
      );
    });

    it("sets 5M token budget when user selects preset 2", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "2", project type, tech stack
      setRlAnswers(["n", "1", "y", "2", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({ team: "team-a", tokenBudget: 5_000_000 }),
      );
    });

    it("sets 10M token budget when user selects preset 3", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "3", project type, tech stack
      setRlAnswers(["n", "1", "y", "3", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({ team: "team-a", tokenBudget: 10_000_000 }),
      );
    });

    it("sets custom token budget when user selects preset 4", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "4", custom "2500000", project type, tech stack
      setRlAnswers(["n", "1", "y", "4", "2500000", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({ team: "team-a", tokenBudget: 2_500_000 }),
      );
    });

    it("leaves unlimited when user selects preset 5", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "5", project type, tech stack
      setRlAnswers(["n", "1", "y", "5", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith({ team: "team-a" });
      expect(saveProjectConfig).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenBudget: expect.anything() }),
      );
    });

    it("leaves unlimited when user presses enter on preset selection", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "" (enter), project type, tech stack
      setRlAnswers(["n", "1", "y", "", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenBudget: expect.anything() }),
      );
    });

    it("warns and leaves unlimited on invalid custom budget", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "4", invalid "-5", project type, tech stack
      setRlAnswers(["n", "1", "y", "4", "-5", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.warn.some((m) => m.includes("Invalid"))).toBe(true);
      expect(saveProjectConfig).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenBudget: expect.anything() }),
      );
    });

    it("shows cost estimates when model pricing is available", async () => {
      // answers: decline reconfig, pick team 1, set budget "y", preset "5" (unlimited), project type, tech stack
      setRlAnswers(["n", "1", "y", "5", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.dim.some((m) => m.includes("$"))).toBe(true);
      expect(captured.dim.some((m) => m.includes("referential only"))).toBe(true);
      expect(captured.dim.some((m) => m.includes("update-pricing"))).toBe(true);
    });

    it("hides cost estimates when model pricing is unknown", async () => {
      vi.mocked(resolveModelPricing).mockReturnValueOnce(null);
      // answers: decline reconfig, pick team 1, set budget "y", preset "1", project type, tech stack
      setRlAnswers(["n", "1", "y", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({ tokenBudget: 1_000_000 }),
      );
      // Should not show dollar estimates
      expect(captured.dim.every((m) => !m.includes("referential only"))).toBe(true);
    });

    it("prompts to trust directory when not already trusted", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      // answers: decline reconfig, pick team 1, decline budget, trust yes, project type, tech stack
      setRlAnswers(["n", "1", "n", "y", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(trustDirectory).toHaveBeenCalled();
      expect(captured.success.some((m) => m.includes("trusted"))).toBe(true);
    });

    it("skips trust prompt when directory is already trusted", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(true);
      // answers: decline reconfig, pick team 1, project type, tech stack (no trust prompt)
      setRlAnswers(["n", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(trustDirectory).not.toHaveBeenCalled();
    });

    it("offers trust when existing config kept (decline overwrite) and directory not trusted", async () => {
      vi.mocked(hasProjectConfig).mockReturnValue(true);
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      // answers: decline reconfig, pick team 1, decline overwrite, trust yes, project type, tools
      setRlAnswers(["n", "1", "n", "y", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(trustDirectory).toHaveBeenCalled();
      expect(captured.success.some((m) => m.includes("trusted"))).toBe(true);
    });

    it("respects trust decline (answer n) without calling trustDirectory", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      // answers: decline reconfig, pick team 1, decline budget, trust NO, read-only NO, project type, tools
      setRlAnswers(["n", "1", "n", "n", "n", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(trustDirectory).not.toHaveBeenCalled();
    });

    it("shows directive list in next steps", async () => {
      // answers: decline reconfig, pick team 1, project type, tech stack
      setRlAnswers(["n", "1", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync([], { from: "user" });

      expect(captured.dim.some((m) => m.includes("powerplay directive list"))).toBe(true);
    });
  });

  // ── init model ────────────────────────────────────────────────────────

  describe("init model", () => {
    it("calls setupModel when provider configured and user does not change", async () => {
      setRlAnswers(["n"]); // don't change provider

      const cmd = createInitCommand();
      await cmd.parseAsync(["model"], { from: "user" });

      expect(setupProvider).not.toHaveBeenCalled();
      expect(setupModel).toHaveBeenCalled();
    });

    it("calls setupProvider then setupModel when user changes provider", async () => {
      setRlAnswers(["y"]); // change provider

      const cmd = createInitCommand();
      await cmd.parseAsync(["model"], { from: "user" });

      expect(setupProvider).toHaveBeenCalled();
      expect(setupModel).toHaveBeenCalled();
    });

    it("sets up provider first when none configured", async () => {
      vi.mocked(resolveProviderConfig).mockImplementation(() => {
        throw new Error("no provider");
      });

      const cmd = createInitCommand();
      await cmd.parseAsync(["model"], { from: "user" });

      expect(captured.warn.some((m) => m.includes("No provider configured"))).toBe(true);
      expect(setupProvider).toHaveBeenCalled();
      expect(setupModel).toHaveBeenCalled();
    });
  });

  // ── init team ─────────────────────────────────────────────────────────

  describe("init team", () => {
    it("calls setupTeam when no default team", async () => {
      // no defaultTeam in config

      const cmd = createInitCommand();
      await cmd.parseAsync(["team"], { from: "user" });

      expect(setupTeam).toHaveBeenCalled();
    });

    it("keeps current team when user says no", async () => {
      mockConfigData.defaultTeam = "existing-team";
      setRlAnswers(["n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["team"], { from: "user" });

      expect(setupTeam).not.toHaveBeenCalled();
      expect(captured.dim.some((m) => m.includes("Keeping current"))).toBe(true);
    });

    it("calls setupTeam when user says yes to reconfigure", async () => {
      mockConfigData.defaultTeam = "existing-team";
      setRlAnswers(["y"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["team"], { from: "user" });

      expect(setupTeam).toHaveBeenCalled();
    });

    it("shows next steps on successful team setup", async () => {
      vi.mocked(setupTeam).mockResolvedValueOnce({ teamName: "new-team", category: "engineering" });

      const cmd = createInitCommand();
      await cmd.parseAsync(["team"], { from: "user" });

      expect(captured.success.some((m) => m.includes("new-team"))).toBe(true);
      expect(captured.info.some((m) => m.includes("Next steps"))).toBe(true);
    });
  });

  // ── init copilot ──────────────────────────────────────────────────────

  describe("init copilot", () => {
    it("completes auth flow and saves token", async () => {
      const cmd = createInitCommand();
      await cmd.parseAsync(["copilot"], { from: "user" });

      expect(mockDeviceFlow.pollForToken).toHaveBeenCalled();
      expect(saveConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          copilotAccessToken: "test-access-token",
          provider: "copilot",
        }),
      );
      expect(captured.success.some((m) => m.includes("authenticated"))).toBe(true);
    });

    it("shows error on auth failure", async () => {
      mockDeviceFlow.pollForToken.mockRejectedValueOnce(new Error("auth timeout"));

      const cmd = createInitCommand();
      await cmd.parseAsync(["copilot"], { from: "user" });

      expect(captured.error.some((m) => m.includes("auth timeout"))).toBe(true);
    });
  });

  // ── init project ──────────────────────────────────────────────────────

  describe("init project", () => {
    it("calls setupTeam when no teams exist", async () => {
      mockTeamStore.list.mockReturnValueOnce([]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(setupTeam).toHaveBeenCalled();
    });

    it("saves project config when team is selected", async () => {
      // answers: team selection "1", override provider "n", override model "n"
      setRlAnswers(["1", "n", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(expect.objectContaining({ team: "team-a" }));
      expect(captured.success.some((m) => m.includes(".powerplay.json"))).toBe(true);
    });

    it("keeps existing config when user declines overwrite", async () => {
      vi.mocked(hasProjectConfig).mockReturnValue(true);
      // answers: team "1", decline overwrite
      setRlAnswers(["1", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).not.toHaveBeenCalled();
      expect(captured.dim.some((m) => m.includes("Keeping existing"))).toBe(true);
    });

    it("falls through to setupTeam when selection is out of range", async () => {
      // answers: out-of-range "99", then provider/model overrides, directives
      setRlAnswers(["99", "n", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(setupTeam).toHaveBeenCalled();
      expect(saveProjectConfig).toHaveBeenCalled();
    });

    it("overwrites existing config when user confirms", async () => {
      vi.mocked(hasProjectConfig).mockReturnValue(true);
      // answers: team "2", confirm overwrite "y", provider override "n", model override "n"
      setRlAnswers(["2", "y", "n", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(expect.objectContaining({ team: "team-b" }));
    });

    it("allows provider override in project config", async () => {
      // answers: team "1", override provider "y", select provider "1" (anthropic), model override "n"
      setRlAnswers(["1", "y", "1", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          team: "team-a",
          provider: "anthropic",
        }),
      );
    });

    it("allows model override in project config", async () => {
      // answers: team "1", provider override "n", model override "y", model id
      setRlAnswers(["1", "n", "y", "claude-haiku"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          team: "team-a",
          defaultModel: "claude-haiku",
        }),
      );
    });

    it("creates directives from project type and tools", async () => {
      // answers: team "1", provider override "n", model override "n", decline budget, project type, tools
      setRlAnswers(["1", "n", "n", "n", "web app", "React, TypeScript"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(mockDirectiveStore.save).toHaveBeenCalledTimes(2);
      expect(mockDirectiveStore.save).toHaveBeenCalledWith(
        expect.objectContaining({ teamId: "id-a", content: "Project type: web app" }),
      );
      expect(mockDirectiveStore.save).toHaveBeenCalledWith(
        expect.objectContaining({
          teamId: "id-a",
          content: "Tools or tech stack: React, TypeScript",
        }),
      );
      expect(captured.success.some((m) => m.includes("directives"))).toBe(true);
    });

    it("sets token budget in project config", async () => {
      // answers: team "1", provider override "n", model override "n", budget "y", preset "2" (5M), type, tools
      setRlAnswers(["1", "n", "n", "y", "2", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).toHaveBeenCalledWith(
        expect.objectContaining({ team: "team-a", tokenBudget: 5_000_000 }),
      );
    });

    it("skips budget in project config when user declines", async () => {
      // answers: team "1", provider override "n", model override "n", decline budget
      setRlAnswers(["1", "n", "n", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(saveProjectConfig).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenBudget: expect.anything() }),
      );
    });

    it("offers trust when directory is not trusted (fresh project init)", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      // answers: team "1", provider override "n", model override "n", decline budget, trust yes, type, tools
      setRlAnswers(["1", "n", "n", "n", "y", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(trustDirectory).toHaveBeenCalled();
      expect(captured.success.some((m) => m.includes("trusted"))).toBe(true);
    });

    it("skips trust prompt when directory is already trusted (project init)", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(true);
      // answers: team "1", provider override "n", model override "n"
      setRlAnswers(["1", "n", "n"]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(trustDirectory).not.toHaveBeenCalled();
    });

    it("offers trust when existing config kept and directory not trusted (project init)", async () => {
      vi.mocked(hasProjectConfig).mockReturnValue(true);
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      // answers: team "1", decline overwrite, trust yes, type, tools
      setRlAnswers(["1", "n", "y", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(trustDirectory).toHaveBeenCalled();
      expect(captured.success.some((m) => m.includes("trusted"))).toBe(true);
    });

    it("respects trust decline in project init", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValue(false);
      // answers: team "1", provider override "n", model override "n", decline budget, trust NO, read-only NO, type, tools
      setRlAnswers(["1", "n", "n", "n", "n", "n", "", ""]);

      const cmd = createInitCommand();
      await cmd.parseAsync(["project"], { from: "user" });

      expect(trustDirectory).not.toHaveBeenCalled();
    });
  });
});
