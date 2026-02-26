import Link from "next/link";
import { getTeamStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";
import type { AgentDefinition, TeamMember } from "@powerplay/core";

// ── Shared Tailwind class strings ────────────────────────────────────────────

const card = "bg-white rounded-xl p-6 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200";

// ── Helpers ─────────────────────────────────────────────────────────────────

interface AgentWithStatus {
  agent: AgentDefinition;
  status: string;
  isManager: boolean;
}

function collectAgents(teams: { manager: AgentDefinition; members: TeamMember[] }[]): AgentWithStatus[] {
  const agents: AgentWithStatus[] = [];
  const seen = new Set<string>();

  for (const team of teams) {
    if (!seen.has(team.manager.id)) {
      agents.push({ agent: team.manager, status: "active", isManager: true });
      seen.add(team.manager.id);
    }
    for (const member of team.members) {
      if (!seen.has(member.agent.id)) {
        agents.push({ agent: member.agent, status: member.status, isManager: false });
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
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Agents</h1>
        <div className={`${card} text-center py-12 px-8 max-w-[500px] mx-auto mt-16`}>
          <h2 className="text-xl text-slate-700 mb-4 mt-0">
            No agents found
          </h2>
          <p className="text-slate-500 mb-6 mt-0 leading-[1.6]">
            Create a team using the CLI to populate agents.
          </p>
          <code className="block bg-slate-100 py-3 px-4 rounded-lg text-slate-700 text-sm font-mono">
            npx powerplay team create
          </code>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900 mb-1">Agents</h1>
      <p className="text-slate-500 mb-8 mt-0">
        {agents.length} agent{agents.length !== 1 ? "s" : ""} across all teams
      </p>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
        {agents.map(({ agent, status, isManager }) => (
          <Link
            key={agent.id}
            href={`/agents/${agent.id}`}
            className="no-underline text-inherit"
          >
            <div className={`${card} h-full transition-shadow duration-150`}>
              <div className="flex justify-between items-center mb-3">
                <div className="flex items-center gap-2">
                  {isManager && (
                    <span className="text-[0.6rem] font-bold uppercase text-amber-500 tracking-wider py-[0.15rem] px-[0.4rem] rounded bg-amber-100">
                      Leader
                    </span>
                  )}
                  <StatusBadge status={status} variant="member" />
                </div>
              </div>

              <h3 className="mb-1 mt-0 text-slate-900 text-[1.05rem]">
                {agent.name}
              </h3>
              <p className="mb-1 mt-0 text-slate-600 text-[0.85rem]">
                {agent.role.title}
              </p>
              <p className="mb-3 mt-0 text-slate-400 text-[0.8rem]">
                {agent.role.domain}
              </p>

              <div className="flex flex-wrap gap-[0.4rem]">
                {agent.skills.map((skill) => (
                  <span key={skill.name} className="inline-flex items-center gap-[0.35rem] py-[0.2rem] px-2 rounded-md bg-slate-100 text-xs text-slate-600">
                    {skill.name}
                    <StatusBadge status={skill.level} variant="skill" />
                  </span>
                ))}
              </div>

              <div className="mt-3">
                <span className="text-blue-500 no-underline font-semibold text-[0.8rem]">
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
