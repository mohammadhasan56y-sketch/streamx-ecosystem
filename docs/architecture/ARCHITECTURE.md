# StreamX — Folder & Project Architecture (locked blueprint)

Date: 2026-12-23 · Status: structure created in `~/workspace/streamx-new/`
Rule from owner: **architecture first, then work. Everything dedicated, professional, one place for one job. No generic/shared page that generates everything.**

## 1. System map (what runs where)

```
Visitor ──► apps/web    (Next.js, mystreamx.site)        SEO + speed first
Owner   ──► apps/admin  (Next.js, admin.mystreamx.site)  Cloudflare Access + own login
Both    ──► apps/api    (Express, api.mystreamx.site)    ONLY place with DB + secrets
API     ──► Postgres (Supabase, fresh DB)                db/fresh-database.sql
API     ──► R2 / Bunny / TMDB / OMDb / OpenSubtitles     keys encrypted in DB, masked in admin
Worker  ──► apps/worker (Oracle VM, ffmpeg)              processing queue, never public
```

- Web/admin **never** talk to DB or provider keys directly — only `apps/api` `/v1/*`.
- Source/play URL is returned by exactly one API endpoint (play), never in catalog HTML.
- Adult/Kids filtering is server-side in API, never only hidden in UI.

## 2. Folder tree (created)

```
streamx-new/
├─ apps/
│  ├─ web/                 Public site — dedicated page per route
│  │  ├─ app/              /  /home /movies /series /animation /ott /title/[id]
│  │  │                    /search /my-list /premium /coins /account
│  │  │                    /terms /privacy /dmca /help   (each = own folder+page.jsx)
│  │  ├─ components/       shell/ catalog/ player/ account/ ui/
│  │  ├─ features/         auth/ catalog/ legal/ account/ premium/ my-list/ search/ title/ requests/
│  │  ├─ lib/              api/ (client) seo/ utils/
│  │  └─ public/           brand/ icons/  (favicon, logo — no user uploads)
│  ├─ admin/               Admin panel — dedicated page per section (18 + login)
│  │  ├─ app/              dashboard add-content library discover rows requests
│  │  │                    comments media-server api-keys auto-post users
│  │  │                    premium-coin announcements ads-income app
│  │  │                    site-seo security system-backup login
│  │  ├─ components/       shell/ ui/
│  │  ├─ features/         dashboard/ content/ media/ people/ site/ system/
│  │  └─ lib/              api/ utils/
│  ├─ api/                 Express backend (the only secret holder)
│  │  └─ src/
│  │     ├─ config/        env loading + validation (fail closed)
│  │     ├─ middleware/    auth, admin-guard, rate-limit, error handler
│  │     ├─ routes/        public/ user/ admin/  (thin: parse → service → reply)
│  │     ├─ services/      auth/ catalog/ media/ payment/ notifications/ autopost/
│  │     ├─ repositories/  all SQL lives here, nowhere else
│  │     └─ utils/         crypto, time (Dhaka), validation
│  │  └─ tests/
│  └─ worker/              Oracle processing worker (ffmpeg, queue consumer)
│     └─ src/ jobs/ ffmpeg/ storage/
├─ packages/               Shared code — framework-free, no secrets
│  ├─ shared/              types/constants used by web+admin+api (row keys, enums)
│  ├─ ui/                  truly shared UI primitives only (not page design)
│  ├─ api-client/          typed /v1 client used by web + admin
│  └─ config/              shared lint/next/tsconfig presets
├─ db/
│  ├─ fresh-database.sql   fresh install (46 tables, idempotent)
│  ├─ migrations/          numbered, forward-only, one change per file
│  ├─ seeds/               rows/plans seed data
│  └─ functions/           DB functions/triggers if ever needed
├─ docs/
│  ├─ PRD-admin-preview-a-z.md   PRD-public-preview-a-z.md
│  ├─ TRD-admin.md               TRD-public.md
│  ├─ architecture/ARCHITECTURE.md   (this file)
│  ├─ decisions/           one ADR per locked decision
│  └─ runbooks/            deploy, env, backup/restore, incident steps (Bangla A–Z)
├─ scripts/                one-off ops scripts (never imported by apps)
├─ tests/                  e2e/ contracts/  (web↔api path contract)
└─ .github/workflows/      CI: build web+admin, api smoke, secret scan
```

