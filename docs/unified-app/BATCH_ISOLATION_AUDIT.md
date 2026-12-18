# Batch workspace-isolation audit

Status: **not enabled for Unified workspaces**.

This audit was performed against `feature/unified-resource-isolation`. It is intentionally a security gate, not a claim that the Batch API is workspace-safe.

## Confirmed current behavior

- The schema migration adds nullable `batches.workspace_id`; existing records remain legacy rows with NULL ownership.
- `BatchRecord` and the DB mapper in `src/lib/db/batches.ts` do not yet expose/persist `workspaceId`.
- `createBatch`, `getBatch`, `updateBatch`, `listBatches`, `countBatches`, and the checkpoint helpers are not workspace-scoped.
- `GET/POST /api/v1/batches`, `GET/DELETE /api/v1/batches/:id`, `POST /api/v1/batches/:id/cancel`, and `DELETE /api/v1/batches/delete-completed` implement the existing API-key / dashboard-session ownership model, not Unified workspace membership.
- Batch creation reads the input file through unscoped `getFile(id)` and checks legacy API-key ownership. It does not validate that the input file belongs to the selected workspace.
- Batch deletion and cleanup delete or soft-delete related files and checkpoints. Any workspace implementation must preserve shared-file reference protection and must not null content for a file owned by another workspace.
- Batch processing is asynchronous. A route-only authorization change would be insufficient: workers, checkpoint writes, cancellation/finalization, and output/error file creation must carry the batch's immutable workspace association.

## Required implementation before enabling batch uploads

1. Add `workspace_id` to the typed batch record and persist it at creation; keep NULL for legacy batches.
2. Add explicit workspace-scoped DB operations for get/list/count/update/delete and checkpoint access. A workspace ID must be mandatory for workspace operations; do not make an omitted value mean instance-wide access.
3. At creation, resolve the workspace from the authenticated server-side resource context and load the input file with `getFile(inputFileId, workspaceId)`. Never infer the workspace from a client-supplied file ID.
4. Scope polling, cancellation, deletion, and pagination cursors by workspace. A foreign or legacy batch ID must be indistinguishable from a missing batch.
5. Propagate `workspaceId` from the batch record through every worker resume/retry/finalization path and into output/error file creation.
6. Scope checkpoint rows through their parent batch (or add and consistently enforce a workspace key); prevent direct checkpoint access from crossing parent ownership.
7. Make batch deletion and retention cleanup workspace-aware while retaining the existing cross-batch shared-file reference checks. A file may be soft-deleted only when no surviving batch in any workspace references it.
8. Add two-workspace tests for create, list, pagination cursor, poll, cancel, delete, worker resume, checkpoint results, output/error content, and shared-file cleanup. Keep legacy API-key regression tests intact.

## Rollout decision

The existing `/api/v1/batches` endpoints remain legacy-only. Unified file upload with purpose `batch` must continue returning a conflict until the entire lifecycle above is implemented and tested. Do not merge this branch or enable team collaboration based on this audit alone.


## Follow-up hardening — legacy route interlock

A separate follow-up branch adds a fail-closed HTTP 409 interlock to legacy batch routes whenever `x-unified-workspace-id` is present. This prevents a Unified workspace request from being processed under the legacy API-key/dashboard session scope. It does not change the audit status above: DB operations, checkpoints, workers, and file references are still not workspace-isolated, and Unified batch uploads must remain disabled.
