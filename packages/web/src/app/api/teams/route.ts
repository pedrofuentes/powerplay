import { NextResponse } from "next/server";
import { getTeamStore } from "@/lib/store";

export async function GET(): Promise<NextResponse> {
  const store = getTeamStore();
  return NextResponse.json(store.list());
}
