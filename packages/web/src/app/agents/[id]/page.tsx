import Link from "next/link";
import { getTeamStore } from "@/lib/store";
import { StatusBadge } from "../../../components/status-badge";
import { ChatPanel } from "../../../components/chat-panel";
import type { AgentDefinition } from "@powerplay/core";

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

const skillBadgeStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.35rem",
  padding: "0.25rem 0.6rem",
  borderRadius: 6,
  backgroundColor: "#f1f5f9",
  fontSize: "0.8rem",
  color: "#475569",
};

const labelStyle: React.CSSProperties = {
  fontSize: "0.7rem",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
  color: "#94a3b8",
  marginBottom: "0.35rem",
};

const linkStyle: React.CSSProperties = {
  color: "#3b82f6",
  textDecoration: "none",
  fontWeight: 600,
  fontSize: "0.85rem",
};

// ── Helper ──────────────────────────────────────────────────────────────────

function findAgent(id: string, teams: { manager: AgentDefinition; members: { agent: AgentDefinition; status: string }[] }[]): { agent: AgentDefinition; status: string } | null {
  for (const team of teams) {
    if (team.manager.id === id) {
      return { agent: team.manager, status: "active" };
    }
    for (const member of team.members) {
      if (member.agent.id === id) {
        return { agent: member.agent, status: member.status };
      }
    }
  }
  return null;
}

// ── Agent Detail Page ───────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function AgentDetailPage({ params }: PageProps): Promise<React.JSX.Element> {
  const { id } = await params;
  const teamStore = getTeamStore();
  const teams = teamStore.list();
  const result = findAgent(id, teams);

  if (!result) {
    return (
      <div>
        <Link href="/agents" style={linkStyle}>
          Back to agents
        </Link>
        <div
          style={{
            ...cardStyle,
            textAlign: "center",
            padding: "3rem 2rem",
            maxWidth: 500,
            margin: "4rem auto",
          }}
        >
          <h2 style={{ fontSize: "1.25rem", color: "#334155", margin: "0 0 1rem" }}>
            Agent not found
          </h2>
          <p style={{ color: "#64748b" }}>
            No agent with ID &quot;{id}&quot; exists in any team.
          </p>
        </div>
      </div>
    );
  }

  const { agent, status } = result;

  return (
    <div>
      <div style={{ marginBottom: "1.5rem" }}>
        <Link href="/agents" style={linkStyle}>
          Back to agents
        </Link>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "1.5rem",
          alignItems: "start",
        }}
      >
        {/* Agent Info Panel */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {/* Header Card */}
          <div style={{ ...cardStyle, borderLeft: "4px solid #3b82f6" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.5rem" }}>
              <h1 style={{ ...headingStyle, margin: 0 }}>{agent.name}</h1>
              <StatusBadge status={status} variant="member" />
            </div>
            <p style={{ margin: "0 0 0.25rem", color: "#475569", fontSize: "0.95rem" }}>
              {agent.role.title}
            </p>
            <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.85rem" }}>
              {agent.role.domain}
            </p>
          </div>

          {/* Role Details */}
          <div style={cardStyle}>
            <div style={labelStyle}>Responsibilities</div>
            <ul
              style={{
                margin: "0.25rem 0 0",
                padding: "0 0 0 1.25rem",
                color: "#475569",
                fontSize: "0.85rem",
                lineHeight: 1.8,
              }}
            >
              {agent.role.responsibilities.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>

          {/* Skills */}
          <div style={cardStyle}>
            <div style={labelStyle}>Skills</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.25rem" }}>
              {agent.skills.map((skill) => (
                <div key={skill.name} style={skillBadgeStyle}>
                  <span>{skill.name}</span>
                  <StatusBadge status={skill.level} variant="skill" />
                </div>
              ))}
            </div>
          </div>

          {/* Personality */}
          <div style={cardStyle}>
            <div style={labelStyle}>Personality</div>
            <p style={{ margin: "0.25rem 0 0", color: "#475569", fontSize: "0.85rem", lineHeight: 1.6 }}>
              {agent.personality}
            </p>
          </div>

          {/* Model & Tools */}
          <div style={cardStyle}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
              <div>
                <div style={labelStyle}>Model</div>
                <p style={{ margin: "0.25rem 0 0", color: "#475569", fontSize: "0.85rem" }}>
                  {agent.model}
                </p>
              </div>
              <div>
                <div style={labelStyle}>Tools</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem", marginTop: "0.25rem" }}>
                  {agent.tools.map((tool) => (
                    <span
                      key={tool}
                      style={{
                        padding: "0.15rem 0.5rem",
                        backgroundColor: "#f1f5f9",
                        borderRadius: 4,
                        fontSize: "0.75rem",
                        color: "#475569",
                        fontFamily: "monospace",
                      }}
                    >
                      {tool}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Chat Panel */}
        <div>
          <ChatPanel agentId={id} agentName={agent.name} />
        </div>
      </div>
    </div>
  );
}
