// Singleton instances of persistence stores for use in API routes and server components.
// These use file-system-backed JSON storage under ~/.copilot-leader/data/.

import { TeamStore, TaskStore } from "@copilot-leader/core";

let teamStore: TeamStore | null = null;
let taskStore: TaskStore | null = null;

export function getTeamStore(): TeamStore {
  if (!teamStore) teamStore = new TeamStore();
  return teamStore;
}

export function getTaskStore(): TaskStore {
  if (!taskStore) taskStore = new TaskStore();
  return taskStore;
}
