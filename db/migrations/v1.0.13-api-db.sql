-- StreamX v1.0.13 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops/deletes existing data.
--   1. Trash truth: every trashed title carries trashed_at (the
--      30-day restore deadline counts from it), so the Trash list,
--      its badge count and the countdown all read one truth.
--   2. Indexes for Library tab counts, Trash and Discover
--      in-library exclusion (tmdb_id / imdb_id lookups).
-- No schema change is needed for the rest of v1.0.13 (Library tab
-- URL, 3-dot menu, compact masked API cards, Telegram bots in
-- API Keys, Discover row exclusion + OMDb rows, mobile, popup
-- audit, backup restore) — those read existing columns/tables.

BEGIN;

ALTER TABLE titles ADD COLUMN IF NOT EXISTS trashed_at timestamptz;

UPDATE titles
SET trashed_at = COALESCE(updated_at, created_at, now())
WHERE status = 'trash' AND trashed_at IS NULL;

CREATE INDEX IF NOT EXISTS titles_status_idx ON titles (status);
CREATE INDEX IF NOT EXISTS titles_trashed_at_idx
  ON titles (trashed_at) WHERE status = 'trash';
CREATE INDEX IF NOT EXISTS titles_tmdb_idx ON titles (tmdb_id);
CREATE INDEX IF NOT EXISTS titles_imdb_idx ON titles (imdb_id);

COMMIT;
