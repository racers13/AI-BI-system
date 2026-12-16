import { NextResponse } from "next/server";
import { createErrorResponse } from "@/lib/api/errorResponse";
import {
  addUnifiedWorkspaceMember,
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

export async function POST(request: Request, { params }: RouteParams): Promise<Response> {
  const { id } = await params;
  const auth = await requireWorkspacePermission(request, id, "members:invite");
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as
    | { userId?: unknown; role?: unknown }
    | null;
  if (!body || typeof body.userId !== "string" || !body.userId.trim() || !isUnifiedWorkspaceRole(body.role)) {
    return createErrorResponse({ status: 400, message: "A valid userId and role are required" });
  }
  if (body.role === "owner") {
    return createErrorResponse({ status: 400, message: "Use ownership transfer to assign the owner role" });
  }
  if (!canManageMember(auth.context.role, "viewer", body.role)) {
    return createErrorResponse({ status: 403, message: "You cannot grant this workspace role" });
  }
  try {
    const membership = addUnifiedWorkspaceMember({
      workspaceId: id,
      userId: body.userId,
      role: body.role,
      invitedBy: auth.context.identity.id,
    });
    return NextResponse.json({ membership }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to add workspace member";
    const status = /unique|constraint/i.test(message) ? 409 : /not found/i.test(message) ? 404 : 400;
    return createErrorResponse({ status, message });
  }
}
