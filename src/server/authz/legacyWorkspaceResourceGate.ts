/**
 * Temporary fail-closed boundary for legacy instance-wide APIs that have not
 * yet been migrated to Unified workspace ownership.
 *
 * The workspace header is a selector, not authorization. These legacy APIs
 * cannot safely interpret it, so they must reject the request rather than
 * silently execute with instance-wide dashboard/session scope.
 */
export function rejectWorkspaceScopedLegacyResource(
  request: Request,
  resource: string,
  extraHeaders?: HeadersInit
): Response | null {
  if (!request.headers.has("x-unified-workspace-id")) return null;

  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "private, no-store");

  return new Response(
    JSON.stringify({
      error: {
        code: "UNIFIED_RESOURCE_NOT_READY",
        message: `${resource} are not yet available in Unified workspaces`,
      },
    }),
    { status: 409, headers }
  );
}
