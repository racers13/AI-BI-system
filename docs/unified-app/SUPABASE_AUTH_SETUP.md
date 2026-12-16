# Unified App — Supabase Auth and workspace API

## Configuration

Set these server environment variables:

```dotenv
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

The browser page at `/unified` uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for Supabase Auth sign-in/sign-up and stores the short-lived access/refresh session in `sessionStorage`. Keep only the publishable key in browser configuration; never put a Supabase secret/service-role key in a `NEXT_PUBLIC_*` variable or in browser code. Never put a Supabase secret/service-role key in a `NEXT_PUBLIC_*` variable or in browser code.

The current server integration deliberately avoids adding a new SDK dependency: it verifies every supplied access token by calling the Supabase Auth `GET /auth/v1/user` endpoint with the publishable key and the user's bearer token. A user ID supplied in the request body is never used as the caller identity. Auth metadata is not used for role decisions.

## Unified App UI\n\nOpen `/unified` to sign in or register with Supabase Auth, create/select a workspace, list members, issue invitations, accept invitations, and transfer ownership. The page uses the existing `/api/unified/*` server endpoints; role checks remain server-side. The current invite flow does not send email automatically: the one-time token is shown to the inviter and must be delivered through a trusted channel.\n\n## Request authentication

Every request to `/api/unified/*` must include:

```http
Authorization: Bearer <supabase_access_token>
```

The path subtree is classified PUBLIC only so it can reach its own handler-level authentication. Every handler must call `resolveSupabaseIdentity` or `requireWorkspacePermission`. Do not add a route under this subtree without equivalent handler-level authentication and authorization.

## Workspace API

| Method | Path | Permission / behavior |
| --- | --- | --- |
| GET | `/api/unified/workspaces` | List current user's active workspaces |
| POST | `/api/unified/workspaces` | Create workspace; caller becomes owner |
| GET | `/api/unified/workspaces/:id/members` | `members:read` |
| POST | `/api/unified/workspaces/:id/members` | `members:invite`; create an email-bound invitation (7-day expiry) |
| PATCH | `/api/unified/workspaces/:id/members/:userId` | `members:manage`; change to admin/member/viewer |
| DELETE | `/api/unified/workspaces/:id/members/:userId` | `members:manage`; remove member |\n| POST | `/api/unified/workspaces/:id/ownership` | Current owner transfers ownership to an existing member; previous owner becomes admin |
| POST | `/api/unified/invitations/accept` | Signed-in user accepts an invitation using its one-time token and verified email |

All responses are marked no-store/private where they contain workspace information. Non-members receive 404 to avoid disclosing workspace existence. A missing or invalid token receives 401; missing server configuration or an Auth service outage receives 503.

## Role policy

- Owner: all workspace permissions, including assigning admin and ownership transfer.
- Admin: manage workspace settings and members, but cannot modify/remove an owner, manage another admin, or grant admin.
- Member: read and write permitted shared resources.
- Viewer: read-only shared resources.

Ownership transfer is exposed through `POST /api/unified/workspaces/:id/ownership`; only the current owner can transfer it to an existing member. The operation updates both roles atomically and records an audit event. Invitation creation stores only a SHA-256 token hash; the raw one-time token is returned once to the authorized inviter. Acceptance requires a valid Supabase access token and a verified email matching the invitation. Email delivery is not configured yet, so the inviter must deliver the returned token through a trusted channel.

## Important boundaries

- Existing OmniRoute dashboard authentication remains unchanged. This API subtree has its own Supabase bearer-token validation.
- Existing API-key billing `teams` remain separate from `unified_workspaces`.
- SQLite workspace records are local to the OmniRoute instance. Supabase Auth is the identity provider, not the workspace database.
- Workspace RBAC currently protects only the new workspace/member endpoints. Chat, agents, RAG, files, Python/SQL and monitoring still need workspace scoping before multi-user use of those resources is enabled.
- Do not deploy with team mode enabled until migration 20261216063100 is applied and the Supabase environment variables are configured.

## Validation checklist

1. Run `node --import tsx/esm --test tests/unit/authz/public-route-exact-match.test.ts tests/unit/authz/classify.test.ts tests/unit/authz/unified-workspace-policy.test.ts`.
2. Run `npm run check:api-typecheck` if available, then the repository's API Route Typecheck workflow.
3. Apply the SQLite migration on a disposable test database and exercise create/list/member/role/removal operations.
4. Verify 401 (missing/invalid token), 503 (missing config/Auth outage), 404 (non-member), and 403 (insufficient role).
5. Create an invitation; confirm only its hash is stored; reject expired, revoked, reused, and email-mismatched tokens; accept once with the matching verified email.
5. Verify an admin cannot grant admin, edit another admin, or remove an owner; verify the final owner cannot be removed or demoted.
6. Verify existing dashboard and client API authentication are unchanged.
