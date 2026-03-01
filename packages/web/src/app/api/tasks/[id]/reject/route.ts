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
        error: `Cannot reject task with status "${task.status}". Only "planned" tasks can be rejected.`,
      },
      { status: 400 },
    );
  }

  let reason = "Rejected by user";
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.reason && typeof body.reason === "string") {
      reason = body.reason;
    }
  } catch {
    // No body or invalid JSON — use default reason
  }

  const updated = {
    ...task,
    status: "rejected" as const,
    result: reason,
    updatedAt: new Date(),
  };
  store.save(updated);

  return NextResponse.json(updated);
}
