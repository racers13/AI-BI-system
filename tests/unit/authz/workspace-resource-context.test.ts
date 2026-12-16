import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveOptionalWorkspaceResourceContext,
  requireWorkspaceResourceContext,
  UNIFIED_WORKSPACE_HEADER,
} from "@/server/authz/workspaceResourceContext";

test("workspace resource context preserves legacy requests without a workspace selector", async () => {
  const request = new Request("http://localhost/api/conversations");
  const result = await resolveOptionalWorkspaceResourceContext(request);
  assert.deepEqual(result, { ok: true, scope: { mode: "legacy" } });
});

test("strict workspace resource context rejects a missing active workspace", async () => {
  const request = new Request("http://localhost/api/unified/resources");
  const result = await requireWorkspaceResourceContext(request);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.response.status, 400);
});

test("workspace selector rejects control characters before authorization", async () => {
  const request = new Request("http://localhost/api/conversations", {
    headers: { [UNIFIED_WORKSPACE_HEADER]: "workspace\u0000injected" },
  });
  const result = await resolveOptionalWorkspaceResourceContext(request);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.response.status, 400);
});
