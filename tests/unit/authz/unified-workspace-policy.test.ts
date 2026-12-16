import test from "node:test";
import assert from "node:assert/strict";

import { canManageMember } from "../../../src/server/authz/unifiedWorkspacePolicy.ts";

test("workspace owner can manage non-owner members and grant admin", () => {
  assert.equal(canManageMember("owner", "member", "admin"), true);
  assert.equal(canManageMember("owner", "viewer", "member"), true);
});

test("workspace owner cannot manage an existing owner through member routes", () => {
  assert.equal(canManageMember("owner", "owner", "member"), false);
});

test("workspace admin can manage regular members but cannot grant or manage admin", () => {
  assert.equal(canManageMember("admin", "member", "viewer"), true);
  assert.equal(canManageMember("admin", "viewer", "member"), true);
  assert.equal(canManageMember("admin", "member", "admin"), false);
  assert.equal(canManageMember("admin", "admin", "member"), false);
  assert.equal(canManageMember("admin", "owner", "member"), false);
});

test("members and viewers cannot manage workspace members", () => {
  assert.equal(canManageMember("member", "viewer", "member"), false);
  assert.equal(canManageMember("viewer", "viewer", "member"), false);
});
