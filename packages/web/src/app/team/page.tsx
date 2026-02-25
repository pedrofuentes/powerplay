import Link from "next/link";
import { getTeamStore } from "@/lib/store";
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

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
  gap: "1rem",
};

const skillBadgeStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.35rem",
  padding: "0.2rem 0.5rem",
  borderRadius: 6,
  backgroundColor: "#f1f5f9",
  fontSize: "0.75rem",
  color: "#475569",
};

const emptyStyle: React.CSSProperties = {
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

// ── Team Page ───────────────────────────────────────────────────────────────

export default function TeamPage(): React.JSX.Element {
  const teamStore = getTeamStore();
  const teams = teamStore.list();

  if (teams.length === 0) {
    return (
      <div>
        <h1 style={headingStyle}>Team</h1>
        <div style={emptyStyle}>
          <h2 style={{ fontSize: "1.25rem", color: "#334155", margin: "0 0 1rem" }}>
            No team configured
          </h2>
          <p style={{ color: "#64748b", margin: "0 0 1.5rem", lineHeight: 1.6 }}>
            Create a team using the CLI to see its composition here.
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
            npx powerplay team create
          </code>
        </div>
      </div>
    );
  }

  const team = teams[0];

  return (
    <div>
      <h1 style={headingStyle}>{team.name}</h1>
      <p style={{ color: "#64748b", margin: "0 0 2rem" }}>{team.description}</p>

      {/* Manager Card */}
      <h3
        style={{
          fontSize: "1.1rem",
          fontWeight: 600,
          color: "#334155",
          margin: "0 0 1rem",
        }}
      >
        Team Manager
      </h3>
      <div
        style={{
          ...cardStyle,
          borderLeft: "4px solid #f59e0b",
          marginBottom: "2rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.5rem" }}>
              <h3 style={{ margin: 0, color: "#0f172a", fontSize: "1.1rem" }}>
                {team.manager.name}
              </h3>
              <StatusBadge status="active" variant="member" />
            </div>
            <p style={{ margin: "0 0 0.25rem", color: "#475569", fontSize: "0.9rem" }}>
              {team.manager.role.title} &middot; {team.manager.role.domain}
            </p>
            <p style={{ margin: "0.5rem 0 0", color: "#64748b", fontSize: "0.8rem", lineHeight: 1.5 }}>
              {team.manager.personality}
            </p>
          </div>
          <Link
            href={`/agents/${team.manager.id}`}
            style={{
              ...linkStyle,
              fontSize: "0.8rem",
              whiteSpace: "nowrap",
            }}
          >
            View profile
          </Link>
        </div>
        <div style={{ marginTop: "0.75rem", display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {team.manager.skills.map((skill) => (
            <span key={skill.name} style={skillBadgeStyle}>
              {skill.name}
              <StatusBadge status={skill.level} variant="skill" />
            </span>
          ))}
        </div>
      </div>

      {/* Members */}
      <h3
        style={{
          fontSize: "1.1rem",
          fontWeight: 600,
          color: "#334155",
          margin: "0 0 1rem",
        }}
      >
        Team Members ({team.members.length})
      </h3>
      {team.members.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: "center", color: "#94a3b8" }}>
          <p>No team members yet.</p>
        </div>
      ) : (
        <div style={gridStyle}>
          {team.members.map((member) => (
            <div key={member.agent.id} style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.75rem",
                      marginBottom: "0.5rem",
                    }}
                  >
                    <h4 style={{ margin: 0, color: "#0f172a" }}>
                      {member.agent.name}
                    </h4>
                    <StatusBadge status={member.status} variant="member" />
                  </div>
                  <p style={{ margin: "0 0 0.25rem", color: "#475569", fontSize: "0.85rem" }}>
                    {member.agent.role.title} &middot; {member.agent.role.domain}
                  </p>
                </div>
                <Link
                  href={`/agents/${member.agent.id}`}
                  style={{
                    ...linkStyle,
                    fontSize: "0.8rem",
                    whiteSpace: "nowrap",
                  }}
                >
                  View
                </Link>
              </div>
              {member.currentTask && (
                <p style={{ margin: "0.5rem 0 0", fontSize: "0.75rem", color: "#f59e0b" }}>
                  Working on: {member.currentTask}
                </p>
              )}
              <div style={{ marginTop: "0.75rem", display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {member.agent.skills.map((skill) => (
                  <span key={skill.name} style={skillBadgeStyle}>
                    {skill.name}
                    <StatusBadge status={skill.level} variant="skill" />
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
