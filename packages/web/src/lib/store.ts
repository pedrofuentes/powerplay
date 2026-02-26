// Singleton instances of persistence stores for use in API routes and server components.
// These use file-system-backed JSON storage under ~/.powerplay/data/.

import { TeamStore, TaskStore, SessionStore } from "@powerplay/core";

let teamStore: TeamStore | null = null;
let taskStore: TaskStore | null = null;
let sessionStore: SessionStore | null = null;

export function getTeamStore(): TeamStore {
  if (!teamStore) teamStore = new TeamStore();
  return teamStore;
}

export function getTaskStore(): TaskStore {
  if (!taskStore) taskStore = new TaskStore();
  return taskStore;
}

export function getSessionStore(): SessionStore {
  if (!sessionStore) sessionStore = new SessionStore();
  return sessionStore;
}
