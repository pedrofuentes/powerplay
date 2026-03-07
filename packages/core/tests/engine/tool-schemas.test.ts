import { describe, it, expect } from "vitest";
import {
  SendMessageInputSchema,
  ScratchpadWriteInputSchema,
  ScratchpadReadInputSchema,
  ScratchpadAppendInputSchema,
  StartConversationInputSchema,
  GetConversationInputSchema,
  EndConversationInputSchema,
  AskUserInputSchema,
  CreateTaskInputSchema,
  AssignTaskInputSchema,
  CheckStatusInputSchema,
  ManagerSendMessageInputSchema,
  RequestApprovalInputSchema,
  SetDependencyInputSchema,
  CheckMessagesInputSchema,
  MarkCompleteInputSchema,
  zodFirstIssue,
} from "../../src/engine/tool-schemas.js";
import { ZodError } from "zod";

// ── Helper ──────────────────────────────────────────────────────────────────

describe("zodFirstIssue", () => {
  it("extracts the first issue message from a ZodError", () => {
    const result = SendMessageInputSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      const msg = zodFirstIssue(result.error);
      expect(typeof msg).toBe("string");
      expect(msg.length).toBeGreaterThan(0);
    }
  });

  it("returns 'Invalid input' when issues array is empty", () => {
    const emptyError = new ZodError([]);
    expect(zodFirstIssue(emptyError)).toBe("Invalid input");
  });
});

// ── SendMessageInputSchema ──────────────────────────────────────────────────

