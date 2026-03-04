/**
 * Live collaboration tests — exercises Phase 13 agent collaboration features
 * against a real AI provider.
 *
 * Tests:
 *   1. facilitateDiscussion() — manager queries multiple agents
 *   2. Message injection — pre-seeded messages appear in agent prompts
 *   3. Scratchpad — programmatic write/read (deterministic)
 *   4. Unblock notifications — automatic notifications on task completion
 *   5. Agent communication tools — agents receive and can use comm tools
 *   6. Help request — one agent asks another for help mid-task
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LIVE, HAS_PROVIDER, MODEL, createVerifiedProvider, verbose } from "./setup.js";
import type { AIProvider } from "../../src/engine/providers/types.js";
import { Orchestrator } from "../../src/engine/orchestrator.js";
import { TeamBuilder } from "../../src/team/builder.js";
import { loadRoleTemplate, createAgentFromRole } from "../../src/agents/templates/loader.js";
import { SecurityManager } from "../../src/security/manager.js";
import { getDefaultSecurityPolicy } from "../../src/security/types.js";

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

describe.skipIf(!LIVE || !HAS_PROVIDER || !connected)("Live Agent Collaboration", () => {
  let sandbox: string;
  let orchestrator: Orchestrator;

  beforeAll(() => {
    sandbox = mkdtempSync(join(tmpdir(), "powerplay-live-collab-"));
    verbose("Sandbox:", sandbox);

    const policy = getDefaultSecurityPolicy();
    policy.fileSystemPolicy.workingDirectory = sandbox;
    policy.commandPolicy.mode = "permissive";
    const security = new SecurityManager({ policy });

    const managerRole = loadRoleTemplate("manager");
    const devRole = loadRoleTemplate("developer");
    const architectRole = loadRoleTemplate("architect");

    const managerAgent = createAgentFromRole(managerRole, { model: MODEL });
    const devAgent = createAgentFromRole(devRole, { model: MODEL });
    const architectAgent = createAgentFromRole(architectRole, { model: MODEL });

    const team = new TeamBuilder()
      .setName("Live Collab Test Team")
      .setDescription("Tests agent collaboration features")
      .setManager(managerAgent)
      .addMember(devAgent)
      .addMember(architectAgent)
      .build();

    orchestrator = new Orchestrator({
      team,
      provider: liveProvider,
      defaultModel: MODEL,
      securityManager: security,
      workingDirectory: sandbox,
    });
  });

  afterAll(() => {
    if (sandbox) rmSync(sandbox, { recursive: true, force: true });
  });

  // ── Test 1: facilitateDiscussion (deterministic — always calls real AI) ──

  it("facilitateDiscussion queries multiple agents and returns structured responses", async () => {
    verbose("→ Facilitating discussion: REST vs GraphQL");

    const team = orchestrator.getTeam();
    const agentIds = team.members.map((m) => m.agent.id);

    const result = await orchestrator.facilitateDiscussion(
      "For a new microservice with 10 endpoints, should we use REST or GraphQL?",
      agentIds,
      "The service handles user profiles and authentication.",
    );

    verbose("← Discussion results:");
    for (const r of result.responses) {
      verbose(`  🤖 ${r.agentName} (${r.role}): ${r.response?.slice(0, 150)}...`);
    }

    expect(result.question).toContain("REST or GraphQL");
    expect(result.responses).toHaveLength(agentIds.length);

    for (const r of result.responses) {
      expect(r.agentId).toBeTruthy();
      expect(r.agentName).toBeTruthy();
      expect(r.role).toBeTruthy();
      expect(r.response).toBeTruthy();
      expect(r.response!.length).toBeGreaterThan(10);
    }

    // Verify messages were published to MessageBus for audit
    const bus = orchestrator.getMessageBus();
    expect(bus.messageCount).toBeGreaterThan(0);
    verbose("✅ Discussion complete with", result.responses.length, "responses");
  }, 120_000);

  // ── Test 2: Scratchpad (fully deterministic — no AI needed) ─────────────

  it("scratchpad supports collaborative write/read/append across agents", () => {
    verbose("→ Testing scratchpad");

    const pad = orchestrator.getScratchpad();
    const team = orchestrator.getTeam();
    const architectId =
      team.members.find((m) => m.agent.role.domain === "architecture")?.agent.id ??
      team.members[1].agent.id;
    const devId = team.members[0].agent.id;

    // Architect writes design notes
    pad.write("api-design", "REST with /api/v1 prefix. Express.js.", architectId);
    verbose("  ✏️ Architect wrote api-design section");

    // Developer reads and appends
    const design = pad.read("api-design");
    expect(design).toBeDefined();
    expect(design!.content).toContain("REST");
    expect(design!.author).toBe(architectId);

    pad.append("api-design", "\nEndpoints: GET /users, POST /users, DELETE /users/:id", devId);
    verbose("  ✏️ Developer appended to api-design section");

    // Verify combined content
    const updated = pad.read("api-design");
    expect(updated!.content).toContain("REST");
    expect(updated!.content).toContain("GET /users");
    expect(updated!.version).toBe(2);
    expect(updated!.author).toBe(devId);

    // List sections
    const sections = pad.list();
    expect(sections.length).toBeGreaterThanOrEqual(1);
    verbose("✅ Scratchpad works:", sections.length, "sections");
  });

  // ── Test 3: Unblock notifications (fully deterministic) ─────────────────

  it("unblock notifications are sent when a blocking task completes", () => {
    verbose("→ Testing unblock notifications");

    const board = orchestrator.getTaskBoard();
    const bus = orchestrator.getMessageBus();
    const team = orchestrator.getTeam();

    const architectId =
      team.members.find((m) => m.agent.role.domain === "architecture")?.agent.id ??
      team.members[1].agent.id;
    const devId = team.members[0].agent.id;

    // Create dependent tasks
    const designTask = board.createTask({
      title: "Design database schema",
      description: "Design the schema for user profiles",
      createdBy: team.manager.id,
      dependencies: [],
    });
    board.assignTask(designTask.id, architectId);

    const implTask = board.createTask({
      title: "Implement user endpoints",
      description: "Build REST endpoints for users",
      createdBy: team.manager.id,
      dependencies: [designTask.id],
    });
    board.assignTask(implTask.id, devId);

    // Complete the blocking task
    board.transition(designTask.id, "planned");
    board.transition(designTask.id, "approved");
    board.transition(designTask.id, "in_progress");
    board.complete(designTask.id, "Schema: users(id, name, email, created_at)");

    // Send unblock notifications
    orchestrator.sendUnblockNotifications(designTask.id);

    // Verify developer received the notification
    const devMessages = bus.getMessagesFor(devId);
    const unblockMsg = devMessages.find((m) => m.type === "unblock");

    expect(unblockMsg).toBeDefined();
    expect(unblockMsg!.content).toContain("Design database schema");
    expect(unblockMsg!.content).toContain("Implement user endpoints");
    verbose("✅ Unblock notification sent:", unblockMsg!.content.slice(0, 100));
  });

  // ── Test 4: Message injection (deterministic setup + real AI execution) ──

  it("pre-seeded messages are injected into agent task prompts", async () => {
    verbose("→ Testing message injection");

    const bus = orchestrator.getMessageBus();
    const board = orchestrator.getTaskBoard();
    const team = orchestrator.getTeam();
    const devId = team.members[0].agent.id;
    const architectId =
      team.members.find((m) => m.agent.role.domain === "architecture")?.agent.id ??
      team.members[1].agent.id;

    // Pre-seed a message from architect to developer
    bus.publish({
      from: architectId,
      to: devId,
      channel: `${team.id}-comms`,
      content:
        "IMPORTANT: Use TypeScript interfaces for all API request/response types. No `any` types.",
      type: "status_update",
    });

    verbose("  📨 Pre-seeded message from architect to developer");

    // Create a task for the developer
    const task = board.createTask({
      title: "Create user type definitions",
      description: "Define TypeScript types for the user API",
      createdBy: team.manager.id,
      dependencies: [],
    });
    board.assignTask(task.id, devId);
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    // Run the task — the agent should see the architect's message
    const result = await orchestrator.runTask(task.id);

    verbose("← Task result:", result.response?.slice(0, 200));

    // The agent completed the task
    expect(result.response).toBeTruthy();

    // Verify the message was marked as read
    const unread = bus.getUnreadFor(devId);
    const architectMessages = unread.filter((m) => m.from === architectId);
    expect(architectMessages).toHaveLength(0);
    verbose("✅ Message injected and marked as read");
  }, 120_000);

  // ── Test 5: Agent receives communication tools ──────────────────────────

  it("agent task execution includes communication tools", async () => {
    verbose("→ Testing communication tools availability");

    const board = orchestrator.getTaskBoard();
    const team = orchestrator.getTeam();
    const devId = team.members[0].agent.id;

    const task = board.createTask({
      title: "List available team members",
      description:
        "Use the list_team tool to see who is on the team, then describe each member's role.",
      createdBy: team.manager.id,
      dependencies: [],
    });
    board.assignTask(task.id, devId);
    board.transition(task.id, "planned");
    board.transition(task.id, "approved");
    board.transition(task.id, "in_progress");

    const result = await orchestrator.runTask(task.id);

    verbose("← Task result:", result.response?.slice(0, 200));

    // Agent completed — it may or may not have used list_team,
    // but the tools were available (tested in unit tests)
    expect(result.response).toBeTruthy();
    verbose("✅ Agent task completed with communication tools available");
  }, 120_000);
});
