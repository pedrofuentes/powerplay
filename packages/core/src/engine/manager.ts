import type { AgentDefinition } from "../agents/types.js";
import type { Task } from "../tasks/types.js";
import type { ExecutionContext, ToolDefinition, AgentRunResult, StreamEvent } from "./types.js";
import type { AgentExecutor } from "./executor.js";
import { IterationLimitError, BudgetExceededError } from "../errors.js";
import type { TokenTracker } from "./token-tracker.js";
import {
  CreateTaskInputSchema,
  AssignTaskInputSchema,
  CheckStatusInputSchema,
  ManagerSendMessageInputSchema,
  RequestApprovalInputSchema,
  SetDependencyInputSchema,
  CheckMessagesInputSchema,
  MarkCompleteInputSchema,
  zodFirstIssue,
} from "./tool-schemas.js";
import { ORCHESTRATOR_DEFAULTS } from "../constants.js";
import { wrapTaskDescription } from "../security/prompt-security.js";

// ── Manager Limits ──────────────────────────────────────────────────────────

export interface ManagerLimits {
  /** Max iterations for manager tool-call loops. 0 = unlimited (no iteration cap). Default: 20 */
  maxIterations: number;
  /** Max tasks the manager can create during a single decomposition. 0 = unlimited. Default: 25 */
  maxTasksPerPlan: number;
  /** Max messages an agent can send per task via send_message. 0 = unlimited. Default: 10 */
  maxMessagesPerAgentPerTask: number;
  /** Token tracker for budget enforcement and usage tracking */
  tokenTracker?: TokenTracker;
}

// ── ManagerAgent ─────────────────────────────────────────────────────────────

/**
 * Manager agent that decomposes objectives into tasks, assigns them to team members,
 * and synthesizes results. Operates via AI-driven tool-call loops with bounded iterations.
 * @public
 */
export class ManagerAgent {
  private managerDef: AgentDefinition;
  private context: ExecutionContext;
  private executor: AgentExecutor;
  private sessionId: string | null = null;
  private cachedMemberDescriptions: string | null = null;
  private limits: ManagerLimits;
  private taskCreationCount = 0;
  private messageCountByAgent: Map<string, number> = new Map();

  constructor(
    managerDef: AgentDefinition,
    context: ExecutionContext,
    executor: AgentExecutor,
    limits?: Partial<ManagerLimits>,
  ) {
    this.managerDef = managerDef;
    this.context = context;
    this.executor = executor;
    this.limits = {
      maxIterations: limits?.maxIterations ?? ORCHESTRATOR_DEFAULTS.MAX_MANAGER_ITERATIONS,
      maxTasksPerPlan: limits?.maxTasksPerPlan ?? ORCHESTRATOR_DEFAULTS.MAX_TASKS_PER_PLAN,
      maxMessagesPerAgentPerTask:
        limits?.maxMessagesPerAgentPerTask ?? ORCHESTRATOR_DEFAULTS.MAX_MESSAGES_PER_AGENT_PER_TASK,
      tokenTracker: limits?.tokenTracker,
    };
  }

  // ── Session ───────────────────────────────────────────────────────────

  private ensureSession(): string {
    if (!this.sessionId) {
      const session = this.executor.createSession(this.managerDef);
      this.sessionId = session.id;
    }
    return this.sessionId;
  }

  /**
   * Compress the manager's session history before re-planning.
   * This prevents accumulated context from inflating costs on repeated plan() calls.
   */
  async prepareForReplan(): Promise<void> {
    if (!this.sessionId) return;
    await this.executor.forceCompressSession(this.sessionId, this.managerDef).catch(() => {
      // If compression fails (e.g., not enough messages), silently continue
    });
  }

  // ── Manager Tools ──────────────────────────────────────────────────────

