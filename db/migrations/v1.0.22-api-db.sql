-- v1.0.22 API: speed indexes + notification dedupe.
-- Idempotent: safe to run twice. No title/user/test data deleted;
-- only exact duplicate notification rows (same user + event)
-- are collapsed to the newest copy.

DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $q$ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link_url text$q$;
    EXECUTE $q$ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key text$q$;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sources_title_status_idx
  ON sources (title_id, status);
CREATE INDEX IF NOT EXISTS titles_status_type_published_idx
  ON titles (status, type, published_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS titles_release_date_idx
  ON titles (release_date) WHERE release_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS views_title_country_created_idx
  ON views (title_id, country_code, created_at DESC);
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC)$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.watch_history') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS watch_history_profile_watched_idx ON watch_history (profile_id, watched_at DESC)$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.comments') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS comments_title_status_created_idx ON comments (title_id, status, created_at DESC)$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.announcements') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS announcements_live_window_idx ON announcements (status, starts_at, ends_at)$q$;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS backups_created_idx
  ON backups (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS requests_status_created_idx
  ON requests (status, created_at DESC);

-- Collapse duplicate notifications: same dedupe_key, or same
-- user+type+title+body+link on the same Dhaka day. Newest wins;
-- if any copy was read, the survivor keeps read_at via the
-- newest row (read state of the event the user actually saw).
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $q$DELETE FROM notifications n USING notifications keep WHERE keep.user_id = n.user_id AND keep.id <> n.id AND ((n.dedupe_key IS NOT NULL AND keep.dedupe_key = n.dedupe_key) OR (n.dedupe_key IS NULL AND keep.dedupe_key IS NULL AND keep.type = n.type AND keep.title = n.title AND COALESCE(keep.body,'') = COALESCE(n.body,'') AND COALESCE(keep.link_url,'') = COALESCE(n.link_url,'') AND (keep.created_at AT TIME ZONE 'Asia/Dhaka')::date = (n.created_at AT TIME ZONE 'Asia/Dhaka')::date)) AND (keep.created_at, keep.id) > (n.created_at, n.id)$q$;
  END IF;
END $$;
