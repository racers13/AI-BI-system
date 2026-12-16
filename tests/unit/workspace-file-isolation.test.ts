import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "omniroute-workspace-files-"));
process.env.API_KEY_SECRET = process.env.API_KEY_SECRET || "workspace-files-test-secret";

const { createFile, getFile, getFileContent, listFiles } = await import("../../src/lib/db/files.ts");

test("workspace file queries isolate metadata and content while preserving legacy access", () => {
  const fileA = createFile({
    bytes: 5, filename: "a.txt", purpose: "assistants", content: Buffer.from("alpha"),
    apiKeyId: null, workspaceId: "workspace-a",
  });
  const fileB = createFile({
    bytes: 4, filename: "b.txt", purpose: "assistants", content: Buffer.from("beta"),
    apiKeyId: null, workspaceId: "workspace-b",
  });
  const legacy = createFile({
    bytes: 6, filename: "legacy.txt", purpose: "assistants", content: Buffer.from("legacy"),
    apiKeyId: null,
  });

  assert.deepEqual(listFiles({ workspaceId: "workspace-a" }).map((file) => file.id), [fileA.id]);
  assert.equal(getFile(fileA.id, "workspace-a")?.id, fileA.id);
  assert.equal(getFile(fileB.id, "workspace-a"), null);
  assert.equal(getFile(legacy.id, "workspace-a"), null);
  assert.equal(getFileContent(fileA.id, "workspace-a")?.toString(), "alpha");
  assert.equal(getFileContent(fileB.id, "workspace-a"), null);
  assert.equal(getFileContent(legacy.id, "workspace-a"), null);

  // No workspace selector retains the existing single-user API behavior.
  assert.ok(getFile(legacy.id));
  assert.equal(getFileContent(legacy.id)?.toString(), "legacy");
});
