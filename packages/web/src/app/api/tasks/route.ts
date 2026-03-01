import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getTaskStore } from "@/lib/store";
import { requireAuth } from "@/lib/auth";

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
    const { title, description, createdBy, assignee, priority } = body;

    if (!title || typeof title !== "string") {
      return NextResponse.json({ error: "title is required" }, { status: 400 });
    }
    if (!createdBy || typeof createdBy !== "string") {
      return NextResponse.json({ error: "createdBy is required" }, { status: 400 });
    }

    const now = new Date();
    const task = {
      id: randomUUID(),
      title: title as string,
      description: (description as string) ?? "",
      status: "pending" as const,
      assignee: (assignee as string) ?? undefined,
      createdBy: createdBy as string,
      dependencies: [] as string[],
      subtasks: [] as string[],
      parentTask: undefined,
      plan: undefined,
      result: undefined,
      priority: (priority as "low" | "medium" | "high" | "critical") ?? undefined,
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
