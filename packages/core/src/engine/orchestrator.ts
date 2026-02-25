import type { TeamConfig } from "../team/types.js";
import type { Task } from "../tasks/types.js";
import type {
  AgentExecutorOptions,
  AgentRunResult,
  ExecutionContext,
  MemoryManagerOptions,
  StreamEvent,
} from "./types.js";
import type { AIProvider } from "./providers/types.js";
import { nanoid } from "nanoid";
import { TaskBoard } from "../tasks/board.js";
import { MessageBus } from "../messages/bus.js";
import { AgentExecutor } from "./executor.js";
import { ManagerAgent } from "./manager.js";
import type { TaskStore } from "../persistence/tasks.js";
import type { SessionStore } from "../persistence/sessions.js";
import type { KnowledgeStore, KnowledgeEntry } from "../persistence/knowledge.js";

// ── Orchestrator Events ─────────────────────────────────────────────────────

export type OrchestratorEvent =
  | { type: "plan_created"; tasks: Task[] }
  | { type: "plan_approved" }
  | { type: "plan_rejected"; reason: string }
  | { type: "task_approved"; taskId: string }
  | { type: "task_rejected"; taskId: string; reason: string }
  | { type: "task_started"; taskId: string }
  | { type: "task_completed"; taskId: string; result: AgentRunResult }
  | { type: "task_failed"; taskId: string; error: string }
  | { type: "execution_complete"; summary: string }
  | { type: "message"; from: string; to: string; content: string };

// ── Orchestrator Options ────────────────────────────────────────────────────

export interface OrchestratorOptions {
  team: TeamConfig;
  apiKey?: string;
  provider?: AIProvider;
  taskStore?: TaskStore;
  sessionStore?: SessionStore;
  knowledgeStore?: KnowledgeStore;
  memoryOptions?: MemoryManagerOptions;
}

// ── Orchestrator ────────────────────────────────────────────────────────────

export class Orchestrator {
  private team: TeamConfig;
  private executor: AgentExecutor;
  private manager: ManagerAgent;
  private taskBoard: TaskBoard;
  private messageBus: MessageBus;
  private context: ExecutionContext;
  private listeners: Set<(event: OrchestratorEvent) => void> = new Set();
  private plannedTasks: Task[] = [];
  private agentSessions: Map<string, string> = new Map(); // agentId -> sessionId
  private taskStore?: TaskStore;
  private knowledgeStore?: KnowledgeStore;

  constructor(teamOrOptions: TeamConfig | OrchestratorOptions, apiKey?: string) {
    // Support both old (team, apiKey) and new (options) signatures
    let team: TeamConfig;
    let resolvedApiKey: string | undefined;
    let resolvedProvider: AIProvider | undefined;
    let sessionStore: SessionStore | undefined;
    let memoryOptions: MemoryManagerOptions | undefined;

    if (apiKey !== undefined) {
      // Old signature: constructor(team, apiKey)
      team = teamOrOptions as TeamConfig;
      resolvedApiKey = apiKey;
    } else {
      // New signature: constructor(options)
      const options = teamOrOptions as OrchestratorOptions;
      team = options.team;
      resolvedApiKey = options.apiKey;
      resolvedProvider = options.provider;
      this.taskStore = options.taskStore;
      sessionStore = options.sessionStore;
      this.knowledgeStore = options.knowledgeStore;
      memoryOptions = options.memoryOptions;
    }

    this.team = team;
    this.taskBoard = new TaskBoard();
    this.messageBus = new MessageBus();

    // Build executor options with session persistence and memory management
    const executorOptions: AgentExecutorOptions = resolvedProvider
      ? { provider: resolvedProvider }
      : { apiKey: resolvedApiKey };

    if (sessionStore) {
      executorOptions.sessionStore = sessionStore;
      executorOptions.teamId = team.id;
    }
    if (memoryOptions) {
      executorOptions.memoryOptions = memoryOptions;
    }

    this.executor = new AgentExecutor(executorOptions);

    this.context = {
      taskBoard: this.taskBoard,
      messageBus: this.messageBus,
      teamId: team.id,
      members: team.members.map((m) => m.agent),
    };

    this.manager = new ManagerAgent(team.manager, this.context, this.executor);

    // If a task store is provided, load existing tasks into the board
    if (this.taskStore) {
      this.loadTasksFromStore();
    }
  }

