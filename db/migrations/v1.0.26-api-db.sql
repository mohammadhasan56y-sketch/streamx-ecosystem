-- StreamX v1.0.26 API/DB migration (idempotent: safe to run twice).
--
-- Owner decision: user authentication is REMOVED completely.
-- No login/signup/coin/profile/history/notification/comment/
-- premium/ads/announcement/app user system. The public site is
-- anonymous; only the admin panel authenticates (admin tables,
-- sessions, passkeys, recovery codes and IP bans stay).
--
-- WARNING — DESTRUCTIVE: this permanently DROPS the user-system
-- tables and all data in them (users, profiles, user/guest
-- sessions, premium, coin, payments, referrals, comments,
-- notifications, announcements, ads, watch history/progress,
-- My List, likes, reminders, adult grants, request votes,
-- app events). Take a backup first if any of it must be kept.
--
-- Kept: titles/episodes/sources/tracks/download_links, rows/
-- hero, anonymous requests (request_count kept, user_id
-- dropped), request moderation records, views rows (identity
-- columns dropped, play counts kept), presence, media
-- providers, API keys, auto-post log, backups, audit/login
-- activity (admin only), settings (obsolete keys deleted).
-- Manual-Adult titles stay in the catalog but hero is forced
-- off and their hero slides are removed (public API hides
-- them entirely; there is no grant/profile toggle any more).

BEGIN;

-- ---------------------------------------------------------- rows
-- Personal rows (For You / Continue Watching / Because You
-- Watched) go with user accounts; New-row slugs from v1.0.25
-- are cleaned again for DBs that skipped that migration.
DELETE FROM title_rows
WHERE row_id IN (
  SELECT id FROM rows
  WHERE slug IN ('for-you', 'continue-watching',
                 'because-you-watched', 'new-on-streamx',
                 'new-animation', 'animation-new-on-streamx')
     OR slug LIKE '%-new-on-streamx'
);
DELETE FROM rows
WHERE slug IN ('for-you', 'continue-watching',
               'because-you-watched', 'new-on-streamx',
               'new-animation', 'animation-new-on-streamx')
   OR slug LIKE '%-new-on-streamx';

-- ---------------------------------------------------------- adult / hero
UPDATE titles SET hero = false WHERE adult = true AND hero = true;
DELETE FROM hero_slides
WHERE title_id IN (SELECT id FROM titles WHERE adult = true);

-- ---------------------------------------------------------- records / logs
-- Comment moderation records go; request records stay.
DO $$
BEGIN
  IF to_regclass('public.moderation_records') IS NOT NULL THEN
    DELETE FROM moderation_records WHERE kind = 'comment';
  END IF;
  IF to_regclass('public.login_activity') IS NOT NULL THEN
    DELETE FROM login_activity WHERE actor_type = 'user';
  END IF;
  IF to_regclass('public.audit_log') IS NOT NULL THEN
    -- Old IP-ban/user actions were audited as 'users'; they are
    -- security actions now. History is kept, recategorised.
    UPDATE audit_log SET category = 'security'
    WHERE category = 'users';
  END IF;
  IF to_regclass('public.passkeys') IS NOT NULL THEN
    -- User passkeys (no admin) go; admin passkeys stay.
    DELETE FROM passkeys WHERE admin_id IS NULL;
  END IF;
END $$;

-- ---------------------------------------------------------- settings
DELETE FROM settings
WHERE key IN ('coin', 'referral', 'guest', 'premium', 'ads',
              'announcement_rotation', 'comments', 'app')
   OR key LIKE 'password_reset:%'
   OR key LIKE 'delete_code:%'
   OR key LIKE 'email_verify:%'
   OR key LIKE 'profile_prefs:%';
-- Download setting: website-only, open to everyone (the
-- premium/signed-in/app gate no longer exists). The owner's
-- on/off choice is preserved.
UPDATE settings SET value =
  (value - 'app' - 'who' - 'expiry')
  || jsonb_build_object(
       'gate', 'everyone',
       'website', CASE WHEN value->>'website' IN ('true','false')
                       THEN (value->>'website')::boolean
                       WHEN value->>'enabled' IN ('true','false')
                       THEN (value->>'enabled')::boolean
                       ELSE false END,
       'enabled', CASE WHEN value->>'website' IN ('true','false')
                       THEN (value->>'website')::boolean
                       WHEN value->>'enabled' IN ('true','false')
                       THEN (value->>'enabled')::boolean
                       ELSE false END)
