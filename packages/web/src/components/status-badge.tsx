// Color-coded badge for agent member status, task status, and priority levels.

const memberStatusColors: Record<string, string> = {
  idle: "#6b7280",
  busy: "#f59e0b",
  active: "#10b981",
  offline: "#ef4444",
};

const taskStatusColors: Record<string, string> = {
  pending: "#6b7280",
  planned: "#8b5cf6",
  approved: "#10b981",
  in_progress: "#3b82f6",
  review: "#f59e0b",
  completed: "#059669",
  rejected: "#ef4444",
};

const priorityColors: Record<string, string> = {
  low: "#6b7280",
  medium: "#3b82f6",
  high: "#f59e0b",
  critical: "#ef4444",
};

const skillLevelColors: Record<string, string> = {
  junior: "#6b7280",
  mid: "#3b82f6",
  senior: "#8b5cf6",
  staff: "#f59e0b",
  principal: "#059669",
};

interface StatusBadgeProps {
  status: string;
  variant?: "member" | "task" | "priority" | "skill";
}

export function StatusBadge({
  status,
  variant = "task",
}: StatusBadgeProps): React.JSX.Element {
  const colorMap =
    variant === "member"
      ? memberStatusColors
      : variant === "priority"
        ? priorityColors
        : variant === "skill"
          ? skillLevelColors
          : taskStatusColors;

  const color = colorMap[status] ?? "#6b7280";
  const label = status.replace(/_/g, " ");

  return (
    <span
      style={{
        display: "inline-block",
        padding: "0.2rem 0.6rem",
        borderRadius: "9999px",
        fontSize: "0.7rem",
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.03em",
        color: "#fff",
        backgroundColor: color,
      }}
    >
      {label}
    </span>
  );
}