  getManagerTools(): ToolDefinition[] {
    return [
      {
        name: "create_task",
        description:
          "Create a new task on the task board. Use this to break down objectives into individual tasks.",
        input_schema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Title of the task" },
            description: {
              type: "string",
              description: "Detailed description of what needs to be done",
            },
            priority: {
              type: "string",
              enum: ["low", "medium", "high", "critical"],
              description: "Priority level for the task",
            },
            dependencies: {
              type: "array",
              items: { type: "string" },
              description: "IDs of tasks this task depends on",
            },
          },
          required: ["title", "description"],
        },
      },
      {
        name: "assign_task",
        description: "Assign a task to a specific team member agent.",
        input_schema: {
          type: "object",
          properties: {
            taskId: {
              type: "string",
              description: "ID of the task to assign",
            },
            agentId: {
              type: "string",
              description: "ID of the agent to assign the task to",
            },
          },
          required: ["taskId", "agentId"],
        },
      },
      {
        name: "check_status",
        description: "Check the current status of all tasks or a specific task on the board.",
        input_schema: {
          type: "object",
          properties: {
            taskId: {
              type: "string",
              description: "Optional task ID to check. If not provided, returns all tasks.",
            },
          },
        },
      },
      {
        name: "send_message",
        description: "Send a message to a team member or the user through the message bus.",
        input_schema: {
          type: "object",
          properties: {
            to: {
              type: "string",
              description: "Recipient agent ID or 'user'",
            },
            content: {
              type: "string",
              description: "Message content",
            },
            type: {
              type: "string",
              enum: ["chat", "delegation", "status_update", "result"],
              description: "Type of message",
            },
          },
          required: ["to", "content"],
        },
      },
      {
        name: "request_approval",
        description: "Request approval from the user for a planned set of tasks before execution.",
        input_schema: {
          type: "object",
          properties: {
            summary: {
              type: "string",
              description: "Summary of the plan requiring approval",
            },
            taskIds: {
              type: "array",
              items: { type: "string" },
              description: "IDs of the tasks included in the plan",
            },
          },
          required: ["summary", "taskIds"],
        },
      },
      {
        name: "set_dependency",
        description:
          "Set a dependency between two tasks. The dependent task will only execute after its dependency is completed.",
        input_schema: {
          type: "object",
          properties: {
            taskId: {
              type: "string",
              description: "The task that depends on another",
            },
            dependsOn: {
              type: "string",
              description: "The task ID that must complete first",
            },
          },
          required: ["taskId", "dependsOn"],
        },
      },
      {
        name: "check_messages",
        description: "Check for messages from other agents.",
        input_schema: {
          type: "object",
          properties: {
            agentId: {
              type: "string",
              description: "Your agent ID to check messages for",
            },
          },
          required: ["agentId"],
        },
      },
      {
        name: "mark_complete",
        description: "Mark a task as completed with a result summary.",
        input_schema: {
          type: "object",
          properties: {
            taskId: {
              type: "string",
              description: "ID of the task to mark complete",
            },
            result: {
              type: "string",
              description: "Summary of the completed task result",
            },
          },
          required: ["taskId", "result"],
        },
      },
    ];
  }

  /**
   * Returns a subset of tools suited for planning (decompose).
   * Excludes messaging, approval, status-checking, and completion tools
   * that are irrelevant during planning and waste iterations.
   * Task IDs are returned in create_task results, so check_status is not needed.
   */
  getPlanningTools(): ToolDefinition[] {
    const planningToolNames = new Set(["create_task", "assign_task", "set_dependency"]);
    return this.getManagerTools().filter((t) => planningToolNames.has(t.name));
  }

  // ── Tool Call Handler ─────────────────────────────────────────────────

  async handleToolCall(name: string, input: Record<string, unknown>): Promise<string> {
    switch (name) {
      case "create_task": {
        const parsed = CreateTaskInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        // Enforce task creation limit
        const maxTasks = this.limits.maxTasksPerPlan;
        if (maxTasks > 0 && this.taskCreationCount >= maxTasks) {
          return JSON.stringify({
            success: false,
            error: `Task creation limit (${maxTasks}) reached. Cannot create more tasks. Finalize the current plan.`,
          });
        }
        const task = this.context.taskBoard.createTask({
          title: parsed.data.title,
          description: parsed.data.description,
          createdBy: this.managerDef.id,
          priority: parsed.data.priority,
          dependencies: parsed.data.dependencies ?? [],
          teamId: this.context.teamId,
        });
        this.taskCreationCount++;
        return JSON.stringify({
          success: true,
          taskId: task.id,
          title: task.title,
          status: task.status,
        });
      }

      case "assign_task": {
        const parsed = AssignTaskInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const task = this.context.taskBoard.assignTask(parsed.data.taskId, parsed.data.agentId);
        return JSON.stringify({
          success: true,
          taskId: task.id,
          assignee: task.assignee,
        });
      }

      case "check_status": {
        const parsed = CheckStatusInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        if (parsed.data.taskId) {
          const task = this.context.taskBoard.getTask(parsed.data.taskId);
          if (!task) {
            return JSON.stringify({
              success: false,
              error: `Task "${parsed.data.taskId}" not found`,
            });
          }
          return JSON.stringify({
            success: true,
            task: {
              id: task.id,
              title: task.title,
              status: task.status,
              assignee: task.assignee,
              result: task.result,
            },
          });
        }

        const tasks = this.context.taskBoard.listTasks();
        return JSON.stringify({
          success: true,
          tasks: tasks.map((t) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            assignee: t.assignee,
          })),
        });
      }

      case "send_message": {
        const parsed = ManagerSendMessageInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        // Enforce message rate limit
        const maxMsgs = this.limits.maxMessagesPerAgentPerTask;
        const from = this.managerDef.id;
        const currentCount = this.messageCountByAgent.get(from) ?? 0;
        if (maxMsgs > 0 && currentCount >= maxMsgs) {
          return JSON.stringify({
            success: false,
            error: `Message limit (${maxMsgs}) reached for agent "${from}". Cannot send more messages in this task.`,
          });
        }
        const message = this.context.messageBus.publish({
          from,
          to: parsed.data.to,
          channel: `${this.context.teamId}-comms`,
          content: parsed.data.content,
          type: parsed.data.type,
        });
        this.messageCountByAgent.set(from, currentCount + 1);
        return JSON.stringify({
          success: true,
          messageId: message.id,
        });
      }

      case "request_approval": {
        const parsed = RequestApprovalInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const message = this.context.messageBus.publish({
          from: this.managerDef.id,
          to: "user",
          channel: `${this.context.teamId}-approvals`,
          content: parsed.data.summary,
          type: "approval_request",
          metadata: { taskIds: parsed.data.taskIds },
        });
        return JSON.stringify({
          success: true,
          messageId: message.id,
          awaitingApproval: true,
        });
      }

      case "set_dependency": {
        const parsed = SetDependencyInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const { taskId, dependsOn } = parsed.data;
        this.context.taskBoard.addDependency(taskId, dependsOn);
        return JSON.stringify({ success: true, taskId, dependsOn });
      }

      case "check_messages": {
        const parsed = CheckMessagesInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        const agentId = parsed.data.agentId ?? this.managerDef.id;
        const messages = this.context.messageBus.getMessagesFor(agentId);
        return JSON.stringify({
          success: true,
          messages: messages.map((m) => ({
            id: m.id,
            from: m.from,
            content: m.content,
            type: m.type,
            timestamp: m.timestamp,
          })),
        });
      }

      case "mark_complete": {
        const parsed = MarkCompleteInputSchema.safeParse(input);
        if (!parsed.success) {
          return JSON.stringify({ success: false, error: zodFirstIssue(parsed.error) });
        }
        // Transition to in_progress first if needed, then complete
        const task = this.context.taskBoard.getTaskOrThrow(parsed.data.taskId);
        if (task.status === "in_progress" || task.status === "review") {
          const completed = this.context.taskBoard.complete(parsed.data.taskId, parsed.data.result);
          return JSON.stringify({
            success: true,
            taskId: completed.id,
            status: completed.status,
          });
        }
        return JSON.stringify({
          success: false,
          error: `Task "${parsed.data.taskId}" is in status "${task.status}" and cannot be marked complete directly`,
        });
      }

      default:
        return JSON.stringify({
          success: false,
          error: `Unknown tool: ${name}`,
        });
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private formatMemberDescriptions(): string {
    if (this.cachedMemberDescriptions) return this.cachedMemberDescriptions;
    this.cachedMemberDescriptions = this.context.members
      .map(
        (m) =>
          `- ${m.id}: ${m.name} (${m.role.title}, skills: ${m.skills.map((s) => `${s.name} [${s.level}]`).join(", ")})`,
      )
      .join("\n");
    return this.cachedMemberDescriptions;
  }

  // ── Budget Check Helper ────────────────────────────────────────────────

  private checkBudget(): void {
    if (this.limits.tokenTracker?.isOverBudget()) {
      const used = this.limits.tokenTracker.totalTokens;
      const budget = this.limits.tokenTracker.getBudget()!;
      throw new BudgetExceededError(budget, used);
    }
  }

  // ── Decompose Objective ───────────────────────────────────────────────

  /**
   * Decomposes an objective into concrete tasks using AI-driven tool calls.
   * @param objective - High-level goal to break down
   * @returns Array of created tasks
   * @public
   */
  async decompose(objective: string): Promise<Task[]> {
    const sid = this.ensureSession();
    const tools = this.getPlanningTools();

    const members = this.formatMemberDescriptions();
    const prompt = `You are the team manager. Break down the following objective into concrete tasks using the create_task tool.
Assign each task to the most suitable team member using assign_task, and set dependencies between tasks using set_dependency where appropriate.

Your team members:
${members}

Objective:
${wrapTaskDescription("user-objective", objective)}

Focus on creating tasks, assigning them, and setting dependencies. Do not ask the user questions — work with the information provided. When all tasks are created, stop.`;

    this.taskCreationCount = 0;
    let result: AgentRunResult = await this.executor.run(sid, prompt, tools);

    // Process tool calls in a loop (bounded)
    const createdTasks: Task[] = [];
    const maxIter = this.limits.maxIterations;
    let iterations = 0;
    while (result.toolCalls.length > 0) {
      if (maxIter > 0 && iterations >= maxIter) {
        throw new IterationLimitError(maxIter, "decompose");
      }
      iterations++;

      const toolResultEntries: string[] = [];
      for (const call of result.toolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        toolResultEntries.push(`[${call.name}] Result: ${toolResult}`);
        const parsed = JSON.parse(toolResult);
        if (parsed.success && call.name === "create_task" && parsed.taskId) {
          const task = this.context.taskBoard.getTask(parsed.taskId);
          if (task) createdTasks.push(task);
        }
      }

      // Re-check budget after each iteration
      this.checkBudget();

      // Send actual tool results back so the model can see what happened
      const toolResultsSummary = `Tool results:\n${toolResultEntries.join("\n")}\n\n${createdTasks.length} task(s) created so far. Continue if more tasks are needed, or confirm the breakdown is complete.`;
      result = await this.executor.run(sid, toolResultsSummary, tools);
    }

    return createdTasks;
  }

  async *streamDecompose(objective: string): AsyncGenerator<StreamEvent> {
    const sid = this.ensureSession();
    const tools = this.getPlanningTools();

    const members = this.formatMemberDescriptions();
    const prompt = `You are the team manager. Break down the following objective into concrete tasks using the create_task tool.
Assign each task to the most suitable team member using assign_task, and set dependencies between tasks using set_dependency where appropriate.

Your team members:
${members}

Objective:
${wrapTaskDescription("user-objective", objective)}

Focus on creating tasks, assigning them, and setting dependencies. Do not ask the user questions — work with the information provided. When all tasks are created, stop.`;

    this.taskCreationCount = 0;
    const createdTasks: Task[] = [];
    let currentToolCalls: Array<{
      id: string;
      name: string;
      input: Record<string, unknown>;
    }> = [];

    // First round — stream events and collect tool calls
    for await (const event of this.executor.stream(sid, prompt, tools)) {
      if (event.type === "tool_use") {
        currentToolCalls.push({
          id: event.id,
          name: event.name,
          input: event.input,
        });
      }
      yield event;
    }

    // Multi-turn tool-call loop (bounded)
    const maxIter = this.limits.maxIterations;
    let iterations = 0;
    while (currentToolCalls.length > 0) {
      if (maxIter > 0 && iterations >= maxIter) {
        throw new IterationLimitError(maxIter, "streamDecompose");
      }
      iterations++;

      const toolResultEntries: string[] = [];
      for (const call of currentToolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        toolResultEntries.push(`[${call.name}] Result: ${toolResult}`);
        const parsed = JSON.parse(toolResult);
        if (parsed.success && call.name === "create_task" && parsed.taskId) {
          const task = this.context.taskBoard.getTask(parsed.taskId);
          if (task) createdTasks.push(task);
        }
      }

      // Re-check budget after each iteration
      this.checkBudget();

      currentToolCalls = [];
      const toolResultsSummary = `Tool results:\n${toolResultEntries.join("\n")}\n\n${createdTasks.length} task(s) created so far. Continue if more tasks are needed, or confirm the breakdown is complete.`;

      for await (const event of this.executor.stream(sid, toolResultsSummary, tools)) {
        if (event.type === "tool_use") {
          currentToolCalls.push({
            id: event.id,
            name: event.name,
            input: event.input,
          });
        }
        yield event;
      }
    }
  }

  // ── Chat ──────────────────────────────────────────────────────────────

  async chat(message: string): Promise<string> {
    const sid = this.ensureSession();
    const tools = this.getManagerTools();
    let result = await this.executor.run(sid, message, tools);

    // Handle tool calls in a bounded loop
    const maxIter = this.limits.maxIterations;
    let iterations = 0;
    while (result.toolCalls.length > 0) {
      if (maxIter > 0 && iterations >= maxIter) {
        throw new IterationLimitError(maxIter, "chat");
      }
      iterations++;

      const toolResultEntries: string[] = [];
      for (const call of result.toolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        toolResultEntries.push(`[${call.name}] Result: ${toolResult}`);
      }

      // Re-check budget after each iteration
      this.checkBudget();

      result = await this.executor.run(
        sid,
        `Tool results:\n${toolResultEntries.join("\n")}\n\nContinue or respond.`,
        tools,
      );
    }

    return result.response;
  }

  async *streamChat(message: string): AsyncGenerator<StreamEvent> {
    const sid = this.ensureSession();
    const tools = this.getManagerTools();
    const toolCalls: Array<{
      id: string;
      name: string;
      input: Record<string, unknown>;
    }> = [];

    for await (const event of this.executor.stream(sid, message, tools)) {
      if (event.type === "tool_use") {
        toolCalls.push({ id: event.id, name: event.name, input: event.input });
      }
      yield event;
    }

    // Execute tool side-effects after stream completes
    for (const call of toolCalls) {
      await this.handleToolCall(call.name, call.input);
    }

    // Budget re-check after tool processing
    this.checkBudget();
  }

  // ── Assign Tasks ──────────────────────────────────────────────────────

  /**
   * Assigns tasks to the most suitable team members based on their skills.
   * @param tasks - Tasks to assign
   * @returns Array of assigned tasks
   * @public
   */
  async assignTasks(tasks: Task[]): Promise<Task[]> {
    const sid = this.ensureSession();
    const tools = this.getManagerTools();

    const memberDescriptions = this.formatMemberDescriptions();

    const taskDescriptions = tasks.map(
      (t) => `- ${t.id}: ${t.title} (priority: ${t.priority ?? "medium"})`,
    );

    const prompt = `Assign the following tasks to the most suitable team members using the assign_task tool.

Available team members:
${memberDescriptions}

Tasks to assign:
${taskDescriptions.join("\n")}

Assign each task to the best-suited team member based on their skills.`;

    let result = await this.executor.run(sid, prompt, tools);

    const assignedTasks: Task[] = [];
    const maxIter = this.limits.maxIterations;
    let iterations = 0;
    while (result.toolCalls.length > 0) {
      if (maxIter > 0 && iterations >= maxIter) {
        throw new IterationLimitError(maxIter, "assignTasks");
      }
      iterations++;

      const toolResultEntries: string[] = [];
      for (const call of result.toolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        toolResultEntries.push(`[${call.name}] Result: ${toolResult}`);
        const parsed = JSON.parse(toolResult);
        if (parsed.success && call.name === "assign_task" && parsed.taskId) {
          const task = this.context.taskBoard.getTask(parsed.taskId);
          if (task) assignedTasks.push(task);
        }
      }

      // Re-check budget after each iteration
      this.checkBudget();

      const summary = `Tool results:\n${toolResultEntries.join("\n")}\n\n${assignedTasks.length} task(s) assigned. Continue if more assignments are needed.`;
      result = await this.executor.run(sid, summary, tools);
    }

    return assignedTasks;
  }

  // ── Synthesize Results ────────────────────────────────────────────────

  /**
   * Synthesizes a summary from completed task results.
   * @param completedTasks - Tasks with results to summarize
   * @returns Comprehensive summary of accomplished work
   * @public
   */
  async synthesize(completedTasks: Task[]): Promise<string> {
    const sid = this.ensureSession();

    // Budget check before synthesize API call
    this.checkBudget();

    const taskSummaries = completedTasks.map(
      (t) => `- ${t.title}: ${t.result ?? "No result provided"}`,
    );

    const prompt = `The following tasks have been completed. Synthesize a comprehensive summary of all results:

Completed tasks:
${taskSummaries.join("\n")}

Provide a clear, concise synthesis of what was accomplished.`;

    const result = await this.executor.run(sid, prompt);
    return result.response;
  }
}
