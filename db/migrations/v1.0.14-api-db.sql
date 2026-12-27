-- StreamX v1.0.14 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops/deletes existing data.
-- No schema change is needed for v1.0.14 (mobile navigation,
-- watermark, login poster wall from TMDB trending + Bangla/Hindi,
-- stable ad/announcement slides, guest sign-in popup after the
-- 3 ad-free days) — those read existing columns/tables.
-- One index only: the guest ad-free clock lookup by guest_key
-- runs on every ads-config request.

BEGIN;

CREATE INDEX IF NOT EXISTS guest_sessions_guest_key_idx
  ON guest_sessions (guest_key);

COMMIT;
