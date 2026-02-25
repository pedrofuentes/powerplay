/**
 * Structured logging for Powerplay.
 *
 * Provides a thin, dependency-free logger abstraction that can be used
 * throughout the codebase. Supports log levels, structured context,
 * and child loggers with inherited context.
 *
 * @public
 */

/** Log levels ordered by severity. */
export const LogLevel = {
  DEBUG: 10,
  INFO: 20,
  WARN: 30,
  ERROR: 40,
  SILENT: 100,
} as const;

export type LogLevelName = keyof typeof LogLevel;

/** Structured log entry. */
export interface LogEntry {
  level: LogLevelName;
  msg: string;
  timestamp: string;
  context?: Record<string, unknown>;
}

/** Sink function that receives formatted log entries. */
export type LogSink = (entry: LogEntry) => void;

/**
 * Default sink: writes JSON to stderr.
 *
 * @public
 */
export const consoleSink: LogSink = (entry) => {
  const { level, msg, timestamp, context } = entry;
  const ctx = context ? ` ${JSON.stringify(context)}` : "";
  process.stderr.write(`${timestamp} [${level}] ${msg}${ctx}\n`);
};

/**
 * Structured logger.
 *
 * @public
 */
export class Logger {
  private level: number;
  private sink: LogSink;
  private context: Record<string, unknown>;

  constructor(
    options?: {
      level?: LogLevelName;
      sink?: LogSink;
      context?: Record<string, unknown>;
    },
  ) {
    this.level = LogLevel[options?.level ?? "INFO"];
    this.sink = options?.sink ?? consoleSink;
    this.context = options?.context ?? {};
  }

  /** Create a child logger with additional context. */
  child(context: Record<string, unknown>): Logger {
    return new Logger({
      level: this.getLevelName(),
      sink: this.sink,
      context: { ...this.context, ...context },
    });
  }

  debug(msg: string, ctx?: Record<string, unknown>): void {
    this.log("DEBUG", msg, ctx);
  }

  info(msg: string, ctx?: Record<string, unknown>): void {
    this.log("INFO", msg, ctx);
  }

  warn(msg: string, ctx?: Record<string, unknown>): void {
    this.log("WARN", msg, ctx);
  }

  error(msg: string, ctx?: Record<string, unknown>): void {
    this.log("ERROR", msg, ctx);
  }

  setLevel(level: LogLevelName): void {
    this.level = LogLevel[level];
  }

  private getLevelName(): LogLevelName {
    for (const [name, value] of Object.entries(LogLevel)) {
      if (value === this.level) return name as LogLevelName;
    }
    return "INFO";
  }

  private log(level: LogLevelName, msg: string, ctx?: Record<string, unknown>): void {
    if (LogLevel[level] < this.level) return;

    const entry: LogEntry = {
      level,
      msg,
      timestamp: new Date().toISOString(),
      context: Object.keys(this.context).length > 0 || ctx
        ? { ...this.context, ...ctx }
        : undefined,
    };

    this.sink(entry);
  }
}

/**
 * Application-wide logger instance.
 * Override level via `POWERPLAY_LOG_LEVEL` env var.
 *
 * @public
 */
export const logger = new Logger({
  level: (process.env["POWERPLAY_LOG_LEVEL"] as LogLevelName) ?? "WARN",
});
