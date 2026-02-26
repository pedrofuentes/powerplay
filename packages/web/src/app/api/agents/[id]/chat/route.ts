import { NextResponse } from "next/server";
import { getSessionStore, getTeamStore } from "@/lib/store";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/agents/[id]/chat
 * Returns chat history for an agent
 */
export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  const { id: agentId } = await params;
  const sessionStore = getSessionStore();

  // Find the most recent active/paused session for this agent
  const sessions = sessionStore.listByAgent(agentId);
  const activeSession = sessions.find(
    (s) => s.status === "active" || s.status === "paused",
  );

  if (!activeSession) {
    return NextResponse.json({ messages: [] });
  }

  // Return messages in a consistent format
  const messages = activeSession.messages.map((msg) => ({
    role: msg.role === "assistant" ? "agent" : msg.role,
    content: msg.content,
  }));

  return NextResponse.json({
    sessionId: activeSession.id,
    messages,
    updatedAt: activeSession.updatedAt,
  });
}
