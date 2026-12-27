-- StreamX v1.0.21 API/DB migration (idempotent: safe to run twice).
-- Security/speed hardening from the API audit. No data is deleted:
-- the case-insensitive unique indexes are skipped with a NOTICE
-- when duplicate rows already exist (merge them manually, re-run).

-- 1. Login looks users/admins up case-insensitively; without a
--    lower() unique index, "A@x" and "a@x" can both register and
--    login becomes ambiguous.
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $q$CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uidx ON users (lower(email)) WHERE email IS NOT NULL$q$;
  END IF;
END $$;
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS admins_username_lower_uidx
    ON admins (lower(username));
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'admins_username_lower_uidx skipped: duplicate lower(username) rows exist — merge duplicates, then re-run';
END $$;

-- 2. Hot lookup shapes with no index yet.
DO $$
BEGIN
  IF to_regclass('public.comments') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS comments_user_created_idx ON comments (user_id, created_at DESC)$q$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.coin_transactions') IS NOT NULL THEN
    EXECUTE $q$CREATE INDEX IF NOT EXISTS coin_tx_user_reason_created_idx ON coin_transactions (user_id, reason, created_at DESC)$q$;
  END IF;
END $$;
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
