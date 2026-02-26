import Link from "next/link";
import { getTaskStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";
import type { Task, TaskStatus } from "@powerplay/core";

// ── Column configuration ────────────────────────────────────────────────────

interface ColumnDef {
  status: TaskStatus;
  label: string;
  dotClass: string;
}

const columns: ColumnDef[] = [
  { status: "pending", label: "Pending", dotClass: "bg-gray-500" },
  { status: "planned", label: "Planned", dotClass: "bg-violet-500" },
  { status: "approved", label: "Approved", dotClass: "bg-emerald-500" },
  { status: "in_progress", label: "In Progress", dotClass: "bg-blue-500" },
  { status: "review", label: "Review", dotClass: "bg-amber-500" },
  { status: "completed", label: "Completed", dotClass: "bg-emerald-600" },
];

// ── Task Card ───────────────────────────────────────────────────────────────

function TaskCard({ task }: { task: Task }): React.JSX.Element {
  return (
    <div className="bg-white rounded-lg py-3 px-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)] border border-slate-200 text-[0.85rem]">
      <h4 className="mb-[0.4rem] mt-0 text-[0.85rem] text-slate-900">
        {task.title}
      </h4>
      {task.description && (
        <p className="mb-2 mt-0 text-xs text-slate-500 leading-[1.4] line-clamp-2">
          {task.description}
        </p>
      )}
      <div className="flex justify-between items-center gap-2">
        {task.assignee ? (
          <span className="text-[0.7rem] text-slate-500">
            {task.assignee}
          </span>
        ) : (
          <span className="text-[0.7rem] text-slate-300 italic">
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
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Task Board</h1>
        <div className="bg-white rounded-xl py-12 px-8 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200 text-center max-w-[500px] mx-auto mt-16">
          <h2 className="text-xl text-slate-700 mb-4 mt-0">
            No tasks yet
          </h2>
          <p className="text-slate-500 mb-4 mt-0 leading-[1.6]">
            Tasks will appear here once created through the CLI or the API.
          </p>
          <Link
            href="/approvals"
            className="text-blue-500 no-underline font-semibold text-[0.85rem]"
          >
            View approval queue
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 mb-1">Task Board</h1>
          <p className="text-slate-500 m-0">
            {tasks.length} task{tasks.length !== 1 ? "s" : ""} total
          </p>
        </div>
      </div>

      <div className="grid grid-cols-[repeat(6,minmax(200px,1fr))] gap-3 overflow-x-auto pb-4">
        {columns.map((col) => (
          <div key={col.status} className="bg-slate-100 rounded-[10px] p-3 min-h-[300px] flex flex-col gap-2">
            <div className="flex justify-between items-center mb-2 px-1">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full inline-block ${col.dotClass}`} />
                <span className="font-semibold text-[0.8rem] text-slate-700">
                  {col.label}
                </span>
              </div>
              <span className="bg-slate-200 py-[0.1rem] px-2 rounded-[10px] text-[0.7rem] font-semibold text-slate-500">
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
