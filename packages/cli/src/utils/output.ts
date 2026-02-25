import chalk from "chalk";

// ── Basic output ────────────────────────────────────────────────────────────

export function header(text: string): void {
  console.log(chalk.bold.blue(`\n${text}\n${"─".repeat(text.length)}`));
}

export function success(text: string): void {
  console.log(chalk.green(`✓ ${text}`));
}

export function error(text: string): void {
  console.error(chalk.red(`✗ ${text}`));
}

export function warn(text: string): void {
  console.log(chalk.yellow(`⚠ ${text}`));
}

export function info(text: string): void {
  console.log(chalk.cyan(`ℹ   ${text}`));
}

export function dim(text: string): void {
  console.log(chalk.dim(text));
}

// ── Table output for status displays ────────────────────────────────────────

export function table(headers: string[], rows: string[][]): void {
  if (headers.length === 0) return;

  // Calculate column widths based on headers and data
  const widths = headers.map((h, i) => {
    const cellLengths = rows.map((r) => stripAnsi(r[i] ?? "").length);
    const maxCell = cellLengths.length > 0 ? Math.max(...cellLengths) : 0;
    return Math.max(stripAnsi(h).length, maxCell);
  });

  // Print header row
  const headerLine = headers
    .map((h, i) => padCell(h, widths[i]))
    .join("  ");
  console.log(chalk.bold(headerLine));

  // Print separator
  const separator = widths.map((w) => "─".repeat(w)).join("──");
  console.log(chalk.dim(separator));

  // Print data rows
  for (const row of rows) {
    const line = row
      .map((cell, i) => padCell(cell ?? "", widths[i]))
      .join("  ");
    console.log(line);
  }
}

// ── Agent status indicator ──────────────────────────────────────────────────

export function agentStatus(
  name: string,
  status: string,
  task?: string,
): string {
  const statusColors: Record<string, (s: string) => string> = {
    idle: chalk.dim,
    busy: chalk.yellow,
    active: chalk.green,
    offline: chalk.red,
    "waiting-on-user": chalk.magenta,
    "waiting-on-agent": chalk.cyan,
    blocked: chalk.redBright,
  };

  const statusLabels: Record<string, string> = {
    idle: "idle",
    busy: "busy",
    active: "active",
    offline: "offline",
    "waiting-on-user": "⏳ waiting on you",
    "waiting-on-agent": "⏳ waiting on agent",
    blocked: "⛔ blocked",
  };

  const colorFn = statusColors[status] ?? chalk.white;
  const label = statusLabels[status] ?? status;
  const statusStr = colorFn(`[${label}]`);
  const taskStr = task ? chalk.dim(` → ${task}`) : "";
  return `${name} ${statusStr}${taskStr}`;
}

// ── Task status indicator ───────────────────────────────────────────────────

export function taskStatus(status: string): string {
  const statusMap: Record<string, string> = {
    pending: chalk.dim("○ pending"),
    planned: chalk.blue("◐ planned"),
    approved: chalk.cyan("● approved"),
    in_progress: chalk.yellow("◉ in progress"),
    review: chalk.magenta("◎ review"),
    completed: chalk.green("✓ completed"),
    rejected: chalk.red("✗ rejected"),
  };
  return statusMap[status] ?? status;
}

// ── Progress bar ────────────────────────────────────────────────────────────

export function progressBar(
  current: number,
  total: number,
  width: number = 30,
): string {
  if (total <= 0) return chalk.dim("░".repeat(width)) + " 0%";

  const ratio = Math.min(current / total, 1);
  const filled = Math.round(ratio * width);
  const empty = width - filled;
  const bar =
    chalk.green("█".repeat(filled)) + chalk.dim("░".repeat(empty));
  const pct = Math.round(ratio * 100);
  return `${bar} ${pct}%`;
}

// ── Internal helpers ────────────────────────────────────────────────────────

/**
 * Strip ANSI escape codes from a string to get its visible length.
 */
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*m/g, "");
}

/**
 * Pad a cell value (which may contain ANSI codes) to a target visible width.
 */
function padCell(value: string, targetWidth: number): string {
  const visible = stripAnsi(value).length;
  const padding = Math.max(0, targetWidth - visible);
  return value + " ".repeat(padding);
}
