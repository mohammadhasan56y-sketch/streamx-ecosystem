-- StreamX fresh database schema (v1.0.26: no user accounts —
-- public site is anonymous, only the admin panel authenticates).
-- Run once on an EMPTY Postgres database (Supabase SQL Editor or psql).
-- Idempotent-ish: safe to re-run; it never drops or deletes existing data.
-- Seeds: home/animation rows + default settings only.
-- No sample titles/numbers are seeded. No secrets are seeded.
-- Existing databases: run db/migrations/v1.0.26-api-db.sql
-- instead (it drops the removed user-system tables).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- helpers
CREATE SEQUENCE IF NOT EXISTS sx_id_seq START WITH 1001;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------- admins / auth
CREATE TABLE IF NOT EXISTS admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,               -- scrypt, never plain text
  totp_secret_encrypted text,                -- AES-256-GCM, nullable
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,           -- sha256 of cookie token
  device text, browser text, ip text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Passkey',
  credential_id text NOT NULL UNIQUE,
  public_key text NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  code_hash text NOT NULL,                   -- sha256, shown once at generation
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type text NOT NULL DEFAULT 'admin' CHECK (actor_type IN ('admin')),
  actor_id uuid,
  username text,
  result text NOT NULL CHECK (result IN ('success','failed','blocked')),
  reason text, device text, browser text, ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- presence / bans / records
-- Live presence ("Online now"): one row per browser tab/device,
-- heartbeat every ~20s, counted only inside a 60s TTL. No
-- accounts: heartbeats are anonymous.
CREATE TABLE IF NOT EXISTS presence_sessions (
  session_id text PRIMARY KEY,
  page text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS presence_last_seen_idx
  ON presence_sessions(last_seen_at);

CREATE TABLE IF NOT EXISTS ip_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip text NOT NULL UNIQUE,
  reason text,
  created_by uuid REFERENCES admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Request record history: dismiss DELETES the request row; the
-- record stays searchable by date/title in the admin Record view.
CREATE TABLE IF NOT EXISTS moderation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('request')),
  entity_id uuid,
  status text NOT NULL,
  title text,
  text text,
  title_id uuid,
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moderation_records_kind_date_idx
  ON moderation_records(kind, decided_at DESC);

-- ---------------------------------------------------------------- catalog
CREATE TABLE IF NOT EXISTS titles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sx_id text NOT NULL UNIQUE DEFAULT 'SX' || nextval('sx_id_seq')::text,
  type text NOT NULL CHECK (type IN ('movie','series','animation_movie','animation_series')),
  title text NOT NULL,
  original_title text,
  slug text NOT NULL,
  story text,
  release_date date,
  runtime_min int,
  age_rating text CHECK (age_rating IN ('7+','13+','16+','18+')),
  country text,
  languages jsonb NOT NULL DEFAULT '[]',
  genres jsonb NOT NULL DEFAULT '[]',
  dub_languages jsonb NOT NULL DEFAULT '[]',
  special_categories jsonb NOT NULL DEFAULT '[]',
  collections jsonb NOT NULL DEFAULT '[]',
  part int,                                 -- collection part number
  ott_platforms jsonb NOT NULL DEFAULT '[]',
  qualities jsonb NOT NULL DEFAULT '[]',
  bangla_aliases text,
  cast_members jsonb NOT NULL DEFAULT '[]',
  screenshots jsonb NOT NULL DEFAULT '[]',
  poster_url text,
  banner_url text,
  trailer_url text,
  tmdb_id bigint,
  imdb_id text,
  tmdb_rating numeric(3,1),
  imdb_rating numeric(3,1),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','processing','published','upcoming','hidden','trash')),
  adult boolean NOT NULL DEFAULT false,      -- manual Adult toggle only
  hero boolean NOT NULL DEFAULT false,
  download_enabled boolean NOT NULL DEFAULT false,
  own_or_licensed boolean NOT NULL DEFAULT false,
  skip_intro_start_sec int,
  skip_intro_end_sec int,
  recap_end_sec int,
  original_language text,
  tmdb_media_type text CHECK (tmdb_media_type IN ('movie','tv')),
  is_animation boolean NOT NULL DEFAULT false,
  publish_on_ready boolean NOT NULL DEFAULT false,
  draft_key text,
  download_mode text CHECK (download_mode IN ('off','auto','manual')),
  download_qualities jsonb NOT NULL DEFAULT '[]',
  manual_rows jsonb NOT NULL DEFAULT '[]',
  published_at timestamptz,
  trashed_at timestamptz,                    -- 30-day trash restore window
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- TMDB ids are unique per media-type family (movie 1429 and
-- TV 1429 are different titles).
CREATE UNIQUE INDEX IF NOT EXISTS titles_tmdb_family_key
  ON titles (tmdb_id,
    (CASE WHEN type IN ('series','animation_series')
          THEN 'tv' ELSE 'movie' END))
  WHERE tmdb_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS titles_slug_sx_key ON titles(slug, sx_id);
