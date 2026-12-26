-- StreamX v1.0.12 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops/deletes existing data.
--   1. Request heal: old pending/in_library requests whose title
--      has since published flip to fulfilled ("Added") with the
--      title linked, and every requester gets the Added
--      notification once. Upcoming/processing matches become
--      in_library. This is the stored twin of the API read-time
--      heal, so admin and public My Requests read one status.
--   2. views.country_code normalized (trim + upper) so Top 10
--      Bangladesh counts every BD-tagged play honestly.
--   3. Personalized/Upcoming rows show from 1 (locked preview
--      minimum rule); other rows keep the owner-set minimum.
--   4. API-key rows saved as Ready with no credential fields
--      (unreadable after an encryption-key change) become
--      unchecked, so the next admin read re-checks them for real
--      instead of the card claiming Ready while sends fail.
--   5. Legacy Telegram provider spellings normalized to the two
--      bots (telegram_public / telegram_admin).
-- No schema change is needed for the rest of v1.0.12 (auto-post
-- recent/toggle truth, template newlines, private-bot check,
-- OpenSubtitles search/check, backup R2 truth, rows
-- showing/waiting, personalized stability) — those read
-- existing columns/tables.

BEGIN;

-- request_votes may not exist if v1.0.11 was skipped.
CREATE TABLE IF NOT EXISTS request_votes (
  request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, user_id)
);
INSERT INTO request_votes (request_id, user_id)
SELECT id, user_id FROM requests WHERE user_id IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE requests ADD COLUMN IF NOT EXISTS banner_url text;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz;

-- 1. Heal requests (flip + notify once; re-run flips nothing).
WITH matched AS (
  SELECT r.id AS request_id, r.title AS request_title,
         lib.id AS title_id, lib.status AS lib_status
  FROM requests r
  JOIN LATERAL (
    SELECT t.* FROM titles t
    WHERE t.status IN ('published', 'upcoming', 'processing')
      AND ((r.tmdb_id IS NOT NULL AND t.tmdb_id = r.tmdb_id)
        OR (lower(t.title) = lower(r.title)
          AND (r.year IS NULL OR t.release_date IS NULL
            OR extract(year FROM t.release_date)::int = r.year)))
    ORDER BY (t.status = 'published') DESC, t.created_at DESC
    LIMIT 1) lib ON true
  WHERE r.status = 'pending'
     OR (r.status = 'in_library' AND lib.status = 'published')
),
flipped AS (
  UPDATE requests r
  SET status = CASE WHEN m.lib_status = 'published'
                 THEN 'fulfilled' ELSE 'in_library' END,
      fulfilled_title_id = m.title_id,
      fulfilled_at = CASE WHEN m.lib_status = 'published'
                       THEN COALESCE(r.fulfilled_at, now())
                       ELSE r.fulfilled_at END
  FROM matched m
  WHERE r.id = m.request_id
    AND r.status IN ('pending', 'in_library')
  RETURNING r.id, r.title, r.status, r.user_id
)
INSERT INTO notifications (user_id, type, title, body)
SELECT DISTINCT u.user_id, 'request', 'Your request is live',
       f.title || ' is now on StreamX'
FROM flipped f
JOIN LATERAL (
  SELECT user_id FROM request_votes WHERE request_id = f.id
  UNION
  SELECT user_id FROM requests
  WHERE id = f.id AND user_id IS NOT NULL
) u ON true
WHERE f.status = 'fulfilled' AND u.user_id IS NOT NULL;

-- request_count = real voter count (never below 1).
UPDATE requests r SET request_count = GREATEST(
  (SELECT count(*) FROM request_votes v WHERE v.request_id = r.id), 1);

-- 2. Country codes: ' bd ' / 'bd' count as BD.
UPDATE views
SET country_code = upper(trim(country_code))
WHERE country_code IS NOT NULL
  AND country_code <> upper(trim(country_code));

-- 3. Preview minimum rule for personal/Upcoming rows.
UPDATE rows SET min_titles = 1
WHERE slug IN ('for-you', 'continue-watching',
               'because-you-watched', 'upcoming',
               'upcoming-animation', 'animation-upcoming')
  AND min_titles > 1;

-- 4. Ready with no fields cannot be Ready.
UPDATE api_keys
SET status = 'unchecked',
    check_note = 'Saved credential fields are missing or unreadable — open this card and save the key again',
    last_checked_at = NULL
WHERE status = 'ready' AND fields_encrypted = '{}'::jsonb;

-- 5. Telegram spellings -> the two bots. (A generic row whose
-- fields say chatId-only/private is moved by the API heal,
-- which can read the encrypted fields; SQL cannot.)
UPDATE api_keys SET provider = 'telegram_admin'
WHERE provider IN ('telegram-admin', 'telegram_private',
                   'telegram-private', 'telegram_alerts',
                   'telegram-alerts');
UPDATE api_keys SET provider = 'telegram_public'
WHERE provider IN ('telegram-public', 'telegram_bot',
                   'telegram-bot');

CREATE INDEX IF NOT EXISTS views_country_time_idx
  ON views (country_code, created_at);
CREATE INDEX IF NOT EXISTS views_title_country_idx
  ON views (title_id, country_code);
CREATE INDEX IF NOT EXISTS watch_history_profile_time_idx
  ON watch_history (profile_id, watched_at DESC);
CREATE INDEX IF NOT EXISTS requests_status_idx
  ON requests (status);
CREATE INDEX IF NOT EXISTS requests_tmdb_idx
  ON requests (tmdb_id);

COMMIT;
