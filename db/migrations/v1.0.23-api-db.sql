-- v1.0.23 API/DB: Draft auto-save + publish intent, Animation
-- two types, remote-upload stage polling, download qualities.
-- Idempotent: safe to run twice. No title/user data deleted;
-- only exact duplicate download-link / subtitle rows (same
-- title + episode + quality / URL) are collapsed to one copy.
--
-- Owner rules this backs:
--   1. Content Details auto-save = Draft (future date =
--      Upcoming), survives form/browser close (draft_key).
--   2. Embed saved without publish = Draft. Direct/remote
--      start = Processing. Publish pressed during Processing
--      (publish_on_ready) auto-publishes on Ready; without it
--      Ready lands in Draft.
--   3. Animation = animation_movie (single) vs
--      animation_series (episodes), derived from TMDB media
--      type + Animation genre (id 16), stored in titles.type
--      + tmdb_media_type + is_animation.
--   4. Remote upload stage pending -> fetching -> downloading %
--      -> processing/encoding % -> ready | failed + reason,
--      pollable via GET /v1/admin/uploads/:id/status.
--      Licence tick is NOT mandatory (no DB gate).
--   5. Download links: multiple qualities (480p/720p/1080p+),
--      one row per quality+episode; subtitle/trailer
--      auto-attach dedupes on tracks/trailer_url.

BEGIN;

-- ---------------------------------------------------------- titles
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  publish_on_ready boolean NOT NULL DEFAULT false;
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  draft_key text;
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  tmdb_media_type text CHECK (tmdb_media_type IN ('movie','tv'));
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  is_animation boolean NOT NULL DEFAULT false;
-- Add Content form fields the autosave payload carries:
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  original_language text;
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  download_mode text CHECK (download_mode IN ('off','auto','manual'));
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  download_qualities jsonb NOT NULL DEFAULT '[]';
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS
  manual_rows jsonb NOT NULL DEFAULT '[]';

-- Animation backfill: a movie/series carrying the Animation
-- genre becomes its animation pair (never downgrades an
-- explicit animation_* type).
UPDATE titles SET type = CASE type
    WHEN 'movie' THEN 'animation_movie'
    WHEN 'series' THEN 'animation_series'
    ELSE type END
WHERE type IN ('movie','series')
  AND jsonb_typeof(genres) = 'array'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(genres) AS g
    WHERE lower(CASE WHEN jsonb_typeof(g) = 'object'
                     THEN COALESCE(g->>'name','')
                     ELSE trim(both '"' FROM g::text) END)
          = 'animation'
       OR (jsonb_typeof(g) = 'object' AND g->>'id' = '16'));

UPDATE titles SET
  tmdb_media_type = CASE WHEN type IN ('series','animation_series')
                         THEN 'tv' ELSE 'movie' END,
  is_animation = type LIKE 'animation%'
WHERE tmdb_media_type IS NULL
   OR is_animation <> (type LIKE 'animation%');

CREATE UNIQUE INDEX IF NOT EXISTS titles_draft_key_key
  ON titles (draft_key) WHERE draft_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS titles_publish_on_ready_idx
  ON titles (publish_on_ready) WHERE publish_on_ready;

-- --------------------------------------------------------- uploads
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS
  stage text CHECK (stage IN ('pending','fetching','downloading',
    'processing','encoding','ready','failed'));
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS
  download_progress_pct int NOT NULL DEFAULT 0
  CHECK (download_progress_pct BETWEEN 0 AND 100);
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS
  encoding_progress_pct int NOT NULL DEFAULT 0
  CHECK (encoding_progress_pct BETWEEN 0 AND 100);

UPDATE uploads SET stage = CASE
    WHEN status = 'failed' THEN 'failed'
    WHEN status = 'uploaded' THEN 'ready'
    WHEN status = 'pending' THEN 'pending'
    WHEN remote_url IS NOT NULL THEN 'fetching'
    ELSE 'downloading' END,
  download_progress_pct = CASE WHEN status = 'uploaded'
                               THEN 100 ELSE download_progress_pct END,
  encoding_progress_pct = CASE WHEN status = 'uploaded'
                               THEN 100 ELSE encoding_progress_pct END
WHERE stage IS NULL;

CREATE INDEX IF NOT EXISTS uploads_title_stage_idx
  ON uploads (title_id, stage, created_at DESC);

-- ------------------------------------------- processing_jobs steps
-- Allow the pollable 'fetching' / 'processing' steps.
DO $$
DECLARE c record;
BEGIN
  IF to_regclass('public.processing_jobs') IS NOT NULL THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'processing_jobs'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%step%'
    LOOP
      EXECUTE format('ALTER TABLE processing_jobs DROP CONSTRAINT %I',
        c.conname);
    END LOOP;
    ALTER TABLE processing_jobs
      ADD CONSTRAINT processing_jobs_step_check
      CHECK (step IN ('queued','fetching','downloading',
        'processing','encoding','uploading','audio_import',
        'done','failed','paused','cancelled'));
  END IF;
END $$;

-- -------------------------------------------------- download links
-- Canonical quality labels, then one row per quality+episode.
UPDATE download_links SET quality = CASE
    WHEN quality ~* '^4k$' OR quality ~ '2160' THEN '2160p'
    WHEN quality ~* '^8k$' OR quality ~ '4320' THEN '4320p'
    WHEN quality ~ '(144|240|360|480|540|720|1080|1440)'
      THEN (regexp_match(quality,
        '(144|240|360|480|540|720|1080|1440)'))[1] || 'p'
    ELSE quality END
WHERE quality IS NOT NULL;

DELETE FROM download_links d
USING download_links keep
WHERE keep.title_id = d.title_id
  AND keep.episode_id IS NOT DISTINCT FROM d.episode_id
  AND keep.quality = d.quality
  AND keep.id <> d.id
  AND (keep.created_at, keep.id) > (d.created_at, d.id);

CREATE UNIQUE INDEX IF NOT EXISTS download_links_quality_key
  ON download_links (title_id,
    COALESCE(episode_id,
      '00000000-0000-0000-0000-000000000000'::uuid), quality);

-- ------------------------------------------------------- subtitles
-- Auto-attach dedupe: one subtitle row per title+episode+URL.
DELETE FROM tracks t
USING tracks keep
WHERE t.kind = 'subtitle' AND keep.kind = 'subtitle'
  AND keep.title_id = t.title_id
  AND keep.episode_id IS NOT DISTINCT FROM t.episode_id
  AND keep.url = t.url
  AND t.url IS NOT NULL
  AND keep.id <> t.id
  AND (keep.created_at, keep.id) < (t.created_at, t.id);

CREATE UNIQUE INDEX IF NOT EXISTS tracks_subtitle_url_key
  ON tracks (title_id,
    COALESCE(episode_id,
      '00000000-0000-0000-0000-000000000000'::uuid), url)
  WHERE kind = 'subtitle' AND url IS NOT NULL;

COMMIT;
