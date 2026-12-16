import { createErrorResponse } from "@/lib/api/errorResponse";
import {
  getUnifiedWorkspace,
  getUnifiedWorkspaceMembership,
  type UnifiedWorkspaceRole,
} from "@/lib/db/unifiedWorkspaces";
import { resolveSupabaseIdentity, type SupabaseIdentity } from "./supabaseIdentity";

export type WorkspacePermission =
  | "workspace:read"
  | "workspace:manage"
  | "members:read"
  | "members:invite"
  | "members:manage"
  | "resources:read"
  | "resources:write"
  | "audit:read";

const ROLE_PERMISSIONS: Record<UnifiedWorkspaceRole, ReadonlySet<WorkspacePermission>> = {
  owner: new Set([
    "workspace:read", "workspace:manage", "members:read", "members:invite",
    "members:manage", "resources:read", "resources:write", "audit:read",
  ]),
  admin: new Set([
    "workspace:read", "workspace:manage", "members:read", "members:invite",
    "members:manage", "resources:read", "resources:write", "audit:read",
  ]),
  member: new Set(["workspace:read", "resources:read", "resources:write"]),
  viewer: new Set(["workspace:read", "resources:read"]),
};

export interface AuthorizedWorkspace {
  identity: SupabaseIdentity;
  workspaceId: string;
  role: UnifiedWorkspaceRole;
}

export async function requireWorkspacePermission(
  request: Request,
  workspaceId: string,
  permission: WorkspacePermission
): Promise<{ ok: true; context: AuthorizedWorkspace } | { ok: false; response: Response }> {
  const identityResult = await resolveSupabaseIdentity(request);
  if (!identityResult.ok) return identityResult;

  const workspace = getUnifiedWorkspace(workspaceId);
  if (!workspace || workspace.archivedAt) {
    return { ok: false, response: createErrorResponse({ status: 404, message: "Workspace not found", type: "not_found" }) };
  }

  const membership = getUnifiedWorkspaceMembership(workspaceId, identityResult.identity.id);
  if (!membership) {
    return { ok: false, response: createErrorResponse({ status: 404, message: "Workspace not found", type: "not_found" }) };
  }

  if (!ROLE_PERMISSIONS[membership.role]?.has(permission)) {
    return { ok: false, response: createErrorResponse({ status: 403, message: "Insufficient workspace permissions" }) };
  }

  return {
    ok: true,
    context: {
      identity: identityResult.identity,
      workspaceId,
      role: membership.role,
    },
  };
}

export function canManageMember(
  actorRole: UnifiedWorkspaceRole,
  targetRole: UnifiedWorkspaceRole,
  nextRole?: Exclude<UnifiedWorkspaceRole, "owner">
): boolean {
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole !== "admin") return false;
  // Admins may only manage regular members and viewers; they cannot manage
  // fellow admins or grant the admin role.
  if (targetRole === "admin" || nextRole === "admin") return false;
  return true;
}
