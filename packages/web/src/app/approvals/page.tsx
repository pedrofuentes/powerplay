import { revalidatePath } from "next/cache";
import Link from "next/link";
import { getTaskStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";

// ── Shared inline styles ────────────────────────────────────────────────────

const cardStyle: React.CSSProperties = {
  backgroundColor: "#fff",
  borderRadius: 12,
  padding: "1.5rem",
  boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
  border: "1px solid #e2e8f0",
};

const headingStyle: React.CSSProperties = {
  fontSize: "1.5rem",
  fontWeight: 700,
  color: "#0f172a",
  margin: "0 0 0.25rem",
};

const emptyStyle: React.CSSProperties = {
  ...cardStyle,
  textAlign: "center",
  padding: "3rem 2rem",
  maxWidth: 500,
  margin: "4rem auto",
};

const approveButtonStyle: React.CSSProperties = {
  padding: "0.5rem 1rem",
  backgroundColor: "#10b981",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  fontSize: "0.8rem",
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

const rejectButtonStyle: React.CSSProperties = {
  padding: "0.5rem 1rem",
  backgroundColor: "#ef4444",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  fontSize: "0.8rem",
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

// ── Server Actions ──────────────────────────────────────────────────────────

async function approveTask(formData: FormData): Promise<void> {
  "use server";
  const taskId = formData.get("taskId") as string;
  if (!taskId) return;

  const store = getTaskStore();
  const task = store.get(taskId);
  if (task && task.status === "planned") {
    store.save({ ...task, status: "approved", updatedAt: new Date() });
  }
  revalidatePath("/approvals");
  revalidatePath("/tasks");
}

async function rejectTask(formData: FormData): Promise<void> {
  "use server";
  const taskId = formData.get("taskId") as string;
  const reason = (formData.get("reason") as string) || "Rejected by user";
  if (!taskId) return;

  const store = getTaskStore();
  const task = store.get(taskId);
  if (task && task.status === "planned") {
    store.save({
      ...task,
      status: "rejected",
      result: reason,
      updatedAt: new Date(),
    });
  }
  revalidatePath("/approvals");
  revalidatePath("/tasks");
}

// ── Approvals Page ──────────────────────────────────────────────────────────

export default function ApprovalsPage(): React.JSX.Element {
  const taskStore = getTaskStore();
  const plannedTasks = taskStore.listByStatus("planned");

  return (
    <div>
      <h1 style={headingStyle}>Approval Queue</h1>
      <p style={{ color: "#64748b", margin: "0 0 2rem" }}>
        Review and approve agent plans before execution
      </p>

      {plannedTasks.length === 0 ? (
        <div style={emptyStyle}>
          <h2 style={{ fontSize: "1.25rem", color: "#334155", margin: "0 0 1rem" }}>
            No tasks awaiting approval
          </h2>
          <p style={{ color: "#64748b", margin: "0 0 1rem", lineHeight: 1.6 }}>
            Tasks with status &quot;planned&quot; will appear here for review.
          </p>
          <Link
            href="/tasks"
            style={{
              color: "#3b82f6",
              textDecoration: "none",
              fontWeight: 600,
              fontSize: "0.85rem",
            }}
          >
            View task board
          </Link>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {plannedTasks.map((task) => (
            <div
              key={task.id}
              style={{
                ...cardStyle,
                borderLeft: "4px solid #8b5cf6",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  marginBottom: "0.75rem",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                    <h3 style={{ margin: 0, color: "#0f172a", fontSize: "1.05rem" }}>
                      {task.title}
                    </h3>
                    <StatusBadge status="planned" variant="task" />
                    {task.priority && <StatusBadge status={task.priority} variant="priority" />}
                  </div>
                  {task.assignee && (
                    <p style={{ margin: "0.35rem 0 0", fontSize: "0.8rem", color: "#64748b" }}>
                      Assigned to: <strong>{task.assignee}</strong>
                    </p>
                  )}
                </div>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8", whiteSpace: "nowrap" }}>
                  {task.id}
                </span>
              </div>

              {task.description && (
                <p style={{ margin: "0 0 0.75rem", color: "#475569", fontSize: "0.875rem", lineHeight: 1.6 }}>
                  {task.description}
                </p>
              )}

              {task.plan && (
                <div
                  style={{
                    backgroundColor: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    padding: "0.75rem 1rem",
                    marginBottom: "1rem",
                  }}
                >
                  <div
                    style={{
                      fontSize: "0.7rem",
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                      color: "#94a3b8",
                      marginBottom: "0.35rem",
                    }}
                  >
                    Proposed Plan
                  </div>
                  <p style={{ margin: 0, color: "#334155", fontSize: "0.85rem", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                    {task.plan}
                  </p>
                </div>
              )}

              <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
                <form action={approveTask}>
                  <input type="hidden" name="taskId" value={task.id} />
                  <button type="submit" style={approveButtonStyle}>
                    Approve
                  </button>
                </form>

                <form action={rejectTask} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <input type="hidden" name="taskId" value={task.id} />
                  <input
                    type="text"
                    name="reason"
                    placeholder="Rejection reason (optional)"
                    style={{
                      padding: "0.5rem 0.75rem",
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      fontSize: "0.8rem",
                      width: 240,
                      outline: "none",
                      fontFamily: "inherit",
                    }}
                  />
                  <button type="submit" style={rejectButtonStyle}>
                    Reject
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
