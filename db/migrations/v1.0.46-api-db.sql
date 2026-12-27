-- v1.0.46: API/DB বাড়তি clean + notification 42P01 fix.
-- Idempotent, safe to run twice, safe AFTER v1.0.26 already ran.
-- No title/episode/source/admin data touched.
--
-- Root cause of "42P01 relation notifications does not exist":
-- the combined SQL re-ran v1.0.19/20/22 statements (ALTER/CREATE
-- INDEX/DELETE on notifications, comments, profiles, ...) after
-- v1.0.26 had already DROPped those user-system tables. Those
-- legacy statements are now guarded with to_regclass checks in
-- their migration files, and this file only drops what is extra.

-- Extra user-system tables (removed v1.0.26; drop again if any
-- old copy still exists in the live database).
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

-- Dead settings from removed systems (guest mode). Brand keys in
-- the 'site' json are cleaned by the admin save path, not here,
-- so a saved Telegram/GA value is never wiped by this file.
DELETE FROM settings WHERE key IN ('guest', 'guest_mode');
