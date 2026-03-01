// Color-coded badge for agent member status, task status, and priority levels.

export const memberStatusClasses: Record<string, string> = {
  idle: "bg-gray-500",
  busy: "bg-amber-700",
  active: "bg-emerald-700",
  offline: "bg-red-700",
};

export const taskStatusClasses: Record<string, string> = {
  pending: "bg-gray-500",
  planned: "bg-violet-700",
  approved: "bg-emerald-700",
  in_progress: "bg-blue-700",
  review: "bg-amber-700",
  completed: "bg-emerald-700",
  rejected: "bg-red-700",
};

export const priorityClasses: Record<string, string> = {
  low: "bg-gray-500",
  medium: "bg-blue-700",
  high: "bg-amber-700",
  critical: "bg-red-700",
};

export const skillLevelClasses: Record<string, string> = {
  junior: "bg-gray-500",
  mid: "bg-blue-700",
  senior: "bg-violet-700",
  staff: "bg-amber-700",
  principal: "bg-emerald-700",
};

export type StatusBadgeVariant = "member" | "task" | "priority" | "skill";

export function getStatusBadgeInfo(
  status: string,
  variant: StatusBadgeVariant = "task",
): { bgClass: string; label: string } {
  const classMap =
    variant === "member"
      ? memberStatusClasses
      : variant === "priority"
        ? priorityClasses
        : variant === "skill"
          ? skillLevelClasses
          : taskStatusClasses;

  return {
    bgClass: classMap[status] ?? "bg-gray-500",
    label: status.replace(/_/g, " "),
  };
}

interface StatusBadgeProps {
  status: string;
  variant?: StatusBadgeVariant;
}

export function StatusBadge({ status, variant = "task" }: StatusBadgeProps): React.JSX.Element {
  const { bgClass, label } = getStatusBadgeInfo(status, variant);

  return (
    <span
      className={`inline-block py-[0.2rem] px-[0.6rem] rounded-full text-[0.7rem] font-semibold uppercase tracking-[0.03em] text-white ${bgClass}`}
    >
      {label}
    </span>
  );
}
