# Unified App resource isolation — implementation status

## Contract

- The active workspace is selected with the `x-unified-workspace-id` request header.
- The header is a selector only. The server must authenticate the Supabase bearer token and resolve current membership and role from SQLite on every request.
- Never accept a workspace role, user ID, or membership assertion from the browser.
- Resource reads, creates, updates, deletes, background jobs, exports, and derived monitoring records must all carry the same workspace boundary.
- A resource without a workspace association is legacy instance-level data. It must not be auto-assigned to the first workspace or exposed in a workspace-scoped view.

## Foundation delivered

Migration `20261216173000_unified_resource_workspace_scope.sql` adds nullable `workspace_id` foreign keys and indexes to:

- `agentic_conversations`
- `conversation_turn_nodes`
- `files`
- `batches`

Existing rows remain NULL by design. This migration does not itself complete isolation; query and write paths must be updated before the workspace can use these resource families.

`src/server/authz/workspaceResourceContext.ts` provides:

- `resolveOptionalWorkspaceResourceContext`: preserves existing single-user OmniRoute requests when the workspace header is absent; when present, verifies Supabase identity, workspace membership, and requested permission.
- `requireWorkspaceResourceContext`: strict helper for Unified-only endpoints; missing active workspace is rejected.

## Integration progress

- **Conversations — read path partially scoped:** list, single-record lookup, and turn-page queries accept a verified workspace context and filter by `workspace_id`. Cross-workspace and legacy rows are excluded from workspace-scoped reads. The conversation tracker still needs workspace propagation for creation, continuation, and turn writes.
- **Files — read path partially scoped:** workspace-aware metadata/content getters and list queries are implemented; `GET /api/files` and `GET /api/files/:id/content` resolve membership and use the workspace filter. Upload, delete, batch operations, and background file references still need integration.
- **Shared workspace resolver and nullable schema columns — implemented as foundation:** see above. This is not a release gate pass.

## Required integration sequence

1. **Conversations and chat history:** pass the authenticated workspace through the conversation tracker when creating or updating roots and turns; reject cross-workspace IDs on every mutation and transcript lookup; scope related call-log artifacts and exports.
2. **Files and batches:** scope upload, delete, batch creation, batch polling, and all input/output/error file references. Never infer workspace from a client-supplied file ID.
3. **Agents and runs:** scope agent definitions, versions, runs, run events, artifacts, and tool execution. Re-check workspace permission when a run starts and when a background worker resumes it.
4. **RAG and memory:** scope collections, chunks, embeddings, retrieval, citations, reindexing, deletion, and caches. Cache keys must include workspace ID.
5. **Python / SQL:** scope job records, uploaded inputs, outputs, database connections, and execution logs; enforce workspace permission before dispatch and before returning artifacts.
6. **Monitoring and audit:** scope run metrics, token/cost attribution, logs, traces, and audit events. Do not expose instance-wide operational secrets or provider credentials to workspace members.
7. **Verification:** migration-on-disposable-SQLite test, role matrix, two-workspace IDOR tests for every read/write/delete path, and regression tests for requests without a workspace header.

## Rollout gate

Team collaboration over existing resources remains disabled until all seven integration groups above are implemented and tested. A schema column or a route-level membership check alone is not proof of isolation. Keep PR #1 open and unmerged until the full suite and build pass.


## Implementation update — conversation write isolation

The dedicated branch `feature/unified-resource-isolation` starts the first resource-family completion pass.

Implemented in this branch:

- Conversation roots persist the verified `workspace_id` on creation.
- Every newly inserted conversation turn node persists the same `workspace_id`.
- Conversation fingerprints include the workspace boundary, including client-session fingerprints, so identical prompts/session identifiers in different workspaces cannot reconnect to one another.
- Client-pinned `x-omniroute-session-id` values are deterministically namespaced for workspace traffic.
- Conversation continuation updates are constrained by both conversation ID and workspace ID.
- The chat request path resolves the workspace from the request header through the server-side Supabase identity and membership resolver with `resources:write`; invalid workspace selectors fail closed instead of silently falling back to legacy tracking.
- Unit coverage has been added for workspace-specific fingerprints, independent conversations, namespaced external sessions, persisted root/turn ownership, and cross-workspace read/update behavior.

This closes the previously missing workspace propagation for conversation tracking writes, but it does not yet complete the entire chat resource family. Remaining work includes call-log/artifact ownership and export paths, file upload/delete/batch lifecycle, agent execution and background workers, RAG/memory, Python/SQL, monitoring, and end-to-end UI/API integration.

Do not enable general team collaboration or merge the original team-mode PR until all resource families and background paths pass two-workspace isolation tests and the full regression/build gates.


## Implementation update — workspace file API

The same branch now adds strict workspace-scoped file operations:

- `GET /api/unified/files` lists only the active workspace's file metadata.
- `POST /api/unified/files` uploads files only after `resources:write` authorization and persists the workspace ID.
- `GET /api/unified/files/:id` returns metadata only when the file belongs to the active workspace.
- `GET /api/unified/files/:id/content` returns bytes only after both membership and workspace ownership checks.
- `DELETE /api/unified/files/:id` uses a workspace-constrained soft delete; foreign and legacy file IDs return the same not-found result.
- Batch-purpose uploads are explicitly rejected until the batch lifecycle is workspace-scoped.

The pre-existing OmniRoute file APIs retain their existing behavior. Unified workspace file operations use the dedicated authenticated `/api/unified/files` subtree.


## Batch lifecycle audit

The Batch API and worker lifecycle has been audited. It is not workspace-safe yet: batch DB operations, legacy API routes, checkpoints, and asynchronous output/error handling still need end-to-end workspace propagation. See [BATCH_ISOLATION_AUDIT.md](./BATCH_ISOLATION_AUDIT.md) for the concrete findings and required implementation gates. Unified uploads with purpose `batch` remain blocked; do not enable batch execution in a workspace until those gates and two-workspace tests pass.


## Temporary legacy-resource interlock

Branch `feature/unified-resource-lifecycle-guards` adds a fail-closed guard for legacy instance-wide Batch and call-log APIs. When the `x-unified-workspace-id` selector is present, the following endpoints return HTTP 409 with `UNIFIED_RESOURCE_NOT_READY` instead of silently using the legacy dashboard/session scope:

- Batch list/create, item read/delete, cancellation, and delete-completed APIs under `/api/v1/batches`.
- Legacy batch list and item read APIs under `/api/batches`.
- Call-log list, detail, filter options, and call-log purge APIs.

Requests without a workspace selector retain existing OmniRoute behavior. The guard does **not** make Batch processing or call logs workspace-safe; it prevents the migrated Unified client from falling through to the instance-wide legacy path while the full lifecycle is being implemented. It is not a substitute for workspace ownership on DB rows, artifacts, checkpoints, exports, or workers.

The Unified Batch feature remains unavailable. Do not remove this interlock until Batch records, checkpoints, worker resume/retry/finalization, and input/output/error files are workspace-scoped and two-workspace tests pass. Do not expose call logs or artifacts to workspace members until persisted and in-memory records, detail resolution, artifact reads, filters, exports, retention, and purge operations are scoped and tested.
