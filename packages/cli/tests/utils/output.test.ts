import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import chalk from "chalk";

// Import the output utilities
import {
  header,
  success,
  error,
  warn,
  info,
  dim,
  table,
  agentStatus,
  taskStatus,
  progressBar,
} from "../../src/utils/output.js";

describe("output utilities", () => {
  let consoleLogs: string[];
  let consoleErrors: string[];
  const originalLog = console.log;
  const originalError = console.error;

  beforeEach(() => {
    consoleLogs = [];
    consoleErrors = [];
    console.log = (...args: unknown[]) => {
      consoleLogs.push(args.map(String).join(" "));
    };
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args.map(String).join(" "));
    };
  });

  afterEach(() => {
    console.log = originalLog;
    console.error = originalError;
  });

  describe("header", () => {
    it("should print a bold blue header with underline", () => {
      header("Test Header");
      expect(consoleLogs.length).toBe(1);
      // The output should contain the header text
      expect(stripAnsi(consoleLogs[0])).toContain("Test Header");
      // Should have a separator line of dashes
      expect(stripAnsi(consoleLogs[0])).toContain("─".repeat("Test Header".length));
    });
  });

  describe("success", () => {
    it("should print green text with checkmark", () => {
      success("Operation done");
      expect(consoleLogs.length).toBe(1);
      const text = stripAnsi(consoleLogs[0]);
      expect(text).toContain("Operation done");
    });
  });

  describe("error", () => {
    it("should print red text to stderr", () => {
      error("Something failed");
      expect(consoleErrors.length).toBe(1);
      const text = stripAnsi(consoleErrors[0]);
      expect(text).toContain("Something failed");
    });
  });

  describe("warn", () => {
    it("should print yellow text", () => {
      warn("Be careful");
      expect(consoleLogs.length).toBe(1);
      const text = stripAnsi(consoleLogs[0]);
      expect(text).toContain("Be careful");
    });
  });

  describe("info", () => {
    it("should print cyan text with info symbol", () => {
      info("Here is some info");
      expect(consoleLogs.length).toBe(1);
      const text = stripAnsi(consoleLogs[0]);
      expect(text).toContain("Here is some info");
    });
  });

  describe("dim", () => {
    it("should print dimmed text", () => {
      dim("Dimmed message");
      expect(consoleLogs.length).toBe(1);
      const text = stripAnsi(consoleLogs[0]);
      expect(text).toContain("Dimmed message");
    });
  });

  describe("table", () => {
    it("should print headers and rows in aligned columns", () => {
      table(
        ["Name", "Role", "Status"],
        [
          ["Alice", "Manager", "active"],
          ["Bob", "Developer", "idle"],
        ],
      );
      // Should have at least 4 lines: header, separator, 2 data rows
      expect(consoleLogs.length).toBeGreaterThanOrEqual(4);

      // Header line should contain all headers
      const headerLine = stripAnsi(consoleLogs[0]);
      expect(headerLine).toContain("Name");
      expect(headerLine).toContain("Role");
      expect(headerLine).toContain("Status");

      // Data rows should contain the data
      const allText = consoleLogs.map(stripAnsi).join("\n");
      expect(allText).toContain("Alice");
      expect(allText).toContain("Bob");
      expect(allText).toContain("Manager");
      expect(allText).toContain("Developer");
    });

    it("should handle empty rows", () => {
      table(["A", "B"], []);
      // Should print header and separator
      expect(consoleLogs.length).toBe(2);
    });

    it("should handle empty headers", () => {
      table([], []);
      // Should not print anything
      expect(consoleLogs.length).toBe(0);
    });

    it("should handle columns with varying widths", () => {
      table(
        ["Short", "A Very Long Column Header"],
        [
          ["x", "y"],
          ["longer value here", "z"],
        ],
      );
      // Should not throw and should produce output
      expect(consoleLogs.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe("agentStatus", () => {
    it("should return formatted string with name and status", () => {
      const result = agentStatus("Alice", "active");
      const text = stripAnsi(result);
      expect(text).toContain("Alice");
      expect(text).toContain("[active]");
    });

    it("should include task when provided", () => {
      const result = agentStatus("Bob", "busy", "Fixing bugs");
      const text = stripAnsi(result);
      expect(text).toContain("Bob");
      expect(text).toContain("[busy]");
      expect(text).toContain("Fixing bugs");
    });

    it("should handle idle status", () => {
      const result = agentStatus("Charlie", "idle");
      const text = stripAnsi(result);
      expect(text).toContain("Charlie");
      expect(text).toContain("[idle]");
    });

    it("should handle offline status", () => {
      const result = agentStatus("Dave", "offline");
      const text = stripAnsi(result);
      expect(text).toContain("Dave");
      expect(text).toContain("[offline]");
    });

    it("should handle unknown status gracefully", () => {
      const result = agentStatus("Eve", "unknown");
      const text = stripAnsi(result);
      expect(text).toContain("Eve");
      expect(text).toContain("[unknown]");
    });
  });

  describe("taskStatus", () => {
    it("should return formatted string for pending", () => {
      const result = taskStatus("pending");
      const text = stripAnsi(result);
      expect(text).toContain("pending");
    });

    it("should return formatted string for completed", () => {
      const result = taskStatus("completed");
      const text = stripAnsi(result);
      expect(text).toContain("completed");
    });

    it("should return formatted string for in_progress", () => {
      const result = taskStatus("in_progress");
      const text = stripAnsi(result);
      expect(text).toContain("in progress");
    });

    it("should return formatted string for rejected", () => {
      const result = taskStatus("rejected");
      const text = stripAnsi(result);
      expect(text).toContain("rejected");
    });

    it("should return formatted string for planned", () => {
      const result = taskStatus("planned");
      const text = stripAnsi(result);
      expect(text).toContain("planned");
    });

    it("should return formatted string for approved", () => {
      const result = taskStatus("approved");
      const text = stripAnsi(result);
      expect(text).toContain("approved");
    });

    it("should return formatted string for review", () => {
      const result = taskStatus("review");
      const text = stripAnsi(result);
      expect(text).toContain("review");
    });

    it("should handle unknown status by returning the status as-is", () => {
      const result = taskStatus("custom_status");
      expect(result).toBe("custom_status");
    });
  });

  describe("progressBar", () => {
    it("should return a bar string with percentage", () => {
      const result = progressBar(5, 10);
      const text = stripAnsi(result);
      expect(text).toContain("50%");
    });

    it("should show 0% for zero progress", () => {
      const result = progressBar(0, 10);
      const text = stripAnsi(result);
      expect(text).toContain("0%");
    });

    it("should show 100% for complete progress", () => {
      const result = progressBar(10, 10);
      const text = stripAnsi(result);
      expect(text).toContain("100%");
    });

    it("should cap at 100% when current exceeds total", () => {
      const result = progressBar(15, 10);
      const text = stripAnsi(result);
      expect(text).toContain("100%");
    });

    it("should handle zero total gracefully", () => {
      const result = progressBar(0, 0);
      const text = stripAnsi(result);
      expect(text).toContain("0%");
    });

    it("should respect custom width", () => {
      const result10 = progressBar(5, 10, 10);
      const result50 = progressBar(5, 10, 50);
      // Wider bar should produce a longer string
      expect(stripAnsi(result50).length).toBeGreaterThan(stripAnsi(result10).length);
    });

    it("should use default width of 30", () => {
      const result = progressBar(5, 10);
      const text = stripAnsi(result);
      // Bar should have some filled and empty chars totaling 30 + space + percentage
      // The bar chars are unicode, so we check the total structure
      expect(text.length).toBeGreaterThan(30);
    });
  });
});

// ── Helpers ─────────────────────────────────────────────────────────────────

function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*m/g, "");
}
