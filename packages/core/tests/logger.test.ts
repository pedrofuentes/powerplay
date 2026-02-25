import { describe, it, expect, vi } from "vitest";
import { Logger, LogLevel, type LogEntry, type LogSink } from "../src/logger.js";

describe("Logger", () => {
  it("logs at correct levels", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const logger = new Logger({ level: "DEBUG", sink });

    logger.debug("debug msg");
    logger.info("info msg");
    logger.warn("warn msg");
    logger.error("error msg");

    expect(entries).toHaveLength(4);
    expect(entries[0]!.level).toBe("DEBUG");
    expect(entries[1]!.level).toBe("INFO");
    expect(entries[2]!.level).toBe("WARN");
    expect(entries[3]!.level).toBe("ERROR");
  });

  it("filters below configured level", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const logger = new Logger({ level: "WARN", sink });

    logger.debug("no");
    logger.info("no");
    logger.warn("yes");
    logger.error("yes");

    expect(entries).toHaveLength(2);
    expect(entries[0]!.msg).toBe("yes");
  });

  it("includes context", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const logger = new Logger({ level: "DEBUG", sink });

    logger.info("test", { taskId: "t1" });

    expect(entries[0]!.context).toEqual({ taskId: "t1" });
  });

  it("creates child loggers with inherited context", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const parent = new Logger({ level: "DEBUG", sink, context: { service: "core" } });
    const child = parent.child({ agent: "a1" });

    child.info("hello", { extra: true });

    expect(entries[0]!.context).toEqual({
      service: "core",
      agent: "a1",
      extra: true,
    });
  });

  it("allows changing level at runtime", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const logger = new Logger({ level: "ERROR", sink });

    logger.info("hidden");
    expect(entries).toHaveLength(0);

    logger.setLevel("DEBUG");
    logger.info("visible");
    expect(entries).toHaveLength(1);
  });

  it("includes timestamp in entries", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const logger = new Logger({ level: "DEBUG", sink });

    logger.info("test");

    expect(entries[0]!.timestamp).toBeDefined();
    expect(new Date(entries[0]!.timestamp).getTime()).not.toBeNaN();
  });

  it("SILENT level suppresses all output", () => {
    const entries: LogEntry[] = [];
    const sink: LogSink = (entry) => entries.push(entry);
    const logger = new Logger({ level: "SILENT", sink });

    logger.debug("no");
    logger.info("no");
    logger.warn("no");
    logger.error("no");

    expect(entries).toHaveLength(0);
  });

  it("has correct LogLevel values", () => {
    expect(LogLevel.DEBUG).toBeLessThan(LogLevel.INFO);
    expect(LogLevel.INFO).toBeLessThan(LogLevel.WARN);
    expect(LogLevel.WARN).toBeLessThan(LogLevel.ERROR);
    expect(LogLevel.ERROR).toBeLessThan(LogLevel.SILENT);
  });
});
