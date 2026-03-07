import { describe, it, expect } from "vitest";
import {
  ORCHESTRATOR_DEFAULTS,
  EXECUTOR_DEFAULTS,
  BUILTIN_TOOL_DEFAULTS,
  CONVERSATION_DEFAULTS,
  MESSAGE_DEFAULTS,
} from "../src/constants.js";

describe("constants", () => {
  describe("ORCHESTRATOR_DEFAULTS", () => {
    it("should have all expected keys", () => {
      const expectedKeys = [
        "MAX_MANAGER_ITERATIONS",
        "MAX_TASKS_PER_PLAN",
        "MAX_TOKENS_PER_TASK",
        "MAX_CONCURRENT_TASKS",
        "MAX_MESSAGES_PER_AGENT_PER_TASK",
        "MAX_SESSION_RESUME_TOKENS",
        "CIRCUIT_BREAKER_THRESHOLD",
        "MAX_DISK_USAGE_MB",
        "MAX_QUESTIONS_PER_AGENT_PER_TASK",
        "USER_QUESTION_TIMEOUT_MS",
      ];
      for (const key of expectedKeys) {
        expect(ORCHESTRATOR_DEFAULTS).toHaveProperty(key);
      }
    });

    it("should match documented default values", () => {
      expect(ORCHESTRATOR_DEFAULTS.MAX_MANAGER_ITERATIONS).toBe(20);
      expect(ORCHESTRATOR_DEFAULTS.MAX_TASKS_PER_PLAN).toBe(25);
      expect(ORCHESTRATOR_DEFAULTS.MAX_TOKENS_PER_TASK).toBe(100_000);
      expect(ORCHESTRATOR_DEFAULTS.MAX_CONCURRENT_TASKS).toBe(5);
      expect(ORCHESTRATOR_DEFAULTS.MAX_MESSAGES_PER_AGENT_PER_TASK).toBe(10);
      expect(ORCHESTRATOR_DEFAULTS.MAX_SESSION_RESUME_TOKENS).toBe(50_000);
      expect(ORCHESTRATOR_DEFAULTS.CIRCUIT_BREAKER_THRESHOLD).toBe(5);
      expect(ORCHESTRATOR_DEFAULTS.MAX_DISK_USAGE_MB).toBe(500);
      expect(ORCHESTRATOR_DEFAULTS.MAX_QUESTIONS_PER_AGENT_PER_TASK).toBe(3);
      expect(ORCHESTRATOR_DEFAULTS.USER_QUESTION_TIMEOUT_MS).toBe(300_000);
    });

    it("should have all values as finite numbers", () => {
      for (const [key, value] of Object.entries(ORCHESTRATOR_DEFAULTS)) {
        expect(typeof value, `${key} should be a number`).toBe("number");
        expect(Number.isFinite(value), `${key} should be finite`).toBe(true);
        expect(Number.isNaN(value), `${key} should not be NaN`).toBe(false);
      }
    });

    it("should have no undefined values", () => {
      for (const [key, value] of Object.entries(ORCHESTRATOR_DEFAULTS)) {
        expect(value, `${key} should not be undefined`).not.toBeUndefined();
      }
    });

    it("should have positive values for all limits", () => {
      for (const [key, value] of Object.entries(ORCHESTRATOR_DEFAULTS)) {
        expect(value, `${key} should be positive`).toBeGreaterThan(0);
      }
    });
  });

  describe("EXECUTOR_DEFAULTS", () => {
    it("should have all expected keys", () => {
      expect(EXECUTOR_DEFAULTS).toHaveProperty("DEFAULT_MODEL");
      expect(EXECUTOR_DEFAULTS).toHaveProperty("MAX_TOKENS_PER_RESPONSE");
    });

    it("should match documented default values", () => {
      expect(EXECUTOR_DEFAULTS.DEFAULT_MODEL).toBe("claude-sonnet");
      expect(EXECUTOR_DEFAULTS.MAX_TOKENS_PER_RESPONSE).toBe(4096);
    });

    it("should have correct types", () => {
      expect(typeof EXECUTOR_DEFAULTS.DEFAULT_MODEL).toBe("string");
      expect(typeof EXECUTOR_DEFAULTS.MAX_TOKENS_PER_RESPONSE).toBe("number");
    });

    it("should have no undefined or NaN values", () => {
      expect(EXECUTOR_DEFAULTS.DEFAULT_MODEL).not.toBeUndefined();
      expect(EXECUTOR_DEFAULTS.MAX_TOKENS_PER_RESPONSE).not.toBeUndefined();
      expect(Number.isNaN(EXECUTOR_DEFAULTS.MAX_TOKENS_PER_RESPONSE)).toBe(false);
    });

    it("should have a non-empty model string", () => {
      expect(EXECUTOR_DEFAULTS.DEFAULT_MODEL.length).toBeGreaterThan(0);
    });
  });

  describe("BUILTIN_TOOL_DEFAULTS", () => {
    it("should have all expected keys", () => {
      const expectedKeys = ["RUN_COMMAND_TIMEOUT_MS", "MAX_OUTPUT_SIZE_BYTES", "MAX_DISK_USAGE_MB"];
      for (const key of expectedKeys) {
        expect(BUILTIN_TOOL_DEFAULTS).toHaveProperty(key);
      }
    });

    it("should match documented default values", () => {
      expect(BUILTIN_TOOL_DEFAULTS.RUN_COMMAND_TIMEOUT_MS).toBe(10_000);
      expect(BUILTIN_TOOL_DEFAULTS.MAX_OUTPUT_SIZE_BYTES).toBe(102_400);
      expect(BUILTIN_TOOL_DEFAULTS.MAX_DISK_USAGE_MB).toBe(500);
    });

    it("should have all values as finite numbers", () => {
      for (const [key, value] of Object.entries(BUILTIN_TOOL_DEFAULTS)) {
        expect(typeof value, `${key} should be a number`).toBe("number");
        expect(Number.isFinite(value), `${key} should be finite`).toBe(true);
      }
    });

    it("should have MAX_DISK_USAGE_MB matching orchestrator value", () => {
      expect(BUILTIN_TOOL_DEFAULTS.MAX_DISK_USAGE_MB).toBe(ORCHESTRATOR_DEFAULTS.MAX_DISK_USAGE_MB);
    });
  });

  describe("CONVERSATION_DEFAULTS", () => {
    it("should have all expected keys", () => {
      expect(CONVERSATION_DEFAULTS).toHaveProperty("MAX_ACTIVE_CONVERSATIONS");
      expect(CONVERSATION_DEFAULTS).toHaveProperty("DEFAULT_MAX_TURNS");
    });

    it("should match documented default values", () => {
      expect(CONVERSATION_DEFAULTS.MAX_ACTIVE_CONVERSATIONS).toBe(0);
      expect(CONVERSATION_DEFAULTS.DEFAULT_MAX_TURNS).toBe(10);
    });

    it("should have all values as finite numbers", () => {
      for (const [key, value] of Object.entries(CONVERSATION_DEFAULTS)) {
        expect(typeof value, `${key} should be a number`).toBe("number");
        expect(Number.isFinite(value), `${key} should be finite`).toBe(true);
      }
    });

    it("should allow 0 for MAX_ACTIVE_CONVERSATIONS (unlimited)", () => {
      expect(CONVERSATION_DEFAULTS.MAX_ACTIVE_CONVERSATIONS).toBe(0);
    });
  });

  describe("MESSAGE_DEFAULTS", () => {
    it("should have all expected keys", () => {
      expect(MESSAGE_DEFAULTS).toHaveProperty("MAX_INJECTED_MESSAGES");
      expect(MESSAGE_DEFAULTS).toHaveProperty("MAX_RECENT_ACTIVITY_MESSAGES");
    });

    it("should match documented default values", () => {
      expect(MESSAGE_DEFAULTS.MAX_INJECTED_MESSAGES).toBe(20);
      expect(MESSAGE_DEFAULTS.MAX_RECENT_ACTIVITY_MESSAGES).toBe(5);
    });

    it("should have all values as finite numbers", () => {
      for (const [key, value] of Object.entries(MESSAGE_DEFAULTS)) {
        expect(typeof value, `${key} should be a number`).toBe("number");
        expect(Number.isFinite(value), `${key} should be finite`).toBe(true);
      }
    });

    it("should have positive values", () => {
      expect(MESSAGE_DEFAULTS.MAX_INJECTED_MESSAGES).toBeGreaterThan(0);
      expect(MESSAGE_DEFAULTS.MAX_RECENT_ACTIVITY_MESSAGES).toBeGreaterThan(0);
    });
  });

  describe("cross-group consistency", () => {
    it("should have all five constant groups defined", () => {
      expect(ORCHESTRATOR_DEFAULTS).toBeDefined();
      expect(EXECUTOR_DEFAULTS).toBeDefined();
      expect(BUILTIN_TOOL_DEFAULTS).toBeDefined();
      expect(CONVERSATION_DEFAULTS).toBeDefined();
      expect(MESSAGE_DEFAULTS).toBeDefined();
    });

    it("should have all groups as plain objects (not null or array)", () => {
      const groups = [
        ORCHESTRATOR_DEFAULTS,
        EXECUTOR_DEFAULTS,
        BUILTIN_TOOL_DEFAULTS,
        CONVERSATION_DEFAULTS,
        MESSAGE_DEFAULTS,
      ];
      for (const group of groups) {
        expect(typeof group).toBe("object");
        expect(group).not.toBeNull();
        expect(Array.isArray(group)).toBe(false);
      }
    });
  });
});