  // ── Persistence Helpers ──────────────────────────────────────────────

  private loadTasksFromStore(): void {
    if (!this.taskStore) return;
    const tasks = this.taskStore.list();
    for (const task of tasks) {
      // Import tasks directly into the board's internal state
      this.taskBoard.importTask(task);
    }
  }

  private persistTask(taskId: string): void {
    if (!this.taskStore) return;
    const task = this.taskBoard.getTask(taskId);
    if (task) {
      this.taskStore.save(task);
    }
  }

  private persistAllPlannedTasks(): void {
    if (!this.taskStore) return;
    for (const task of this.plannedTasks) {
      const current = this.taskBoard.getTask(task.id);
      if (current) {
        this.taskStore.save(current);
      }
    }
  }

  // ── Knowledge Helpers ──────────────────────────────────────────────────

  private extractKnowledge(task: Task, response: string): void {
    if (!this.knowledgeStore) return;

    const entry: KnowledgeEntry = {
      id: nanoid(),
      teamId: this.team.id,
      scope: "team",
      scopeId: this.team.id,
      type: "task_result",
      content: response.slice(0, 2000),
      source: `task:${task.id}`,
      tags: this.extractTags(task.title, task.description),
      importance: this.inferImportance(task),
      createdAt: new Date(),
    };

    this.knowledgeStore.save(entry);
  }

