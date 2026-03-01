import Link from "next/link";
import { getTeamStore } from "@/lib/store";
import { StatusBadge } from "../../../components/status-badge";
import { ChatPanel } from "../../../components/chat-panel";
import type { AgentDefinition } from "@powerplay/core";

// ── Shared Tailwind class strings ────────────────────────────────────────────

const card = "bg-white rounded-xl p-6 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200";

// ── Helper ──────────────────────────────────────────────────────────────────

function findAgent(
  id: string,
  teams: { manager: AgentDefinition; members: { agent: AgentDefinition; status: string }[] }[],
): { agent: AgentDefinition; status: string } | null {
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
        <Link href="/agents" className="text-blue-500 no-underline font-semibold text-[0.85rem]">
          Back to agents
        </Link>
        <div className={`${card} text-center py-12 px-8 max-w-[500px] mx-auto mt-16`}>
          <h2 className="text-xl text-slate-700 mb-4 mt-0">Agent not found</h2>
          <p className="text-slate-500">No agent with ID &quot;{id}&quot; exists in any team.</p>
        </div>
      </div>
    );
  }

  const { agent, status } = result;

  return (
    <div>
      <div className="mb-6">
        <Link href="/agents" className="text-blue-500 no-underline font-semibold text-[0.85rem]">
          Back to agents
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-6 items-start">
        {/* Agent Info Panel */}
        <div className="flex flex-col gap-4">
          {/* Header Card */}
          <div className={`${card} border-l-4 border-l-blue-500`}>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-2xl font-bold text-slate-900 m-0">{agent.name}</h1>
              <StatusBadge status={status} variant="member" />
            </div>
            <p className="mb-1 mt-0 text-slate-600 text-[0.95rem]">{agent.role.title}</p>
            <p className="m-0 text-slate-400 text-[0.85rem]">{agent.role.domain}</p>
          </div>

          {/* Role Details */}
          <div className={card}>
            <div className="text-[0.7rem] font-semibold uppercase tracking-wider text-slate-400 mb-[0.35rem]">
              Responsibilities
            </div>
            <ul className="mt-1 mb-0 pl-5 text-slate-600 text-[0.85rem] leading-[1.8]">
              {agent.role.responsibilities.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>

          {/* Skills */}
          <div className={card}>
            <div className="text-[0.7rem] font-semibold uppercase tracking-wider text-slate-400 mb-[0.35rem]">
              Skills
            </div>
            <div className="flex flex-wrap gap-2 mt-1">
              {agent.skills.map((skill) => (
                <div
                  key={skill.name}
                  className="inline-flex items-center gap-[0.35rem] py-1 px-[0.6rem] rounded-md bg-slate-100 text-[0.8rem] text-slate-600"
                >
                  <span>{skill.name}</span>
                  <StatusBadge status={skill.level} variant="skill" />
                </div>
              ))}
            </div>
          </div>

          {/* Personality */}
          <div className={card}>
            <div className="text-[0.7rem] font-semibold uppercase tracking-wider text-slate-400 mb-[0.35rem]">
              Personality
            </div>
            <p className="mt-1 mb-0 text-slate-600 text-[0.85rem] leading-[1.6]">
              {agent.personality}
            </p>
          </div>

          {/* Model & Tools */}
          <div className={card}>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[0.7rem] font-semibold uppercase tracking-wider text-slate-400 mb-[0.35rem]">
                  Model
                </div>
                <p className="mt-1 mb-0 text-slate-600 text-[0.85rem]">{agent.model}</p>
              </div>
              <div>
                <div className="text-[0.7rem] font-semibold uppercase tracking-wider text-slate-400 mb-[0.35rem]">
                  Tools
                </div>
                <div className="flex flex-wrap gap-[0.3rem] mt-1">
                  {agent.tools.map((tool) => (
                    <span
                      key={tool}
                      className="py-[0.15rem] px-2 bg-slate-100 rounded text-xs text-slate-600 font-mono"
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
