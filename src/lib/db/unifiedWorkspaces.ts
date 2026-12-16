import { getDbInstance } from "./core";

export type UnifiedWorkspaceRole = "owner" | "admin" | "member" | "viewer";

export interface UnifiedWorkspace {
  id: string;
  name: string;
  slug: string;
  description: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface UnifiedWorkspaceMembership {
  workspaceId: string;
  userId: string;
  role: UnifiedWorkspaceRole;
  joinedAt: string;
  invitedBy: string | null;
}

type WorkspaceRow = {
  id: string;
  name: string;
  slug: string;
  description: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

type MembershipRow = {
  workspace_id: string;
  user_id: string;
  role: UnifiedWorkspaceRole;
  joined_at: string;
  invited_by: string | null;
};

const MEMBER_ROLES = new Set<UnifiedWorkspaceRole>(["owner", "admin", "member", "viewer"]);

function toWorkspace(row: WorkspaceRow): UnifiedWorkspace {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? "",
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function toMembership(row: MembershipRow): UnifiedWorkspaceMembership {
  return {
    workspaceId: row.workspace_id,
    userId: row.user_id,
    role: row.role,
    joinedAt: row.joined_at,
    invitedBy: row.invited_by,
  };
}

function requiredText(value: string, field: string, max: number): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${field} is required`);
  if (normalized.length > max) throw new Error(`${field} must be at most ${max} characters`);
  return normalized;
}

function normalizeSlug(value: string): string {
  const slug = value.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(slug)) {
    throw new Error("slug must contain 1-80 lowercase letters, numbers, or hyphens");
  }
  return slug;
}

export function isUnifiedWorkspaceRole(value: unknown): value is UnifiedWorkspaceRole {
  return typeof value === "string" && MEMBER_ROLES.has(value as UnifiedWorkspaceRole);
}

export function getUnifiedWorkspace(id: string): UnifiedWorkspace | null {
  const row = getDbInstance().prepare("SELECT * FROM unified_workspaces WHERE id = ?").get(id) as
    | WorkspaceRow
    | undefined;
  return row ? toWorkspace(row) : null;
}

export function getUnifiedWorkspaceMembership(
  workspaceId: string,
  userId: string
): UnifiedWorkspaceMembership | null {
  const row = getDbInstance()
    .prepare("SELECT * FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?")
    .get(workspaceId, userId) as MembershipRow | undefined;
  return row ? toMembership(row) : null;
}

export function listUnifiedWorkspacesForUser(userId: string): UnifiedWorkspace[] {
  const rows = getDbInstance()
    .prepare(
      `SELECT w.* FROM unified_workspaces w
       INNER JOIN unified_workspace_members m ON m.workspace_id = w.id
       WHERE m.user_id = ? AND w.archived_at IS NULL
       ORDER BY w.name COLLATE NOCASE ASC`
    )
    .all(userId) as WorkspaceRow[];
  return rows.map(toWorkspace);
}

export function listUnifiedWorkspaceMembers(workspaceId: string): UnifiedWorkspaceMembership[] {
  const rows = getDbInstance()
    .prepare(
      "SELECT * FROM unified_workspace_members WHERE workspace_id = ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, joined_at"
    )
    .all(workspaceId) as MembershipRow[];
  return rows.map(toMembership);
}

/** Creates a workspace and its first owner atomically. */
export function createUnifiedWorkspace(input: {
  name: string;
  slug: string;
  description?: string;
  createdBy: string;
}): UnifiedWorkspace {
  const db = getDbInstance();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const name = requiredText(input.name, "name", 120);
  const slug = normalizeSlug(input.slug);
  const createdBy = requiredText(input.createdBy, "createdBy", 255);
  const description = (input.description ?? "").trim();

  db.transaction(() => {
    db.prepare(
      "INSERT INTO unified_workspaces (id, name, slug, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, name, slug, description, createdBy, now, now);
    db.prepare(
      "INSERT INTO unified_workspace_members (workspace_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)"
    ).run(id, createdBy, now);
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'workspace.created', 'workspace', ?, ?, ?)"
    ).run(crypto.randomUUID(), id, createdBy, id, JSON.stringify({ name, slug }), now);
  })();

  return getUnifiedWorkspace(id)!;
}

export function addUnifiedWorkspaceMember(input: {
  workspaceId: string;
  userId: string;
  role: Exclude<UnifiedWorkspaceRole, "owner">;
  invitedBy: string;
}): UnifiedWorkspaceMembership {
  if (!["admin", "member", "viewer"].includes(input.role)) {
    throw new Error("New members cannot be assigned the owner role");
  }
  const db = getDbInstance();
  const now = new Date().toISOString();
  const userId = requiredText(input.userId, "userId", 255);
  const invitedBy = requiredText(input.invitedBy, "invitedBy", 255);
  db.transaction(() => {
    const workspace = db
      .prepare("SELECT id FROM unified_workspaces WHERE id = ? AND archived_at IS NULL")
      .get(input.workspaceId);
    if (!workspace) throw new Error("Workspace not found");
    db.prepare(
      "INSERT INTO unified_workspace_members (workspace_id, user_id, role, joined_at, invited_by) VALUES (?, ?, ?, ?, ?)"
    ).run(input.workspaceId, userId, input.role, now, invitedBy);
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'member.added', 'user', ?, ?, ?)"
    ).run(crypto.randomUUID(), input.workspaceId, invitedBy, userId, JSON.stringify({ role: input.role }), now);
  })();
  return getUnifiedWorkspaceMembership(input.workspaceId, userId)!;
}

/** Changes a member role. Ownership transfer must use transferUnifiedWorkspaceOwnership. */
export function setUnifiedWorkspaceMemberRole(input: {
  workspaceId: string;
  userId: string;
  role: Exclude<UnifiedWorkspaceRole, "owner">;
  actorUserId: string;
}): UnifiedWorkspaceMembership {
  if (!["admin", "member", "viewer"].includes(input.role)) {
    throw new Error("Use ownership transfer to change an owner role");
  }
  const db = getDbInstance();
  const now = new Date().toISOString();
  db.transaction(() => {
    const existing = db
      .prepare("SELECT role FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?")
      .get(input.workspaceId, input.userId) as { role: UnifiedWorkspaceRole } | undefined;
    if (!existing) throw new Error("Workspace member not found");
    if (existing.role === "owner") {
      const ownerCount = db
        .prepare("SELECT COUNT(*) AS count FROM unified_workspace_members WHERE workspace_id = ? AND role = 'owner'")
        .get(input.workspaceId) as { count: number };
      if (ownerCount.count <= 1) throw new Error("A workspace must retain at least one owner");
    }
    db.prepare(
      "UPDATE unified_workspace_members SET role = ? WHERE workspace_id = ? AND user_id = ?"
    ).run(input.role, input.workspaceId, input.userId);
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'member.role_changed', 'user', ?, ?, ?)"
    ).run(crypto.randomUUID(), input.workspaceId, input.actorUserId, input.userId, JSON.stringify({ from: existing.role, to: input.role }), now);
  })();
  return getUnifiedWorkspaceMembership(input.workspaceId, input.userId)!;
}

export function transferUnifiedWorkspaceOwnership(input: {
  workspaceId: string;
  currentOwnerUserId: string;
  newOwnerUserId: string;
}): void {
  if (input.currentOwnerUserId === input.newOwnerUserId) return;
  const db = getDbInstance();
  const now = new Date().toISOString();
  db.transaction(() => {
    const current = db
      .prepare("SELECT role FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?")
      .get(input.workspaceId, input.currentOwnerUserId) as { role: UnifiedWorkspaceRole } | undefined;
    const next = db
      .prepare("SELECT role FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?")
      .get(input.workspaceId, input.newOwnerUserId) as { role: UnifiedWorkspaceRole } | undefined;
    if (current?.role !== "owner") throw new Error("Current user is not a workspace owner");
    if (!next) throw new Error("New owner must already be a workspace member");
    db.prepare(
      "UPDATE unified_workspace_members SET role = 'admin' WHERE workspace_id = ? AND user_id = ?"
    ).run(input.workspaceId, input.currentOwnerUserId);
    db.prepare(
      "UPDATE unified_workspace_members SET role = 'owner' WHERE workspace_id = ? AND user_id = ?"
    ).run(input.workspaceId, input.newOwnerUserId);
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'workspace.ownership_transferred', 'user', ?, ?, ?)"
    ).run(crypto.randomUUID(), input.workspaceId, input.currentOwnerUserId, input.newOwnerUserId, JSON.stringify({ previousOwner: input.currentOwnerUserId }), now);
  })();
}

export function removeUnifiedWorkspaceMember(input: {
  workspaceId: string;
  userId: string;
  actorUserId: string;
}): boolean {
  const db = getDbInstance();
  const now = new Date().toISOString();
  return db.transaction(() => {
    const existing = db
      .prepare("SELECT role FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?")
      .get(input.workspaceId, input.userId) as { role: UnifiedWorkspaceRole } | undefined;
    if (!existing) return false;
    if (existing.role === "owner") {
      const ownerCount = db
        .prepare("SELECT COUNT(*) AS count FROM unified_workspace_members WHERE workspace_id = ? AND role = 'owner'")
        .get(input.workspaceId) as { count: number };
      if (ownerCount.count <= 1) throw new Error("Transfer ownership before removing the last owner");
    }
    db.prepare("DELETE FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?").run(
      input.workspaceId,
      input.userId
    );
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'member.removed', 'user', ?, '{}', ?)"
    ).run(crypto.randomUUID(), input.workspaceId, input.actorUserId, input.userId, now);
    return true;
  })();
}


export interface UnifiedWorkspaceInvitation {
  id: string;
  workspaceId: string;
  email: string;
  role: Exclude<UnifiedWorkspaceRole, "owner">;
  expiresAt: string;
}

type InvitationRow = {
  id: string;
  workspace_id: string;
  email: string;
  role: Exclude<UnifiedWorkspaceRole, "owner">;
  token_hash: string;
  invited_by: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

function toInvitation(row: InvitationRow): UnifiedWorkspaceInvitation {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    role: row.role,
    expiresAt: row.expires_at,
  };
}

export function createUnifiedWorkspaceInvitation(input: {
  workspaceId: string;
  email: string;
  role: Exclude<UnifiedWorkspaceRole, "owner">;
  tokenHash: string;
  invitedBy: string;
  expiresAt: string;
}): UnifiedWorkspaceInvitation {
  const db = getDbInstance();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const email = requiredText(input.email, "email", 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("A valid email address is required");
  if (!["admin", "member", "viewer"].includes(input.role)) throw new Error("Invalid invitation role");
  if (!/^[a-f0-9]{64}$/i.test(input.tokenHash)) throw new Error("Invalid invitation token hash");
  db.transaction(() => {
    const workspace = db
      .prepare("SELECT id FROM unified_workspaces WHERE id = ? AND archived_at IS NULL")
      .get(input.workspaceId);
    if (!workspace) throw new Error("Workspace not found");
    db.prepare(
      "UPDATE unified_workspace_invitations SET revoked_at = ? WHERE workspace_id = ? AND email = ? COLLATE NOCASE AND accepted_at IS NULL AND revoked_at IS NULL"
    ).run(now, input.workspaceId, email);
    db.prepare(
      "INSERT INTO unified_workspace_invitations (id, workspace_id, email, role, token_hash, invited_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(id, input.workspaceId, email, input.role, input.tokenHash, input.invitedBy, input.expiresAt, now);
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'member.invited', 'invitation', ?, ?, ?)"
    ).run(crypto.randomUUID(), input.workspaceId, input.invitedBy, id, JSON.stringify({ email, role: input.role, expiresAt: input.expiresAt }), now);
  })();
  return { id, workspaceId: input.workspaceId, email, role: input.role, expiresAt: input.expiresAt };
}

export function acceptUnifiedWorkspaceInvitation(input: {
  tokenHash: string;
  userId: string;
  email: string;
}): UnifiedWorkspaceMembership {
  const db = getDbInstance();
  const now = new Date().toISOString();
  const email = input.email.trim().toLowerCase();
  let workspaceId = "";
  db.transaction(() => {
    const invitation = db
      .prepare(
        "SELECT * FROM unified_workspace_invitations WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL"
      )
      .get(input.tokenHash) as InvitationRow | undefined;
    if (!invitation) throw new Error("Invitation is invalid, expired, or already used");
    if (Date.parse(invitation.expires_at) <= Date.now()) throw new Error("Invitation has expired");
    if (invitation.email.toLowerCase() !== email) throw new Error("Invitation email does not match the signed-in user");
    const workspace = db
      .prepare("SELECT id FROM unified_workspaces WHERE id = ? AND archived_at IS NULL")
      .get(invitation.workspace_id);
    if (!workspace) throw new Error("Workspace not found");
    const existing = db
      .prepare("SELECT user_id FROM unified_workspace_members WHERE workspace_id = ? AND user_id = ?")
      .get(invitation.workspace_id, input.userId);
    if (existing) throw new Error("User is already a workspace member");
    db.prepare(
      "INSERT INTO unified_workspace_members (workspace_id, user_id, role, joined_at, invited_by) VALUES (?, ?, ?, ?, ?)"
    ).run(invitation.workspace_id, input.userId, invitation.role, now, invitation.invited_by);
    const update = db
      .prepare(
        "UPDATE unified_workspace_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL"
      )
      .run(now, invitation.id);
    if (update.changes !== 1) throw new Error("Invitation has already been used");
    db.prepare(
      "INSERT INTO unified_workspace_audit (id, workspace_id, actor_user_id, action, resource_type, resource_id, details_json, created_at) VALUES (?, ?, ?, 'member.joined', 'user', ?, ?, ?)"
    ).run(crypto.randomUUID(), invitation.workspace_id, input.userId, input.userId, JSON.stringify({ invitationId: invitation.id, role: invitation.role }), now);
    workspaceId = invitation.workspace_id;
  })();
  return getUnifiedWorkspaceMembership(workspaceId, input.userId)!;
}
