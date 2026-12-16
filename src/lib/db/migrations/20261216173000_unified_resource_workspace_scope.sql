-- Unified App resource isolation foundation.
-- Existing rows deliberately remain NULL: they are legacy instance-level data
-- and are never silently assigned to an arbitrary workspace.
ALTER TABLE agentic_conversations ADD COLUMN workspace_id TEXT REFERENCES unified_workspaces(id) ON DELETE SET NULL;
ALTER TABLE conversation_turn_nodes ADD COLUMN workspace_id TEXT REFERENCES unified_workspaces(id) ON DELETE SET NULL;
ALTER TABLE files ADD COLUMN workspace_id TEXT REFERENCES unified_workspaces(id) ON DELETE SET NULL;
ALTER TABLE batches ADD COLUMN workspace_id TEXT REFERENCES unified_workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_agentic_conversations_workspace_last_seen
  ON agentic_conversations(workspace_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversation_turn_nodes_workspace_conversation
  ON conversation_turn_nodes(workspace_id, conversation_id, first_seen_at);
CREATE INDEX IF NOT EXISTS idx_files_workspace_created
  ON files(workspace_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_batches_workspace_created
  ON batches(workspace_id, created_at DESC, id DESC);
