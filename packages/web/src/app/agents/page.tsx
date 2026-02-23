import Link from "next/link";
import { getTeamStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";
import type { AgentDefinition, TeamMember } from "@copilot-leader/core";

// ── Shared inline styles ────────────────────────────────────────────────────

const cardStyle: React.CSSProperties = {
  backgroundColor: "#fff",
  borderRadius: 12,
  padding: "1.5rem",
  boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
  border: "1px solid #e2e8f0",
  transition: "box-shadow 0.15s",
};

const headingStyle: React.CSSProperties = {
  fontSize: "1.5rem",
  fontWeight: 700,
  color: "#0f172a",
  margin: "0 0 0.25rem",
};

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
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

const linkStyle: React.CSSProperties = {
  color: "#3b82f6",
  textDecoration: "none",
  fontWeight: 600,
};

const emptyStyle: React.CSSProperties = {
  ...cardStyle,
  textAlign: "center",
  padding: "3rem 2rem",
  maxWidth: 500,
  margin: "4rem auto",
};

// ── Helpers ─────────────────────────────────────────────────────────────────

interface AgentWithStatus {
  agent: AgentDefinition;
  status: string;
  isLeader: boolean;
}

function collectAgents(teams: { leader: AgentDefinition; members: TeamMember[] }[]): AgentWithStatus[] {
  const agents: AgentWithStatus[] = [];
  const seen = new Set<string>();

  for (const team of teams) {
    if (!seen.has(team.leader.id)) {
      agents.push({ agent: team.leader, status: "active", isLeader: true });
      seen.add(team.leader.id);
    }
    for (const member of team.members) {
      if (!seen.has(member.agent.id)) {
        agents.push({ agent: member.agent, status: member.status, isLeader: false });
        seen.add(member.agent.id);
      }
    }
  }

  return agents;
}

// ── Agents Page ─────────────────────────────────────────────────────────────

export default function AgentsPage(): React.JSX.Element {
  const teamStore = getTeamStore();
  const teams = teamStore.list();
  const agents = collectAgents(teams);

  if (agents.length === 0) {
    return (
      <div>
        <h1 style={headingStyle}>Agents</h1>
        <div style={emptyStyle}>
          <h2 style={{ fontSize: "1.25rem", color: "#334155", margin: "0 0 1rem" }}>
            No agents found
          </h2>
          <p style={{ color: "#64748b", margin: "0 0 1.5rem", lineHeight: 1.6 }}>
            Create a team using the CLI to populate agents.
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
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 style={headingStyle}>Agents</h1>
      <p style={{ color: "#64748b", margin: "0 0 2rem" }}>
        {agents.length} agent{agents.length !== 1 ? "s" : ""} across all teams
      </p>

      <div style={gridStyle}>
        {agents.map(({ agent, status, isLeader }) => (
          <Link
            key={agent.id}
            href={`/agents/${agent.id}`}
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <div style={{ ...cardStyle, height: "100%" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "0.75rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  {isLeader && (
                    <span
                      style={{
                        fontSize: "0.6rem",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        color: "#f59e0b",
                        letterSpacing: "0.05em",
                        padding: "0.15rem 0.4rem",
                        borderRadius: 4,
                        backgroundColor: "#fef3c7",
                      }}
                    >
                      Leader
                    </span>
                  )}
                  <StatusBadge status={status} variant="member" />
                </div>
              </div>

              <h3 style={{ margin: "0 0 0.25rem", color: "#0f172a", fontSize: "1.05rem" }}>
                {agent.name}
              </h3>
              <p style={{ margin: "0 0 0.25rem", color: "#475569", fontSize: "0.85rem" }}>
                {agent.role.title}
              </p>
              <p style={{ margin: "0 0 0.75rem", color: "#94a3b8", fontSize: "0.8rem" }}>
                {agent.role.domain}
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {agent.skills.map((skill) => (
                  <span key={skill.name} style={skillBadgeStyle}>
                    {skill.name}
                    <StatusBadge status={skill.level} variant="skill" />
                  </span>
                ))}
              </div>

              <div style={{ marginTop: "0.75rem" }}>
                <span style={{ ...linkStyle, fontSize: "0.8rem" }}>
                  View details
                </span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
