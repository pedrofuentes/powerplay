import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getTaskStore } from "@/lib/store";
import { requireAuth } from "@/lib/auth";

const RejectTaskSchema = z.object({
  reason: z.string().min(1, "reason is required"),
});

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

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = RejectTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.issues },
        { status: 400 },
      );
    }

    const { reason } = parsed.data;

    const updated = {
      ...task,
      status: "rejected" as const,
      result: reason,
      updatedAt: new Date(),
    };
    store.save(updated);

    return NextResponse.json(updated);
  } catch {
    return NextResponse.json(
      { error: "Invalid request body — reason is required" },
      { status: 400 },
    );
  }
}
