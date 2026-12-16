import { createErrorResponse } from "@/lib/api/errorResponse";
import {
  requireWorkspacePermission,
  type AuthorizedWorkspace,
  type WorkspacePermission,
} from "./unifiedWorkspacePolicy";

export const UNIFIED_WORKSPACE_HEADER = "x-unified-workspace-id";

export type OptionalWorkspaceResourceContext =
  | { mode: "legacy" }
  | { mode: "workspace"; context: AuthorizedWorkspace };

/**
 * Resolve the active workspace for a resource request.
 *
 * The workspace id is only a selector, never proof of access: membership and
 * role are always reloaded server-side from the local workspace database.
 * Requests without the header retain the pre-existing single-user OmniRoute
 * behavior until each resource family has completed its migration.
 */
export async function resolveOptionalWorkspaceResourceContext(
  request: Request,
  permission: WorkspacePermission = "resources:read"
): Promise<
  | { ok: true; scope: OptionalWorkspaceResourceContext }
  | { ok: false; response: Response }
> {
  const workspaceId = request.headers.get(UNIFIED_WORKSPACE_HEADER)?.trim();
  if (!workspaceId) return { ok: true, scope: { mode: "legacy" } };

  if (workspaceId.length > 128 || /[\u0000-\u001f\u007f]/.test(workspaceId)) {
    return {
      ok: false,
      response: createErrorResponse({ status: 400, message: "Invalid workspace selector" }),
    };
  }

  const authorization = await requireWorkspacePermission(request, workspaceId, permission);
  if (!authorization.ok) return authorization;
  return { ok: true, scope: { mode: "workspace", context: authorization.context } };
}

/** Strict variant for routes that are exclusively part of Unified App. */
export async function requireWorkspaceResourceContext(
  request: Request,
  permission: WorkspacePermission = "resources:read"
): Promise<
  | { ok: true; context: AuthorizedWorkspace }
  | { ok: false; response: Response }
> {
  const workspaceId = request.headers.get(UNIFIED_WORKSPACE_HEADER)?.trim();
  if (!workspaceId) {
    return {
      ok: false,
      response: createErrorResponse({ status: 400, message: "An active workspace is required" }),
    };
  }
  const result = await resolveOptionalWorkspaceResourceContext(request, permission);
  if (!result.ok) return result;
  if (result.scope.mode !== "workspace") {
    return {
      ok: false,
      response: createErrorResponse({ status: 400, message: "An active workspace is required" }),
    };
  }
  return { ok: true, context: result.scope.context };
}
