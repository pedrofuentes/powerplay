import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getTaskStore } from "@/lib/store";
import { requireAuth } from "@/lib/auth";

const ApproveTaskSchema = z.object({
  feedback: z.string().optional(),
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
        error: `Cannot approve task with status "${task.status}". Only "planned" tasks can be approved.`,
      },
      { status: 400 },
    );
  }

  let feedback: string | undefined;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = ApproveTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.issues },
        { status: 400 },
      );
    }
    feedback = parsed.data.feedback;
  } catch {
    // No body or invalid JSON — feedback remains undefined
  }

  const updated = {
    ...task,
    status: "approved" as const,
    ...(feedback !== undefined && { result: feedback }),
    updatedAt: new Date(),
  };
  store.save(updated);

  return NextResponse.json(updated);
}
