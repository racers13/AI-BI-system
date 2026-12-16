import { NextResponse } from "next/server";
import { createErrorResponse } from "@/lib/api/errorResponse";
import { createUnifiedWorkspace, listUnifiedWorkspacesForUser } from "@/lib/db/unifiedWorkspaces";
import { resolveSupabaseIdentity } from "@/server/authz/supabaseIdentity";

export const dynamic = "force-dynamic";

function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || `workspace-${crypto.randomUUID().slice(0, 8)}`;
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveSupabaseIdentity(request);
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json({ workspaces: listUnifiedWorkspacesForUser(auth.identity.id) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return createErrorResponse({ status: 500, message: "Failed to list workspaces", type: "server_error" });
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveSupabaseIdentity(request);
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as
    | { name?: unknown; slug?: unknown; description?: unknown }
    | null;
  if (!body || typeof body.name !== "string" || !body.name.trim()) {
    return createErrorResponse({ status: 400, message: "Workspace name is required" });
  }
  if (body.name.length > 120 || (typeof body.description === "string" && body.description.length > 2000)) {
    return createErrorResponse({ status: 400, message: "Workspace name or description is too long" });
  }
  try {
    const workspace = createUnifiedWorkspace({
      name: body.name,
      slug: typeof body.slug === "string" && body.slug.trim() ? slugify(body.slug) : slugify(body.name),
      description: typeof body.description === "string" ? body.description : "",
      createdBy: auth.identity.id,
    });
    return NextResponse.json({ workspace }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create workspace";
    const status = /unique|constraint/i.test(message) ? 409 : 400;
    return createErrorResponse({ status, message });
  }
}
