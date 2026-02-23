// @copilot-leader/core — shared domain logic
// This barrel export will grow as we add agents, teams, tasks, messages, and engine modules.

export const VERSION = "0.1.0";

export * from "./agents/types.js";
export { AgentRegistry } from "./agents/registry.js";

export * from "./tasks/types.js";
export { TaskBoard } from "./tasks/board.js";

export * from "./messages/types.js";
export { MessageBus } from "./messages/bus.js";
export { ConversationHistory } from "./messages/history.js";

export * from "./team/types.js";
export { TeamBuilder } from "./team/builder.js";
export { TeamManager } from "./team/manager.js";

export {
  loadRoleTemplate,
  loadAllRoleTemplates,
  createAgentFromRole,
  loadTeamPreset,
  loadAllTeamPresets,
} from "./agents/templates/loader.js";
