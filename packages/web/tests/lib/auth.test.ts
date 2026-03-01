import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/test", { headers });
}

describe("requireAuth", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it("passes through when no token is configured", () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "");
    const result = requireAuth(makeRequest());
    expect(result).toBeNull();
  });

  it("passes through when POWERPLAY_API_TOKEN is undefined", () => {
    delete process.env["POWERPLAY_API_TOKEN"];
    const result = requireAuth(makeRequest());
    expect(result).toBeNull();
  });

  it("returns 401 when token is configured but no Authorization header", () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "secret-token");
    const result = requireAuth(makeRequest());
    expect(result).not.toBeNull();
    expect(result!.status).toBe(401);
  });

  it("returns 401 when Authorization header is missing Bearer prefix", () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "secret-token");
    const result = requireAuth(makeRequest({ authorization: "Token secret-token" }));
    expect(result).not.toBeNull();
    expect(result!.status).toBe(401);
  });

  it("returns 403 when token is wrong", () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "secret-token");
    const result = requireAuth(makeRequest({ authorization: "Bearer wrong-token" }));
    expect(result).not.toBeNull();
    expect(result!.status).toBe(403);
  });

  it("passes through when correct token is provided", () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "secret-token");
    const result = requireAuth(makeRequest({ authorization: "Bearer secret-token" }));
    expect(result).toBeNull();
  });

  it("returns 401 body with descriptive error message", async () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "secret-token");
    const result = requireAuth(makeRequest());
    const body = (await result!.json()) as { error: string };
    expect(body.error).toContain("Authentication required");
  });

  it("returns 403 body with descriptive error message", async () => {
    vi.stubEnv("POWERPLAY_API_TOKEN", "secret-token");
    const result = requireAuth(makeRequest({ authorization: "Bearer bad" }));
    const body = (await result!.json()) as { error: string };
    expect(body.error).toContain("Invalid authentication token");
  });
});
