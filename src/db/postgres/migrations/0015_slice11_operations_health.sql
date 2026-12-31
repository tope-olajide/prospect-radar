-- Slice 11 (operations): worker liveness and queue freshness signals.
-- This table stores only aggregate operational counters and timestamps for a
-- worker process. It contains no tenant identifiers, content or credentials,
-- and is safe for the runtime health endpoint to read.

CREATE TABLE operations_worker_heartbeats (
  worker_id text PRIMARY KEY CHECK (length(btrim(worker_id)) BETWEEN 1 AND 200),
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  queued_jobs integer NOT NULL DEFAULT 0 CHECK (queued_jobs >= 0),
  running_jobs integer NOT NULL DEFAULT 0 CHECK (running_jobs >= 0),
  oldest_queued_at timestamptz,
  CONSTRAINT operations_worker_heartbeats_queue_shape CHECK (
    (queued_jobs = 0 AND oldest_queued_at IS NULL)
    OR (queued_jobs > 0 AND oldest_queued_at IS NOT NULL)
  )
);
CREATE INDEX operations_worker_heartbeats_latest
  ON operations_worker_heartbeats (heartbeat_at DESC);

COMMENT ON TABLE operations_worker_heartbeats IS
  'Aggregate worker liveness and queue freshness; no tenant content.';
