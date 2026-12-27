-- StreamX v1.0.20 API/DB migration (idempotent: safe to run twice).
-- Performance only: indexes for the hot public/admin query shapes.
-- No table/column/data change, so the API works before and after
-- this runs; run it once in the Supabase SQL editor.

-- 1. Catalog/home filter is lower(type) (computed rows, catalog,
--    search) — the plain (status,type,published_at) index cannot
--    serve an expression predicate, so index the expression.
CREATE INDEX IF NOT EXISTS titles_status_lower_type_published_idx
  ON titles (status, (lower(type)), published_at DESC NULLS LAST);

-- 2. Episode-source EXISTS checks (detail episodes_ready, Library
--    ready count, playable) probe sources by episode_id; only
--    (title_id, episode_id, status) existed, which cannot answer
--    an episode-only lookup.
CREATE INDEX IF NOT EXISTS sources_episode_status_idx
  ON sources (episode_id, status) WHERE episode_id IS NOT NULL;

-- 3. FK lookups with no index (seq scan per call as tables grow):
--    comment list/count per title, subtitle/download tracks per
--    title, profiles per user (every signed-in request), sessions
--    per user, notifications per user newest-first.
DO $$
BEGIN
  IF to_regclass('public.comments') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS comments_title_status_created_idx ON comments (title_id, status, created_at DESC)$q$;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS tracks_title_episode_idx
  ON tracks (title_id, episode_id);
CREATE INDEX IF NOT EXISTS download_links_title_idx
  ON download_links (title_id);
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS profiles_user_idx ON profiles (user_id)$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.user_sessions') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id)$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC)$q$;
  END IF;
END $$;

-- 4. Row/hero definitions are read on every Home/catalog request
--    filtered by page (+enabled) ordered by sort_order.
CREATE INDEX IF NOT EXISTS rows_page_enabled_sort_idx
  ON rows (page, enabled, sort_order);
CREATE INDEX IF NOT EXISTS hero_slides_page_sort_idx
  ON hero_slides (page, sort_order);

-- 5. Public + admin search is ILIKE '%term%' over title /
--    original_title / bangla_aliases / sx_id / slug. A btree
--    cannot serve a leading-% pattern; pg_trgm GIN can. Guarded:
--    if the extension cannot be created (permissions), the rest
--    of this migration still applies and search keeps working
--    via seq scan (fine at the current catalog size).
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
