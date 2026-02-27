import type { AgentDefinition } from "../agents/types.js";
import type { Task } from "../tasks/types.js";
import type {
  ExecutionContext,
  ToolDefinition,
  AgentRunResult,
  StreamEvent,
} from "./types.js";
import type { AgentExecutor } from "./executor.js";

// ── ManagerAgent ─────────────────────────────────────────────────────────────

export class ManagerAgent {
  private managerDef: AgentDefinition;
  private context: ExecutionContext;
  private executor: AgentExecutor;
  private sessionId: string | null = null;
  private cachedMemberDescriptions: string | null = null;

  constructor(
    managerDef: AgentDefinition,
    context: ExecutionContext,
    executor: AgentExecutor,
  ) {
    this.managerDef = managerDef;
    this.context = context;
    this.executor = executor;
  }

  // ── Session ───────────────────────────────────────────────────────────

  private ensureSession(): string {
    if (!this.sessionId) {
      const session = this.executor.createSession(this.managerDef);
      this.sessionId = session.id;
    }
    return this.sessionId;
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
        description:
          "Assign a task to a specific team member agent.",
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
        description:
          "Check the current status of all tasks or a specific task on the board.",
        input_schema: {
          type: "object",
          properties: {
            taskId: {
              type: "string",
              description:
                "Optional task ID to check. If not provided, returns all tasks.",
            },
          },
        },
      },
      {
        name: "send_message",
        description:
          "Send a message to a team member or the user through the message bus.",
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
              enum: [
                "chat",
                "delegation",
                "status_update",
                "result",
              ],
              description: "Type of message",
            },
          },
          required: ["to", "content"],
        },
      },
      {
        name: "request_approval",
        description:
          "Request approval from the user for a planned set of tasks before execution.",
        input_schema: {
          type: "object",
          properties: {
            summary: {
              type: "string",
              description:
                "Summary of the plan requiring approval",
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
        description:
          "Check for messages from other agents.",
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
        description:
          "Mark a task as completed with a result summary.",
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

  // ── Tool Call Handler ─────────────────────────────────────────────────

  async handleToolCall(
    name: string,
    input: Record<string, unknown>,
  ): Promise<string> {
    switch (name) {
      case "create_task": {
        const task = this.context.taskBoard.createTask({
          title: input.title as string,
          description: input.description as string,
          createdBy: this.managerDef.id,
          priority: input.priority as
            | "low"
            | "medium"
            | "high"
            | "critical"
            | undefined,
          dependencies: (input.dependencies as string[]) ?? [],
        });
        return JSON.stringify({
          success: true,
          taskId: task.id,
          title: task.title,
          status: task.status,
        });
      }

      case "assign_task": {
        const task = this.context.taskBoard.assignTask(
          input.taskId as string,
          input.agentId as string,
        );
        return JSON.stringify({
          success: true,
          taskId: task.id,
          assignee: task.assignee,
        });
      }

      case "check_status": {
        if (input.taskId) {
          const task = this.context.taskBoard.getTask(
            input.taskId as string,
          );
          if (!task) {
            return JSON.stringify({
              success: false,
              error: `Task "${input.taskId}" not found`,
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
        const message = this.context.messageBus.publish({
          from: this.managerDef.id,
          to: input.to as string,
          channel: `${this.context.teamId}-comms`,
          content: input.content as string,
          type: (input.type as "chat" | "delegation" | "status_update" | "result") ?? "chat",
        });
        return JSON.stringify({
          success: true,
          messageId: message.id,
        });
      }

      case "request_approval": {
        const message = this.context.messageBus.publish({
          from: this.managerDef.id,
          to: "user",
          channel: `${this.context.teamId}-approvals`,
          content: input.summary as string,
          type: "approval_request",
          metadata: { taskIds: input.taskIds },
        });
        return JSON.stringify({
          success: true,
          messageId: message.id,
          awaitingApproval: true,
        });
      }

      case "set_dependency": {
        const taskId = input.taskId as string;
        const dependsOn = input.dependsOn as string;
        this.context.taskBoard.addDependency(taskId, dependsOn);
        return JSON.stringify({ success: true, taskId, dependsOn });
      }

      case "check_messages": {
        const agentId = input.agentId as string;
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
        // Transition to in_progress first if needed, then complete
        const task = this.context.taskBoard.getTaskOrThrow(
          input.taskId as string,
        );
        if (task.status === "in_progress" || task.status === "review") {
          const completed = this.context.taskBoard.complete(
            input.taskId as string,
            input.result as string,
          );
          return JSON.stringify({
            success: true,
            taskId: completed.id,
            status: completed.status,
          });
        }
        return JSON.stringify({
          success: false,
          error: `Task "${input.taskId}" is in status "${task.status}" and cannot be marked complete directly`,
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
          `- ${m.id}: ${m.name} (${m.role.title}, skills: ${m.skills.map((s) => s.name).join(", ")})`,
      )
      .join("\n");
    return this.cachedMemberDescriptions;
  }

  // ── Decompose Objective ───────────────────────────────────────────────

  async decompose(objective: string): Promise<Task[]> {
    const sid = this.ensureSession();
    const tools = this.getManagerTools();

    const members = this.formatMemberDescriptions();
    const prompt = `You are the team manager. Break down the following objective into concrete tasks using the create_task tool.

Your team members:
${members}

Objective: ${objective}

Create tasks suited to your team's capabilities and skills. Consider dependencies between tasks and assign appropriate priorities.`;

    let result: AgentRunResult = await this.executor.run(sid, prompt, tools);

    // Process tool calls in a loop
    const createdTasks: Task[] = [];
    while (result.toolCalls.length > 0) {
      for (const call of result.toolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        const parsed = JSON.parse(toolResult);
        if (parsed.success && call.name === "create_task" && parsed.taskId) {
          const task = this.context.taskBoard.getTask(parsed.taskId);
          if (task) createdTasks.push(task);
        }
      }

      // Send tool results back for further processing
      const toolResultsSummary = `Tool calls processed. ${createdTasks.length} task(s) created so far. Continue if more tasks are needed, or confirm the breakdown is complete.`;
      result = await this.executor.run(sid, toolResultsSummary, tools);
    }

    return createdTasks;
  }

  async *streamDecompose(objective: string): AsyncGenerator<StreamEvent> {
    const sid = this.ensureSession();
    const tools = this.getManagerTools();

    const members = this.formatMemberDescriptions();
    const prompt = `You are the team manager. Break down the following objective into concrete tasks using the create_task tool.

Your team members:
${members}

Objective: ${objective}

Create tasks suited to your team's capabilities and skills. Consider dependencies between tasks and assign appropriate priorities.`;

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

    // Multi-turn tool-call loop
    while (currentToolCalls.length > 0) {
      for (const call of currentToolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        const parsed = JSON.parse(toolResult);
        if (parsed.success && call.name === "create_task" && parsed.taskId) {
          const task = this.context.taskBoard.getTask(parsed.taskId);
          if (task) createdTasks.push(task);
        }
      }

      currentToolCalls = [];
      const toolResultsSummary = `Tool calls processed. ${createdTasks.length} task(s) created so far. Continue if more tasks are needed, or confirm the breakdown is complete.`;

      for await (const event of this.executor.stream(
        sid,
        toolResultsSummary,
        tools,
      )) {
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
    const result = await this.executor.run(sid, message, tools);

    // Handle any tool calls
    for (const call of result.toolCalls) {
      await this.handleToolCall(call.name, call.input);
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
  }

  // ── Assign Tasks ──────────────────────────────────────────────────────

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
    while (result.toolCalls.length > 0) {
      for (const call of result.toolCalls) {
        const toolResult = await this.handleToolCall(call.name, call.input);
        const parsed = JSON.parse(toolResult);
        if (parsed.success && call.name === "assign_task" && parsed.taskId) {
          const task = this.context.taskBoard.getTask(parsed.taskId);
          if (task) assignedTasks.push(task);
        }
      }

      const summary = `Assignments processed. ${assignedTasks.length} task(s) assigned. Continue if more assignments are needed.`;
      result = await this.executor.run(sid, summary, tools);
    }

    return assignedTasks;
  }

  // ── Synthesize Results ────────────────────────────────────────────────

  async synthesize(completedTasks: Task[]): Promise<string> {
    const sid = this.ensureSession();

    const taskSummaries = completedTasks.map(
      (t) =>
        `- ${t.title}: ${t.result ?? "No result provided"}`,
    );

    const prompt = `The following tasks have been completed. Synthesize a comprehensive summary of all results:

Completed tasks:
${taskSummaries.join("\n")}

Provide a clear, concise synthesis of what was accomplished.`;

    const result = await this.executor.run(sid, prompt);
    return result.response;
  }
}
