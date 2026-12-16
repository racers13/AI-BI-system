import { NextResponse } from "next/server";
import { createErrorResponse } from "@/lib/api/errorResponse";
import {
  getUnifiedWorkspaceMembership,
  transferUnifiedWorkspaceOwnership,
} from "@/lib/db/unifiedWorkspaces";
import { requireWorkspacePermission } from "@/server/authz/unifiedWorkspacePolicy";

type RouteParams = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

/**
 * Transfer workspace ownership to an existing member.
 * Only the current owner can perform this operation; the previous owner
 * becomes an admin atomically with the new owner assignment.
 */
export async function POST(request: Request, { params }: RouteParams): Promise<Response> {
  const { id } = await params;
  const auth = await requireWorkspacePermission(request, id, "workspace:manage");
  if (!auth.ok) return auth.response;
  if (auth.context.role !== "owner") {
    return createErrorResponse({ status: 403, message: "Only the workspace owner can transfer ownership" });
  }

  const body = await request.json().catch(() => null) as { userId?: unknown } | null;
  if (!body || typeof body.userId !== "string" || !body.userId.trim()) {
    return createErrorResponse({ status: 400, message: "A target member userId is required" });
  }
  if (body.userId === auth.context.identity.id) {
    return createErrorResponse({ status: 400, message: "The current owner already owns this workspace" });
  }

  const target = getUnifiedWorkspaceMembership(id, body.userId);
  if (!target) {
    return createErrorResponse({ status: 404, message: "Target workspace member not found", type: "not_found" });
  }

  try {
    transferUnifiedWorkspaceOwnership({
      workspaceId: id,
      currentOwnerUserId: auth.context.identity.id,
      newOwnerUserId: body.userId,
    });
    const membership = getUnifiedWorkspaceMembership(id, body.userId);
    return NextResponse.json({ membership }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to transfer workspace ownership";
    const status = /not found/i.test(message) ? 404 : 409;
    return createErrorResponse({ status, message });
  }
}
