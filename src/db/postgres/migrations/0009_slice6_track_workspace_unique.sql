-- Slice 6 (staging only): one settings row per workspace and track type.
-- The existing profile/type constraint remains as a second guard.
ALTER TABLE tracks
  ADD CONSTRAINT tracks_workspace_type_key UNIQUE (workspace_id, type);
