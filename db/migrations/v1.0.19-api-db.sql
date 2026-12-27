-- StreamX v1.0.19 API/DB migration (idempotent: safe to run twice).
-- Row ranking needs no schema change (computed in the API);
-- this migration heals drift and adds moderation record history.

-- 1. Notifications (dropped v1.0.26; guarded so re-running the
-- combined SQL after v1.0.26 never hits 42P01 relation missing).
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $q$ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link_url text$q$;
    EXECUTE $q$ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key text$q$;
    EXECUTE $q$CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_key ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL$q$;
  END IF;
END $$;

-- 2. TMDB ids are unique per media-type family, not globally:
--    movie 1429 and TV 1429 are different titles.
DROP INDEX IF EXISTS titles_tmdb_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS titles_tmdb_family_key
  ON titles (tmdb_id,
    (CASE WHEN type IN ('series','animation_series')
          THEN 'tv' ELSE 'movie' END))
  WHERE tmdb_id IS NOT NULL;

-- 3. Passkeys user FK (orphan rows removed first; passkey
--    sign-in is disabled in the API, rows are inert).
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $q$DELETE FROM passkeys WHERE user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = passkeys.user_id)$q$;
  END IF;
END $$;

-- 4. Moderation records: dismiss/reject/delete deletes the
--    request/comment row; history lives here for Record search
--    (date/name/email). Legacy dismissed/rejected/deleted rows
--    are backfilled, then deleted.
CREATE TABLE IF NOT EXISTS moderation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('request','comment')),
  entity_id uuid,
  status text NOT NULL,
  title text,
  text text,
  user_id uuid,
  user_name text,
  user_email text,
  title_id uuid,
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moderation_records_kind_date_idx
  ON moderation_records(kind, decided_at DESC);
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS moderation_records_email_idx ON moderation_records(lower(user_email))$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $q$INSERT INTO moderation_records (kind,entity_id,status,title,user_id,user_name,user_email,created_at) SELECT 'request', r.id, 'dismissed', r.title, r.user_id, u.name, u.email, r.created_at FROM requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.status = 'dismissed' AND NOT EXISTS (SELECT 1 FROM moderation_records m WHERE m.entity_id = r.id AND m.kind = 'request')$q$;
    EXECUTE $q$DELETE FROM requests WHERE status = 'dismissed'$q$;
    EXECUTE $q$INSERT INTO moderation_records (kind,entity_id,status,title,text,user_id,user_name,user_email,title_id,created_at) SELECT 'comment', c.id, c.status, t.title, c.body, c.user_id, u.name, u.email, c.title_id, c.created_at FROM comments c JOIN users u ON u.id = c.user_id JOIN titles t ON t.id = c.title_id WHERE c.status IN ('rejected','deleted') AND NOT EXISTS (SELECT 1 FROM moderation_records m WHERE m.entity_id = c.id AND m.kind = 'comment')$q$;
    EXECUTE $q$DELETE FROM comments WHERE status IN ('rejected','deleted')$q$;
  END IF;
END $$;

-- 5. Missing accurate genre/animation rows (auto genre rows
--    must exist for Thriller/Fantasy/Documentary titles, and
--    the animation page needs its dub/genre/upcoming rows).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name='rows' AND column_name='is_personal') THEN
    INSERT INTO rows (slug, name, page, row_group, sort_order, min_titles, is_personal) VALUES
      ('thriller','Thriller','home','genre',28,6,false),
      ('fantasy','Fantasy','home','genre',29,6,false),
      ('documentary','Documentary','home','genre',30,6,false),
      ('hindi-dub-animation','Hindi Dub Animation','animation','dub',8,6,false),
      ('adventure-animation','Adventure Animation','animation','genre',9,6,false),
      ('thriller-animation','Thriller Animation','animation','genre',10,6,false),
      ('fantasy-animation','Fantasy Animation','animation','genre',11,6,false),
      ('drama-animation','Drama Animation','animation','genre',12,6,false),
      ('romance-animation','Romance Animation','animation','genre',13,6,false),
      ('upcoming-animation','Upcoming Animation','animation','top',14,1,false)
    ON CONFLICT (slug) DO NOTHING;
  ELSE
    INSERT INTO rows (slug, name, page, row_group, sort_order, min_titles) VALUES
      ('thriller','Thriller','home','genre',28,6),
      ('fantasy','Fantasy','home','genre',29,6),
      ('documentary','Documentary','home','genre',30,6),
      ('hindi-dub-animation','Hindi Dub Animation','animation','dub',8,6),
      ('adventure-animation','Adventure Animation','animation','genre',9,6),
      ('thriller-animation','Thriller Animation','animation','genre',10,6),
      ('fantasy-animation','Fantasy Animation','animation','genre',11,6),
      ('drama-animation','Drama Animation','animation','genre',12,6),
      ('romance-animation','Romance Animation','animation','genre',13,6),
      ('upcoming-animation','Upcoming Animation','animation','top',14,1)
    ON CONFLICT (slug) DO NOTHING;
  END IF;
END $$;

-- 6. Guest mode removed with user system (v1.0.26).

-- 7. Telegram owner-exact templates: replace the legacy
--    summary-style saved template (rating/story/Watch now/
--    hashtags) and add the series NEW EPISODE template.
--    Custom templates without legacy markers are kept.
UPDATE settings
SET value = jsonb_set(
  jsonb_set(value, '{templates,telegram}',
    to_jsonb((E'{title} ({year})\n━━━━━━━━━━━━━━━━\n⏱️ {runtime}  •  🏷 {age}\n🎭 {genres}\n🔊 {audio}\n💿 {qualities}')::text)),
  '{templates,telegram_series}',
  to_jsonb((E'{title} ({year})\n📺 NEW EPISODE\n━━━━━━━━━━━━━━━━\n🆕 {episode}\n📼 {season_line}\n🏷 {age}\n🎭 {genres}\n🔊 {audio}\n💿 {qualities}')::text))
WHERE key = 'auto_post'
  AND (value->'templates'->>'telegram') ~ '(\{story\}|Rating:|Watch now|#StreamX)';

-- 8. Search indexes for record/request/comment lookups.
CREATE INDEX IF NOT EXISTS requests_created_idx
  ON requests(created_at DESC);
DO $$
BEGIN
  IF to_regclass('public.comments') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS comments_created_idx ON comments(created_at DESC)$q$;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS recovery_codes_admin_idx
  ON recovery_codes(admin_id, used_at);
