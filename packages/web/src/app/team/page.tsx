import Link from "next/link";
import { getTeamStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";

// ── Shared Tailwind class strings ────────────────────────────────────────────

const card = "bg-white rounded-xl p-6 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200";

// ── Team Page ───────────────────────────────────────────────────────────────

export default function TeamPage(): React.JSX.Element {
  const teamStore = getTeamStore();
  const teams = teamStore.list();

  if (teams.length === 0) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Team</h1>
        <div className={`${card} text-center py-12 px-8 max-w-[500px] mx-auto mt-16`}>
          <h2 className="text-xl text-slate-700 mb-4 mt-0">
            No team configured
          </h2>
          <p className="text-slate-500 mb-6 mt-0 leading-[1.6]">
            Create a team using the CLI to see its composition here.
          </p>
          <code className="block bg-slate-100 py-3 px-4 rounded-lg text-slate-700 text-sm font-mono">
            npx powerplay team create
          </code>
        </div>
      </div>
    );
  }

  const team = teams[0];

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900 mb-1">{team.name}</h1>
      <p className="text-slate-500 mb-8 mt-0">{team.description}</p>

      {/* Manager Card */}
      <h3 className="text-[1.1rem] font-semibold text-slate-700 mb-4 mt-0">
        Team Manager
      </h3>
      <div className={`${card} border-l-4 border-l-amber-500 mb-8`}>
        <div className="flex justify-between items-start">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h3 className="m-0 text-slate-900 text-[1.1rem]">
                {team.manager.name}
              </h3>
              <StatusBadge status="active" variant="member" />
            </div>
            <p className="mb-1 mt-0 text-slate-600 text-[0.9rem]">
              {team.manager.role.title} &middot; {team.manager.role.domain}
            </p>
            <p className="mt-2 mb-0 text-slate-500 text-[0.8rem] leading-normal">
              {team.manager.personality}
            </p>
          </div>
          <Link
            href={`/agents/${team.manager.id}`}
            className="text-blue-500 no-underline font-semibold text-[0.8rem] whitespace-nowrap"
          >
            View profile
          </Link>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {team.manager.skills.map((skill) => (
            <span key={skill.name} className="inline-flex items-center gap-[0.35rem] py-[0.2rem] px-2 rounded-md bg-slate-100 text-xs text-slate-600">
              {skill.name}
              <StatusBadge status={skill.level} variant="skill" />
            </span>
          ))}
        </div>
      </div>

      {/* Members */}
      <h3 className="text-[1.1rem] font-semibold text-slate-700 mb-4 mt-0">
        Team Members ({team.members.length})
      </h3>
      {team.members.length === 0 ? (
        <div className={`${card} text-center text-slate-400`}>
          <p>No team members yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
          {team.members.map((member) => (
            <div key={member.agent.id} className={card}>
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <h4 className="m-0 text-slate-900">
                      {member.agent.name}
                    </h4>
                    <StatusBadge status={member.status} variant="member" />
                  </div>
                  <p className="mb-1 mt-0 text-slate-600 text-[0.85rem]">
                    {member.agent.role.title} &middot; {member.agent.role.domain}
                  </p>
                </div>
                <Link
                  href={`/agents/${member.agent.id}`}
                  className="text-blue-500 no-underline font-semibold text-[0.8rem] whitespace-nowrap"
                >
                  View
                </Link>
              </div>
              {member.currentTask && (
                <p className="mt-2 mb-0 text-xs text-amber-500">
                  Working on: {member.currentTask}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-[0.4rem]">
                {member.agent.skills.map((skill) => (
                  <span key={skill.name} className="inline-flex items-center gap-[0.35rem] py-[0.2rem] px-2 rounded-md bg-slate-100 text-xs text-slate-600">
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
