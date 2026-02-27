import { describe, it, expect } from "vitest";
import {
  PowerplayError,
  ErrorCode,
  TaskNotFoundError,
  TeamNotFoundError,
  AgentNotFoundError,
  MemberNotFoundError,
  TemplateNotFoundError,
  DuplicateMemberError,
  InvalidTransitionError,
  ValidationError,
  InvalidConfigError,
  MissingManagerError,
  MissingTeamNameError,
  ProviderAuthError,
  ProviderError,
  ProviderRateLimitError,
  BudgetExceededError,
  ModelTokenLimitError,
  MigrationError,
} from "../src/errors.js";

describe("Error taxonomy", () => {
  it("all errors extend PowerplayError", () => {
    const errors = [
      new TaskNotFoundError("t1"),
      new TeamNotFoundError("team1"),
      new AgentNotFoundError("a1"),
      new MemberNotFoundError("m1"),
      new TemplateNotFoundError("role1"),
      new DuplicateMemberError("d1", "exists"),
      new InvalidTransitionError("pending", "completed"),
      new ValidationError("invalid"),
      new InvalidConfigError("bad config"),
      new MissingManagerError(),
      new MissingTeamNameError(),
      new ProviderAuthError("anthropic"),
      new ProviderError("anthropic", "timeout"),
      new ProviderRateLimitError("anthropic"),
      new BudgetExceededError(1000, 1500),
      new ModelTokenLimitError("gpt-4o-mini", "github-models"),
      new MigrationError(1, 2),
    ];

    for (const err of errors) {
      expect(err).toBeInstanceOf(PowerplayError);
      expect(err).toBeInstanceOf(Error);
      expect(err.code).toBeDefined();
      expect(err.message).toBeTruthy();
    }
  });

  describe("TaskNotFoundError", () => {
    it("has correct properties", () => {
      const err = new TaskNotFoundError("task-123");
      expect(err.code).toBe(ErrorCode.TASK_NOT_FOUND);
      expect(err.taskId).toBe("task-123");
      expect(err.message).toBe('Task "task-123" not found');
      expect(err.name).toBe("TaskNotFoundError");
    });
  });

  describe("TeamNotFoundError", () => {
    it("has correct properties", () => {
      const err = new TeamNotFoundError("team-1");
      expect(err.code).toBe(ErrorCode.TEAM_NOT_FOUND);
      expect(err.teamId).toBe("team-1");
      expect(err.message).toBe('Team "team-1" not found');
    });
  });

  describe("MemberNotFoundError", () => {
    it("works without teamId", () => {
      const err = new MemberNotFoundError("agent-1");
      expect(err.message).toBe('Member with agent id "agent-1" not found');
      expect(err.agentId).toBe("agent-1");
      expect(err.teamId).toBeUndefined();
    });

    it("works with teamId", () => {
      const err = new MemberNotFoundError("agent-1", "team-1");
      expect(err.message).toBe(
        'Member with agent id "agent-1" not found in team "team-1"',
      );
      expect(err.teamId).toBe("team-1");
    });
  });

  describe("DuplicateMemberError", () => {
    it("handles exists reason", () => {
      const err = new DuplicateMemberError("a1", "exists", "t1");
      expect(err.code).toBe(ErrorCode.DUPLICATE_MEMBER);
      expect(err.reason).toBe("exists");
      expect(err.message).toContain("already exists");
    });

    it("handles is-manager reason", () => {
      const err = new DuplicateMemberError("a1", "is-manager");
      expect(err.message).toContain("already the team manager");
    });
  });

  describe("InvalidTransitionError", () => {
    it("has correct properties", () => {
      const err = new InvalidTransitionError("pending", "completed");
      expect(err.code).toBe(ErrorCode.INVALID_TRANSITION);
      expect(err.from).toBe("pending");
      expect(err.to).toBe("completed");
      expect(err.message).toContain(
        'Invalid transition from "pending" to "completed"',
      );
      expect(err.suggestions).toBeDefined();
      expect(err.suggestions.length).toBeGreaterThan(0);
    });
  });

  describe("ProviderAuthError", () => {
    it("uses default message", () => {
      const err = new ProviderAuthError("anthropic");
      expect(err.message).toContain(
        'Authentication failed for provider "anthropic"',
      );
      expect(err.provider).toBe("anthropic");
      expect(err.suggestions).toBeDefined();
      expect(err.suggestions.length).toBeGreaterThan(0);
    });

    it("uses custom message", () => {
      const err = new ProviderAuthError("anthropic", "Token expired");
      expect(err.message).toBe("Token expired");
    });
  });

  describe("ProviderRateLimitError", () => {
    it("includes retry info", () => {
      const err = new ProviderRateLimitError("openai", 5000);
      expect(err.retryAfterMs).toBe(5000);
      expect(err.message).toContain("retry after 5000ms");
    });

    it("works without retry info", () => {
      const err = new ProviderRateLimitError("openai");
      expect(err.retryAfterMs).toBeUndefined();
      expect(err.message).not.toContain("retry after");
    });
  });

  describe("BudgetExceededError", () => {
    it("has correct properties", () => {
      const err = new BudgetExceededError(1000, 1500);
      expect(err.code).toBe(ErrorCode.BUDGET_EXCEEDED);
      expect(err.budgetTokens).toBe(1000);
      expect(err.usedTokens).toBe(1500);
      expect(err.message).toContain("1500");
      expect(err.message).toContain("1000");
    });

    it("includes actionable suggestions", () => {
      const err = new BudgetExceededError(10000, 15000);
      expect(err.suggestions).toBeDefined();
      expect(err.suggestions.length).toBeGreaterThan(0);
      expect(err.suggestions[0]).toContain("--budget");
      expect(err.message).toContain("--budget");
    });
  });

  describe("ModelTokenLimitError", () => {
    it("has correct properties", () => {
      const err = new ModelTokenLimitError("gpt-4o-mini", "github-models");
      expect(err.code).toBe(ErrorCode.MODEL_TOKEN_LIMIT);
      expect(err.model).toBe("gpt-4o-mini");
      expect(err.provider).toBe("github-models");
      expect(err.message).toContain("gpt-4o-mini");
    });

    it("includes max tokens when provided", () => {
      const err = new ModelTokenLimitError("gpt-4o-mini", "github-models", {
        maxTokens: 8000,
      });
      expect(err.maxTokens).toBe(8000);
      expect(err.message).toContain("8,000");
    });

    it("includes suggestions when provided", () => {
      const err = new ModelTokenLimitError("gpt-4o-mini", "github-models", {
        suggestions: ["gpt-4o", "llama-3.3-70b"],
      });
      expect(err.suggestions).toEqual(["gpt-4o", "llama-3.3-70b"]);
      expect(err.message).toContain("gpt-4o");
      expect(err.message).toContain("llama-3.3-70b");
    });
  });

  describe("MigrationError", () => {
    it("includes version info", () => {
      const err = new MigrationError(1, 2, "schema change");
      expect(err.fromVersion).toBe(1);
      expect(err.toVersion).toBe(2);
      expect(err.message).toContain("schema change");
    });

    it("works without detail", () => {
      const err = new MigrationError(3, 4);
      expect(err.message).toBe(
        "Failed to migrate data from version 3 to 4",
      );
    });
  });
});
