import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createErrorResponse } from "@/lib/api/errorResponse";
import {
  createUnifiedWorkspaceInvitation,
  isUnifiedWorkspaceRole,
  listUnifiedWorkspaceMembers,
} from "@/lib/db/unifiedWorkspaces";
import { canManageMember, requireWorkspacePermission } from "@/server/authz/unifiedWorkspacePolicy";

type RouteParams = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: RouteParams): Promise<Response> {
  const { id } = await params;
  const auth = await requireWorkspacePermission(request, id, "members:read");
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json({ members: listUnifiedWorkspaceMembers(id) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return createErrorResponse({ status: 500, message: "Failed to list workspace members", type: "server_error" });
  }
}

/** Creates an email-bound, single-use invitation. The token is returned once so
 * the caller can deliver it through their chosen email provider. */
export async function POST(request: Request, { params }: RouteParams): Promise<Response> {
  const { id } = await params;
  const auth = await requireWorkspacePermission(request, id, "members:invite");
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as
    | { email?: unknown; role?: unknown }
    | null;
  if (!body || typeof body.email !== "string" || !isUnifiedWorkspaceRole(body.role)) {
    return createErrorResponse({ status: 400, message: "A valid email and role are required" });
  }
  if (body.role === "owner") {
    return createErrorResponse({ status: 400, message: "Owner cannot be granted by invitation" });
  }
  if (!canManageMember(auth.context.role, "viewer", body.role)) {
    return createErrorResponse({ status: 403, message: "You cannot invite a user with this role" });
  }
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const invitation = createUnifiedWorkspaceInvitation({
      workspaceId: id,
      email: body.email,
      role: body.role,
      tokenHash,
      invitedBy: auth.context.identity.id,
      expiresAt,
    });
    return NextResponse.json(
      { invitation, acceptanceToken: token },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create workspace invitation";
    const status = /not found/i.test(message) ? 404 : /unique|constraint/i.test(message) ? 409 : 400;
    return createErrorResponse({ status, message });
  }
}
