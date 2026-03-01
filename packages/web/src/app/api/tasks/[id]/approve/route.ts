import { NextRequest, NextResponse } from "next/server";
import { getTaskStore } from "@/lib/store";
import { requireAuth } from "@/lib/auth";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const authError = requireAuth(request);
  if (authError) return authError;

  const { id } = await context.params;
  const store = getTaskStore();
  const task = store.get(id);

  if (!task) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  if (task.status !== "planned") {
    return NextResponse.json(
      {
        error: `Cannot approve task with status "${task.status}". Only "planned" tasks can be approved.`,
      },
      { status: 400 },
    );
  }

  const updated = {
    ...task,
    status: "approved" as const,
    updatedAt: new Date(),
  };
  store.save(updated);

  return NextResponse.json(updated);
}
