import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LIVE, HAS_PROVIDER, MODEL, createVerifiedProvider, verbose } from "./setup.js";
import { Orchestrator } from "../../src/engine/orchestrator.js";
import { TeamBuilder } from "../../src/team/builder.js";
import { AgentRegistry } from "../../src/agents/registry.js";
import { loadRoleTemplate, createAgentFromRole } from "../../src/agents/templates/loader.js";
import type { AIProvider } from "../../src/engine/providers/types.js";

let liveProvider: AIProvider | undefined;
let connected = false;

if (LIVE && HAS_PROVIDER) {
  try {
    const result = await createVerifiedProvider();
    liveProvider = result.provider;
    connected = result.connected;
  } catch {
    connected = false;
  }
}

describe.skipIf(!LIVE || !HAS_PROVIDER || !connected)("Live E2E Workflow", () => {
  let tmpDir: string;
  let orchestrator: Orchestrator;
  let registry: AgentRegistry;

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "powerplay-live-"));

    registry = new AgentRegistry();

    const managerRole = loadRoleTemplate("manager");
    const devRole = loadRoleTemplate("developer");

    const managerAgent = createAgentFromRole(managerRole, { model: MODEL });
    const devAgent = createAgentFromRole(devRole, { model: MODEL });

    registry.add(managerAgent);
    registry.add(devAgent);

    const team = new TeamBuilder()
      .setName("Live Test Team")
      .setDescription("E2E live test team")
      .setManager(managerAgent)
      .addMember(devAgent)
      .build();

    const provider = liveProvider!;

    orchestrator = new Orchestrator({
      team,
      provider,
      defaultModel: MODEL,
    });
  });

  afterAll(() => {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it("should plan a simple objective", async () => {
    const objective = "Create a hello world function";
    verbose("→ Objective:", objective);
    const start = Date.now();

    const tasks = await orchestrator.plan(objective);

    const elapsed = Date.now() - start;
    console.log(`  ⏱  plan() took ${elapsed}ms`);

    verbose("← Plan result:", tasks.length, "tasks");
    for (const task of tasks) {
      verbose(`  📋 [${task.status}] ${task.title}`);
      if (task.assignee) verbose(`     Assignee: ${task.assignee}`);
      if (task.description) verbose(`     ${task.description.slice(0, 120)}`);
    }

    expect(tasks).toBeDefined();
    expect(Array.isArray(tasks)).toBe(true);
    expect(tasks.length).toBeGreaterThan(0);

    for (const task of tasks) {
      expect(task.title).toBeTruthy();
      expect(task.title.length).toBeGreaterThan(0);
    }
  }, 60_000);

  it("should approve plan and check agent statuses", async () => {
    const start = Date.now();

    await orchestrator.approvePlan();

    const elapsed = Date.now() - start;
    console.log(`  ⏱  approvePlan() took ${elapsed}ms`);

    const allTasks = orchestrator.listAllTasks();
    const approved = allTasks.filter((t) => t.status === "approved");
    verbose("← Approved:", approved.length, "tasks");

    const statuses = orchestrator.getAgentStatuses();
    verbose("← Agent statuses:");
    for (const [agentId, status] of statuses.entries()) {
      const statusStr = typeof status === "object" ? JSON.stringify(status) : String(status);
      verbose(`  🤖 ${agentId}: ${statusStr}`);
    }

    expect(approved.length).toBeGreaterThan(0);
    expect(statuses).toBeDefined();
    expect(statuses.size).toBeGreaterThan(0);
  }, 60_000);

  it("should chat with manager about tasks", async () => {
    const question = "What tasks are on the board?";
    verbose("→ User:", question);
    const start = Date.now();

    const response = await orchestrator.chatWithManager(question);

    const elapsed = Date.now() - start;
    console.log(`  ⏱  chatWithManager() took ${elapsed}ms`);

    verbose("← Manager:", response || "(empty — model used tool calls)");

    // Response may be empty if the model chose tool calls instead of text
    expect(response).toBeDefined();
    expect(typeof response).toBe("string");
  }, 60_000);
});
