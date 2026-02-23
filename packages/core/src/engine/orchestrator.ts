import type { TeamConfig } from "../team/types.js";
import type { Task } from "../tasks/types.js";
import type {
  AgentRunResult,
  ExecutionContext,
} from "./types.js";
import { TaskBoard } from "../tasks/board.js";
import { MessageBus } from "../messages/bus.js";
import { AgentExecutor } from "./executor.js";
import { LeaderAgent } from "./leader.js";

// ── Orchestrator Events ─────────────────────────────────────────────────────

export type OrchestratorEvent =
  | { type: "plan_created"; tasks: Task[] }
  | { type: "plan_approved" }
  | { type: "plan_rejected"; reason: string }
  | { type: "task_started"; taskId: string }
  | { type: "task_completed"; taskId: string; result: AgentRunResult }
  | { type: "task_failed"; taskId: string; error: string }
  | { type: "execution_complete"; summary: string }
  | { type: "message"; from: string; to: string; content: string };

// ── Orchestrator ────────────────────────────────────────────────────────────

export class Orchestrator {
  private team: TeamConfig;
  private executor: AgentExecutor;
  private leader: LeaderAgent;
  private taskBoard: TaskBoard;
  private messageBus: MessageBus;
  private context: ExecutionContext;
  private listeners: Set<(event: OrchestratorEvent) => void> = new Set();
  private plannedTasks: Task[] = [];
  private agentSessions: Map<string, string> = new Map(); // agentId -> sessionId

  constructor(team: TeamConfig, apiKey: string) {
    this.team = team;
    this.taskBoard = new TaskBoard();
    this.messageBus = new MessageBus();

    this.executor = new AgentExecutor({ apiKey });

    this.context = {
      taskBoard: this.taskBoard,
      messageBus: this.messageBus,
      teamId: team.id,
      members: team.members.map((m) => m.agent),
    };

    this.leader = new LeaderAgent(team.leader, this.context, this.executor);
  }

  // ── Plan ──────────────────────────────────────────────────────────────

  async plan(objective: string): Promise<Task[]> {
    const tasks = await this.leader.decompose(objective);
    this.plannedTasks = tasks;
    this.emit({ type: "plan_created", tasks });
    return tasks;
  }

  // ── Plan Approval / Rejection ─────────────────────────────────────────

  async approvePlan(): Promise<void> {
    for (const task of this.plannedTasks) {
      const current = this.taskBoard.getTask(task.id);
      if (current && current.status === "pending") {
        this.taskBoard.submitPlan(task.id, current.description);
        this.taskBoard.approve(task.id);
      }
    }
    this.emit({ type: "plan_approved" });
  }

  async rejectPlan(reason: string): Promise<void> {
    for (const task of this.plannedTasks) {
      const current = this.taskBoard.getTask(task.id);
      if (current && current.status === "pending") {
        this.taskBoard.reject(task.id, reason);
      }
    }
    this.plannedTasks = [];
    this.emit({ type: "plan_rejected", reason });
  }

  // ── Execute ───────────────────────────────────────────────────────────

  async execute(): Promise<string> {
    // Assign tasks via the leader
    const approvedTasks = this.taskBoard.listTasks({ status: "approved" });
    if (approvedTasks.length > 0) {
      await this.leader.assignTasks(approvedTasks);
    }

    // Run all approved tasks respecting dependencies
    let readyTasks = this.taskBoard.getReadyTasks();

    while (readyTasks.length > 0) {
      // Execute all ready tasks (could be parallelized in the future)
      const results: Promise<void>[] = readyTasks.map(async (task) => {
        try {
          this.emit({ type: "task_started", taskId: task.id });
          this.taskBoard.transition(task.id, "in_progress");

          const result = await this.runTask(task.id);

          // Complete the task with the response
          this.taskBoard.complete(
            task.id,
            result.response || "Task completed",
          );
          this.emit({
            type: "task_completed",
            taskId: task.id,
            result,
          });
        } catch (err) {
          const errorMsg =
            err instanceof Error ? err.message : String(err);
          this.taskBoard.reject(task.id, errorMsg);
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
    const summary = await this.leader.synthesize(completedTasks);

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

    // Fall back to leader if no assignee or agent not found
    if (!agentDef) {
      agentDef = this.team.leader;
    }

    // Get or create session for this agent
    let sessionId = this.agentSessions.get(agentDef.id);
    if (!sessionId) {
      const session = this.executor.createSession(agentDef);
      sessionId = session.id;
      this.agentSessions.set(agentDef.id, sessionId);
    }

    const prompt = `Execute the following task:

Title: ${task.title}
Description: ${task.description}
Priority: ${task.priority ?? "medium"}

Provide a detailed result of your work.`;

    return this.executor.run(sessionId, prompt);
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

  // ── Chat with Leader ──────────────────────────────────────────────────

  async chatWithLeader(message: string): Promise<string> {
    return this.leader.chat(message);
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
}
