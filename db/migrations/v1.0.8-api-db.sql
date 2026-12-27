-- StreamX v1.0.8 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops or deletes existing data.
--   1. presence_sessions — live "Online now" heartbeats (60s TTL).
--   2. api_keys unlimited instances: provider is no longer UNIQUE,
--      every row gets a label ("Bunny Stream One", ...). Existing
--      single rows keep their key/status and become "... One".
--   3. processing truth columns (Bunny remote upload + every upload
--      kind): processing_status/progress/note on titles, provider/
--      external_id/error on uploads/sources/processing_jobs.
-- New providers (cloudflare-stream, mux, fanart, tvdb) need no
-- schema change — provider is free text, catalog lives in the API.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------- presence
CREATE TABLE IF NOT EXISTS presence_sessions (
  session_id text PRIMARY KEY,               -- one per browser tab/device
  user_id uuid REFERENCES users(id) ON DELETE CASCADE, -- null = guest
  is_guest boolean NOT NULL DEFAULT true,
  page text,                                 -- last page/path seen
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS presence_last_seen_idx
  ON presence_sessions(last_seen_at);

-- ------------------------------------------------- api_keys instances
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS label text;

-- Drop the old one-row-per-provider UNIQUE constraint (whatever its
-- name is on this database), keeping the primary key.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'api_keys'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(provider)%'
  LOOP
    EXECUTE format('ALTER TABLE api_keys DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
-- Also drop a stray unique index on provider alone, if one exists.
DROP INDEX IF EXISTS api_keys_provider_key;

-- Label existing rows "... One" (only rows without a label).
UPDATE api_keys SET label = CASE provider
    WHEN 'tmdb' THEN 'TMDB One'
    WHEN 'omdb' THEN 'OMDb One'
    WHEN 'fanart' THEN 'Fanart.tv One'
    WHEN 'tvdb' THEN 'TheTVDB One'
    WHEN 'bunny' THEN 'Bunny Stream One'
    WHEN 'r2' THEN 'Cloudflare R2 One'
    WHEN 'cloudflare-stream' THEN 'Cloudflare Stream One'
    WHEN 'mux' THEN 'Mux One'
    WHEN 'oracle' THEN 'Oracle Worker One'
    WHEN 'opensubtitles' THEN 'OpenSubtitles One'
    WHEN 'resend' THEN 'Resend Email One'
    WHEN 'telegram' THEN 'Telegram Bot One'
    WHEN 'sentry' THEN 'Sentry One'
    WHEN 'facebook' THEN 'Facebook Page One'
    WHEN 'discord' THEN 'Discord One'
    WHEN 'other' THEN 'Other API One'
    ELSE provider || ' One'
  END
WHERE label IS NULL OR btrim(label) = '';

CREATE INDEX IF NOT EXISTS api_keys_provider_status_idx
  ON api_keys(provider, status, created_at);


-- ------------------------------------------- processing truth (v1.0.8)
-- One model for every upload (Bunny remote, R2/Oracle, direct,
-- folder): titles.processing_status processing/ready/failed +
-- progress + note; title status moves with it (processing ->
-- published on Ready, draft on Failed).
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS processing_status text
  CHECK (processing_status IN ('processing','ready','failed'));
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS processing_progress int
  NOT NULL DEFAULT 0 CHECK (processing_progress BETWEEN 0 AND 100);
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS processing_note text;
ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS processing_updated_at timestamptz;
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS provider_instance_id uuid
  REFERENCES api_keys(id) ON DELETE SET NULL;
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS external_id text;
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS library_id text;
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS remote_url text;
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS progress_pct int
  NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100);
ALTER TABLE IF EXISTS uploads ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE IF EXISTS sources ADD COLUMN IF NOT EXISTS external_id text;
ALTER TABLE IF EXISTS sources ADD COLUMN IF NOT EXISTS provider_instance_id uuid
  REFERENCES api_keys(id) ON DELETE SET NULL;
ALTER TABLE IF EXISTS processing_jobs ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE IF EXISTS processing_jobs ADD COLUMN IF NOT EXISTS external_id text;
ALTER TABLE IF EXISTS processing_jobs ADD COLUMN IF NOT EXISTS provider_instance_id uuid
  REFERENCES api_keys(id) ON DELETE SET NULL;
ALTER TABLE IF EXISTS processing_jobs ADD COLUMN IF NOT EXISTS meta jsonb
  NOT NULL DEFAULT '{}';
DO $$
BEGIN
  IF to_regclass('public.uploads') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS uploads_external_idx
      ON uploads(provider, external_id);
  END IF;
  IF to_regclass('public.titles') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS titles_processing_idx
      ON titles(processing_status);
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL
     AND to_regclass('public.titles') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS likes (
      profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, title_id)
    );
  END IF;
END $$;

COMMIT;