Every scaffold folder carries a `README.md` stating its one job.

## 3. Where does a new thing go? (decision table)

| New thing | Goes in | Never in |
|---|---|---|
| Public page (e.g. `/ott`) | `apps/web/app/ott/page.jsx` (own folder) | generic catalog generator |
| Admin section | `apps/admin/app/<section>/page.jsx` | another section's file |
| Button/card used on 2+ public pages | `apps/web/components/…` | copy-paste per page |
| Business rule (premium expiry, Adult door) | `apps/api/src/services/…` | web/admin UI code |
| SQL query | `apps/api/src/repositories/…` | route handler |
| Provider call (TMDB/R2/Bunny) | `apps/api/src/services/media/…` | browser code |
| Video processing step | `apps/worker/src/jobs/…` | API request handler |
| Constant shared by all apps | `packages/shared` | duplicated literals |
| Secret / key | Vercel env or encrypted DB row | any file in repo |
| Schema change | new file in `db/migrations/` + update fresh SQL | edit old migration |

## 4. Current state vs target (honest)

- ✅ Dedicated routes already exist: web 17 routes, admin 18 sections + login, each own folder.
- ✅ Scaffold above created 2026-12-23 (59 folders + worker app + packages + `.gitignore` + `.env.example` names-only).
- ✅ API refactor done 2026-12-23: 2,128-line `index.js` split into 45 files —
  `config/ middleware/ routes/{public,user,admin}/ services/ repositories/ utils/`,
  `app.js` assembles, `index.js` boot only. 141 routes, smoke byte-identical.
  SQL mostly still inline in route handlers (settings/audit in repositories).
- ✅ Web refactor done 2026-12-23: `app/ui.jsx`/`catalog-views.jsx`/`Shell.jsx` and all
  `*-view.jsx` split into `components/{shell,ui,catalog,player}`, dedicated
  `features/{auth,catalog,legal,account,premium,my-list,search,title}` views
  (Movies/Series/Animation each own file — no generic catalog generator) and
  `lib/{api,seo,utils}`; routes are thin `page.jsx` only.
- ✅ Admin refactor done 2026-12-23: `AdminShell.jsx`/`ui.jsx` split into
  `components/{shell,ui}` one component per file, Add Content blocks into
  `features/content/add-content/`, `lib/api/client.js` + `lib/utils/format.js`.
  18 sections + login each dedicated folder; build 22/22.
- ⚠️ Worker is an honest stub (`not_connected`) until Oracle VM + queue credentials exist.
- ⚠️ Packages are empty shells until first real shared code moves in — no fake exports.

## 5. Naming & rules

1. Route folder = URL, kebab-case (`premium-coin`, `media-server`). One `page.jsx` per route.
2. Component file = PascalCase; lib/util = kebab-case; API route file = resource name.
3. No file > ~600 lines without splitting by feature .
4. No sample/demo/fake data anywhere; empty state is honest (`—`, "No … yet").
5. Env names only in `.env.example`; values in Vercel/Secure Vault. `NEXT_PUBLIC_*` = public-safe only.
6. Deploy roots stay separate: Vercel projects = `apps/web`, `apps/admin`, `apps/api`; worker = Oracle VM.
7. New feature order: PRD/TRD note → DB migration (if needed) → API service+route → admin UI → public UI → contract test → visual audit in owner's browser.

## 6. Build order from here

1. DB-connected end-to-end verify (register→login→profile→play) on fresh DB.
2. Deploy new accounts (Supabase SQL → GitHub → Vercel ×3 + env) → owner-browser visual audit.
3. One-by-one bug fixes → launch → only then app work.