  private extractTags(title: string, description: string): string[] {
    const text = `${title} ${description}`;
    const words = text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3);
    return [...new Set(words)].slice(0, 10);
  }

  private inferImportance(task: Task): number {
    switch (task.priority) {
      case "critical": return 0.9;
      case "high": return 0.7;
      case "medium": return 0.5;
      case "low": return 0.3;
      default: return 0.5;
    }
  }

  private buildKnowledgeContext(task: Task): string {
    if (!this.knowledgeStore) return "";

    const results = this.knowledgeStore.query({
      text: `${task.title} ${task.description}`,
      teamId: this.team.id,
      limit: 5,
    });

    if (results.length === 0) return "";

    const context = results
      .map((r) => `- [${r.entry.type}] ${r.entry.content.slice(0, 500)}`)
      .join("\n");

    return `\nRelevant context from previous work:\n${context}\n`;
  }

  // ── Plan ──────────────────────────────────────────────────────────────

  async plan(objective: string): Promise<Task[]> {
    const tasks = await this.manager.decompose(objective);
    this.plannedTasks = tasks;
    this.persistAllPlannedTasks();
    this.emit({ type: "plan_created", tasks });
    return tasks;
  }

  async *streamPlan(objective: string): AsyncGenerator<StreamEvent> {
    // Stream the decomposition events to the caller
    yield* this.manager.streamDecompose(objective);

    // After streaming completes, persist tasks and emit event
    const tasks = this.taskBoard.listTasks().filter(
      (t) => t.status === "pending",
    );
    this.plannedTasks = tasks;
    this.persistAllPlannedTasks();
    this.emit({ type: "plan_created", tasks });
  }

  // ── Plan Approval / Rejection ─────────────────────────────────────────

  async approvePlan(): Promise<void> {
    for (const task of this.plannedTasks) {
      const current = this.taskBoard.getTask(task.id);
      if (current && current.status === "pending") {
        this.taskBoard.submitPlan(task.id, current.description);
        this.taskBoard.approve(task.id);
        this.persistTask(task.id);
      }
    }
    this.emit({ type: "plan_approved" });
  }

  async rejectPlan(reason: string): Promise<void> {
    for (const task of this.plannedTasks) {
      const current = this.taskBoard.getTask(task.id);
      if (current && current.status === "pending") {
        this.taskBoard.reject(task.id, reason);
        this.persistTask(task.id);
      }
    }
    this.plannedTasks = [];
    this.emit({ type: "plan_rejected", reason });
  }

  // ── Individual Task Approval / Rejection ────────────────────────────

  approveTask(taskId: string): Task {
    const task = this.taskBoard.getTask(taskId);
    if (!task) {
      throw new Error(`Task "${taskId}" not found`);
    }
    // If pending, move through planned → approved
    if (task.status === "pending") {
      this.taskBoard.submitPlan(taskId, task.description);
      this.taskBoard.approve(taskId);
    } else if (task.status === "planned") {
      this.taskBoard.approve(taskId);
    } else {
      throw new Error(
        `Task "${taskId}" is in status "${task.status}" and cannot be approved`,
      );
    }
    this.persistTask(taskId);
    const updated = this.taskBoard.getTaskOrThrow(taskId);
    this.emit({ type: "task_approved", taskId });
    return updated;
  }

  rejectTask(taskId: string, reason: string): Task {
    const task = this.taskBoard.getTask(taskId);
    if (!task) {
      throw new Error(`Task "${taskId}" not found`);
    }
    this.taskBoard.reject(taskId, reason);
    this.persistTask(taskId);
    const updated = this.taskBoard.getTaskOrThrow(taskId);
    this.emit({ type: "task_rejected", taskId, reason });
    return updated;
  }

  // ── Execute ───────────────────────────────────────────────────────────

  async execute(): Promise<string> {
    // Assign tasks via the manager
    const approvedTasks = this.taskBoard.listTasks({ status: "approved" });
    if (approvedTasks.length > 0) {
      await this.manager.assignTasks(approvedTasks);
      // Persist assignment changes
      for (const task of approvedTasks) {
        this.persistTask(task.id);
      }
    }

    // Run all approved tasks respecting dependencies
    let readyTasks = this.taskBoard.getReadyTasks();

    while (readyTasks.length > 0) {
      // Execute all ready tasks (could be parallelized in the future)
      const results: Promise<void>[] = readyTasks.map(async (task) => {
        try {
          this.emit({ type: "task_started", taskId: task.id });
          this.taskBoard.transition(task.id, "in_progress");
          this.persistTask(task.id);

          const result = await this.runTask(task.id);

          // Complete the task with the response
          this.taskBoard.complete(
            task.id,
            result.response || "Task completed",
          );
          this.persistTask(task.id);

          // Extract knowledge from completed task
          this.extractKnowledge(task, result.response || "");

          this.emit({
            type: "task_completed",
            taskId: task.id,
            result,
          });
        } catch (err) {
          const errorMsg =
            err instanceof Error ? err.message : String(err);
          this.taskBoard.reject(task.id, errorMsg);
          this.persistTask(task.id);
          this.emit({
            type: "task_failed",
            taskId: task.id,
            error: errorMsg,
          });
        }
      });

      await Promise.all(results);

      // Check for newly ready tasks
      readyTasks = this.taskBoard.getReadyTasks();
    }

    // Synthesize results
    const completedTasks = this.taskBoard.listTasks({
      status: "completed",
    });
    const summary = await this.manager.synthesize(completedTasks);

    this.emit({ type: "execution_complete", summary });
    return summary;
  }

  // ── Run Single Task ───────────────────────────────────────────────────

  async runTask(taskId: string): Promise<AgentRunResult> {
    const task = this.taskBoard.getTaskOrThrow(taskId);
    const assigneeId = task.assignee;

    // Find the agent definition for the assignee
    let agentDef = this.team.members.find(
      (m) => m.agent.id === assigneeId,
    )?.agent;

    // Fall back to manager if no assignee or agent not found
    if (!agentDef) {
      agentDef = this.team.manager;
    }

    // Get or create session for this agent
    let sessionId = this.agentSessions.get(agentDef.id);
    if (!sessionId) {
      const session = this.executor.createSession(agentDef);
      sessionId = session.id;
      this.agentSessions.set(agentDef.id, sessionId);
    }

    // Inject knowledge context
    const knowledgeContext = this.buildKnowledgeContext(task);

    const prompt = `Execute the following task:

Title: ${task.title}
Description: ${task.description}
Priority: ${task.priority ?? "medium"}
${knowledgeContext}
Provide a detailed result of your work.`;

    return this.executor.run(sessionId, prompt);
  }

  async *streamRunTask(taskId: string): AsyncGenerator<StreamEvent> {
    const task = this.taskBoard.getTaskOrThrow(taskId);
    const assigneeId = task.assignee;

    // Find the agent definition for the assignee
    let agentDef = this.team.members.find(
      (m) => m.agent.id === assigneeId,
    )?.agent;

    // Fall back to manager if no assignee or agent not found
    if (!agentDef) {
      agentDef = this.team.manager;
    }

    // Get or create session for this agent
    let sessionId = this.agentSessions.get(agentDef.id);
    if (!sessionId) {
      const session = this.executor.createSession(agentDef);
      sessionId = session.id;
      this.agentSessions.set(agentDef.id, sessionId);
    }

    // Inject knowledge context
    const knowledgeContext = this.buildKnowledgeContext(task);

    const prompt = `Execute the following task:

Title: ${task.title}
Description: ${task.description}
Priority: ${task.priority ?? "medium"}
${knowledgeContext}
Provide a detailed result of your work.`;

    yield* this.executor.stream(sessionId, prompt);
  }

  // ── Chat with Agent ───────────────────────────────────────────────────

  async chatWithAgent(
    agentId: string,
    message: string,
  ): Promise<string> {
    const member = this.team.members.find(
      (m) => m.agent.id === agentId,
    );
    if (!member) {
      throw new Error(`Agent "${agentId}" not found in team`);
    }

    let sessionId = this.agentSessions.get(agentId);
    if (!sessionId) {
      const session = this.executor.createSession(member.agent);
      sessionId = session.id;
      this.agentSessions.set(agentId, sessionId);
    }

    const result = await this.executor.run(sessionId, message);
    return result.response;
  }

  async *streamChatWithAgent(
    agentId: string,
    message: string,
  ): AsyncGenerator<StreamEvent> {
    const member = this.team.members.find(
      (m) => m.agent.id === agentId,
    );
    if (!member) {
      throw new Error(`Agent "${agentId}" not found in team`);
    }

    let sessionId = this.agentSessions.get(agentId);
    if (!sessionId) {
      const session = this.executor.createSession(member.agent);
      sessionId = session.id;
      this.agentSessions.set(agentId, sessionId);
    }

    yield* this.executor.stream(sessionId, message);
  }

  // ── Chat with Manager ──────────────────────────────────────────────────

  async chatWithManager(message: string): Promise<string> {
    return this.manager.chat(message);
  }

  async *streamChatWithManager(
    message: string,
  ): AsyncGenerator<StreamEvent> {
    yield* this.manager.streamChat(message);
  }

  // ── Event System ──────────────────────────────────────────────────────

  subscribe(
    listener: (event: OrchestratorEvent) => void,
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: OrchestratorEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  // ── Accessors ─────────────────────────────────────────────────────────

  getTaskBoard(): TaskBoard {
    return this.taskBoard;
  }

  getMessageBus(): MessageBus {
    return this.messageBus;
  }

  getTeam(): TeamConfig {
    return this.team;
  }

  listAllTasks(): Task[] {
    return this.taskBoard.listTasks();
  }

  getExecutor(): AgentExecutor {
    return this.executor;
  }
}