WHERE key = 'download';

-- ---------------------------------------------------------- retained tables: drop user columns
ALTER TABLE IF EXISTS requests DROP COLUMN IF EXISTS user_id;
ALTER TABLE IF EXISTS views DROP COLUMN IF EXISTS user_id;
ALTER TABLE IF EXISTS views DROP COLUMN IF EXISTS profile_id;
ALTER TABLE IF EXISTS views DROP COLUMN IF EXISTS guest_key;
ALTER TABLE IF EXISTS presence_sessions DROP COLUMN IF EXISTS user_id;
ALTER TABLE IF EXISTS presence_sessions DROP COLUMN IF EXISTS is_guest;
ALTER TABLE IF EXISTS passkeys DROP COLUMN IF EXISTS user_id;
ALTER TABLE IF EXISTS moderation_records DROP COLUMN IF EXISTS user_id;
ALTER TABLE IF EXISTS moderation_records DROP COLUMN IF EXISTS user_name;
ALTER TABLE IF EXISTS moderation_records DROP COLUMN IF EXISTS user_email;
ALTER TABLE IF EXISTS rows DROP COLUMN IF EXISTS is_personal;
ALTER TABLE IF EXISTS backups DROP COLUMN IF EXISTS users_count;
DROP INDEX IF EXISTS moderation_records_email_idx;

-- ---------------------------------------------------------- drop user-system tables
DROP TABLE IF EXISTS request_votes CASCADE;
DROP TABLE IF EXISTS comments CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;
DROP TABLE IF EXISTS adult_grants CASCADE;
DROP TABLE IF EXISTS watch_history CASCADE;
DROP TABLE IF EXISTS watch_progress CASCADE;
DROP TABLE IF EXISTS my_list CASCADE;
DROP TABLE IF EXISTS likes CASCADE;
DROP TABLE IF EXISTS reminders CASCADE;
DROP TABLE IF EXISTS premium_subscriptions CASCADE;
DROP TABLE IF EXISTS payments CASCADE;
DROP TABLE IF EXISTS coin_transactions CASCADE;
DROP TABLE IF EXISTS coin_wallets CASCADE;
DROP TABLE IF EXISTS referrals CASCADE;
DROP TABLE IF EXISTS premium_plans CASCADE;
DROP TABLE IF EXISTS announcements CASCADE;
DROP TABLE IF EXISTS ad_events CASCADE;
DROP TABLE IF EXISTS ad_placements CASCADE;
DROP TABLE IF EXISTS user_sessions CASCADE;
DROP TABLE IF EXISTS guest_sessions CASCADE;
DROP TABLE IF EXISTS profiles CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS app_events CASCADE;

-- ---------------------------------------------------------- constraints: admin/request only
DO $$
DECLARE c record;
BEGIN
  IF to_regclass('public.login_activity') IS NOT NULL THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'login_activity'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%actor_type%'
    LOOP
      EXECUTE format('ALTER TABLE login_activity DROP CONSTRAINT %I',
        c.conname);
    END LOOP;
    ALTER TABLE login_activity
      ADD CONSTRAINT login_activity_actor_type_check
      CHECK (actor_type IN ('admin'));
  END IF;
  IF to_regclass('public.moderation_records') IS NOT NULL THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'moderation_records'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%kind%'
    LOOP
      EXECUTE format(
        'ALTER TABLE moderation_records DROP CONSTRAINT %I',
        c.conname);
    END LOOP;
    ALTER TABLE moderation_records
      ADD CONSTRAINT moderation_records_kind_check
      CHECK (kind IN ('request'));
  END IF;
  IF to_regclass('public.audit_log') IS NOT NULL THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'audit_log'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%category%'
    LOOP
      EXECUTE format('ALTER TABLE audit_log DROP CONSTRAINT %I',
        c.conname);
    END LOOP;
    ALTER TABLE audit_log
      ADD CONSTRAINT audit_log_category_check
      CHECK (category IN ('content','settings','security'));
  END IF;
  IF to_regclass('public.passkeys') IS NOT NULL THEN
    ALTER TABLE passkeys ALTER COLUMN admin_id SET NOT NULL;
  END IF;
END $$;

ALTER TABLE requests ADD COLUMN IF NOT EXISTS contact text;
COMMIT;
