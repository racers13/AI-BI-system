import { NextResponse } from "next/server";
import { getFile, getFileContent } from "@/lib/db/files";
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
  if (!file) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const content = getFileContent(id, authorized.context.workspaceId);
  if (!content) {
    return NextResponse.json({ error: "File content not found" }, { status: 404 });
  }

  const filename = (file.filename || id).replace(/["\\\r\n]/g, "_");
  return new Response(content as unknown as BodyInit, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": file.mimeType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
