import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createErrorResponse } from "@/lib/api/errorResponse";
import { acceptUnifiedWorkspaceInvitation } from "@/lib/db/unifiedWorkspaces";
import { resolveSupabaseIdentity } from "@/server/authz/supabaseIdentity";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveSupabaseIdentity(request);
  if (!auth.ok) return auth.response;
  if (!auth.identity.email || !auth.identity.emailVerified) {
    return createErrorResponse({ status: 403, message: "A verified email address is required to accept an invitation" });
  }
  const body = await request.json().catch(() => null) as { token?: unknown } | null;
  if (!body || typeof body.token !== "string" || !/^[a-f0-9]{64}$/i.test(body.token)) {
    return createErrorResponse({ status: 400, message: "A valid invitation token is required" });
  }
  const tokenHash = createHash("sha256").update(body.token).digest("hex");
  try {
    const membership = acceptUnifiedWorkspaceInvitation({
      tokenHash,
      userId: auth.identity.id,
      email: auth.identity.email,
    });
    return NextResponse.json({ membership }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to accept workspace invitation";
    const status = /already|used|expired|match|invalid/i.test(message) ? 409 : 400;
    return createErrorResponse({ status, message });
  }
}
