// Color-coded badge for agent member status, task status, and priority levels.

const memberStatusClasses: Record<string, string> = {
  idle: "bg-gray-500",
  busy: "bg-amber-500",
  active: "bg-emerald-500",
  offline: "bg-red-500",
};

const taskStatusClasses: Record<string, string> = {
  pending: "bg-gray-500",
  planned: "bg-violet-500",
  approved: "bg-emerald-500",
  in_progress: "bg-blue-500",
  review: "bg-amber-500",
  completed: "bg-emerald-600",
  rejected: "bg-red-500",
};

const priorityClasses: Record<string, string> = {
  low: "bg-gray-500",
  medium: "bg-blue-500",
  high: "bg-amber-500",
  critical: "bg-red-500",
};

const skillLevelClasses: Record<string, string> = {
  junior: "bg-gray-500",
  mid: "bg-blue-500",
  senior: "bg-violet-500",
  staff: "bg-amber-500",
  principal: "bg-emerald-600",
};

interface StatusBadgeProps {
  status: string;
  variant?: "member" | "task" | "priority" | "skill";
}

export function StatusBadge({
  status,
  variant = "task",
}: StatusBadgeProps): React.JSX.Element {
  const classMap =
    variant === "member"
      ? memberStatusClasses
      : variant === "priority"
        ? priorityClasses
        : variant === "skill"
          ? skillLevelClasses
          : taskStatusClasses;

  const bgClass = classMap[status] ?? "bg-gray-500";
  const label = status.replace(/_/g, " ");

  return (
    <span
      className={`inline-block py-[0.2rem] px-[0.6rem] rounded-full text-[0.7rem] font-semibold uppercase tracking-[0.03em] text-white ${bgClass}`}
    >
      {label}
    </span>
  );
}