describe("SendMessageInputSchema", () => {
  it("parses valid input with all fields", () => {
    const result = SendMessageInputSchema.parse({
      to: "agent-1",
      content: "hello",
      type: "status_update",
    });
    expect(result).toEqual({ to: "agent-1", content: "hello", type: "status_update" });
  });

  it("defaults type to 'chat' when omitted", () => {
    const result = SendMessageInputSchema.parse({ to: "agent-1", content: "hello" });
    expect(result.type).toBe("chat");
  });

  it("accepts all valid enum values for type", () => {
    for (const type of ["chat", "status_update", "result", "help_request"] as const) {
      const result = SendMessageInputSchema.parse({ to: "a", content: "b", type });
      expect(result.type).toBe(type);
    }
  });

  it("rejects empty object", () => {
    expect(SendMessageInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty string for 'to'", () => {
    const result = SendMessageInputSchema.safeParse({ to: "", content: "hello" });
    expect(result.success).toBe(false);
    if (!result.success) expect(zodFirstIssue(result.error)).toBe("'to' is required");
  });

  it("rejects empty string for 'content'", () => {
    const result = SendMessageInputSchema.safeParse({ to: "agent-1", content: "" });
    expect(result.success).toBe(false);
    if (!result.success) expect(zodFirstIssue(result.error)).toBe("'content' is required");
  });

  it("rejects number for 'to'", () => {
    expect(SendMessageInputSchema.safeParse({ to: 123, content: "hi" }).success).toBe(false);
  });

  it("rejects number for 'content'", () => {
    expect(SendMessageInputSchema.safeParse({ to: "a", content: 42 }).success).toBe(false);
  });

  it("rejects invalid enum value for type", () => {
    expect(
      SendMessageInputSchema.safeParse({ to: "a", content: "b", type: "invalid" }).success,
    ).toBe(false);
  });

  it("rejects null values", () => {
    expect(SendMessageInputSchema.safeParse({ to: null, content: null }).success).toBe(false);
  });

  it("rejects undefined required fields explicitly", () => {
    expect(SendMessageInputSchema.safeParse({ to: undefined, content: undefined }).success).toBe(
      false,
    );
  });
});

// ── ScratchpadWriteInputSchema ──────────────────────────────────────────────

describe("ScratchpadWriteInputSchema", () => {
  it("parses valid input", () => {
    const result = ScratchpadWriteInputSchema.parse({ section: "notes", content: "data" });
    expect(result).toEqual({ section: "notes", content: "data" });
  });

  it("rejects empty object", () => {
    expect(ScratchpadWriteInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty string for section", () => {
    const result = ScratchpadWriteInputSchema.safeParse({ section: "", content: "x" });
    expect(result.success).toBe(false);
  });

  it("rejects empty string for content", () => {
    const result = ScratchpadWriteInputSchema.safeParse({ section: "x", content: "" });
    expect(result.success).toBe(false);
  });

  it("rejects missing content", () => {
    expect(ScratchpadWriteInputSchema.safeParse({ section: "notes" }).success).toBe(false);
  });

  it("rejects missing section", () => {
    expect(ScratchpadWriteInputSchema.safeParse({ content: "data" }).success).toBe(false);
  });

  it("rejects non-string types", () => {
    expect(ScratchpadWriteInputSchema.safeParse({ section: 1, content: true }).success).toBe(false);
  });
});

// ── ScratchpadReadInputSchema ───────────────────────────────────────────────

describe("ScratchpadReadInputSchema", () => {
  it("parses with section specified", () => {
    const result = ScratchpadReadInputSchema.parse({ section: "notes" });
    expect(result).toEqual({ section: "notes" });
  });

  it("parses with section omitted", () => {
    const result = ScratchpadReadInputSchema.parse({});
    expect(result).toEqual({});
  });

  it("allows empty string for section (no min constraint)", () => {
    const result = ScratchpadReadInputSchema.parse({ section: "" });
    expect(result.section).toBe("");
  });

  it("rejects non-string section", () => {
    expect(ScratchpadReadInputSchema.safeParse({ section: 42 }).success).toBe(false);
  });
});

// ── ScratchpadAppendInputSchema ─────────────────────────────────────────────

describe("ScratchpadAppendInputSchema", () => {
  it("parses valid input", () => {
    const result = ScratchpadAppendInputSchema.parse({ section: "log", content: "entry" });
    expect(result).toEqual({ section: "log", content: "entry" });
  });

  it("rejects empty object", () => {
    expect(ScratchpadAppendInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty section", () => {
    const result = ScratchpadAppendInputSchema.safeParse({ section: "", content: "x" });
    expect(result.success).toBe(false);
  });

  it("rejects empty content", () => {
    const result = ScratchpadAppendInputSchema.safeParse({ section: "x", content: "" });
    expect(result.success).toBe(false);
  });

  it("rejects null values", () => {
    expect(ScratchpadAppendInputSchema.safeParse({ section: null, content: null }).success).toBe(
      false,
    );
  });
});

// ── StartConversationInputSchema ────────────────────────────────────────────

describe("StartConversationInputSchema", () => {
  it("parses valid input without optional maxTurns", () => {
    const result = StartConversationInputSchema.parse({
      to: "agent-2",
      topic: "design review",
      message: "let's discuss",
    });
    expect(result).toEqual({
      to: "agent-2",
      topic: "design review",
      message: "let's discuss",
    });
  });

  it("parses with maxTurns provided", () => {
    const result = StartConversationInputSchema.parse({
      to: "agent-2",
      topic: "review",
      message: "hi",
      maxTurns: 5,
    });
    expect(result.maxTurns).toBe(5);
  });

  it("rejects empty object", () => {
    expect(StartConversationInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty 'to'", () => {
    const result = StartConversationInputSchema.safeParse({
      to: "",
      topic: "t",
      message: "m",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty 'topic'", () => {
    const result = StartConversationInputSchema.safeParse({
      to: "a",
      topic: "",
      message: "m",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty 'message'", () => {
    const result = StartConversationInputSchema.safeParse({
      to: "a",
      topic: "t",
      message: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-integer maxTurns", () => {
    expect(
      StartConversationInputSchema.safeParse({
        to: "a",
        topic: "t",
        message: "m",
        maxTurns: 3.5,
      }).success,
    ).toBe(false);
  });

  it("rejects zero maxTurns", () => {
    expect(
      StartConversationInputSchema.safeParse({
        to: "a",
        topic: "t",
        message: "m",
        maxTurns: 0,
      }).success,
    ).toBe(false);
  });

  it("rejects negative maxTurns", () => {
    expect(
      StartConversationInputSchema.safeParse({
        to: "a",
        topic: "t",
        message: "m",
        maxTurns: -1,
      }).success,
    ).toBe(false);
  });

  it("rejects string maxTurns", () => {
    expect(
      StartConversationInputSchema.safeParse({
        to: "a",
        topic: "t",
        message: "m",
        maxTurns: "five",
      }).success,
    ).toBe(false);
  });
});

// ── GetConversationInputSchema ──────────────────────────────────────────────

describe("GetConversationInputSchema", () => {
  it("parses valid conversationId", () => {
    const result = GetConversationInputSchema.parse({ conversationId: "conv-123" });
    expect(result).toEqual({ conversationId: "conv-123" });
  });

  it("rejects empty object", () => {
    expect(GetConversationInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty conversationId", () => {
    const result = GetConversationInputSchema.safeParse({ conversationId: "" });
    expect(result.success).toBe(false);
  });

  it("rejects non-string conversationId", () => {
    expect(GetConversationInputSchema.safeParse({ conversationId: 42 }).success).toBe(false);
  });

  it("rejects null conversationId", () => {
    expect(GetConversationInputSchema.safeParse({ conversationId: null }).success).toBe(false);
  });
});

// ── EndConversationInputSchema ──────────────────────────────────────────────

describe("EndConversationInputSchema", () => {
  it("parses valid conversationId", () => {
    const result = EndConversationInputSchema.parse({ conversationId: "conv-456" });
    expect(result).toEqual({ conversationId: "conv-456" });
  });

  it("rejects empty object", () => {
    expect(EndConversationInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty conversationId", () => {
    expect(EndConversationInputSchema.safeParse({ conversationId: "" }).success).toBe(false);
  });

  it("rejects number conversationId", () => {
    expect(EndConversationInputSchema.safeParse({ conversationId: 789 }).success).toBe(false);
  });
});

// ── AskUserInputSchema ──────────────────────────────────────────────────────

describe("AskUserInputSchema", () => {
  it("parses with only required question", () => {
    const result = AskUserInputSchema.parse({ question: "What color?" });
    expect(result).toEqual({ question: "What color?" });
  });

  it("parses with all optional fields", () => {
    const result = AskUserInputSchema.parse({
      question: "Pick one",
      context: "background info",
      options: ["a", "b", "c"],
    });
    expect(result.context).toBe("background info");
    expect(result.options).toEqual(["a", "b", "c"]);
  });

  it("rejects empty object", () => {
    expect(AskUserInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty question", () => {
    expect(AskUserInputSchema.safeParse({ question: "" }).success).toBe(false);
  });

  it("rejects non-string question", () => {
    expect(AskUserInputSchema.safeParse({ question: 42 }).success).toBe(false);
  });

  it("rejects non-array options", () => {
    expect(AskUserInputSchema.safeParse({ question: "q", options: "not-array" }).success).toBe(
      false,
    );
  });

  it("rejects options with non-string elements", () => {
    expect(AskUserInputSchema.safeParse({ question: "q", options: [1, 2] }).success).toBe(false);
  });

  it("allows empty options array", () => {
    const result = AskUserInputSchema.parse({ question: "q", options: [] });
    expect(result.options).toEqual([]);
  });
});

// ── CreateTaskInputSchema ───────────────────────────────────────────────────

describe("CreateTaskInputSchema", () => {
  it("parses with required fields only, applies defaults", () => {
    const result = CreateTaskInputSchema.parse({
      title: "Build API",
      description: "REST endpoints",
    });
    expect(result.title).toBe("Build API");
    expect(result.description).toBe("REST endpoints");
    expect(result.dependencies).toEqual([]);
    expect(result.priority).toBeUndefined();
  });

  it("parses with all fields", () => {
    const result = CreateTaskInputSchema.parse({
      title: "Task",
      description: "Desc",
      priority: "critical",
      dependencies: ["task-1", "task-2"],
    });
    expect(result.priority).toBe("critical");
    expect(result.dependencies).toEqual(["task-1", "task-2"]);
  });

  it("accepts all priority enum values", () => {
    for (const p of ["low", "medium", "high", "critical"] as const) {
      const result = CreateTaskInputSchema.parse({ title: "T", description: "D", priority: p });
      expect(result.priority).toBe(p);
    }
  });

  it("rejects empty object", () => {
    expect(CreateTaskInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty title", () => {
    expect(CreateTaskInputSchema.safeParse({ title: "", description: "d" }).success).toBe(false);
  });

  it("rejects empty description", () => {
    expect(CreateTaskInputSchema.safeParse({ title: "t", description: "" }).success).toBe(false);
  });

  it("rejects invalid priority", () => {
    expect(
      CreateTaskInputSchema.safeParse({ title: "t", description: "d", priority: "urgent" }).success,
    ).toBe(false);
  });

  it("rejects non-array dependencies", () => {
    expect(
      CreateTaskInputSchema.safeParse({ title: "t", description: "d", dependencies: "task-1" })
        .success,
    ).toBe(false);
  });

  it("defaults dependencies to empty array when omitted", () => {
    const result = CreateTaskInputSchema.parse({ title: "t", description: "d" });
    expect(result.dependencies).toEqual([]);
  });
});

// ── AssignTaskInputSchema ───────────────────────────────────────────────────

describe("AssignTaskInputSchema", () => {
  it("parses valid input", () => {
    const result = AssignTaskInputSchema.parse({ taskId: "task-1", agentId: "agent-1" });
    expect(result).toEqual({ taskId: "task-1", agentId: "agent-1" });
  });

  it("rejects empty object", () => {
    expect(AssignTaskInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty taskId", () => {
    expect(AssignTaskInputSchema.safeParse({ taskId: "", agentId: "a" }).success).toBe(false);
  });

  it("rejects empty agentId", () => {
    expect(AssignTaskInputSchema.safeParse({ taskId: "t", agentId: "" }).success).toBe(false);
  });

  it("rejects missing agentId", () => {
    expect(AssignTaskInputSchema.safeParse({ taskId: "t" }).success).toBe(false);
  });

  it("rejects non-string fields", () => {
    expect(AssignTaskInputSchema.safeParse({ taskId: 1, agentId: 2 }).success).toBe(false);
  });
});

// ── CheckStatusInputSchema ──────────────────────────────────────────────────

describe("CheckStatusInputSchema", () => {
  it("parses with taskId", () => {
    const result = CheckStatusInputSchema.parse({ taskId: "task-1" });
    expect(result).toEqual({ taskId: "task-1" });
  });

  it("parses with empty object (taskId is optional)", () => {
    const result = CheckStatusInputSchema.parse({});
    expect(result).toEqual({});
  });

  it("allows undefined taskId", () => {
    const result = CheckStatusInputSchema.parse({ taskId: undefined });
    expect(result.taskId).toBeUndefined();
  });

  it("rejects non-string taskId", () => {
    expect(CheckStatusInputSchema.safeParse({ taskId: 42 }).success).toBe(false);
  });
});

// ── ManagerSendMessageInputSchema ───────────────────────────────────────────

describe("ManagerSendMessageInputSchema", () => {
  it("parses valid input and defaults type to 'chat'", () => {
    const result = ManagerSendMessageInputSchema.parse({ to: "agent-1", content: "update" });
    expect(result).toEqual({ to: "agent-1", content: "update", type: "chat" });
  });

  it("accepts all valid enum values for type", () => {
    for (const type of ["chat", "delegation", "status_update", "result"] as const) {
      const result = ManagerSendMessageInputSchema.parse({ to: "a", content: "b", type });
      expect(result.type).toBe(type);
    }
  });

  it("rejects empty object", () => {
    expect(ManagerSendMessageInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty 'to'", () => {
    expect(ManagerSendMessageInputSchema.safeParse({ to: "", content: "x" }).success).toBe(false);
  });

  it("rejects empty 'content'", () => {
    expect(ManagerSendMessageInputSchema.safeParse({ to: "a", content: "" }).success).toBe(false);
  });

  it("rejects invalid type enum", () => {
    expect(
      ManagerSendMessageInputSchema.safeParse({ to: "a", content: "b", type: "help_request" })
        .success,
    ).toBe(false);
  });

  it("rejects number for 'to'", () => {
    expect(ManagerSendMessageInputSchema.safeParse({ to: 123, content: "hi" }).success).toBe(false);
  });
});

// ── RequestApprovalInputSchema ──────────────────────────────────────────────

describe("RequestApprovalInputSchema", () => {
  it("parses with summary only", () => {
    const result = RequestApprovalInputSchema.parse({ summary: "Please approve" });
    expect(result).toEqual({ summary: "Please approve" });
  });

  it("parses with taskIds", () => {
    const result = RequestApprovalInputSchema.parse({
      summary: "Ready",
      taskIds: ["t1", "t2"],
    });
    expect(result.taskIds).toEqual(["t1", "t2"]);
  });

  it("rejects empty object", () => {
    expect(RequestApprovalInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty summary", () => {
    expect(RequestApprovalInputSchema.safeParse({ summary: "" }).success).toBe(false);
  });

  it("rejects non-array taskIds", () => {
    expect(RequestApprovalInputSchema.safeParse({ summary: "s", taskIds: "t1" }).success).toBe(
      false,
    );
  });

  it("allows empty taskIds array", () => {
    const result = RequestApprovalInputSchema.parse({ summary: "s", taskIds: [] });
    expect(result.taskIds).toEqual([]);
  });
});

// ── SetDependencyInputSchema ────────────────────────────────────────────────

describe("SetDependencyInputSchema", () => {
  it("parses valid input", () => {
    const result = SetDependencyInputSchema.parse({ taskId: "task-2", dependsOn: "task-1" });
    expect(result).toEqual({ taskId: "task-2", dependsOn: "task-1" });
  });

  it("rejects empty object", () => {
    expect(SetDependencyInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty taskId", () => {
    expect(SetDependencyInputSchema.safeParse({ taskId: "", dependsOn: "t1" }).success).toBe(false);
  });

  it("rejects empty dependsOn", () => {
    expect(SetDependencyInputSchema.safeParse({ taskId: "t2", dependsOn: "" }).success).toBe(false);
  });

  it("rejects missing dependsOn", () => {
    expect(SetDependencyInputSchema.safeParse({ taskId: "t2" }).success).toBe(false);
  });

  it("rejects non-string fields", () => {
    expect(SetDependencyInputSchema.safeParse({ taskId: 1, dependsOn: 2 }).success).toBe(false);
  });
});

// ── CheckMessagesInputSchema ────────────────────────────────────────────────

describe("CheckMessagesInputSchema", () => {
  it("parses with agentId", () => {
    const result = CheckMessagesInputSchema.parse({ agentId: "agent-1" });
    expect(result).toEqual({ agentId: "agent-1" });
  });

  it("parses with empty object (agentId optional)", () => {
    const result = CheckMessagesInputSchema.parse({});
    expect(result).toEqual({});
  });

  it("rejects non-string agentId", () => {
    expect(CheckMessagesInputSchema.safeParse({ agentId: 99 }).success).toBe(false);
  });
});

// ── MarkCompleteInputSchema ─────────────────────────────────────────────────

describe("MarkCompleteInputSchema", () => {
  it("parses with taskId only, defaults result to empty string", () => {
    const result = MarkCompleteInputSchema.parse({ taskId: "task-1" });
    expect(result).toEqual({ taskId: "task-1", result: "" });
  });

  it("parses with result provided", () => {
    const result = MarkCompleteInputSchema.parse({ taskId: "task-1", result: "done" });
    expect(result.result).toBe("done");
  });

  it("rejects empty object", () => {
    expect(MarkCompleteInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects empty taskId", () => {
    expect(MarkCompleteInputSchema.safeParse({ taskId: "" }).success).toBe(false);
  });

  it("rejects non-string taskId", () => {
    expect(MarkCompleteInputSchema.safeParse({ taskId: 42 }).success).toBe(false);
  });

  it("allows empty string result explicitly", () => {
    const result = MarkCompleteInputSchema.parse({ taskId: "t", result: "" });
    expect(result.result).toBe("");
  });
});

// ── Cross-schema adversarial tests ──────────────────────────────────────────

describe("Cross-schema adversarial", () => {
  it("schemas strip unknown extra properties", () => {
    const result = AssignTaskInputSchema.parse({
      taskId: "t",
      agentId: "a",
      extraField: "should be stripped",
    });
    expect(result).toEqual({ taskId: "t", agentId: "a" });
    expect((result as Record<string, unknown>)["extraField"]).toBeUndefined();
  });

  it("SendMessage and ManagerSendMessage have different type enums", () => {
    // 'help_request' is valid for SendMessage but not Manager
    expect(
      SendMessageInputSchema.safeParse({ to: "a", content: "b", type: "help_request" }).success,
    ).toBe(true);
    expect(
      ManagerSendMessageInputSchema.safeParse({ to: "a", content: "b", type: "help_request" })
        .success,
    ).toBe(false);

    // 'delegation' is valid for Manager but not SendMessage
    expect(
      ManagerSendMessageInputSchema.safeParse({ to: "a", content: "b", type: "delegation" })
        .success,
    ).toBe(true);
    expect(
      SendMessageInputSchema.safeParse({ to: "a", content: "b", type: "delegation" }).success,
    ).toBe(false);
  });

  it("all required-string schemas reject boolean values", () => {
    expect(SendMessageInputSchema.safeParse({ to: true, content: false }).success).toBe(false);
    expect(AssignTaskInputSchema.safeParse({ taskId: true, agentId: false }).success).toBe(false);
    expect(SetDependencyInputSchema.safeParse({ taskId: true, dependsOn: false }).success).toBe(
      false,
    );
  });

  it("all required-string schemas reject array values", () => {
    expect(SendMessageInputSchema.safeParse({ to: ["a"], content: ["b"] }).success).toBe(false);
    expect(GetConversationInputSchema.safeParse({ conversationId: [] }).success).toBe(false);
  });
});
