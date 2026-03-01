import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getTaskStore } from "@/lib/store";
import { requireAuth } from "@/lib/auth";

const CreateTaskSchema = z.object({
  title: z.string().min(1, "title is required"),
  description: z.string().optional().default(""),
  createdBy: z.string().optional().default("vp"),
  assignee: z.string().optional(),
  priority: z.enum(["low", "medium", "high", "critical"]).optional().default("medium"),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authError = requireAuth(request);
  if (authError) return authError;

  const store = getTaskStore();
  return NextResponse.json(store.list());
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const authError = requireAuth(request);
  if (authError) return authError;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = CreateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.issues },
        { status: 400 },
      );
    }
    const { title, description, createdBy, assignee, priority } = parsed.data;

    const now = new Date();
    const task = {
      id: randomUUID(),
      title,
      description,
      status: "pending" as const,
      assignee,
      createdBy,
      dependencies: [] as string[],
      subtasks: [] as string[],
      parentTask: undefined,
      plan: undefined,
      result: undefined,
      priority,
      createdAt: now,
      updatedAt: now,
    };

    const store = getTaskStore();
    store.save(task);

    return NextResponse.json(task, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
}
