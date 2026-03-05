import { z } from "zod";
import { AgentDefinitionSchema } from "../agents/types.js";

// ── Member Status ───────────────────────────────────────────────────────────

export const MemberStatus = z.enum([
  "active",
  "idle",
  "busy",
  "offline",
  "waiting-on-user",
  "waiting-on-agent",
  "blocked",
]);
export type MemberStatus = z.infer<typeof MemberStatus>;

// ── Team Member ─────────────────────────────────────────────────────────────

export const TeamMemberSchema = z.object({
  agent: AgentDefinitionSchema,
  status: MemberStatus.default("idle"),
  currentTask: z.string().optional(),
  waitingOn: z.string().optional(), // agent id, "user", or reason for being blocked
});
export type TeamMember = z.infer<typeof TeamMemberSchema>;

// ── Naming Strategy ─────────────────────────────────────────────────────────

export const NamingStrategy = z.enum(["role-title", "phonetic", "celestial", "numbered", "custom"]);
export type NamingStrategy = z.infer<typeof NamingStrategy>;

// ── Team Config ─────────────────────────────────────────────────────────────

export const TeamConfigSchema = z.object({
  id: z.string().min(1),
  name: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1, { message: "Team name must not be empty or whitespace-only" })),
  description: z.string(),
  manager: AgentDefinitionSchema,
  members: z.array(TeamMemberSchema),
  namingStrategy: NamingStrategy.default("role-title"),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type TeamConfig = z.infer<typeof TeamConfigSchema>;

// ── Create Team Input ───────────────────────────────────────────────────────

export const CreateTeamInputSchema = TeamConfigSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateTeamInput = z.infer<typeof CreateTeamInputSchema>;
