-- StreamX v1.0.16 — run once in Supabase SQL Editor (idempotent).
-- Includes the full v1.0.15 migration first, so running only
-- this file is enough even if v1.0.15 SQL was skipped.

-- StreamX v1.0.15 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run.
-- Rows main blocker fix: country/genre/dub row eligibility is
-- computed from title metadata in the API; this migration seeds
-- the missing Animation rows, normalizes legacy metadata
-- (TMDB TV genres, country codes, certifications) so old titles
-- fill their rows too, backfills Trash stamps, and adds the
-- indexes the row/publish/coin queries need.
-- NOTE: Trash titles older than 30 days are permanently
-- deleted (locked 30-day restore rule).

BEGIN;

-- 1. Missing Animation rows (locked preview ANIM_ROWS: Hindi
--    Dub Animation, Adventure Animation, Upcoming Animation).
INSERT INTO rows (slug, name, page, row_group, sort_order,
  min_titles, is_personal) VALUES
  ('hindi-dub-animation','Hindi Dub Animation','animation','dub',8,6,false),
  ('adventure-animation','Adventure Animation','animation','genre',9,6,false),
  ('upcoming-animation','Upcoming Animation','animation','top',10,1,false)
ON CONFLICT (slug) DO UPDATE SET page='animation';

-- 2. Legacy genre normalization (TMDB TV genres -> row genres).
UPDATE titles SET genres = (
  SELECT COALESCE(jsonb_agg(DISTINCT mapped), '[]'::jsonb)
  FROM (
    SELECT CASE lower(g)
      WHEN 'sci-fi & fantasy' THEN 'Science Fiction'
      WHEN 'sci-fi' THEN 'Science Fiction'
      WHEN 'action & adventure' THEN 'Action'
      WHEN 'war & politics' THEN 'Drama'
      WHEN 'kids' THEN 'Family'
      WHEN 'mystery' THEN 'Crime'
      WHEN 'history' THEN 'Drama'
      WHEN 'music' THEN 'Drama'
      WHEN 'western' THEN 'Adventure'
      ELSE g END AS mapped
    FROM jsonb_array_elements_text(genres) AS g
    UNION ALL
    SELECT 'Adventure' FROM jsonb_array_elements_text(genres) AS g
    WHERE lower(g) = 'action & adventure'
  ) s
)
WHERE genres @> '["Sci-Fi & Fantasy"]'::jsonb
   OR genres @> '["Action & Adventure"]'::jsonb
   OR genres @> '["War & Politics"]'::jsonb
   OR genres @> '["Kids"]'::jsonb
   OR genres @> '["Mystery"]'::jsonb
   OR genres @> '["Sci-Fi"]'::jsonb;

-- 3. Legacy country codes -> canonical names (Italy, not IT).
UPDATE titles SET country = CASE upper(trim(country))
    WHEN 'IT' THEN 'Italy' WHEN 'US' THEN 'United States'
    WHEN 'USA' THEN 'United States'
    WHEN 'GB' THEN 'United Kingdom' WHEN 'UK' THEN 'United Kingdom'
    WHEN 'BD' THEN 'Bangladesh' WHEN 'IN' THEN 'India'
    WHEN 'PK' THEN 'Pakistan' WHEN 'KR' THEN 'South Korea'
    WHEN 'TR' THEN 'Turkey' WHEN 'JP' THEN 'Japan'
    WHEN 'CN' THEN 'China' WHEN 'FR' THEN 'France'
    WHEN 'ES' THEN 'Spain' WHEN 'DE' THEN 'Germany'
    WHEN 'CA' THEN 'Canada' WHEN 'AU' THEN 'Australia'
    WHEN 'NZ' THEN 'New Zealand' WHEN 'IE' THEN 'Ireland'
    WHEN 'TH' THEN 'Thailand' WHEN 'ID' THEN 'Indonesia'
    WHEN 'MY' THEN 'Malaysia' WHEN 'PH' THEN 'Philippines'
    WHEN 'NP' THEN 'Nepal' WHEN 'LK' THEN 'Sri Lanka'
    WHEN 'EG' THEN 'Egypt' WHEN 'BR' THEN 'Brazil'
    WHEN 'MX' THEN 'Mexico' WHEN 'RU' THEN 'Russia'
    WHEN 'IR' THEN 'Iran' WHEN 'AE' THEN 'United Arab Emirates'
    ELSE country END
WHERE upper(trim(COALESCE(country,''))) IN
  ('IT','US','USA','GB','UK','BD','IN','PK','KR','TR','JP','CN',
   'FR','ES','DE','CA','AU','NZ','IE','TH','ID','MY','PH','NP',
   'LK','EG','BR','MX','RU','IR','AE');

-- 4. Legacy certifications -> 7+/13+/16+/18+ contract.
UPDATE titles SET age_rating = CASE upper(trim(age_rating))
    WHEN 'G' THEN '7+' WHEN 'PG' THEN '7+' WHEN 'U' THEN '7+'
    WHEN 'TV-Y' THEN '7+' WHEN 'TV-Y7' THEN '7+'
    WHEN 'TV-G' THEN '7+' WHEN 'TV-PG' THEN '7+'
    WHEN 'PG-13' THEN '13+' WHEN 'TV-14' THEN '13+'
    WHEN 'UA' THEN '13+' WHEN '12' THEN '13+' WHEN '12A' THEN '13+'
    WHEN '15' THEN '16+' WHEN '16' THEN '16+'
    WHEN 'R' THEN '18+' WHEN 'NC-17' THEN '18+'
    WHEN 'TV-MA' THEN '18+' WHEN 'A' THEN '18+'
    WHEN '18' THEN '18+'
    ELSE age_rating END
WHERE age_rating IS NOT NULL
  AND age_rating NOT IN ('7+','13+','16+','18+');

-- 5. Trash truth: backfill missing stamps, purge past 30 days.
UPDATE titles SET trashed_at = updated_at
WHERE status = 'trash' AND trashed_at IS NULL;
DELETE FROM titles
WHERE status = 'trash' AND trashed_at IS NOT NULL
  AND trashed_at < now() - interval '30 days';

-- 6. Indexes for row eligibility / publish / coin / badges.
CREATE INDEX IF NOT EXISTS titles_status_type_published_idx
  ON titles (status, type, published_at DESC);
CREATE INDEX IF NOT EXISTS sources_title_episode_status_idx
  ON sources (title_id, episode_id, status);
CREATE INDEX IF NOT EXISTS views_title_created_idx
  ON views (title_id, created_at DESC);
CREATE INDEX IF NOT EXISTS views_country_idx
  ON views (country_code);
CREATE INDEX IF NOT EXISTS coin_tx_user_reason_created_idx
  ON coin_transactions (user_id, reason, created_at DESC);
CREATE INDEX IF NOT EXISTS title_rows_row_idx
  ON title_rows (row_id);
CREATE INDEX IF NOT EXISTS episodes_title_status_idx
  ON episodes (title_id, status);

-- 7. Announcement type (Notice/Update/Maintenance/Offer/New).
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS
  type text NOT NULL DEFAULT 'notice';

COMMIT;

-- v1.0.16: slug heal — a title corrected after a wrong TMDB
-- match kept the old slug (live: Attack on Titan at
-- /series/25th-hour-sx1066). Rebuild slug from the current
-- title; canonical URL is slug+SXID so no collision risk.
BEGIN;
UPDATE titles SET slug = trim(both '-' from
  regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g'))
WHERE slug IS DISTINCT FROM trim(both '-' from
  regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g'))
  AND trim(both '-' from
    regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g')) <> '';
COMMIT;
