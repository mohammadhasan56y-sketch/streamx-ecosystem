-- StreamX v1.0.11 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops existing data.
--   1. requests.banner_url + fulfilled_at: request poster/banner
--      metadata and the Added moment are saved with the request.
--   2. request_votes: every requester of a title (duplicate
--      requests add a voter instead of losing that user), so
--      publish notifies everyone who asked. Backfilled from the
--      original requests.user_id.
--   3. Legacy Telegram provider spellings normalized to the two
--      bots (telegram_public / telegram_admin) — the API also
--      heals these on read, this makes the stored value match.
--   4. Indexes for Top 10 Bangladesh (views by country),
--      personalized rows (watch history by profile), request
--      badge counts and the New row (published_at).
-- No schema change is needed for the rest of v1.0.11 (Telegram/
-- Sentry/R2 auto-check + heal, OpenSubtitles search, computed
-- rows, personalized endpoint, comment under-review response,
-- sitemap/robots/structured data) — those read existing
-- columns/tables.

BEGIN;

ALTER TABLE requests ADD COLUMN IF NOT EXISTS banner_url text;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz;

CREATE TABLE IF NOT EXISTS request_votes (
  request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, user_id)
);

INSERT INTO request_votes (request_id, user_id)
SELECT id, user_id FROM requests WHERE user_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- request_count = real voter count (never below 1).
UPDATE requests r SET request_count = GREATEST(
  (SELECT count(*) FROM request_votes v WHERE v.request_id = r.id), 1);

-- Legacy Telegram spellings -> the two bots. A generic row whose
-- fields say private/admin (or that carries chatId without a
-- channel) is the admin bot; the rest are the public bot.
UPDATE api_keys SET provider = 'telegram_admin'
WHERE provider IN ('telegram-admin', 'telegram_private',
                   'telegram-private', 'telegram_alerts',
                   'telegram-alerts');
UPDATE api_keys SET provider = 'telegram_public'
WHERE provider IN ('telegram', 'telegram-public', 'telegram_bot',
                   'telegram-bot');

CREATE INDEX IF NOT EXISTS views_country_time_idx
  ON views(country_code, created_at);
CREATE INDEX IF NOT EXISTS views_title_country_idx
  ON views(title_id, country_code);
CREATE INDEX IF NOT EXISTS watch_history_profile_time_idx
  ON watch_history(profile_id, watched_at DESC);
CREATE INDEX IF NOT EXISTS requests_status_idx
  ON requests(status);
CREATE INDEX IF NOT EXISTS requests_tmdb_idx
  ON requests(tmdb_id);
CREATE INDEX IF NOT EXISTS titles_published_at_idx
  ON titles(published_at DESC);

COMMIT;
