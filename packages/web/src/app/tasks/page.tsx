import Link from "next/link";
import { getTaskStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";
import type { Task, TaskStatus } from "@copilot-leader/core";

// ── Column configuration ────────────────────────────────────────────────────

interface ColumnDef {
  status: TaskStatus;
  label: string;
  color: string;
}

const columns: ColumnDef[] = [
  { status: "pending", label: "Pending", color: "#6b7280" },
  { status: "planned", label: "Planned", color: "#8b5cf6" },
  { status: "approved", label: "Approved", color: "#10b981" },
  { status: "in_progress", label: "In Progress", color: "#3b82f6" },
  { status: "review", label: "Review", color: "#f59e0b" },
  { status: "completed", label: "Completed", color: "#059669" },
];

// ── Shared inline styles ────────────────────────────────────────────────────

const headingStyle: React.CSSProperties = {
  fontSize: "1.5rem",
  fontWeight: 700,
  color: "#0f172a",
  margin: "0 0 0.25rem",
};

const boardStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: `repeat(${columns.length}, minmax(200px, 1fr))`,
  gap: "0.75rem",
  overflowX: "auto",
  paddingBottom: "1rem",
};

const columnStyle: React.CSSProperties = {
  backgroundColor: "#f1f5f9",
  borderRadius: 10,
  padding: "0.75rem",
  minHeight: 300,
  display: "flex",
  flexDirection: "column",
  gap: "0.5rem",
};

const taskCardStyle: React.CSSProperties = {
  backgroundColor: "#fff",
  borderRadius: 8,
  padding: "0.75rem",
  boxShadow: "0 1px 2px rgba(0,0,0,0.06)",
  border: "1px solid #e2e8f0",
  fontSize: "0.85rem",
};

const emptyStyle: React.CSSProperties = {
  backgroundColor: "#fff",
  borderRadius: 12,
  padding: "3rem 2rem",
  boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
  border: "1px solid #e2e8f0",
  textAlign: "center",
  maxWidth: 500,
  margin: "4rem auto",
};

// ── Task Card ───────────────────────────────────────────────────────────────

function TaskCard({ task }: { task: Task }): React.JSX.Element {
  return (
    <div style={taskCardStyle}>
      <h4 style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "#0f172a" }}>
        {task.title}
      </h4>
      {task.description && (
        <p
          style={{
            margin: "0 0 0.5rem",
            fontSize: "0.75rem",
            color: "#64748b",
            lineHeight: 1.4,
            overflow: "hidden",
            textOverflow: "ellipsis",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
          }}
        >
          {task.description}
        </p>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        {task.assignee ? (
          <span style={{ fontSize: "0.7rem", color: "#64748b" }}>
            {task.assignee}
          </span>
        ) : (
          <span style={{ fontSize: "0.7rem", color: "#cbd5e1", fontStyle: "italic" }}>
            Unassigned
          </span>
        )}
        {task.priority && <StatusBadge status={task.priority} variant="priority" />}
      </div>
    </div>
  );
}

// ── Tasks Page ──────────────────────────────────────────────────────────────

export default function TasksPage(): React.JSX.Element {
  const taskStore = getTaskStore();
  const tasks = taskStore.list();

  // Group tasks by status
  const grouped: Record<string, Task[]> = {};
  for (const col of columns) {
    grouped[col.status] = [];
  }
  for (const task of tasks) {
    if (grouped[task.status]) {
      grouped[task.status].push(task);
    }
  }

  if (tasks.length === 0) {
    return (
      <div>
        <h1 style={headingStyle}>Task Board</h1>
        <div style={emptyStyle}>
          <h2 style={{ fontSize: "1.25rem", color: "#334155", margin: "0 0 1rem" }}>
            No tasks yet
          </h2>
          <p style={{ color: "#64748b", margin: "0 0 1rem", lineHeight: 1.6 }}>
            Tasks will appear here once created through the CLI or the API.
          </p>
          <Link
            href="/approvals"
            style={{
              color: "#3b82f6",
              textDecoration: "none",
              fontWeight: 600,
              fontSize: "0.85rem",
            }}
          >
            View approval queue
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
        <div>
          <h1 style={headingStyle}>Task Board</h1>
          <p style={{ color: "#64748b", margin: 0 }}>
            {tasks.length} task{tasks.length !== 1 ? "s" : ""} total
          </p>
        </div>
      </div>

      <div style={boardStyle}>
        {columns.map((col) => (
          <div key={col.status} style={columnStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "0.5rem",
                padding: "0 0.25rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: col.color,
                    display: "inline-block",
                  }}
                />
                <span style={{ fontWeight: 600, fontSize: "0.8rem", color: "#334155" }}>
                  {col.label}
                </span>
              </div>
              <span
                style={{
                  backgroundColor: "#e2e8f0",
                  padding: "0.1rem 0.5rem",
                  borderRadius: 10,
                  fontSize: "0.7rem",
                  fontWeight: 600,
                  color: "#64748b",
                }}
              >
                {grouped[col.status].length}
              </span>
            </div>
            {grouped[col.status].map((task) => (
              <TaskCard key={task.id} task={task} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
