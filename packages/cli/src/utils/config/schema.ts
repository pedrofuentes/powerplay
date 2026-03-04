import type { SecurityPolicy } from "@powerplay/core";
import { z } from "zod";

// ── Trust entry schema ──────────────────────────────────────────────────────

export const TrustedDirectoryEntrySchema = z.object({
  path: z.string(),
  mode: z.enum(["read-only", "full"]).default("full"),
  expiresAt: z.string().optional(),
});
export type TrustedDirectoryEntry = z.infer<typeof TrustedDirectoryEntrySchema>;

// ── CLI Config Schema ───────────────────────────────────────────────────────

/** @public */
export const CliConfigSchema = z
  .object({
    anthropicKey: z.string().optional(),
    defaultTeam: z.string().optional(),
    activeTeamId: z.string().optional(),
    provider: z
      .enum(["anthropic", "cloudflare-gateway", "github-models", "copilot", "openai", "ollama"])
      .optional(),
    defaultModel: z.string().optional(),
    openaiApiKey: z.string().optional(),
    ollamaBaseUrl: z.string().optional(),
    cloudflareAccountId: z.string().optional(),
    cloudflareGatewayId: z.string().optional(),
    cloudflareApiToken: z.string().optional(),
    cfUpstream: z.string().optional(),
    cfUpstreamApiKey: z.string().optional(),
    githubToken: z.string().optional(),
    copilotAccessToken: z.string().optional(),
    tokenBudget: z.number().int().positive().optional(),
    releaseChannel: z.enum(["stable", "beta", "edge"]).optional(),
    // Security policy stored as pass-through (validated by core)
    security: z.any().optional(),
    /** Dev mode: use sandbox directory for agent file operations */
    devMode: z.boolean().optional(),
    /** Custom sandbox path (defaults to ./sandbox relative to cwd) */
    sandboxPath: z.string().optional(),
    /** Maximum number of tasks/conversations to run in parallel (0 = unlimited) */
    maxConcurrentTasks: z.number().int().min(0).optional(),
    /** Maximum questions an agent can ask the user per task (0 = unlimited) */
    maxQuestionsPerAgentPerTask: z.number().int().min(0).optional(),
    /** Timeout in seconds for user question responses (0 = no timeout). Default: 300 */
    questionTimeout: z.number().int().min(0).optional(),
    /** Directories permanently trusted for agent file operations (legacy: string[]) */
    trustedDirectories: z.array(z.union([z.string(), TrustedDirectoryEntrySchema])).optional(),
    /** Files explicitly unprotected (override default protected patterns) */
    unprotectedFiles: z.array(z.string()).optional(),
    /** Protect git-tracked files more strictly */
    protectGitTracked: z.boolean().optional(),
    /** User-configured model pricing overrides: model ID → "inputPer1M/outputPer1M" */
    modelPricing: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export type CliConfig = z.infer<typeof CliConfigSchema> & {
  security?: SecurityPolicy;
};

// ── Project Config (.powerplay.json) ────────────────────────────────────────

export const ProjectConfigSchema = z
  .object({
    team: z.string(),
    provider: z
      .enum(["anthropic", "cloudflare-gateway", "github-models", "copilot", "openai", "ollama"])
      .optional(),
    defaultModel: z.string().optional(),
    sandboxPath: z.string().optional(),
    devMode: z.boolean().optional(),
    /** Token budget for the project (cumulative across runs) */
    tokenBudget: z.number().int().positive().optional(),
    /** Cumulative tokens consumed across all runs */
    tokenUsage: z.number().int().nonnegative().optional(),
    /** Maximum number of tasks/conversations to run in parallel (0 = unlimited) */
    maxConcurrentTasks: z.number().int().min(0).optional(),
    /** Maximum questions an agent can ask the user per task (0 = unlimited) */
    maxQuestionsPerAgentPerTask: z.number().int().min(0).optional(),
    /** Timeout in seconds for user question responses (0 = no timeout). Default: 300 */
    questionTimeout: z.number().int().min(0).optional(),
  })
  .strict();

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

export type EffectiveConfig = CliConfig & {
  teamSource: "project" | "global";
  projectConfigPath?: string;
};
