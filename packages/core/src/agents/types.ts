import { z } from "zod";

// Skill levels for agent specialization
export const SkillLevel = z.enum(["junior", "mid", "senior", "staff", "principal"]);
export type SkillLevel = z.infer<typeof SkillLevel>;

export const AgentSkillSchema = z.object({
  name: z.string().min(1),
  level: SkillLevel,
  description: z.string(),
});
export type AgentSkill = z.infer<typeof AgentSkillSchema>;

export const RoleCategory = z.enum([
  "engineering",
  "research",
  "content",
  "design",
  "marketing",
  "general",
]);
export type RoleCategory = z.infer<typeof RoleCategory>;

export const AgentRoleSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  domain: z.string().min(1),
  category: RoleCategory.default("engineering"),
  responsibilities: z.array(z.string()),
  systemPrompt: z.string(),
});
export type AgentRole = z.infer<typeof AgentRoleSchema>;

export const AgentModel = z.string().min(1);
export type AgentModel = z.infer<typeof AgentModel>;

export const AgentDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: AgentRoleSchema,
  skills: z.array(AgentSkillSchema),
  personality: z.string(),
  tools: z.array(z.string()),
  model: AgentModel,
  temperature: z.number().min(0).max(2).optional(),
});
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;
