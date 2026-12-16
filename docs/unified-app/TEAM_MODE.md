# Unified App — Team Mode

## Decision

Unified App uses team workspaces with role-based access control. This is additive to OmniRoute 3.8.56; existing gateway, provider connections, model catalog, routing/fallback, chat, agent runtimes, RAG/memory, Python/SQL integrations and monitoring remain the execution foundation.

## Domain boundary

Do not reuse OmniRoute's existing `teams` entity as a workspace. That entity is an API-key billing group with budget and billing-history behavior. The new `unified_workspaces` domain represents collaboration and access boundaries.

## Roles

| Role | Workspace settings | Members and invitations | Use shared resources | View audit |
| --- | --- | --- | --- | --- |
| owner | Full | Full; transfer ownership | Yes | Yes |
| admin | Full except ownership transfer | Invite, change non-owner roles, remove members | Yes | Yes |
| member | No | No | Create and use permitted resources | Own activity |
| viewer | No | No | Read-only access | No |

The owner role must remain assigned to at least one active member. An invitation cannot grant owner. Only an owner can transfer ownership.

## Data model

The timestamped migration `20261216063100_unified_workspaces.sql` introduces:

- `unified_workspaces`: workspace identity, slug, creator and lifecycle.
- `unified_workspace_members`: user-to-workspace membership and role.
- `unified_workspace_invitations`: expiring, revocable invitations; store only token hashes.
- `unified_workspace_audit`: append-oriented record of membership and configuration changes.

Identity IDs are opaque strings supplied by the configured identity provider (planned Supabase Auth integration). No Supabase service-role key or privileged credential belongs in browser code.

## Authorization contract

1. Authenticate the request and resolve the immutable provider user ID on the server.
2. Resolve the requested workspace from a route/resource identifier; never trust a client-supplied role.
3. Load membership from `unified_workspace_members`.
4. Apply role checks on every server route and resource operation.
5. Scope conversations, agents, RAG collections, files, workflows, Python/SQL jobs and monitoring records by workspace ID.
6. Deny by default; return 401 for unauthenticated, 403 for non-member/insufficient role, and 404 for inaccessible workspace resources where existence disclosure is undesirable.
7. Record invitation, membership, role, ownership and workspace-setting changes in the audit table.
8. Treat API-key billing Teams as a separate optional association, not as the workspace authorization boundary.

## MVP delivery sequence

1. Workspace and membership persistence (migration 242).
2. Server-side identity adapter and workspace authorization service.
3. Workspace CRUD and member/invitation API.
4. Workspace selector and member-management UI.
5. Add workspace scope to chat/conversations and agent execution.
6. Propagate workspace scope to RAG, files, Python/SQL jobs and monitoring.
7. Add isolation and role-matrix tests before enabling multi-user deployment.

## Security / rollout notes

Migration 242 creates SQLite tables only. It does not claim that Supabase Auth is already wired into OmniRoute, nor does it enable multi-user access by itself. Do not expose workspace APIs until the server identity adapter and authorization checks are implemented. Existing single-user/local installations must continue to work unchanged.
