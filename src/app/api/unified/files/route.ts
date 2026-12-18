import { NextResponse } from "next/server";
import { createFile, formatFileResponse, listFiles } from "@/lib/db/files";
import { requireWorkspaceResourceContext } from "@/server/authz/workspaceResourceContext";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 512 * 1024 * 1024;

export async function GET(request: Request) {
  const authorized = await requireWorkspaceResourceContext(request, "resources:read");
  if (!authorized.ok) return authorized.response;

  try {
    const url = new URL(request.url);
    const rawLimit = Number(url.searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 200)) : 100;
    const files = listFiles({ workspaceId: authorized.context.workspaceId, limit });
    return NextResponse.json(
      { files: files.map(formatFileResponse) },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("[UNIFIED FILES] List failed:", error);
    return NextResponse.json({ error: "Failed to fetch workspace files" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authorized = await requireWorkspaceResourceContext(request, "resources:write");
  if (!authorized.ok) return authorized.response;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const purpose = formData.get("purpose");
    if (!(file instanceof File) || typeof purpose !== "string" || !purpose.trim()) {
      return NextResponse.json({ error: "A file and purpose are required" }, { status: 400 });
    }
    if (purpose.trim() === "batch") {
      return NextResponse.json({ error: "Batch files are not enabled for workspaces until batch lifecycle isolation is complete" }, { status: 409 });
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json({ error: "File exceeds maximum allowed size of 512 MB" }, { status: 413 });
    }

    const record = createFile({
      bytes: file.size,
      filename: file.name,
      purpose: purpose.trim(),
      content: Buffer.from(await file.arrayBuffer()),
      mimeType: file.type || "application/octet-stream",
      apiKeyId: null,
      workspaceId: authorized.context.workspaceId,
    });
    return NextResponse.json(formatFileResponse(record), {
      status: 201,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[UNIFIED FILES] Upload failed:", error);
    return NextResponse.json({ error: "Workspace file upload failed" }, { status: 500 });
  }
}
