-- StreamX v1.0.9 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops or deletes existing data.
--   1. titles.part — collection part number (Library/Add Content).
--   2. profiles.preferences — profile color/preferences/playback
--      settings (jsonb). API falls back to settings table until
--      this runs, so nothing breaks before the migration.
--   3. auto_post_log channel 'telegram_admin' — private admin bot
--      alerts log separately from public Telegram posts.
--   4. Best-design auto-post template defaults (Telegram/Facebook/
--      Discord) filled ONLY where the saved template is empty —
--      an owner's own template is never overwritten.
--   5. Site brand/GA setting keys exist (favicon/logo/wordmark/
--      watermark/googleAnalyticsId) without wiping saved values.
-- New providers (telegram-admin, google-analytics) need no schema
-- change — provider is free text, catalog lives in the API.

BEGIN;

ALTER TABLE IF EXISTS titles ADD COLUMN IF NOT EXISTS part int;
ALTER TABLE IF EXISTS profiles ADD COLUMN IF NOT EXISTS preferences
  jsonb NOT NULL DEFAULT '{}';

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
