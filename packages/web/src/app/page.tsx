import Link from "next/link";
import { getTeamStore, getTaskStore } from "@/lib/store";
import { StatusBadge } from "../components/status-badge";
import type { TaskStatus } from "@powerplay/core";

// ── Shared Tailwind class strings ────────────────────────────────────────────

const card = "bg-white rounded-xl p-6 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200";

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
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Dashboard</h1>
        <div className={`${card} text-center py-12 px-8 max-w-[500px] mx-auto mt-16`}>
          <h2 className="text-xl text-slate-700 mb-4 mt-0">
            No team configured
          </h2>
          <p className="text-slate-500 mb-6 mt-0 leading-[1.6]">
            Use the CLI to create a team first:
          </p>
          <code className="block bg-slate-100 py-3 px-4 rounded-lg text-slate-700 text-sm font-mono">
            npx powerplay team create
          </code>
          <p className="text-slate-400 text-[0.8rem] mt-4">
            Or explore the{" "}
            <Link href="/agents" className="text-blue-500 no-underline font-semibold">
              agents
            </Link>{" "}
            and{" "}
            <Link href="/tasks" className="text-blue-500 no-underline font-semibold">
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
      <h1 className="text-2xl font-bold text-slate-900 mb-1">Dashboard</h1>
      <p className="text-slate-500 mb-8 mt-0">
        Overview of your AI agent team
      </p>

      {/* Team Overview Card */}
      <div className={`${card} border-l-4 border-l-blue-500`}>
        <div className="flex justify-between items-start">
          <div>
            <h2 className="mb-2 mt-0 text-slate-900 text-xl">
              {team.name}
            </h2>
            <p className="m-0 text-slate-500 text-[0.9rem]">
              {team.description}
            </p>
          </div>
          <div className="bg-blue-50 py-2 px-4 rounded-lg text-center">
            <div className="text-2xl font-bold text-blue-500">
              {allMembers.length + 1}
            </div>
            <div className="text-[0.7rem] text-slate-500 uppercase">
              Agents
            </div>
          </div>
        </div>
        <div className="mt-3">
          <Link href="/team" className="text-blue-500 no-underline font-semibold">
            View team details
          </Link>
        </div>
      </div>

      {/* Agent Status Grid */}
      <h3 className="text-[1.1rem] font-semibold text-slate-700 mt-8 mb-4">Agent Status</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
        {/* Manager card */}
        <div className={`${card} border-t-[3px] border-t-amber-500`}>
          <div className="flex justify-between items-center mb-2">
            <span className="text-[0.65rem] font-semibold uppercase text-amber-500 tracking-wider">
              Leader
            </span>
            <StatusBadge status="active" variant="member" />
          </div>
          <h4 className="mb-1 mt-0 text-slate-900">
            {team.manager.name}
          </h4>
          <p className="m-0 text-[0.8rem] text-slate-500">
            {team.manager.role.title}
          </p>
        </div>

        {/* Member cards */}
        {allMembers.map((member) => (
          <div key={member.agent.id} className={card}>
            <div className="flex justify-between items-center mb-2">
              <span className="text-[0.65rem] font-semibold uppercase text-slate-400 tracking-wider">
                Member
              </span>
              <StatusBadge status={member.status} variant="member" />
            </div>
            <h4 className="mb-1 mt-0 text-slate-900">
              {member.agent.name}
            </h4>
            <p className="m-0 text-[0.8rem] text-slate-500">
              {member.agent.role.title}
            </p>
          </div>
        ))}
      </div>

      {/* Task Stats */}
      <h3 className="text-[1.1rem] font-semibold text-slate-700 mt-8 mb-4">Task Summary</h3>
      {tasks.length === 0 ? (
        <div className={`${card} text-center text-slate-400`}>
          <p>No tasks created yet.</p>
          <Link href="/tasks" className="text-blue-500 no-underline font-semibold">
            View task board
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4">
          <div className={`${card} text-center`}>
            <div className="text-[2rem] font-bold text-slate-900">
              {tasks.length}
            </div>
            <div className="text-xs text-slate-500 uppercase">
              Total
            </div>
          </div>
          {statuses.map((s) => (
            <div key={s} className={`${card} text-center`}>
              <div className="text-[2rem] font-bold text-slate-900">
                {statusCounts[s] ?? 0}
              </div>
              <div className="mt-1">
                <StatusBadge status={s} variant="task" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
