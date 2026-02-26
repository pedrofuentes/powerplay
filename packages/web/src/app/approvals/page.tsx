import { revalidatePath } from "next/cache";
import Link from "next/link";
import { getTaskStore } from "@/lib/store";
import { StatusBadge } from "../../components/status-badge";

// ── Shared Tailwind class strings ────────────────────────────────────────────

const card = "bg-white rounded-xl p-6 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200";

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
      <h1 className="text-2xl font-bold text-slate-900 mb-1">Approval Queue</h1>
      <p className="text-slate-500 mb-8 mt-0">
        Review and approve agent plans before execution
      </p>

      {plannedTasks.length === 0 ? (
        <div className={`${card} text-center py-12 px-8 max-w-[500px] mx-auto mt-16`}>
          <h2 className="text-xl text-slate-700 mb-4 mt-0">
            No tasks awaiting approval
          </h2>
          <p className="text-slate-500 mb-4 mt-0 leading-[1.6]">
            Tasks with status &quot;planned&quot; will appear here for review.
          </p>
          <Link
            href="/tasks"
            className="text-blue-500 no-underline font-semibold text-[0.85rem]"
          >
            View task board
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {plannedTasks.map((task) => (
            <div
              key={task.id}
              className={`${card} border-l-4 border-l-violet-500`}
            >
              <div className="flex justify-between items-start mb-3">
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="m-0 text-slate-900 text-[1.05rem]">
                      {task.title}
                    </h3>
                    <StatusBadge status="planned" variant="task" />
                    {task.priority && <StatusBadge status={task.priority} variant="priority" />}
                  </div>
                  {task.assignee && (
                    <p className="mt-[0.35rem] mb-0 text-[0.8rem] text-slate-500">
                      Assigned to: <strong>{task.assignee}</strong>
                    </p>
                  )}
                </div>
                <span className="text-[0.7rem] text-slate-400 whitespace-nowrap">
                  {task.id}
                </span>
              </div>

              {task.description && (
                <p className="mb-3 mt-0 text-slate-600 text-sm leading-[1.6]">
                  {task.description}
                </p>
              )}

              {task.plan && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg py-3 px-4 mb-4">
                  <div className="text-[0.7rem] font-semibold uppercase tracking-wider text-slate-400 mb-[0.35rem]">
                    Proposed Plan
                  </div>
                  <p className="m-0 text-slate-700 text-[0.85rem] leading-[1.6] whitespace-pre-wrap">
                    {task.plan}
                  </p>
                </div>
              )}

              <div className="flex gap-3 items-center">
                <form action={approveTask}>
                  <input type="hidden" name="taskId" value={task.id} />
                  <button type="submit" className="py-2 px-4 bg-emerald-500 text-white border-none rounded-lg text-[0.8rem] font-semibold cursor-pointer">
                    Approve
                  </button>
                </form>

                <form action={rejectTask} className="flex gap-2 items-center">
                  <input type="hidden" name="taskId" value={task.id} />
                  <input
                    type="text"
                    name="reason"
                    aria-label="Rejection reason"
                    placeholder="Rejection reason (optional)"
                    className="py-2 px-3 border border-slate-300 rounded-lg text-[0.8rem] w-60 outline-none"
                  />
                  <button type="submit" className="py-2 px-4 bg-red-500 text-white border-none rounded-lg text-[0.8rem] font-semibold cursor-pointer">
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
