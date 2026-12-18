import { NextResponse } from "next/server";
import { deleteFileInWorkspace, getFile, formatFileResponse } from "@/lib/db/files";
import { requireWorkspaceResourceContext } from "@/server/authz/workspaceResourceContext";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authorized = await requireWorkspaceResourceContext(request, "resources:read");
  if (!authorized.ok) return authorized.response;

  const { id } = await params;
  const file = getFile(id, authorized.context.workspaceId);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });

  return NextResponse.json(formatFileResponse(file), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authorized = await requireWorkspaceResourceContext(request, "resources:write");
  if (!authorized.ok) return authorized.response;

  const { id } = await params;
  const deleted = deleteFileInWorkspace(id, authorized.context.workspaceId);
  if (!deleted) return NextResponse.json({ error: "File not found" }, { status: 404 });

  return NextResponse.json({ id, object: "file", deleted: true }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