CREATE INDEX IF NOT EXISTS titles_status_idx ON titles(status);
CREATE INDEX IF NOT EXISTS titles_type_idx ON titles(type);
CREATE INDEX IF NOT EXISTS titles_title_trgm_idx ON titles(lower(title));
CREATE UNIQUE INDEX IF NOT EXISTS titles_draft_key_key
  ON titles (draft_key) WHERE draft_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS titles_publish_on_ready_idx
  ON titles (publish_on_ready) WHERE publish_on_ready;

CREATE TABLE IF NOT EXISTS episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  season int NOT NULL,
  episode int NOT NULL,
  name text,
  air_date date,
  runtime_min int,
  status text NOT NULL DEFAULT 'no_source'
    CHECK (status IN ('ready','processing','no_source','upcoming')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (title_id, season, episode)
);

CREATE TABLE IF NOT EXISTS media_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('embed','direct_hls','api','upload_storage')),
  template_url text,                         -- embed movie/episode template
  base_url text,
  config jsonb NOT NULL DEFAULT '{}',        -- non-secret config only
  secret_encrypted text,                     -- AES-256-GCM, masked in UI
  plays_first boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'unchecked'
    CHECK (status IN ('ready','failed','unchecked','not_connected')),
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  episode_id uuid REFERENCES episodes(id) ON DELETE CASCADE,
  provider_id uuid REFERENCES media_providers(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('embed','direct_upload','remote_link')),
  url text,
  storage text CHECK (storage IN ('r2_oracle','bunny')),
  quality text,
  container text,                            -- probed: mp4/mkv/hls/unknown
  status text NOT NULL DEFAULT 'unchecked'
    CHECK (status IN ('ready','broken','processing','unchecked')),
  broken_reason text,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sources_title_idx ON sources(title_id);
CREATE INDEX IF NOT EXISTS sources_status_idx ON sources(status);

CREATE TABLE IF NOT EXISTS tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  episode_id uuid REFERENCES episodes(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('audio','subtitle')),
  language text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  codec text, channels text, origin text, storage text, url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS download_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  episode_id uuid REFERENCES episodes(id) ON DELETE CASCADE,
  quality text NOT NULL,
  url text NOT NULL,
  size_label text, format text,              -- probed format, e.g. mp4
  auto_filled boolean NOT NULL DEFAULT false, -- R2 auto-fill
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- rows / hero
CREATE TABLE IF NOT EXISTS rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  page text NOT NULL DEFAULT 'home' CHECK (page IN ('home','movies','series','animation')),
  row_group text NOT NULL DEFAULT 'genre',   -- personal/top/country/dub/genre
  sort_order int NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  min_titles int NOT NULL DEFAULT 6,
  rule jsonb NOT NULL DEFAULT '{}',          -- auto-placement rule (language/genre/ott/dub/country)
  is_locked boolean NOT NULL DEFAULT false,  -- home page structure lock
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS title_rows (
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  row_id uuid NOT NULL REFERENCES rows(id) ON DELETE CASCADE,
  auto_selected boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (title_id, row_id)
);

CREATE TABLE IF NOT EXISTS hero_slides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page text NOT NULL CHECK (page IN ('home','movies','series','animation')),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page, title_id)
);

