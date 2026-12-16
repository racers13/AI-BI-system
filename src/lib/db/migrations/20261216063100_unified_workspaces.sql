-- Unified App: team workspaces and role-based membership.
-- User identities are supplied by the configured identity provider (Supabase Auth).
-- Keep this separate from the existing `teams` table, which represents API-key
-- billing groups and has different lifecycle semantics.

CREATE TABLE IF NOT EXISTS unified_workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  slug TEXT NOT NULL UNIQUE CHECK (length(trim(slug)) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS unified_workspace_members (
  workspace_id TEXT NOT NULL REFERENCES unified_workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  invited_by TEXT,
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS unified_workspace_invitations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES unified_workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member', 'viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS unified_workspace_audit (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES unified_workspaces(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_unified_workspace_members_user
  ON unified_workspace_members(user_id, workspace_id);
CREATE INDEX IF NOT EXISTS idx_unified_workspace_invitations_email
  ON unified_workspace_invitations(email, workspace_id);
CREATE INDEX IF NOT EXISTS idx_unified_workspace_invitations_expiry
  ON unified_workspace_invitations(expires_at) WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_unified_workspace_audit_workspace_time
  ON unified_workspace_audit(workspace_id, created_at DESC);
