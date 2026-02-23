import Link from "next/link";
import { getTeamStore, getTaskStore } from "@/lib/store";
import { StatusBadge } from "../components/status-badge";
import type { TaskStatus } from "@copilot-leader/core";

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

const sectionTitle: React.CSSProperties = {
  fontSize: "1.1rem",
  fontWeight: 600,
  color: "#334155",
  margin: "2rem 0 1rem",
};

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
  gap: "1rem",
};

const statCardStyle: React.CSSProperties = {
  ...cardStyle,
  textAlign: "center",
};

const emptyStateStyle: React.CSSProperties = {
  ...cardStyle,
  textAlign: "center",
  padding: "3rem 2rem",
  maxWidth: 500,
  margin: "4rem auto",
};

const linkStyle: React.CSSProperties = {
  color: "#3b82f6",
  textDecoration: "none",
  fontWeight: 600,
};

// ── Dashboard Page ──────────────────────────────────────────────────────────

export default function DashboardPage(): React.JSX.Element {
  const teamStore = getTeamStore();
  const taskStore = getTaskStore();

  const teams = teamStore.list();
  const tasks = taskStore.list();

  // If no teams, show empty state
  if (teams.length === 0) {
    return (
      <div>
        <h1 style={headingStyle}>Dashboard</h1>
        <div style={emptyStateStyle}>
          <h2
            style={{ fontSize: "1.25rem", color: "#334155", margin: "0 0 1rem" }}
          >
            No team configured
          </h2>
          <p style={{ color: "#64748b", margin: "0 0 1.5rem", lineHeight: 1.6 }}>
            Use the CLI to create a team first:
          </p>
          <code
            style={{
              display: "block",
              backgroundColor: "#f1f5f9",
              padding: "0.75rem 1rem",
              borderRadius: 8,
              color: "#334155",
              fontSize: "0.875rem",
              fontFamily: "monospace",
            }}
          >
            npx copilot-leader team create
          </code>
          <p style={{ color: "#94a3b8", fontSize: "0.8rem", marginTop: "1rem" }}>
            Or explore the{" "}
            <Link href="/agents" style={linkStyle}>
              agents
            </Link>{" "}
            and{" "}
            <Link href="/tasks" style={linkStyle}>
              tasks
            </Link>{" "}
            pages.
          </p>
        </div>
      </div>
    );
  }

  // Use the first (most recent) team
  const team = teams[0];
  const allMembers = team.members;

  // Task stats
  const statusCounts: Record<string, number> = {};
  for (const t of tasks) {
    statusCounts[t.status] = (statusCounts[t.status] ?? 0) + 1;
  }

  const statuses: TaskStatus[] = [
    "pending",
    "planned",
    "approved",
    "in_progress",
    "review",
    "completed",
  ];

  return (
    <div>
      <h1 style={headingStyle}>Dashboard</h1>
      <p style={{ color: "#64748b", margin: "0 0 2rem" }}>
        Overview of your AI agent team
      </p>

      {/* Team Overview Card */}
      <div
        style={{
          ...cardStyle,
          borderLeft: "4px solid #3b82f6",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <h2 style={{ margin: "0 0 0.5rem", color: "#0f172a", fontSize: "1.25rem" }}>
              {team.name}
            </h2>
            <p style={{ margin: 0, color: "#64748b", fontSize: "0.9rem" }}>
              {team.description}
            </p>
          </div>
          <div
            style={{
              backgroundColor: "#eff6ff",
              padding: "0.5rem 1rem",
              borderRadius: 8,
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#3b82f6" }}>
              {allMembers.length + 1}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#64748b", textTransform: "uppercase" }}>
              Agents
            </div>
          </div>
        </div>
        <div style={{ marginTop: "0.75rem" }}>
          <Link href="/team" style={linkStyle}>
            View team details
          </Link>
        </div>
      </div>

      {/* Agent Status Grid */}
      <h3 style={sectionTitle}>Agent Status</h3>
      <div style={gridStyle}>
        {/* Leader card */}
        <div style={{ ...cardStyle, borderTop: "3px solid #f59e0b" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.5rem",
            }}
          >
            <span
              style={{
                fontSize: "0.65rem",
                fontWeight: 600,
                textTransform: "uppercase",
                color: "#f59e0b",
                letterSpacing: "0.05em",
              }}
            >
              Leader
            </span>
            <StatusBadge status="active" variant="member" />
          </div>
          <h4 style={{ margin: "0 0 0.25rem", color: "#0f172a" }}>
            {team.leader.name}
          </h4>
          <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748b" }}>
            {team.leader.role.title}
          </p>
        </div>

        {/* Member cards */}
        {allMembers.map((member) => (
          <div key={member.agent.id} style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "0.5rem",
              }}
            >
              <span
                style={{
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  textTransform: "uppercase",
                  color: "#94a3b8",
                  letterSpacing: "0.05em",
                }}
              >
                Member
              </span>
              <StatusBadge status={member.status} variant="member" />
            </div>
            <h4 style={{ margin: "0 0 0.25rem", color: "#0f172a" }}>
              {member.agent.name}
            </h4>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748b" }}>
              {member.agent.role.title}
            </p>
          </div>
        ))}
      </div>

      {/* Task Stats */}
      <h3 style={sectionTitle}>Task Summary</h3>
      {tasks.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: "center", color: "#94a3b8" }}>
          <p>No tasks created yet.</p>
          <Link href="/tasks" style={linkStyle}>
            View task board
          </Link>
        </div>
      ) : (
        <div style={{ ...gridStyle, gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
          <div style={statCardStyle}>
            <div style={{ fontSize: "2rem", fontWeight: 700, color: "#0f172a" }}>
              {tasks.length}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748b", textTransform: "uppercase" }}>
              Total
            </div>
          </div>
          {statuses.map((s) => (
            <div key={s} style={statCardStyle}>
              <div style={{ fontSize: "2rem", fontWeight: 700, color: "#0f172a" }}>
                {statusCounts[s] ?? 0}
              </div>
              <div style={{ marginTop: "0.25rem" }}>
                <StatusBadge status={s} variant="task" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
