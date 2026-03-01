import { NextRequest, NextResponse } from "next/server";
import { getTeamStore } from "@/lib/store";
import { requireAuth } from "@/lib/auth";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authError = requireAuth(request);
  if (authError) return authError;

  const store = getTeamStore();
  return NextResponse.json(store.list());
}
