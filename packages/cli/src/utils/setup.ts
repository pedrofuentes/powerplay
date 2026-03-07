import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  TaskStore,
  SessionStore,
  KnowledgeStore,
  QuestionStore,
  DirectiveStore,
  SecurityManager,
  getDefaultSecurityPolicy,
  type SecurityPolicy,
} from "@powerplay/core";

// ── Store bundle ────────────────────────────────────────────────────────────

export interface StoreBundle {
  taskStore: TaskStore;
  sessionStore: SessionStore;
  knowledgeStore: KnowledgeStore;
  questionStore: QuestionStore;
  directiveStore: DirectiveStore;
}

export function createStores(): StoreBundle {
  return {
    taskStore: new TaskStore(),
    sessionStore: new SessionStore(),
    knowledgeStore: new KnowledgeStore(),
    questionStore: new QuestionStore(),
    directiveStore: new DirectiveStore(),
  };
}

// ── Security setup ──────────────────────────────────────────────────────────

export interface SecuritySetupResult {
  securityManager: SecurityManager;
  workingDirectory: string;
}

export function createSecuritySetup(
  config: {
    security?: SecurityPolicy;
    devMode?: boolean;
    sandboxPath?: string;
  },
  options?: { onDevMode?: (workingDirectory: string) => void },
): SecuritySetupResult {
  const defaultPolicy = getDefaultSecurityPolicy();
  const securityPolicy = config.security ?? defaultPolicy;
  let workingDirectory = process.cwd();
  if (config.devMode) {
    const sandboxPath = config.sandboxPath
      ? resolve(config.sandboxPath)
      : resolve(process.cwd(), "sandbox");
    if (!existsSync(sandboxPath)) {
      mkdirSync(sandboxPath, { recursive: true });
    }
    workingDirectory = sandboxPath;
    options?.onDevMode?.(workingDirectory);
  }
  const policyWithCwd = {
    ...securityPolicy,
    fileSystemPolicy: {
      ...securityPolicy.fileSystemPolicy,
      workingDirectory,
    },
  };
  const securityManager = new SecurityManager({ policy: policyWithCwd });
  return { securityManager, workingDirectory };
}
