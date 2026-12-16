import { NextResponse } from "next/server";
import { createErrorResponse } from "@/lib/api/errorResponse";
import {
  getUnifiedWorkspaceMembership,
  isUnifiedWorkspaceRole,
  removeUnifiedWorkspaceMember,
  setUnifiedWorkspaceMemberRole,
} from "@/lib/db/unifiedWorkspaces";
import { canManageMember, requireWorkspacePermission } from "@/server/authz/unifiedWorkspacePolicy";

type RouteParams = { params: Promise<{ id: string; userId: string }> };
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: RouteParams): Promise<Response> {
  const { id, userId } = await params;
  const auth = await requireWorkspacePermission(request, id, "members:manage");
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as { role?: unknown } | null;
  if (!body || !isUnifiedWorkspaceRole(body.role) || body.role === "owner") {
    return createErrorResponse({ status: 400, message: "A valid non-owner role is required" });
  }
  const target = getUnifiedWorkspaceMembership(id, userId);
  if (!target) return createErrorResponse({ status: 404, message: "Workspace member not found", type: "not_found" });
  if (!canManageMember(auth.context.role, target.role, body.role)) {
    return createErrorResponse({ status: 403, message: "You cannot change this member's role" });
  }
  try {
    const membership = setUnifiedWorkspaceMemberRole({
      workspaceId: id,
      userId,
      role: body.role,
      actorUserId: auth.context.identity.id,
    });
    return NextResponse.json({ membership }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update workspace member";
    const status = /not found/i.test(message) ? 404 : 409;
    return createErrorResponse({ status, message });
  }
}

export async function DELETE(request: Request, { params }: RouteParams): Promise<Response> {
  const { id, userId } = await params;
  const auth = await requireWorkspacePermission(request, id, "members:manage");
  if (!auth.ok) return auth.response;
  const target = getUnifiedWorkspaceMembership(id, userId);
  if (!target) return createErrorResponse({ status: 404, message: "Workspace member not found", type: "not_found" });
  if (!canManageMember(auth.context.role, target.role)) {
    return createErrorResponse({ status: 403, message: "You cannot remove this workspace member" });
  }
  try {
    const removed = removeUnifiedWorkspaceMember({
      workspaceId: id,
      userId,
      actorUserId: auth.context.identity.id,
    });
    return NextResponse.json({ removed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove workspace member";
    return createErrorResponse({ status: 409, message });
  }
}
