import test from "node:test";
import assert from "node:assert/strict";
import { rejectWorkspaceScopedLegacyResource } from "@/server/authz/legacyWorkspaceResourceGate";

test("legacy resources preserve existing requests without a workspace selector", () => {
  const request = new Request("http://localhost/api/v1/batches");
  assert.equal(rejectWorkspaceScopedLegacyResource(request, "Batch API"), null);
});

test("legacy resources reject workspace-scoped requests instead of widening to instance scope", async () => {
  const request = new Request("http://localhost/api/v1/batches", {
    headers: { "x-unified-workspace-id": "workspace-a" },
  });
  const response = rejectWorkspaceScopedLegacyResource(request, "Batch API");

  assert.ok(response);
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json();
  assert.equal(body.error.code, "UNIFIED_RESOURCE_NOT_READY");
  assert.match(body.error.message, /Batch API/);
});

test("an explicitly present but blank workspace selector is rejected", () => {
  const request = new Request("http://localhost/api/usage/call-logs", {
    headers: { "x-unified-workspace-id": " " },
  });
  const response = rejectWorkspaceScopedLegacyResource(request, "Call logs");
  assert.equal(response?.status, 409);
});

test("the legacy resource gate preserves caller-supplied CORS headers", () => {
  const request = new Request("http://localhost/api/v1/batches", {
    headers: { "x-unified-workspace-id": "workspace-a" },
  });
  const response = rejectWorkspaceScopedLegacyResource(request, "Batch API", {
    "Access-Control-Allow-Origin": "https://example.test",
  });
  assert.equal(response?.headers.get("access-control-allow-origin"), "https://example.test");
});
