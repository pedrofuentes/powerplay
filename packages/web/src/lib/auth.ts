import { NextRequest, NextResponse } from "next/server";

/**
 * Simple token-based API authentication for local deployments.
 *
 * When POWERPLAY_API_TOKEN is set, all API requests must include
 * an Authorization header with "Bearer <token>".
 *
 * When not set, auth is disabled (local development mode).
 */
export function requireAuth(request: NextRequest): NextResponse | null {
  const token = process.env["POWERPLAY_API_TOKEN"];

  // If no token configured, auth is disabled (local dev mode)
  if (!token) return null;

  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Authentication required. Set Authorization: Bearer <token>" },
      { status: 401 },
    );
  }

  const provided = authHeader.slice(7); // Remove "Bearer " prefix
  if (provided !== token) {
    return NextResponse.json(
      { error: "Invalid authentication token" },
      { status: 403 },
    );
  }

  return null; // Auth passed
}