-- ---------------------------------------------------------------- requests / search
-- Anonymous title requests (no account): duplicate requests
-- bump request_count instead of creating a second row.
CREATE TABLE IF NOT EXISTS requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  year int, type text, quality text, opinion text, contact text,
  tmdb_id bigint, poster_url text, banner_url text,
  request_count int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','dismissed','fulfilled','in_library')),
  fulfilled_title_id uuid REFERENCES titles(id) ON DELETE SET NULL,
  fulfilled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS requests_status_idx ON requests(status);
CREATE INDEX IF NOT EXISTS requests_tmdb_idx ON requests(tmdb_id);

CREATE TABLE IF NOT EXISTS search_misses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  query text NOT NULL,
  normalized_query text NOT NULL,
  type text, language text,
  search_count int NOT NULL DEFAULT 1,
  last_searched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (normalized_query, type, language)
);

-- Distinct searchers per missed query, HASHED IP only
-- (raw IPs never stored). Requests priority = 3+ people.
CREATE TABLE IF NOT EXISTS search_miss_ips (
  normalized_query text NOT NULL,
  ip_hash text NOT NULL,
  last_searched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (normalized_query, ip_hash)
);

-- ---------------------------------------------------------------- api keys / auto-post
CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,                    -- tmdb/omdb/fanart/tvdb/bunny/r2/cloudflare-stream/mux/oracle/resend/opensubtitles/telegram/sentry/facebook/discord/other
  label text,                                -- unlimited instances: "Bunny Stream One", "Bunny Stream Two", ...
  fields_encrypted jsonb NOT NULL DEFAULT '{}', -- {field: AES-256-GCM ciphertext}, never plain
  masked jsonb NOT NULL DEFAULT '{}',        -- {field: '••••1234'} for UI
  status text NOT NULL DEFAULT 'not_connected'
    CHECK (status IN ('ready','failed','not_connected','unchecked')),
  last_checked_at timestamptz,
  check_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auto_post_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid REFERENCES titles(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('telegram','telegram_admin','facebook','discord')),
  kind text NOT NULL DEFAULT 'new_title',    -- new_title/new_episode/coming_soon/test/alert
  status text NOT NULL CHECK (status IN ('sent','failed','not_connected')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- views
-- Anonymous play counts (Top 10 Bangladesh / Trending / Library
-- plays). No account/profile/guest identity is stored.
CREATE TABLE IF NOT EXISTS views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  episode_id uuid REFERENCES episodes(id) ON DELETE SET NULL,
  country_code text,                         -- BD views drive Top 10 Bangladesh
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS views_title_time_idx ON views(title_id, created_at);
CREATE INDEX IF NOT EXISTS views_time_idx ON views(created_at);
CREATE INDEX IF NOT EXISTS views_country_time_idx
  ON views(country_code, created_at);
CREATE INDEX IF NOT EXISTS views_title_country_idx
  ON views(title_id, country_code);
CREATE INDEX IF NOT EXISTS titles_published_at_idx
  ON titles(published_at DESC);

-- ---------------------------------------------------------------- processing / uploads / backup / audit
CREATE TABLE IF NOT EXISTS uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid REFERENCES titles(id) ON DELETE CASCADE,
  episode_id uuid REFERENCES episodes(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'video',        -- video/audio/subtitle/image
  file_name text, file_size bigint, container text,
  destination text CHECK (destination IN ('r2_oracle','bunny')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','uploading','uploaded','failed')),
  stage text CHECK (stage IN ('pending','fetching','downloading',
    'processing','encoding','ready','failed')),
  download_progress_pct int NOT NULL DEFAULT 0
    CHECK (download_progress_pct BETWEEN 0 AND 100),
  encoding_progress_pct int NOT NULL DEFAULT 0
    CHECK (encoding_progress_pct BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS processing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  episode_id uuid REFERENCES episodes(id) ON DELETE CASCADE,
  upload_id uuid REFERENCES uploads(id) ON DELETE SET NULL,
  step text NOT NULL DEFAULT 'queued'
    CHECK (step IN ('queued','fetching','downloading','processing','encoding','uploading','audio_import','done','failed','paused','cancelled')),
  progress_pct int NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  attempt int NOT NULL DEFAULT 1,            -- max 3 auto-retries, then failed
  queue_position int NOT NULL DEFAULT 0,
  emergency boolean NOT NULL DEFAULT false,  -- process-first
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS processing_step_idx ON processing_jobs(step, queue_position);

CREATE TABLE IF NOT EXISTS backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','failed','restored')),
  storage text NOT NULL DEFAULT 'not_connected', -- private_r2 when connected
  object_key text,
  size_bytes bigint,
  titles_count int,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'content'
    CHECK (category IN ('content','settings','security')),
  action text NOT NULL,
  detail text,
  device text, ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_time_idx ON audit_log(created_at DESC);

-- ---------------------------------------------------------------- settings (admin-editable config)
CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- updated_at triggers
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['admins','titles','episodes',
    'media_providers','sources','rows','requests','api_keys','uploads',
    'processing_jobs','settings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_set_updated_at ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_set_updated_at BEFORE UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- seeds
-- Home rows in locked order. (New on StreamX row removed
-- v1.0.25; personal rows removed with user accounts v1.0.26 —
-- neither is seeded.)
INSERT INTO rows (slug, name, page, row_group, sort_order, min_titles) VALUES
  ('trending-now','Trending Now','home','top',2,6),
  ('top-10-bangladesh','Top 10 Bangladesh','home','top',3,6),
  ('ott-platform','OTT Platform','home','top',4,6),
  ('upcoming','Upcoming','home','top',5,1),
  ('bangla-cinema','Bangla Cinema','home','country',6,6),
  ('kolkata-bangla','Kolkata Bangla','home','country',7,6),
  ('bangla-natok','Bangla Natok','home','country',8,6),
  ('hollywood','Hollywood','home','country',9,6),
  ('bollywood','Bollywood','home','country',10,6),
  ('korean','Korean','home','country',11,6),
  ('turkish','Turkish','home','country',12,6),
  ('pakistani-drama','Pakistani Drama','home','country',13,6),
  ('pakistani-movies','Pakistani Movies','home','country',14,6),
  ('korean-bangla-dub','Korean Bangla Dub','home','dub',15,6),
  ('hollywood-bangla-dub','Hollywood Bangla Dub','home','dub',16,6),
  ('turkish-bangla-dub','Turkish Bangla Dub','home','dub',17,6),
  ('hindi-dub','Hindi Dub','home','dub',18,6),
  ('action','Action','home','genre',19,6),
  ('drama','Drama','home','genre',20,6),
  ('comedy','Comedy','home','genre',21,6),
  ('crime','Crime','home','genre',22,6),
  ('romance','Romance','home','genre',23,6),
  ('family','Family','home','genre',24,6),
  ('horror','Horror','home','genre',25,6),
  ('science-fiction','Science Fiction','home','genre',26,6),
  ('adventure','Adventure','home','genre',27,6),
  ('thriller','Thriller','home','genre',28,6),
  ('fantasy','Fantasy','home','genre',29,6),
  ('documentary','Documentary','home','genre',30,6)
ON CONFLICT (slug) DO NOTHING;

-- Animation is a fully separate section with its own rows;
-- animation titles assign/count here, never in home rows.
-- (New Animation row removed v1.0.25 — not seeded.)
INSERT INTO rows (slug, name, page, row_group, sort_order, min_titles) VALUES
  ('animation-movies','Animation Movies','animation','top',2,6),
  ('animation-series','Animation Series','animation','top',3,6),
  ('bangla-dub-animation','Bangla Dub Animation','animation','dub',4,6),
  ('action-animation','Action Animation','animation','genre',5,6),
  ('comedy-animation','Comedy Animation','animation','genre',6,6),
  ('family-animation','Family Animation','animation','genre',7,6),
  ('hindi-dub-animation','Hindi Dub Animation','animation','dub',8,6),
  ('adventure-animation','Adventure Animation','animation','genre',9,6),
  ('thriller-animation','Thriller Animation','animation','genre',10,6),
  ('fantasy-animation','Fantasy Animation','animation','genre',11,6),
  ('drama-animation','Drama Animation','animation','genre',12,6),
  ('romance-animation','Romance Animation','animation','genre',13,6),
  ('upcoming-animation','Upcoming Animation','animation','top',14,1)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO settings (key, value) VALUES
  ('auto_post', '{"channels": {"telegram": {"enabled": true}, "facebook": {"enabled": true}, "discord": {"enabled": true}, "telegram_admin": {"enabled": true}}, "events": {"new_title": true, "new_episode": true, "coming_soon": true}, "image": "auto", "templates": {"telegram": "🎬 {title} ({year})\n\n⭐ Rating: {rating}\n🎭 Genre: {genres}\n🌐 Language: {language}\n📺 Quality: {quality}\n\n▶️ Watch now: {url}\n\n#StreamX #NewRelease", "facebook": "🎬 New on StreamX: {title} ({year})\n\n⭐ Rating: {rating}   🎭 {genres}\n🌐 Language: {language}   📺 Quality: {quality}\n\n{story}\n\n▶️ Watch now: {url}\n\n#StreamX #NewRelease #WatchOnline", "discord": "**🎬 {title} ({year})**\n⭐ Rating: {rating} • 🎭 {genres}\n🌐 {language} • 📺 {quality}\n\n▶️ Watch now: {url}", "telegram_admin": "⚠️ StreamX admin alert\n\n{message}"}, "private_alerts": {"processing_failed": true, "source_broken": true, "site_down": true, "new_device_login": true, "too_many_attempts": true, "new_request": true}}'),
  ('site', '{"site_name":"StreamX","tagline":"","telegram":"","faviconUrl":null,"logoUrl":null,"wordmarkUrl":null,"watermarkUrl":null,"googleAnalyticsId":null}'),
  ('seo', '{"indexnow_connected":false,"analytics_connected":false,"sitemap_last_regenerated":null}'),
  ('pages', '{"terms":"","privacy":"","dmca":"","help":""}'),
  ('hero', '{"home":true,"movies":true,"series":true,"animation":true}'),
  ('rows_structure', '{"movies_view":"serial","series_view":"serial","search_filters":true}'),
  ('backup', '{"interval_days":7,"keep_copies":4,"last_restore_test":null}'),
  ('security', '{"log_retention_days":30,"session_hours":24}'),
  ('broken_check', '{"repeat":"daily","date":null,"time":null,"auto_check":false,"last_check":null}'),
  ('download', '{"enabled":false,"website":false,"gate":"everyone"}')
ON CONFLICT (key) DO NOTHING;


-- ------------------------------------------------ v1.0.8 upgrade (idempotent)
-- presence_sessions + api_keys unlimited instances (label, provider
-- no longer UNIQUE, existing rows become "... One"). Safe to re-run.
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS label text;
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
DROP INDEX IF EXISTS api_keys_provider_key;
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

COMMIT;


-- ------------------------------------------------ v1.0.9 upgrade (idempotent)
-- titles.part + telegram_admin log channel
-- + template/brand defaults. Same as db/migrations/v1.0.9-api-db.sql.
BEGIN;

ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS part int;

-- auto_post_log: allow the private admin bot channel.
DO $$
DECLARE c record;
BEGIN
  IF to_regclass('public.auto_post_log') IS NOT NULL THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'auto_post_log'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%channel%'
    LOOP
      EXECUTE format('ALTER TABLE auto_post_log DROP CONSTRAINT %I',
        c.conname);
    END LOOP;
    ALTER TABLE auto_post_log ADD CONSTRAINT auto_post_log_channel_check
      CHECK (channel IN ('telegram','telegram_admin','facebook','discord'));
  END IF;
END $$;

-- Template defaults where empty/missing (newlines preserved).
UPDATE settings SET value = value || jsonb_build_object(
  'templates', COALESCE(value->'templates', '{}'::jsonb) || jsonb_build_object(
    'telegram', CASE
      WHEN COALESCE(value->'templates'->>'telegram','') = ''
      THEN E'🎬 {title} ({year})\n\n⭐ Rating: {rating}\n🎭 Genre: {genres}\n🌐 Language: {language}\n📺 Quality: {quality}\n\n▶️ Watch now: {url}\n\n#StreamX #NewRelease'
      ELSE value->'templates'->>'telegram' END,
    'facebook', CASE
      WHEN COALESCE(value->'templates'->>'facebook','') = ''
      THEN E'🎬 New on StreamX: {title} ({year})\n\n⭐ Rating: {rating}   🎭 {genres}\n🌐 Language: {language}   📺 Quality: {quality}\n\n{story}\n\n▶️ Watch now: {url}\n\n#StreamX #NewRelease #WatchOnline'
      ELSE value->'templates'->>'facebook' END,
    'discord', CASE
      WHEN COALESCE(value->'templates'->>'discord','') = ''
      THEN E'**🎬 {title} ({year})**\n⭐ Rating: {rating} • 🎭 {genres}\n🌐 {language} • 📺 {quality}\n\n▶️ Watch now: {url}'
      ELSE value->'templates'->>'discord' END,
    'telegram_admin', CASE
      WHEN COALESCE(value->'templates'->>'telegram_admin','') = ''
      THEN E'⚠️ StreamX admin alert\n\n{message}'
      ELSE value->'templates'->>'telegram_admin' END))
WHERE key = 'auto_post';

-- Brand/GA keys present in the site setting (saved values kept).
INSERT INTO settings (key, value) VALUES
  ('site', ('{"site_name":"StreamX","tagline":"","telegram":"",'
    || '"faviconUrl":null,"logoUrl":null,"wordmarkUrl":null,'
    || '"watermarkUrl":null,"googleAnalyticsId":null}')::jsonb)
ON CONFLICT (key) DO UPDATE SET value =
  ('{"faviconUrl":null,"logoUrl":null,"wordmarkUrl":null,'
  || '"watermarkUrl":null,"googleAnalyticsId":null}')::jsonb
  || settings.value;

COMMIT;

-- ------------------------------------------------ v1.0.20 upgrade (idempotent)
-- Performance indexes only; same as db/migrations/v1.0.20-api-db.sql.
BEGIN;
CREATE INDEX IF NOT EXISTS titles_status_lower_type_published_idx
  ON titles (status, (lower(type)), published_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS sources_episode_status_idx
  ON sources (episode_id, status) WHERE episode_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tracks_title_episode_idx
  ON tracks (title_id, episode_id);
CREATE INDEX IF NOT EXISTS download_links_title_idx
  ON download_links (title_id);
CREATE INDEX IF NOT EXISTS rows_page_enabled_sort_idx
  ON rows (page, enabled, sort_order);
CREATE INDEX IF NOT EXISTS hero_slides_page_sort_idx
  ON hero_slides (page, sort_order);
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX IF NOT EXISTS titles_title_trgm_gin_idx
    ON titles USING gin (title gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS titles_original_title_trgm_gin_idx
    ON titles USING gin (original_title gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS titles_bangla_aliases_trgm_gin_idx
    ON titles USING gin (bangla_aliases gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS titles_slug_trgm_gin_idx
    ON titles USING gin (slug gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable (%); trigram indexes skipped',
    SQLERRM;
END $$;
COMMIT;

-- ------------------------------------------------ v1.0.21 upgrade (idempotent)
-- Same as db/migrations/v1.0.21-api-db.sql.
BEGIN;
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS admins_username_lower_uidx
    ON admins (lower(username));
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'admins_username_lower_uidx skipped: duplicate lower(username) rows exist — merge duplicates, then re-run';
END $$;

-- 2. Hot lookup shapes with no index yet.
CREATE INDEX IF NOT EXISTS login_activity_created_idx
  ON login_activity (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_category_created_idx
  ON audit_log (category, created_at DESC);
CREATE INDEX IF NOT EXISTS processing_jobs_title_created_idx
  ON processing_jobs (title_id, created_at DESC);
CREATE INDEX IF NOT EXISTS uploads_title_created_idx
  ON uploads (title_id, created_at DESC);
CREATE INDEX IF NOT EXISTS requests_status_created_idx
  ON requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS auto_post_log_title_channel_kind_idx
  ON auto_post_log (title_id, channel, kind, status);
CREATE INDEX IF NOT EXISTS titles_trashed_at_idx
  ON titles (trashed_at) WHERE status = 'trash';
COMMIT;

-- ------------------------------------------------ v1.0.30 upgrade (idempotent)
-- Same as db/migrations/v1.0.30-api-db.sql: Library load-wait
-- indexes only.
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
