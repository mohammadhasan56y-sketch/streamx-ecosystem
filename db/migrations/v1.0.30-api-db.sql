-- StreamX v1.0.30 API/DB (idempotent: safe to run twice).
-- Library load-wait indexes only — no data is changed or
-- deleted, and the API works correctly before this runs
-- (it is purely faster after):
--   1. Library list orders by titles.updated_at DESC.
--   2. Library rows read each title's newest source/job/upload.
--   3. Broken-source batch scans by status + last_checked_at.
--   4. Oracle worker claim scans the queued jobs in order.

BEGIN;

CREATE INDEX IF NOT EXISTS titles_updated_at_idx
  ON titles (updated_at DESC);
CREATE INDEX IF NOT EXISTS sources_title_created_idx
  ON sources (title_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sources_status_checked_idx
  ON sources (status, last_checked_at NULLS FIRST);
CREATE INDEX IF NOT EXISTS processing_jobs_claim_idx
  ON processing_jobs (step, emergency DESC, queue_position,
    created_at);
CREATE INDEX IF NOT EXISTS uploads_destination_status_idx
  ON uploads (destination, status, created_at);

COMMIT;
