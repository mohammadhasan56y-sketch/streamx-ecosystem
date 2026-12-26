# StreamX fresh database

`fresh-database.sql` — the complete fresh schema for admin + public
(27 tables; no user accounts — the public site is anonymous and
only the admin panel authenticates). Run it once on an **empty**
Postgres database (Supabase SQL Editor → paste → Run, or
`psql "$DATABASE_URL" -f fresh-database.sql`).

- Safe to re-run: `CREATE ... IF NOT EXISTS` + seed `ON CONFLICT DO NOTHING`.
  It never drops or deletes data.
- Seeds only: home/animation rows and default settings.
- No sample titles or numbers. No secrets.
- Existing databases: run `migrations/v1.0.26-api-db.sql` instead.
  It permanently drops the removed user-system tables (users,
  profiles, sessions, premium/coin, comments, notifications,
  announcements, ads, history/My List, app events) — back up first.
- First admin is created through the API: `POST /v1/auth/setup`
  (works only while no admin exists), then `POST /v1/auth/login`.
- API keys saved in Admin are AES-256-GCM encrypted
  (`PROVIDER_KEYS_ENCRYPTION_KEY`, 64 hex chars) and masked in the UI.
