# StreamX — TRD / Build Blueprint (Admin-first, fresh project)

**Status:** Blueprint only. No code is written from this document until the owner
approves the phase. **Date:** 2026-12-23 (Asia/Dhaka).
**Visual source of truth:** locked admin preview `streamx-admin-panel-preview`
(human-like audit: every function, card size, row count, click destination).
**Written sources, priority order:**

1. `docs/PRD-admin-preview-a-z.md` (1,111 lines — effective final CSS cascade,
   18 sections, exact measurements, click destinations, empty states).
2. `~/workspace/streamx-admin-panel-preview-spec-a-z.md` (behaviour/rules,
   public-site carry-over, rejected list).
3. Owner latest instructions in this task, which **restore names the preview
   lost**: Media Server Add Provider types and API Keys Add API groups (§10–§11).
   Where the preview is blank/missing a name, this TRD names it; where the
   preview and owner locks conflict, the owner lock wins (§2).

**Fresh-project rule:** old project code, old database, old catalog data are
NOT reused. New folder, new schema, new accounts/secrets entered fresh by the
owner. Nothing in this document claims anything is live, deployed, or verified.

**How to read:** §1 architecture · §2 production exclusions · §3 design tokens/
sizes · §4 shell/groups/routes · §5 auth (2 doors) · §6 data model ·
§7 realtime · §8 API conventions · §9 the 18 sections (layout, row/card
counts, controls, endpoints, destinations, empty states) · §10 Media Server
provider types + per-type forms · §11 API Keys groups + Add API catalog ·
§12 function matrix (control → action → endpoint → destination) · §13 env
names · §14 build order · §15 acceptance checklist · §16 gaps/decisions owed.

---

## 1. Stack & architecture

### 1.1 Stack (locked for this blueprint)

| Layer | Choice | Why / rule |
|---|---|---|
| Admin | Next.js (App Router), dedicated route folder per page | Private, `noindex`; compact preview-exact UI; server components for first paint, client components only where interactive |
| Public site | Next.js (App Router), dedicated pages (Home/Movies/Series/Animation/OTT/detail/search — never genre/query-param pseudo-pages) | SEO is a ranking requirement: metadata API, canonical slug+SX ID, sitemap/robots, ISR/revalidate, image optimisation, code-splitting |
| API | Express (Node), separate service, versioned `/v1` | One API for web + app + TV later; admin and public never talk to the DB directly |
| Database | Fresh PostgreSQL, fresh schema written from §6 | No old tables/data migrated; SQL migrations in repo, run in order |
| ORM/query | Drizzle (retained owner workflow: SQL stays visible/runnable) | Schema in code mirrors §6; migrations reviewed before owner runs them |
| Worker | Oracle ARM VM worker (ffmpeg) + Cloudflare R2 + Bunny Stream kept | Serial processing queue (§9.3); worker talks to API with a service token, never to admin UI |
| Auth edge | Cloudflare Access (door 1) + StreamX admin login (door 2) | §5; public accounts never grant admin |
| Secrets | Env only for platform secrets; provider keys AES-256-GCM encrypted at rest in DB, masked in UI | Never in chat, never in Backup JSON, never returned in full by any endpoint |

Next.js version stays pinned as owner-locked (16.5.1; recheck date and
ask-first rule stand — do not silently upgrade).

### 1.2 Repository layout (target)

```text
streamx-new/
  apps/
    admin/        Next.js — admin.mystreamx.site (18 sections + /login)
    web/          Next.js — mystreamx.site (public, built after admin)
    api/          Express — api.mystreamx.site (/v1, SSE, worker callbacks)
    worker/       Oracle processing worker (download → probe → package → R2)
  packages/
    db/           Drizzle schema + migrations (fresh Postgres)
    contracts/    Shared request/response types + validation schemas
    ui-tokens/    Design tokens from §3 (admin + public share palette/type)
  docs/           PRD, this TRD, deploy guides (Bangla owner steps)
```

Rules: one repo, separate deploy roots per app; admin/public import only
`contracts` + `ui-tokens`, never each other's pages; API is the only DB client;
worker is the only ffmpeg/R2-writer besides API-signed uploads.

### 1.3 Request flow

```text
Owner browser ──Cloudflare Access──▶ admin (Next.js) ──HTTPS+cookie──▶ api (Express) ──▶ Postgres
Viewer browser ────────────────────▶ web   (Next.js) ──HTTPS─────────▶ api (Express) ──▶ Postgres
Oracle worker ──service token──────▶ api (job claim/progress/complete) ──▶ R2 / Bunny
API ──outbound──▶ TMDB / OMDb / OpenSubtitles / Resend / Telegram / Facebook /
                  Discord / Sentry / IndexNow   (only with owner-saved keys, §11)
```

Admin change → API → public site + app see the same rule (no admin-only
shadow state). Every admin save that affects public pages triggers targeted
revalidation (title/row/hero/announcement paths), never a full-site purge.

### 1.4 Performance / SEO rules (binding)

Priorities: users > SPEED > SEO (ranking must) > performance > glassmorphism.
Compact precise design — widening a page never enlarges everything. Skeletons
match final layout; lists 50/page; signed playback links never in HTML/cache;
junk routes true 404, wrong-type title routes 301 to canonical; structured
data from real TMDB data only; zero console/network errors; CSP never weakened.

---

## 2. Production exclusions (preview artefacts that must NOT ship)

From PRD §1, binding on every phase:

1. No `PREVIEW · SAMPLE DATA` pill, no sample/demo titles, numbers, or
   auto-filled demo values presented as real. Empty DB = honest empty states.
2. No Proposals page / proposal badges / Keep-Later-Reject UI.
3. No login explainer inside admin. Admin login is its own page (§5).
4. No rough Bangla helper/explainer text. Professional English UI only:
   label / value / button / status. Bangla only as content (title names,
   aliases, story, announcement/template text). Sole exception: the
   required-field warning on Submit (§9.2).
5. No duplicate search, no duplicate logo: one topbar search entry
   (icon + `Ctrl K`), one sidebar brand. Section-local filters (e.g. Library
   `Title or SX ID…`) are part of their section and stay.
6. Bell **icon only** + count badge — no "Admin alert" text. Click → alerts
   popup (§4.2).
7. LIVE pill with ticking Bangladesh clock `HH:MM:SS` in the topbar.
8. No standing checklists, no background-only UI (PWA, 18+ rules demo, backup
   internals), no template-chip look, no dead buttons, no toast-only clicks.
   Every visible control performs its real action (§12).
9. Provider names never shown to viewers; API keys masked, never in chat or
   Backup JSON.

---

## 3. Design tokens & exact sizes (PRD §2, final cascade)

### 3.1 Tokens

```css
--bg:#0b0b0d; --side:#0e0e11; --panel:#16161a; --panel2:#1b1b20;
--raise:#222228; --line:rgba(255,255,255,.075); --line2:rgba(255,255,255,.14);
--text:#f5f5f3; --muted:#a9a9b2; --faint:#83838e;
--red:#ff2d55; --orange:#ff9500;
--grad:linear-gradient(92deg,#ff2d55,#ff3b30 52%,#ff9500); /* brand/action only */
--green:#2fd08c; --blue:#4c8dff; --cyan:#2fc4d8;
--violet:#9a7bff; --amber:#ffb224; --pink:#ff5c8a;
--r:16px; --shadow:0 24px 64px rgba(0,0,0,.55);
--ease:cubic-bezier(.22,.61,.21,1); color-scheme:dark;
```

Colour meaning: gradient = brand/primary only; green OK/ready, amber
attention/processing, red broken/failed, blue processing/info, violet/cyan
category accents. Posters carry colour; chrome stays neutral black.

### 3.2 Typography

Archivo 500–800 (headings, stat numbers, brand), Manrope 400–800 (body/UI),
Hind Siliguri (Bangla content only), JetBrains Mono (IDs, URLs, clock,
templates). Body 14px/1.55 (13.5px ≤560px). Page `h1` 29px Archivo 700
(24px ≤900px, 21–22px ≤560px). Card `h3` 15.5px. Stat number 36px Archivo
700 tabular (29px ≤900px, 26px ≤560px). Stat label 10.5px uppercase
letter-spacing .14em. Attention number 23px. Nav item 13.5px (700 active);
nav group label 10px uppercase .18em `#6a6a74`. Field label 12px 700 muted.
Badge 11px 700. Table head 10.5px uppercase .13em.

### 3.3 Shell & grid measurements

| Element | Exact value |
|---|---|
| Shell grid | `254px minmax(0,1fr)`, min-height 100dvh |
| Sidebar | `--side`, sticky, 100dvh, padding `16px 12px 18px`, z 40 |
| Brand mark | 36×36, radius 10px, `--grad`, Archivo 800 italic "S" |
| Realtime pill | full width, padding `8px 12px`, radius 10px, green pulsing dot |
| Nav item | padding `6px 10px`, min-height 35px, radius 10px, icon 17px; active bg white .085 + 3px gradient left bar |
| Nav badge | min-width/height 19px, radius 99px, 10.5px 800; red default, amber/blue/violet/cyan/green variants; zero = hidden |
| Owner footer | padding `11px 12px`, radius 14px; avatar 36×36 |
| Topbar | sticky, min-height 64px, padding `10px 28px`, blur 18px, z 30 |
| Search button | 38×38 icon + `Ctrl K` kbd hint — the ONLY search entry |
| LIVE pill | padding `6px 11px`, radius 99px, green dot pulse 1.8s, mono clock |
| Bell | 38×38 icon only; badge top:-5px right:-5px, min 17px, red |
| Content | max-width **1320px**, padding **`36px 40px 84px`** |
| Grid | gap 18px (14px ≤900px, 12px ≤560px); `.g2/.g3/.g4/.g21/.g12` per PRD §2.4 |

Breakpoints: ≤1100px source cards 4→2 · ≤1080px g4 4→2, g3 3→2, Discover
posters 6→4 · ≤900px drawer shell, g2/g21/g12→1 col, content `20px 14px
72px`, table head hidden + row reflow, Ctrl-K hint hidden · ≤700px
screenshots/cast 2 col · ≤640px hero 16/10, preview poster 106px · ≤560px
body 13.5px, g3/g4→1 col **except `.g4.stats` stays 2 col**, posters 2 col,
inputs 16px (no iOS zoom), LIVE word hides (dot+clock stay).
**No bottom bar exists in the preview — do not invent one** (owner decision
required). Mobile nav = burger → 272px left drawer + scrim (§4.3).

### 3.4 Cards, controls, modal (summary; PRD §2.5–§2.9 governs)

Card: `--panel`, hairline, radius 16px, padding 22px (16–18px ≤900px,
`15px 14px` radius 12px ≤560px). Stat card padding `20px 22px`, **no top
colour bar**. Attention card padding 18px, icon tile 44×44 radius 12px.
Feed/catalog rows padding `13px 2px`, top hairline. Progress bar 6px.
Button min-height 40px radius 10px; primary = `--grad`; small 36px;
disabled opacity .38. Input min-height 42px radius 10px bg `#101013`, focus
ring white .08. Tabs active = white bg `#f5f5f3` / dark text (not gradient).
Toggle track 46×26px, ON `#1fae74`. Badge radius 99px tint bg. SX ID pill
mono 11px amber. Modal max-width 560px (wide 640px, player/public-view
780px), radius 20px, overlay blur 8px z 200. Toast bottom-centre, confirmations
only. Add-Content search input height 56px radius 15px; source cards grid
4 col (2 ≤1100px, 1 ≤900px); cast rail basis 82px; screenshot rail 218px
16/9; episode row radius 12px padding `9px 12px`. Hero stage aspect 16/6.2
(16/10 ≤640px), dots 22×5px; home-preview poster basis 132px (106px ≤640px).

---

## 4. Shell, groups, dedicated routes

### 4.1 Sidebar groups & routes (exact order — owner groups)

| Group | Section | Preview id | Dedicated route | Sidebar badge (live) |
|---|---|---|---|---|
| **MAIN** | Dashboard | `dashboard` | `/dashboard` | — |
| **CONTENT** | Add Content | `add` | `/add-content` (+ `/add-content/[sxId]` edit) | — |
| CONTENT | Library | `library` | `/library` | amber: broken+missing+failed |
| CONTENT | Discover | `discover` | `/discover` | — |
| CONTENT | Rows | `rows` | `/rows` | — |
| CONTENT | Requests | `requests` | `/requests` | cyan: pending requests |
| **MEDIA** | Media Server | `media` | `/media-server` | — |
| MEDIA | API Keys | `apikeys` | `/api-keys` | red: failed/not-connected |
| MEDIA | Auto Post | `telegram` | `/auto-post` | — |
| **PEOPLE & SITE** | Users | `users` | `/users` | — |
| PEOPLE & SITE | Premium & Coin | `premium` | `/premium-coin` | amber: payments to verify |
| PEOPLE & SITE | Comments | `comments` | `/comments` | violet: in-review |
| PEOPLE & SITE | Announcements | `announcements` | `/announcements` | — |
| PEOPLE & SITE | Ads / Income | `ads` | `/ads-income` | — |
| PEOPLE & SITE | App | `app` | `/app` | — |
| PEOPLE & SITE | Site / SEO | `seo` | `/site-seo` | — |
| **SYSTEM** | Security | `security` | `/security` | — |
| SYSTEM | System / Backup | `system` | `/system-backup` | — |
| (separate) | Admin login | — | `/login` | not in sidebar |

Sidebar top→bottom: brand (only logo) → Realtime pill → groups above →
owner footer (`Owner` / `admin.mystreamx.site`). Refresh stays on the same
section/tab (tab state in URL query); browser Back never exits to the public
site; attention clicks deep-link to the filtered list and Save returns to
that same list (no Library flash). Note: Comments sits in PEOPLE & SITE per
PRD §3.1 (an earlier TRD draft listed it under CONTENT — corrected here).

### 4.2 Topbar (left → right, exact)

Burger (≤900px only) → search icon + `Ctrl K` → spacer → LIVE pill
(dot + `LIVE` + Dhaka `HH:MM:SS`, ticking 1s; word hides ≤560px) → bell
icon only + red count → owner avatar (hidden ≤900px). No PREVIEW pill, no
logo, no second search, no "Admin alert" text.

- **Ctrl+K / search click** → global search popup: autofocus input, results
  (thumb, title, SX ID, type/year/status), ↑/↓ + Enter, Esc closes,
  context-scoped (Movies context returns only movies), matches SX ID, Adult
  titles findable in admin. Click result → that title's Edit
  (`/add-content/[sxId]`). Empty: "No results".
- **Bell click** → Admin alerts popup: failed/pending key or token, broken
  source, processing failed, new requests, comments in review, payment to
  verify. Each row → fixing section/list. Empty: "No alerts" + green check;
  badge hidden at 0.

### 4.3 Mobile

≤900px: one column; sidebar = fixed left drawer 272px + scrim
`rgba(0,0,0,.6)`; scrim/nav/Esc closes; drawer content identical to sidebar.
Topbar min-height 58px; avatar + Ctrl-K hint hidden; LIVE stays. Every
popup/button works identically PC + mobile (delegated handlers; the old
PC-popup bug must never regress). Tap targets ≥40px (small ≥36px).

### 4.4 Shared patterns

- **Page head:** `h1` left, primary action/status right, no helper subtitle.
- **Save pattern:** each settings card owns its Save; disabled until edited,
  enables on first change, toast on success + disables again; errors in a
  red box directly above Save (professional English). No global save bar,
  never silently failing.
- **Modal:** one system (§3.4); head/body/foot; Cancel ghost left of primary;
  danger for destructive; focus trapped + returned; destructive actions
  always confirm naming the exact item + consequence.
- **Toast:** confirmations only (saved/copied/sent) — never a substitute for
  a real action or error.
- **Data:** Bangladesh dates/times (never US mm/dd/yyyy); emails/IPs masked
  (`rahim@…`, `103.••.••.42`); 50/page where specified; skeletons match
  layout; empty state = one quiet line + relevant action, never sample data.

---

## 5. Auth — two doors, no loophole

| Door | Mechanism | Notes |
|---|---|---|
| 1. Cloudflare Access | Passkey mandatory (iPhone Face ID / Android fingerprint); PC QR → phone passkey; email-code fallback | Owner identity only; free-plan Access UI (logo/name/colour) — paid custom HTML not worth it |
| 2. StreamX admin login | Separate `/login` page: passkey (Face ID/fingerprint/QR) + email OTP fallback | Own session cookie (httpOnly, Secure, SameSite=Lax), 24-hour session; admin username separate from public accounts |

Rules:

- Both doors must pass; neither alone opens admin. Public-site accounts
  (email/Google/Apple/guest) never grant admin, and the public login rejects
  the admin username.
- **Passwordless variant is NOT owner-approved** — do not build it without his
  decision + recovery design. Passkey list + recovery codes are accepted
  (§9.17). If a password exists in the interim build, it is set by the owner
  through the secure flow, never in chat, never in this document.
- Sessions: list with device/browser/place/masked IP/method, new-device
  highlight, per-session logout, logout everywhere (confirm; this device too).
- Login activity + audit log + app activity: filter/search/paginate
  (10–20/page); **all logs auto-delete after 30 days** (owner decision).
- Private alerts on new-device admin login / too many attempts (§9.9).
- API enforces door-2 session on every `/v1/admin/*` route; worker uses a
  separate service token scoped to job endpoints only; public endpoints
  never return provider names, keys, or Adult titles to unauthorised viewers.
- CSP never weakened; no direct-IP lock; admin PWA is background-only (no UI).

---

## 6. Data model (fresh Postgres — entities)

Fresh schema, no old data. Conventions: `id` UUID PK (except SX ID sequence),
`created_at/updated_at` timestamptz, soft-delete only where stated (Trash),
all money BDT integer paisa/taka as decided at build, all enums checked.
Secrets columns store AES-256-GCM ciphertext + key version, never plaintext.

### 6.1 Catalog

| Entity | Key fields / relations / constraints |
|---|---|
| `titles` | `sx_id` unique (`SX1001`+, sequence, never reused), `slug`, `type` (movie/series/animation_movie/animation_series), `title`, `original_title`, `bangla_aliases[]`, `release_date`, `runtime_min`, `age_rating` (7+/13+/16+/18+), `country`, `story`, `tmdb_id` unique nullable, `imdb_id` unique nullable, `tmdb_rating`, `imdb_rating`, `poster_url`, `banner_url`, `trailer_status`, `status` (draft/processing/published/upcoming/trashed), `adult` bool, `hero_eligible` bool, `kids_flag` bool, `published_at`, `trashed_at` |
| `seasons` | `title_id` FK, `season_number` (manual, unique per title) |
| `episodes` | `season_id` FK, `episode_number`, auto metadata (title/overview/image, stored, not shown in admin), `status` (ready/processing/no_source/upcoming), unique (season, episode) |
| `genres` (49 seed) / `title_genres` | name, slug; M:N; AUTO vs manual flag on link |
| `languages` / `title_languages` | audio language M:N + AUTO flag |
| `dub_languages` / `title_dubs` | owner-tapped only (no auto data) |
| `ott_platforms` (75 seed) / `title_ott` | name, slug, logo (public), M:N + AUTO flag |
| `special_categories` / `title_special` | Marvel/DC/Eid Special/Dubbed/Kids/Award Winner/Director's Cut/4K/StreamX Pick… |
| `collections` / `title_collections` | name; M:N with optional `part_number`; one title in many collections |
| `qualities` / `title_qualities` | 1080p/720p/480p/360p, auto-ticked |
| `cast_members` / `title_cast` | name, character, photo, order (director first, role flag); auto only |
| `screenshots` | `title_id`, image URL (R2), source label, order |
| `watch_sources` | `title_id`/`episode_id`, `kind` (embed/direct_upload/remote_link/none), `provider_id` FK nullable, resolved URL/template values, `storage` (r2/bunny/embed), `status` (ready/broken/processing/failed), `broken_reason`, `last_checked_at`, container/quality probe result |
| `audio_tracks` | source/title FK, language, codec, channels, origin, storage key, `is_default` |
| `subtitle_tracks` | language, format (WebVTT), source (opensubtitles/manual), storage key |
| `download_links` | title/episode, quality, URL, size/format, `auto_filled` (R2), probe result (MP4/MKV) |
| `skip_markers` | title/episode, intro_start, intro_end, recap_end (seconds) |
| `processing_jobs` | title/episode/source FK, `step` (downloading/encoding/uploading), `percent`, `attempt` (max 3), `queue_position`, `state` (queued/running/paused/failed/done/cancelled), ETA, error |
| `row_assignments` | title ↔ row key, AUTO/manual, on/off per title (Add Content row chips) |

Publish-state derivation (single source of truth, PRD §6.1): Save →
draft/processing until metadata+source complete → auto-publish. Upcoming =
future-dated + NO source. Coming Soon = source added, still processing
(approx timer only). Future-dated WITH source is playable. Partial episode
publish: ready episodes live; no-source future episodes = Upcoming episode,
never block publish.

### 6.2 Rows / hero / discovery

| Entity | Key fields |
|---|---|
| `rows` | key, name, page (home/movies/series/animation), group (personal/top/country/dub/genre), sort order, `enabled`, `min_titles` (default 6; personal 1–2), auto-created flag |
| `hero_configs` | page, `enabled` (per page: home/movies/series/animation) |
| `hero_slots` | page, position 1–5, `title_id` FK; 4–5 slides, reorder/remove |
| `plays` | title/episode, profile/guest session, country (BD flag for Top 10), started_at, watch seconds — feeds Plays today, Trending, Top 10 Bangladesh |
| `presence` | session/profile, last heartbeat, page — feeds Online now (see §7) |
| `search_misses` | query, type/language context, count, last_seen (zero-result searches) |
| `requests` | title text, year, type, quality, opinion, requester user, TMDB match, state (pending/added/dismissed), count aggregation |

Home rows (27, exact order): New on StreamX, Trending Now, Top 10
Bangladesh, OTT Platform, Upcoming, Bangla Cinema, Kolkata Bangla, Bangla
Natok, Hollywood, Bollywood, Korean, Turkish, Pakistani Drama, Pakistani
Movies, Korean Bangla Dub, Hollywood Bangla Dub, Turkish Bangla Dub, Hindi
Dub, Action, Drama, Comedy, Crime, Romance, Family, Horror, Science
Fiction, Adventure. Personal rows above them: For You, Continue Watching,
Because You Watched. One title one home row (New on StreamX exempt); one
mixed OTT row on Home only; empty rows auto-hide; new
category/language/platform auto-creates a row; Animation fully separate
(own hero/rows, no Bangla row, never in other sections).

### 6.3 Media / keys / auto-post

| Entity | Key fields |
|---|---|
| `media_providers` | name, `type` (§10: embed/hls_direct/api/upload_storage/oracle_r2/bunny), type-specific config JSON (non-secret), secret refs, `status` (ready/failed/not_connected), failure reason, `plays_first`, health score inputs (broken/slow counts) |
| `api_credentials` | provider key (§11 catalog), group, encrypted fields JSON, `status` (ready/failed/not_connected), last check result (tiny Ready/Failed only in UI) |
| `storage_usage` | provider (r2/bunny), used bytes, quota, video count, checked_at |
| `orphan_files` | R2 path, size, reason, detected_at (manual delete only, never auto) |
| `autopost_channels` | channel (telegram/facebook/discord), handle, connected, auto_post enabled |
| `autopost_templates` | channel, template text with `{title} {year} {type} {rating} {quality} {language} {story} {link}` |
| `autopost_events` | title/episode, trigger (new_title/new_episode/coming_soon), per-channel sent/failed, time |
| `alert_rules` | private-alert toggles (processing_failed, source_broken, site_down, new_device_login, too_many_attempts, new_request) |

One credential store: Bunny/R2 credentials saved once (§11) are read by both
Media Server (§10) and API Keys — two views, never two copies (see §16 gap
on placement; this is the blueprint resolution, owner may override).

### 6.4 People, premium, comments, site

| Entity | Key fields |
|---|---|
| `users` | name, email (masked in UI), login method (email/google/apple/guest), status (active/premium/banned/guest), `adult_grant` bool (Door 1), 2FA state, last_active, banned reason |
| `profiles` | user FK, name, `is_kids`, PIN hash, `adult_toggle` bool (Door 2), plan-limit enforcement (Free 3 / Premium 5 + Kids) |
| `watch_history` / `continue_watching` | per profile: title/episode, position seconds, progress, finished (95%+ leaves Continue), updated_at |
| `my_list`, `likes` | per profile, cloud-synced, never device-local |
| `premium_plans` | monthly/yearly price BDT (0 = not set, Subscribe disabled), auto-expire toggle |
| `subscriptions` | user, plan, starts/expires, source (paid/grant/coin/referral), state |
| `payment_orders` | order ID before money moves, method (bkash/nagad/card), masked txn, state (pending_verify/verified/activated/dismissed), re-check count — never ask user to pay again; period starts at verification |
| `coin_rules` / `coin_ledger` | earn rates (rewarded ad, daily cap, sign-in), spend packs 1/2/3/7 days (max 7), per-user balance + every credit/debit with reason |
| `referral_rules` / `referrals` | coin per referral, new-user coin, trial days (3 default, 14 undecided), inviter/invitee, state (joined/pending/held/credited), same-device guard |
| `guest_rules` | ad-free days (default 3), sign-in popup mode (every_entry/daily/off), guest first-seen clock |
| `comments` | user, title, text, state (published/in_review/rejected), suspicion reason (external_link/abuse/spam), notified flags |
| `announcements` | title, message, website/app toggles, duration (3d/7d/until_off), live/ended, order |
| `announcement_rotation` | slide order + on/off (announcement/premium/telegram), rotate seconds 3–30 |
| `ad_placements` / `ad_rules` | 6 placements on/off; pre/mid/post-roll, mid-roll minutes, embed pre-roll only, popup default off, rewarded prompt interval; income figures only when network connected |
| `app_config` | maintenance, warning popup + message, min version, force-update mode (breaking/grace 3/5/7), download toggle |
| `site_config` | site name, tagline, Telegram link; Help/Terms/Privacy/DMCA content rows |
| `admin_sessions`, `login_activity`, `audit_log`, `app_activity` | §5/§9.17; 30-day auto-delete job |
| `backups` | copy date, size, titles/users counts, private-R2 key, latest flag; schedule interval days; restore-test date; keep latest 4 |
| `settings` | typed key/value for small toggles (broken-check schedule, download gate, kids max age…) with audit on change |

Indexes that must exist day one: `titles(sx_id)`, `titles(tmdb_id)`,
`titles(status, type)`, `episodes(season_id, episode_number)`,
`plays(title_id, started_at)`, `processing_jobs(state, queue_position)`,
`comments(state)`, `payment_orders(state)`, full-text/trigram on title +
aliases for Ctrl+K and public search.

---

## 7. Realtime (dashboard-first, honest states)

Transport: **Server-Sent Events** from Express (`GET /v1/admin/stream`,
door-2 cookie auth) — one-way server→admin is all the preview needs;
auto-reconnect with backoff + last-event-id replay; polling fallback
(15s) if SSE drops. Public presence uses lightweight heartbeat POSTs.

| Event | Feeds | Source of truth |
|---|---|---|
| `presence.updated` | Online now (dashboard stat, Users stat) | `presence` heartbeats (30s beat, 90s expiry — window labelled honestly, never fake) |
| `plays.updated` | Plays today + delta vs yesterday | `plays` inserts, aggregated per Dhaka day |
| `catalog.updated` | Total titles, Catalog bars, sidebar Library badge | title status changes |
| `attention.updated` | Needs-attention 4 counts, bell badge, sidebar badges | broken/draft-processing/requests/no-source queries |
| `activity.created` | Recent activity feed (live-prepend, ~12 rows) | domain events: published, new user, source broken, new request, processing started/finished/failed, auto-post sent, backup done, comment held, payment verified |
| `job.progress` | Library processing pill/bar/step, Draft/Processing queue, Storage & worker card | worker progress callbacks (step, %, attempt n/3, ETA) |
| `storage.updated` | Storage & worker (R2/Bunny used/quota, worker running/queued/Ready) | provider usage checks + worker heartbeat |
| `tasks.updated` | Today's tasks (new season on TMDB, episode due, best title to add) | scheduled scans; tasks disappear when done |
| `alert.created` | Bell popup list | key failure, broken source, processing failed, request, comment review, payment verify |

Rules: numbers tick live with flash on change; zero-count attention cards
stay visible with `0` (layout never jumps); disconnected stream shows the
Realtime pill in a degraded state — never silently stale numbers presented
as live; clock is client-side Dhaka time (no server round-trip).

---

## 8. API conventions (Express `/v1`)

- Base: `api.mystreamx.site/v1`. Admin routes under `/v1/admin/*` (door-2
  session required), public under `/v1/public/*`, worker under
  `/v1/worker/*` (service token), webhooks under `/v1/webhooks/*`
  (signature-verified).
- JSON only; errors `{ error: { code, message } }` with professional English
  message safe to show above a Save button; validation errors name the field.
- Lists: `?page=&per_page=50` (max 50 unless stated), response
  `{ items, total, page, per_page }`. Search: `?q=`.
- Mutations return the updated entity + any recomputed counts the UI shows
  (badges/attention), so the UI never guesses.
- Save-with-check endpoints (provider/key) run the live check server-side and
  return `{ status: "ready" | "failed", reason? }` — UI shows tiny
  Ready ✓ / Failed only, no Test button, no tested-ago text.
- Secrets: write-only. GET returns masked placeholders + status, never values.
- Idempotency: publish, payment activation, backup restore, auto-post test
  require confirm in UI and are audit-logged.
- Rate limits on auth, search-probe, and outbound-check endpoints; outbound
  provider calls timeout-bounded; a provider 429/403-rate-limit is a hard
  stop for that provider in that job (surface Failed + reason, no retry storm).

---

## 9. The 18 sections — layout, counts, controls, endpoints, destinations

Block order, card sizes and row counts below are the locked preview (PRD §5).
"Destination" = where a click lands. Endpoints are the contract each control
calls; §12 repeats them as the function matrix.

### 9.1 Dashboard (`/dashboard`, MAIN) — realtime

Layout top→bottom: page head → Website-running bar → **4 stat cards, one
row** → "Needs attention" heading → **4 attention cards, one row** →
Recent/Catalog/Storage row (`g21`) → Today's tasks (full width).

| Block | Exact content | Click → destination | Endpoint |
|---|---|---|---|
| Page head | `Dashboard` + primary **Add Content** | `/add-content` | — |
| Website running bar | Full-width button: green dot + `Website running` + amber `N pending` badge (only if pending) + chevron; warn=amber tint, problem=red tint + reason; service chips right (hidden ≤900px) | Health popup: Website/API/Database/Worker/Storage rows (Live/Ready/Failed + reason), problem row → fixing section | `GET /v1/admin/health` |
| Stat 1 | **Online now** (eye, green, live dot) — live count | — (display) | `GET /v1/admin/dashboard` + SSE |
| Stat 2 | **Plays today** (play, red-orange) + `▲ N%` green / red ▼ vs yesterday | — | same |
| Stat 3 | **Total titles** (film, blue) — published count | — | same |
| Stat 4 | **Users** (users, violet) — total + `+N today` | — | same |
| Attention 1 | **Broken source** (alert, red) count | `/library?tab=broken` | dashboard payload |
| Attention 2 | **Draft / Processing** (activity, blue) count + sub `N failed` | `/library?tab=draft-processing` | same |
| Attention 3 | **User requests** (inbox, blue) count | `/requests` | same |
| Attention 4 | **No source** (link, violet) count — future Upcoming excluded until release passes | `/library?tab=draft-processing&filter=no-source` | same |
| Recent activity | Left 2fr card, head + LIVE pill, **~12 rows** newest first, live-prepend; icon tile + text (title bold) + relative time right | Row → related section/title where applicable | `GET /v1/admin/activity?per_page=12` + SSE |
| Catalog | Right 1fr top: head + ghost `Library →`; **4 rows** Movies/Series/Animation/Upcoming (swatch + label + 110px bar + count) | `Library →` → `/library` | dashboard payload |
| Storage & worker | Right 1fr below Catalog: `Cloudflare R2` used/quota + amber bar; `Bunny Stream` used + blue bar; divider: green dot + `Oracle worker` + `N running · N queued` + Ready/Processing/Failed/Offline badge | Card actions → `/media-server` / `/api-keys` when not connected | dashboard payload + SSE |
| Today's tasks | Full-width below: rows e.g. "New season on TMDB — {title} Season N" + **Add season**; "Episode due tomorrow — {title} S1 E13" + `Tomorrow` badge; "Best title to add today: {title}" + **Add** | Add/Add season → `/add-content` pre-filled | `GET /v1/admin/tasks`; `POST /v1/admin/tasks/:id/dismiss` |

Stat grid: 4-in-one-row desktop, 2×2 ≤1080px, **2 columns ≤560px (never 1)**.
Attention grid: 4-in-one-row, 2×2 ≤1080px, 1 column ≤560px. Compact cards
exactly as preview — never enlarged. Empty: feed "No activity yet"; tasks
"Nothing due today" (layout stable); storage unconnected = `Not connected`
+ Settings button → API Keys/Media Server.

### 9.2 Add Content (`/add-content`, `/add-content/[sxId]` edit, CONTENT)

Layout: page head + type tabs → 1·Search → `g21` (2·Details left 2fr;
Poster & banner + Episodes right 1fr) → 3·Watch source → Track Manager →
Skip Intro/Recap → 4·Download links → StreamX ID → Adult/Hero bar +
Save draft / Submit-Publish. Edit = same form pre-filled (from Library,
Ctrl+K, Discover, Requests).

1. **Type tabs** (right of title): **Movie / Series / Animation**. Animation
   Movie (single) vs Animation Series (season/episode) chosen inside;
   animation never mixes into other sections.
2. **1 · Search:** ONE box + Year + **Search** (input 56px, §3.4). Accepts
   name (+Enter, year narrows), TMDB ID/link, IMDb ID/link, OMDb code/link —
   type auto-detected; best data auto-fills (poster/cast/story/collection
   from TMDB, rating from IMDb). Multiple matches → pick list. Duplicate
   TMDB ID → blocked, modal naming the title → its Edit. No result → quiet
   empty, manual entry still possible.
   `POST /v1/admin/titles/lookup {query, year?}` →
   `GET /v1/admin/titles/lookup/:provider/:id` (full autofill payload).
3. **2 · Details:** Title\*, Original title, Release date\*; Runtime (min)\*,
   Age rating\* (7+/13+/16+/18+), Country\*; Story/Overview\* textarea.
   IDs & ratings 4-col: TMDB ID (mono), IMDb ID (mono), TMDB ★ read-only,
   IMDb ★ read-only. Picker blocks in order (multi-select chips, AUTO tag,
   owner may add/remove 1–2, selected first, count in head, long lists
   collapsed + expand pill + search where stated): **Language\*** (collapsed,
   `+N more`), **Genre\* · 49 total** (collapsed + search), **Dub language**
   (owner tap only), **Special category**, **Collection** (+ **New
   collection** chip + optional Part number; multi-collection allowed),
   **OTT platform · 75 total** (collapsed + search; names+ticks only, logos
   are public-site), **Quality** (auto-ticked). Bangla aliases input.
   Cast & director: auto only, no owner control, small cards slide
   horizontally, director first. Subtitle-availability line where present.
   Screenshots: count in head, horizontal rail, ✕ delete + source label,
   **Add image** tile (upload to R2) + link input + **Add link**.
   **Rows · {Type}:** only that type's rows grouped (Top / Country &
   Industry / Dub / Genre), chips auto-selected from
   language/genre/OTT/dub/country (AUTO), each manually On/Off. Top 10
   Bangladesh is rank-computed, never a manual chip.
4. **Poster\* & banner** (right): poster art + ✕, banner art, **Upload
   image**; Trailer `Found`/`Not found`; image-quality rows (Poster
   `1000 × 1500 · TMDB` + `Good ✓`; Banner `1920 × 1080 · TMDB` + `Good ✓`);
   **Clear cached images & details**. TV poster auto-derived — no extra upload.
5. **Episodes** (Series/Animation Series): compact rows `S1 · E1`, green
   **Auto Add** badge, status `✓ Ready`/`Processing…`/`No source`,
   **Add source** on no-source rows (opens that episode's source form),
   **Add season**. Season numbers manual. Load More 50. Partial publish
   allowed; future/no-source = Upcoming episode, never blocks publish; new
   episodes any time after publish (new-episode notification fires).
6. **3 · Watch source:** type cards **Embed / Direct upload / Remote link /
   No source yet** (no Label field, no Cloudflare Stream), grid 4 col:
   - *Embed:* provider buttons from Media Server templates + **New provider**
     → `/media-server`; auto-filled link preview (TMDB ID + season/episode)
     mono + live HTTP status badge; **Save source**; errors red box above save.
   - *Direct upload:* destination **Cloudflare R2 + Oracle / Bunny Stream**;
     drop zone + **Choose file**; audio-tracks-in-file auto panel; **Save source**.
   - *Remote link:* file link (MP4/MKV/direct/Drive/Dropbox) + Destination
     select in `g21`; Automatic subtitles toggle; Qualities `Auto`; audio
     panel; **Submit source**. Paste-probe: container (MKV vs MP4 even if
     named MP4) + real quality; MKV warns iPhone can't play; unknown link
     never gets a guessed result.
   - *No source yet:* saves Draft/Upcoming per date rules (§6.1).
   Per-episode source: same picker inside episode row, save directly under it.
7. **Track Manager:** head + title · SX ID · storage · runtime + status.
   **Audio tracks N** + **Add Audio** (audio-import: link/upload another
   file, only audio extracted, no video re-encode, existing language
   skipped, unknown language owner picks, duration mismatch = Failed);
   rows with Default badge + **Replace** + delete. **Subtitles N** +
   **Add Subtitle** (OpenSubtitles auto-fetch on TMDB add; manual allowed);
   rows + delete. **Delete watch source from R2** danger (confirm).
8. **Skip Intro / Recap:** Intro start / Intro end / Recap end mono inputs +
   **Save marker**. (Public Skip button itself is undecided — §16; marker
   storage ships as preview.)
9. **4 · Download links:** **Add quality**; rows per quality (link + size/
   format + `MP4 ✓` + remove); manual, R2 auto-fills. Check row: mono
   `Paste the download link…` + **Check link** (probe MKV/MP4 + quality).
10. **StreamX ID:** `SX#### · In Library` badge; Canonical link + **Copy**;
    Short link + **Copy** (mono). Auto on save, never changed/reused.
11. **Adult/Hero bar + actions:** **Adult** toggle (label just "Adult") |
    divider | **Hero · {page}** toggle; right **Save draft** +
    **Submit / Publish** primary. Submit blocked until required complete
    (title, date/year, runtime, story, poster, language, genre, country,
    age, watch source; Coming Soon needs no runtime/source; Draft always
    allowed). No standing checklist: missing → amber warning + shake/
    highlight + warning pill per empty field. Adult On hides everywhere
    incl. public search until both doors open (§9.10).

Endpoints: `POST /v1/admin/titles` (draft), `PUT /v1/admin/titles/:sxId`,
`POST /v1/admin/titles/:sxId/publish`, `POST …/seasons`,
`PUT …/episodes/:id/source`, `POST …/sources` (+ `/probe`),
`POST …/tracks/audio|subtitle`, `DELETE …/tracks/:id`,
`PUT …/skip-marker`, `PUT …/download-links`, `POST /v1/admin/probe-link`,
`POST /v1/admin/uploads/image` (signed R2), `GET /v1/admin/taxonomies`
(49 genres / 75 OTT / languages / countries / specials / collections).

### 9.3 Library (`/library`, CONTENT)

Layout: page head → tabs + search → Broken-source auto-check card → table
card → pagination (50/page).

- Head: `Library` + **Add Content** → `/add-content`.
- Tabs with counts: **All / Movies / Series / Animation / Draft /
  Processing N / ⚠ Broken N / ⚠ Missing episodes N / Upcoming / Trash N**.
  Right: search `Title or SX ID…` (max-width 300px). No Quality & Safety tab.
- Broken auto-check card: `Last check …` / `Next check …` pills; repeat
  select (Daily/Weekly), date, time, Auto-check toggle, **Check now**
  (equal heights); `Open Draft / Processing` small button → that tab.
  Embed probe rule: dead 404 → Broken; 403 not falsely broken; HTTP 200
  with internal "video not found" cannot be detected by status alone.
- Table head `Title | Type | Source | Status | Plays` (+ ⋯). Row: thumb
  40×57, bold title + SX ID pill + warning badge (`⚠ Missing episode`,
  `18+ Adult · Hidden`) + meta (year · language · seasons/episodes or
  failure reason); Type; Source (provider/storage + quality — admin only,
  never public); Status (Ready green / Broken red / Upcoming violet /
  Processing job pill + bar + step `Encoding 720p on Oracle · attempt 1/3`);
  **Player** or **Public view** small button; Plays; ⋯ menu. Footer
  `Showing N titles` + Prev/pages/Next. Mobile: head hidden, row reflows.
- ⋯ menu: Edit → `/add-content/[sxId]`, Replace source, Player, Public
  view, QR & link, Hide/Unhide where applicable, Move to Trash,
  Restore / Delete forever (Trash tab only).
- Draft/Processing tab = queue: position, step, %, ETA, reorder /
  process-first / pause / cancel / **Retry** after 3 failed attempts
  (serial Oracle queue; failure → Telegram private alert). Broken tab =
  dead sources + reason + fix. Missing episodes (yellow) → click episode →
  add source there. Upcoming = future no-source. Trash = 30-day restore
  (files + SX ID kept), then permanent delete; admin delete syncs to R2
  except Trash keeps files 30 days.
- Player popup (wide): custom player preview 16/9 (play, ±10s,
  Audio/Subtitles/Quality menus, fullscreen) + public-state line
  (`Public: Play` / `Coming Soon · ≈ N min` / `Hidden · 18+ Adult`).
  Public-view popup: Upcoming/Coming Soon/Ready/Hidden with disabled CTA.

Endpoints: `GET /v1/admin/titles?tab=&q=&page=`, `GET/PUT
/v1/admin/broken-check`, `POST /v1/admin/broken-check/run`,
`POST /v1/admin/titles/:sxId/trash|restore|hide`,
`DELETE /v1/admin/titles/:sxId` (forever, Trash only),
`POST /v1/admin/jobs/:id/reorder|pause|cancel|retry`,
`GET /v1/admin/titles/:sxId/preview` (player/public-view payload).
Empty per tab: "No broken sources", "Trash is empty", "No titles match" + Clear.

### 9.4 Discover (`/discover`, CONTENT) — key-gated phases

- Head: `Discover` + page tabs **Discover TMDB / Discover OMDb**. A phase
  tab is **hidden if its API key is unset** (§11); OMDb = search + IMDb
  rating only, no trending. Both unset → honest empty state pointing to
  `/api-keys` (never a blank page, never fake posters).
- Search card: `Search TMDB…` (name/year) + **Search TMDB** primary
  (OMDb phase: `Search OMDb…` + **Search OMDb**).
- Rows in order (heading + poster grid **6 / 4 ≤1080px / 2 ≤560px**, art
  2/3 radius 11px): Trending Movies, Trending Series, Animation, Bangla,
  Hindi, Pakistani Drama, Korean. Poster: rating badge top-left (`★ 7.8`),
  **In Library ✓** badge stacked below it (never overlapping title),
  title + year · type · language; button below **Add** primary →
  `/add-content` pre-filled, or **In Library · Edit** → that title's Edit.
  Cross-source In-Library detection (TMDB and OMDb agree on the same title).
- Endpoints: `GET /v1/admin/discover/phases` (which keys exist),
  `GET /v1/admin/discover/tmdb/rows`, `GET /v1/admin/discover/tmdb/search?q=&year=`,
  `GET /v1/admin/discover/omdb/search?q=&year=`. Server-side only; keys
  never reach the browser. Empty: "No results" + Clear.

### 9.5 Rows (`/rows`, CONTENT) — Hero + home preview + row controls

Layout: Hero card → page tabs → 3 stat cards → Home preview card →
row-control groups → Page structure card.

- **Hero card:** head `Hero` + `{Page} · N / 5 slides` + Hero On/Off toggle
  + segmented **Home / Movies / Series / Animation** (right). Stage 16/6.2
  with arrows + dots; below **5 slot rows** (number, title select, ↑ ↓ ✕;
  first ↑ / last ↓ disabled). 4–5 banners; pick/reorder/remove here;
  per-title Hero On/Off also in Add Content. Hero Off dims stage. Each page
  own hero + On/Off (Home = Movie+Series mixed; Animation separate).
- **Page tabs:** **Home 🔒 / Movies / Series / Animation** (Home locked).
- **Stats `g3`:** Showing / Waiting / Off counts.
- **Home preview** (dark `#08080a`): head + `N rows` + LIVE pill; hero
  preview + dots; every row in order as horizontal poster rail (basis
  132px, hover side arrows, Top-10 rank badges, Continue progress bars).
  Cards not clickable — mirror of live public site, updates with public
  data/design. Personal rows first (For You, Continue Watching, Because
  You Watched), then the 27 home rows (§6.2 exact order).
- **Row controls** grouped cards: **Personal 3/3**, **Top 5/5**,
  **Country & Industry 9/9**, **Dub 4/4**, **Genre 9/9** — each row line:
  name + title count + On/Off toggle; click row → row popup (minimum
  titles, default 6, personal 1–2; current titles). Off → titles flow to
  other rows; On → return. Empty auto-hide publicly; new
  category/language/platform auto-creates a row; one title one home row
  (New exempt); one mixed OTT row Home only; Top 10 Bangladesh by BD views
  with small rank number, not manual.
- **Page structure:** Movies/Series serial 50 + Load More default, rows-view
  toggle; Animation separate; **Search filters** toggle On.
- Endpoints: `GET /v1/admin/rows?page=`, `PUT /v1/admin/rows/:key`
  (enabled/min), `GET/PUT /v1/admin/hero/:page` (enabled + 5 slots),
  `GET /v1/admin/rows/preview?page=home`. Empty: row `0 titles` + Waiting;
  hero no slides → empty stage, selects still usable.

### 9.6 Requests (`/requests`, CONTENT)

Layout: head → request cards (single column) → Comment moderation link
card → Searches-with-no-results card.

- Head: `Requests` + Realtime pill.
- Request card: thumb, title + year, meta `N requests · Type` / `Today` /
  `Yesterday`; **Dismiss** small + **Add** small primary → `/add-content`
  pre-filled (TMDB match + poster), or **Review & add** when match
  uncertain. In-library → `In Library ✓` (+ Upcoming badge), no Add.
  Publish notifies the requester only (no broadcast).
- Comment moderation card: row + **Comments →** → `/comments`.
- Zero-result searches: quoted query, meta (type/language · Last 7 days),
  bar + `N searches`, **Add** → `/add-content` pre-filled with query.
- Endpoints: `GET /v1/admin/requests`, `POST /v1/admin/requests/:id/dismiss`,
  `GET /v1/admin/search-misses`. Empty: "No pending requests";
  "No missed searches this week".

---

### 9.7 Media Server (`/media-server`, MEDIA)

Layout: head → Providers heading + provider cards → Your storage heading +
storage cards → Provider performance → Orphaned R2 files → Download settings.
Full type system + per-type forms: **§10** (owner-restored names).

- Head: `Media Server` + **Add provider** primary → provider popup (type
  picker first, §10).
- Provider card (one per provider): logo tile 46×46, name + type badge
  (Embed / HLS-Direct / API / Upload-Storage / Oracle-R2 / Bunny) +
  `Ready ✓`/`Failed` badge (+ `Plays first` where applicable), meta
  `N titles live` (+ `· N broken`), mono template/base URL, **Edit** small
  primary → provider popup (never a form below the fold).
- Your storage: **Cloudflare R2 + Oracle worker** card (usage bar,
  used/quota, **Processing in Library** → `/library?tab=draft-processing`,
  **Settings** → API Keys R2 popup) and **Bunny Stream** card
  (used · N videos, **Settings** → API Keys Bunny popup).
- Provider performance: row per provider — name, type, Healthy/Slow/Weak +
  score bar + score (broken/slow history; real data only).
- Orphaned R2 files: head + total size; rows path + reason, size,
  **Delete** small danger → confirm. Manual only, never auto-delete.
- Download settings: Website download toggle, App download toggle, Who can
  download select (All signed-in / Premium only), Link expiry value.
  Default OFF + premium until owner decides gate (§16). Rules: manual link
  (R2 auto-fill), own/licensed flagged only, embed never, guests never.
- Endpoints: `GET/POST /v1/admin/media-providers`,
  `PUT/DELETE /v1/admin/media-providers/:id` (save = auto-check),
  `GET /v1/admin/storage`, `GET /v1/admin/orphans`,
  `DELETE /v1/admin/orphans/:id`, `GET/PUT /v1/admin/download-settings`.
  Empty: "No providers yet" + Add provider; "No orphaned files".

### 9.8 API Keys (`/api-keys`, MEDIA)

Layout: head → key cards `g3` (3/row, 2 ≤1080px, 1 ≤560px). Full grouped
Add API catalog: **§11** (owner-restored groups — never a blank popup).

- Head: `API Keys` + **Add API** primary → Add API popup (grouped picker,
  §11; pick provider first, only its fields open).
- Key card (whole card is button, padding 20px, logo 44×44): name, status
  badge (**Ready ✓** green / **Failed** red / **Not connected** grey),
  `Configure →`. Default order: TMDB, Bunny Stream, Cloudflare R2, Resend
  Email, OpenSubtitles, Telegram Bot, Sentry, Facebook Page, Discord
  (grouped additions from §11 append in group order).
- Configure popup per provider: all its fields, masked secret inputs, Save
  auto-checks, result tiny Ready ✓ / Failed only (no Test button, no
  tested-ago text). Keys never shown in full, never in Backup/chat.
- Endpoints: `GET /v1/admin/api-keys` (masked + status),
  `GET /v1/admin/api-keys/catalog` (groups/providers/field schema),
  `PUT /v1/admin/api-keys/:provider` (save + auto-check),
  `DELETE /v1/admin/api-keys/:provider` (disconnect, confirm).
  Empty: no key = Not connected card, still opens configure popup.

### 9.9 Auto Post (`/auto-post`, MEDIA) — Telegram / Facebook / Discord

Layout: head → channel cards `g3` → `g21` (One post + Templates) → `g21`
(Recent posts + phone preview) → `g21` (Private alerts + phone preview).

- Head: `Auto Post` + **Send test post** (confirm modal: test goes to the
  real channel).
- Channel cards: **Telegram / Facebook / Discord** — logo, name,
  handle/channel, `Connected ✓` / `Not connected`, Auto post toggle
  (disabled when not connected), **Configure**/**Connect** small →
  config popup for that channel (same credential form as §11 Social Auto
  Post group; one store, two doors). Off channels dimmed. Honest
  Not connected until keys saved — never fake-connected. Facebook needs
  Meta permission/token-expiry handling (§16).
- **One post, every channel:** toggles New title published / New episode /
  Coming Soon; Image `Auto` (banner/backdrop first, poster fallback) +
  caption + Watch button.
- **Templates:** brand tabs Telegram/Facebook/Discord; textarea min-height
  150px mono variables; chips `{title} {year} {type} {rating} {quality}
  {language} {story} {link}` click-inserts; **Save template** (disabled
  until edited) + **Send test post**.
- **Recent posts** + phone preview (max-width 330px; banner, caption, Watch
  button; preview style switches with template tab): rows title, time,
  per-channel Sent ✓ / Not connected.
- **Private alerts** (admin-only, Telegram) + phone preview: toggles
  Processing failed / Source broken / Site or API down / Admin login new
  device / Too many attempts / New request; **Send test alert**.
- Endpoints: `GET/PUT /v1/admin/auto-post` (channels/triggers/alerts),
  `PUT /v1/admin/auto-post/templates/:channel`,
  `POST /v1/admin/auto-post/test-post`, `POST /v1/admin/auto-post/test-alert`,
  `GET /v1/admin/auto-post/recent`. Empty: "No posts yet".

### 9.10 Users (`/users`, PEOPLE & SITE)

Layout: head → 4 stat cards → Sign-in methods `g4` → tabs + search → user
table → `g2` (Account lifecycle + Per-user controls) → 2FA card → Devices
& 2FA.

- Head: `Users` + Realtime pill. Stats: Total users, Online now, Premium,
  Banned. Sign-in methods: Email + Password `On`, Google `Setup pending`,
  Sign in with Apple `Setup pending`, Guest `On` (honest pending).
- Tabs All / Active / Premium / Banned; search `Name or email…`.
- Table head `User | Login | Profiles | Last active | Status` (+ ⋯). Row:
  avatar initial, name + masked email, login method, `N profiles`, last
  active, status badge (Active/Premium/Banned/Guest), ⋯ → **user popup**:
  account details, activity, devices/sessions, force logout, IP ban
  (shared-network caution), 2FA status/reset, Premium grant/revoke,
  **Adult grant/revoke (Door 1)**, direct message to this one user,
  edit/delete/reset. No all-user broadcast anywhere. Profiles Free 3 /
  Premium 5 + Kids + PIN, main profile controls all; over-limit profiles
  lock (not delete) if Premium ends; coin days do not unlock profiles.
- Adult two doors: visible only with BOTH admin grant here AND user's own
  profile 18+ toggle; either closed = hidden everywhere incl. search, no
  Adult row. TMDB 18+ (violence) stays public.
- Account lifecycle rows: Email verification `Optional`, Forgot password
  status, Account deletion `Password + OTP`, Guest → account `Data kept`.
  Per-user controls rows: Ban/unban, Force logout everywhere, Premium
  status (actions in popup; rows are status). 2FA card: Never forced
  `Opt-in`, Lost phone `Recovery available`. Devices & 2FA: device list /
  2FA status / log out all (`In user menu`), 2FA reset + **Reset**.
- Notifications automatic (ban/premium/security/new title/request/comment);
  manual = custom message to ONE user only; no notification admin UI.
  Guests watch everything except Adult; first 3 days ad-free (§9.11).
- Endpoints: `GET /v1/admin/users?tab=&q=&page=`, `GET /v1/admin/users/:id`,
  `POST /v1/admin/users/:id/ban|unban|force-logout|ip-ban|message`,
  `PUT /v1/admin/users/:id/premium|adult-grant`,
  `POST /v1/admin/users/:id/2fa-reset`, `DELETE /v1/admin/users/:id`.
  Empty: "No users match"; "No banned users".

### 9.11 Premium & Coin (`/premium-coin`, PEOPLE & SITE)

Layout: head → 4 stats → `g2` (Premium plan & price + Payment
verification) → "Coin & Referral" heading → Coin → Referral → Guest
(full-width stack in preview order).

- Head + status pill (e.g. `Gateway later` while no gateway keys — honest).
  Stats: Premium user, Payments to verify, Coins issued, Referral.
- **Premium plan & price:** `Price not set yet` badge while unset; Free row
  (Ads · 3 profiles, `With ads`), Premium row (Zero ads · 5 profiles ·
  download, `Ad-free`); Monthly + Yearly price (BDT) inputs `g2`; Premium
  starts instantly `Auto`; Auto-expire toggle; Grant/revoke → **Users →**;
  **Save plan** (disabled until edited). **Price 0 + on-sale never enables
  Subscribe.** Free = ads, Premium = ad-free auto-expire, Netflix-style
  Subscribe; coin/referral separate, MovieBox-style.
- **Payment verification:** `N waiting` badge; queue rows (user · method
  bKash/Nagad/card · plan, masked txn, paid-ago, `Needs re-check`) with
  **Re-check** / **Activate Premium** primary / **Dismiss** danger; method
  toggles bKash/Nagad, Debit/credit card; Subscription history `Auto`.
  Order ID before money moves; webhook auto-verifies; undetected payment =
  pending re-check queue, never pay again; period starts at verification.
- **Coin — earn & spend:** `g2` Coin per rewarded ad, Max rewarded ads/day,
  Daily sign-in coin, Rewarded ad length select (Skippable after 5 sec /
  Watch full ad); spend 1 day = 100, 2 days = 180, 3 days = editable,
  7 days = 500 (**maximum — coin never buys more than 7 days**); Adjust a
  user's coin → **Adjust** popup; **Save coin rules**. Reward only on
  server-verified completed view (anti-fraud).
- **Referral:** Coin per referral, New user gets (coin) `g2`; trial tabs
  **3 days / 14 days** (undecided, default 3 — §16); same-device/fake guard
  toggle; history rows (inviter, joined/pending, credited/Held; reward
  after referred user active); **Save referral rules**. Referral history
  visible to the user publicly; unique link/code per user.
- **Guest — first 3 days ad-free:** Ad-free days input (default 3),
  After-that sign-in popup select (Small on every entry / Once a day / Off)
  `g2`; Day 1–3 / Day 4 onward / Guest signs up rows; **Save guest rules**.
- Endpoints: `GET/PUT /v1/admin/premium/plan`,
  `GET /v1/admin/premium/payments`, `POST …/payments/:id/recheck|activate|dismiss`,
  `GET/PUT /v1/admin/coin/rules`, `POST /v1/admin/coin/adjust`,
  `GET/PUT /v1/admin/referral/rules`, `GET /v1/admin/referral/history`,
  `GET/PUT /v1/admin/guest/rules`.
  Empty: "No payments waiting"; "No referrals yet".

### 9.12 Comments (`/comments`, PEOPLE & SITE)

Layout: head → Comment rules card → tabs → comment cards.
Rules: Normal auto-publish toggle; Suspicious held toggle; Approve/Reject
`Auto notify` row. (Account required; auto-approve; suspicious → review;
user notified either way; owner can delete published.)
Tabs **Review N / Published N**. Card: avatar, name · title · time ago,
state badge (`In review · External link` / `Abuse detected` / `Spam
pattern`), text; Review: **Reject** danger + **Approve** primary;
Published: **Delete**.
Endpoints: `GET/PUT /v1/admin/comments/rules`,
`GET /v1/admin/comments?tab=`, `POST /v1/admin/comments/:id/approve|reject`,
`DELETE /v1/admin/comments/:id`.
Empty: "Nothing to review"; "No published comments".

### 9.13 Announcements (`/announcements`, PEOPLE & SITE)

Layout `g21`: left New announcement + App preview; right Live now +
Previous; then Announcement rotation full width.
New: Title, Message textarea, Website toggle, App toggle, Duration select
(3 days / 7 days / Until I turn it off), **Publish announcement** (disabled
until valid). App preview phone (Notice, title, message, **OK** full
width) + poster tiles. Live now: title, Website/App badges, **Turn off**
small danger. Previous: ended rows + `Ended` badge. Rotation: ordered
slides (1 Announcement, 2 Premium/ad-free, 3 Telegram) each On/Off; Rotate
every N seconds (3–30, width 84px); **Save rotation**. Admin-editable
end-to-end — no built-in slides admin cannot see/edit.
Endpoints: `GET/POST /v1/admin/announcements`,
`POST /v1/admin/announcements/:id/turn-off`,
`GET/PUT /v1/admin/announcements/rotation`.
Empty: "No announcement live"; previous hides or "No previous announcements".

### 9.14 Ads / Income (`/ads-income`, PEOPLE & SITE)

Layout: head → placement cards `g3` (**6 cards**) → Player ad rules →
Income. Head pill `Ad network not connected` (honest; ads fail-closed —
no empty ad-code boxes loading publicly).
Placements (art tile + name + toggle, default Off until network connected):
Strip under hero; Detail above screenshots; Detail below screenshots; Own
player — start/mid/end; Embed player — start only; Rewarded ad (coin).
Player rules `g2`: own pre-roll / mid-roll / post-roll toggles, Mid-roll at
minutes (`e.g. 30, 60, 90`), Embed pre-roll only, Popup ads in player
(default Off), Rewarded prompt select (Every 1 hour / About every 1.5
hours / Off); **Save ad rules**. Premium/coin ad-free overrides all; guest
3-day rule lives in Premium & Coin (never duplicated here). Embed: ad
first, then embed auto-plays, no end ad. Income: **Connect ad network**;
`g3` Today / This month / Total (`—` until connected, never fake).
Endpoints: `GET/PUT /v1/admin/ads` (placements + rules),
`GET /v1/admin/ads/income`. Empty: figures `—` + Connect; placements
toggleable but serve nothing until connected.

### 9.15 App (`/app`, PEOPLE & SITE) — control-only, app paused

Layout: head → `g3` → App version & force update → `g2` (App health + App
Activity). Head pill `App paused`. Simplified 3 groups; removed clutter
never returns; app work resumes only after website launch.
1· Maintenance & warning: Maintenance toggle, Warning popup toggle, Popup
message textarea, Minimum supported version. 2· Download: App download
toggle, MKV file check status, Player errors (7 days) count. Force update:
mode cards (breaking = mandatory at once, popup every entry; bug-fix =
3/5/7-day grace then mandatory); New version + Older stop working inputs;
**Apply rule** primary + **Emergency: lift the rule**; phone preview
(Update required + **Update now**); confirm modal (affects every phone).
App health: Titles failing / Crash / Broken downloads (`No data` until
real). App Activity: `Last 30 days` + **View activity** → grouped popup
(30-day auto-delete).
Endpoints: `GET/PUT /v1/admin/app`, `POST /v1/admin/app/force-update`,
`POST /v1/admin/app/force-update/lift`, `GET /v1/admin/app/health`,
`GET /v1/admin/app/activity`. Empty: health `No data`; "No app activity".

### 9.16 Site / SEO (`/site-seo`, PEOPLE & SITE)

Layout: `g2` (Site + SEO) → Addresses → Help/Terms/DMCA editor → Sitemap.
Site: Site name, Tagline, Telegram inputs; **Save** (disabled until edited).
SEO rows: Structured data `Ready`, IndexNow status, Cloudflare Analytics
`Running` (real states only). Addresses: mystreamx.site /
admin.mystreamx.site / api.mystreamx.site / media.mystreamx.site, each
`Live` badge. Editor: Terms & Conditions, Privacy Policy, DMCA, Help
Center rows, each **Edit** → editor popup (textarea + Save); public pages
open without sign-in, no home-bypass. Sitemap: address + `Automatic ✓`;
stats `g4` (URLs / Titles / Pages & rows / Excluded); sub-sitemaps
(movies/series/animation/pages.xml + counts + `Ready`); Last regenerated;
Search engines `Connected`; **View sitemap** (XML popup), **Regenerate
now**, **Copy sitemap address**. Auto-generates (slug+SX ID canonical,
ID short link); IndexNow on publish; structured data real TMDB only;
per-title OG/Twitter server-rendered (share card); Adult never generates a
public share card; true 404 for unknown title/SX routes.
Endpoints: `GET/PUT /v1/admin/site`, `GET/PUT /v1/admin/site/content/:key`,
`GET /v1/admin/seo/sitemap`, `POST /v1/admin/seo/sitemap/regenerate`.
Empty: counts real 0/`—`, never sample numbers.

### 9.17 Security (`/security`, SYSTEM)

Layout: head → Log retention card → sub-tabs → panels.
Log retention: `30 days` badge; `Login Activity · Audit Log · App
Activity` + `Automatic` (all logs incl. Audit auto-delete 30 days).
Sub-tabs: **Account Security / Active Sessions / Login Activity / Sign-in
methods / Audit Log**.
Account Security `g2`: Access card (Cloudflare Access On, StreamX login
On, PC QR + phone Face ID status, 24-hour session On); Key security
(Strengthen encryption key `Your action`, No public admin link On).
Active Sessions: **Log out everywhere** danger (confirm — this device
too); rows device · browser, `This device`/`New device`, place · ago ·
method · masked IP, **Recognise** + **Log out** per other session.
Login Activity: filters All/Successful/Failed/Blocked + search
`Device, place, IP…`; rows result badge/device/method/masked IP/time;
10–20/page. Sign-in methods `g2`+`g2`: Step 1 Cloudflare Access (Face ID,
fingerprint, Email code alone Off); Step 2 StreamX Admin (Face
ID/fingerprint, PC QR status, Email code Fallback, Password Removed);
Passkeys (rows + **Remove passkey** danger; current cannot be removed);
Recovery codes (`N remaining`, **View codes** one-time modal, **Generate
new**). Passwordless NOT approved (§5/§16). Audit Log: filters
All/Content/Users/Settings/Security + search `Title, user or setting…`;
rows category badge/action/change/device/time; pagination.
Endpoints: `GET /v1/admin/security/overview|sessions|login-activity|audit`,
`POST /v1/admin/security/sessions/:id/logout|recognise`,
`POST /v1/admin/security/logout-everywhere`,
`GET/DELETE /v1/admin/security/passkeys/:id`,
`POST /v1/admin/security/recovery-codes/view|regenerate`.
Empty: no sessions beyond this device; "No entries match".

### 9.18 System / Backup (`/system-backup`, SYSTEM)

Layout: head → `g21` (Full database backup left 2fr; Services + Activity
right 1fr stacked). Head: version pill + **Back up now**.
Full DB backup (catalog + users + profiles + My List + history + requests
— full DB, not catalog-only): interval chips **1/5/7/30-day** + custom
days (width 88px) + **Save**; schedule row (`Every N days · next {date}`);
Monthly restore test (`Last test: {date} ✓` + **Test now**); Copies rows
(date, `Latest`, titles · users · size · private R2) with **Download** +
**Restore** danger (confirm naming the copy). Keep latest **4** in private
R2. API keys never in Backup JSON.
Services rows: Website, Admin, API, Database, Storage, Oracle worker,
Error monitoring — host/provider meta + badge (Live/Ready/Running/Later +
honest warnings). Activity: Today / Yesterday / This week grouped rows.
Endpoints: `GET /v1/admin/system`, `POST /v1/admin/system/backup`,
`PUT /v1/admin/system/backup/schedule`, `POST /v1/admin/system/backup/test`,
`GET /v1/admin/system/backup/:id/download`,
`POST /v1/admin/system/backup/:id/restore`.
Empty: "No backups yet" + Back up now; "No activity".

---

## 10. Media Server — Add Provider types & per-type forms (owner-restored)

The locked preview lost the provider-type names (blank/generic picker).
Owner latest restores them. **Add provider** popup = type picker first
(six named type cards, icon + name + one-line purpose), then **only that
type's form** opens. Edit opens the same popup pre-filled with its type
locked (type change = delete + re-add, so saved sources never silently
change meaning). Save auto-checks server-side; failure reason inside the
popup; success = `Ready ✓` card. Provider names/URLs are admin-only —
viewers never see them. Lawful scope only: owner's own/licensed sources
and owner-pasted provider links; no hard-coded free embed resolvers
(VidSrc/2Embed/SmashyStream/Embed.su/Universal Resolver/CloudStream/
EarnVids declined — never re-propose).

### 10.1 The six types

| # | Type (exact name) | Badge | Purpose | Used in Add Content as |
|---|---|---|---|---|
| 1 | **Embed** | Embed | Third-party player iframe from owner-pasted movie/episode URL template | Watch source → Embed provider button |
| 2 | **HLS / Direct** | HLS-Direct | Direct HLS (`.m3u8`) or direct file URL pattern on a host the owner controls/licensed | Watch source → Remote/Direct playback |
| 3 | **API Provider** | API | Provider with a documented API that returns a playable source per title/episode | Watch source → Embed/API provider button |
| 4 | **Upload / Storage** | Upload-Storage | Generic S3-compatible storage the owner uploads to | Direct upload destination |
| 5 | **Oracle + R2** | Oracle-R2 | StreamX processing pipeline: Oracle worker encodes/packages, Cloudflare R2 stores/serves | Direct upload / Remote link destination (default) |
| 6 | **Bunny Stream** | Bunny | Bunny Stream library upload + CDN playback | Direct upload / Remote link destination |

Types 5 and 6 are first-class named types (not buried inside Upload/
Storage) because the owner picks between them per title. Type 4 remains
for any other S3-compatible bucket added later. Credentials for 5/6 come
from the single credential store (§11 Video Storage group) — the provider
form references them, it does not duplicate secret entry.

### 10.2 Per-type forms (fields, check, failure)

**Common head (all types):** Provider name\* · Type (picker, locked on
edit) · `Plays first` toggle (default source order) · Enabled toggle.
Common foot: Cancel + **Save provider** primary (disabled until valid/
edited) + red error box directly above foot on failure.

**1 · Embed form:**
- Movie URL template\* (mono) with `{tmdb}` placeholder; Episode URL
  template with `{tmdb} {season} {episode}` (example numeric links
  auto-convert to placeholders on paste).
- Sandbox host (exact host allowed in iframe sandbox) \*.
- Live preview line: template filled with a sample TMDB ID + HTTP status
  badge (probe on blur). Save check: template parses, placeholders valid,
  probe not dead-404 (403 ≠ broken). Failure reason names the template/probe.

**2 · HLS / Direct form:**
- Base URL\* (mono, https), Path pattern\* with `{tmdb}/{season}/{episode}`
  placeholders, Format select (HLS `.m3u8` / MP4 / MKV-warning), Signed-URL
  toggle + expiry minutes (signed links stay out of HTML/cache).
- Save check: base reachable, pattern valid, HEAD/GET probe of a filled
  sample path returns playable content-type or honest Failed + reason.

**3 · API Provider form:**
- Base URL\*, Auth type select (Bearer token / API-key header / Basic),
  Header name (for API-key type), Masked key/secret\* (write-only),
  Endpoint path\* with `{tmdb}/{season}/{episode}`, Response field path
  (JSON path to playable URL).
- Save check: authenticated test call with a known ID; Ready only if a
  playable URL field returns; Failed shows status/reason, never the key.

**4 · Upload / Storage form:**
- Endpoint\*, Region, Bucket\*, Access key ID\* (masked), Secret access
  key\* (masked, write-only), CDN/public base URL\*, Path prefix.
- Save check: list/head bucket + signed test PUT/DELETE of a probe object;
  Failed shows provider error code (no secret echo).

**5 · Oracle + R2 form:**
- R2 credential status line (Ready ✓ / Not connected + **Configure →**
  API Keys R2 popup), Oracle worker status line (Ready/Offline + queue
  counts), Public media domain (media.mystreamx.site), Processing profile
  select (Auto quality ladder, 1080p-first ABR), Keep-original toggle.
- No secret fields here (single store, §11). Save check: R2 reachable +
  worker heartbeat fresh; otherwise Failed + which half is missing.
  Pipeline behaviour: serial queue, reorder/emergency-first, pause/cancel,
  3 retries → Failed + Telegram alert; H.264+AAC packaged without
  re-encode where possible; audio-import without video re-encode.

**6 · Bunny Stream form:**
- Bunny credential status line (Ready ✓ / Not connected + **Configure →**
  API Keys Bunny popup), Library ID (from credential), CDN hostname,
  Token-auth toggle + expiry.
- No secret fields here (single store, §11). Save check: Bunny API list
  call succeeds; Failed shows reason. Usage (used · N videos) feeds the
  Your-storage card + dashboard Storage & worker.

### 10.3 Provider card, performance, deletion

Card per §9.7 (type badge uses the exact names above). Performance score
from real broken/slow/play counts per provider (Healthy/Slow/Weak).
Deleting a provider with live titles: confirm modal naming `N titles`
affected; those sources become No source (titles stay, never cascade-
deleted). `Plays first` is exclusive per source kind — setting it clears
the previous holder, audit-logged.

Endpoints: `GET /v1/admin/media-providers/types` (six types + field
schema, so the popup is never blank), `POST /v1/admin/media-providers`
`{type, name, config, secret?}` → auto-check result,
`PUT /v1/admin/media-providers/:id`, `DELETE /v1/admin/media-providers/:id`,
`POST /v1/admin/media-providers/probe` (template/link probe for live badge).

---

## 11. API Keys — Add API groups & catalog (owner-restored)

The preview Add API popup was blank. Owner latest: **grouped catalog,
never blank.** **Add API** popup = seven named groups (accordion/list,
group name + provider count + connected count); pick a provider → only
its fields open (configure form). Same form opens from its key card
(`Configure →`), from Media Server Settings buttons, and from Auto Post
Connect buttons — one credential store, many doors. Save auto-checks;
tiny Ready ✓ / Failed only; masked write-only secrets; disconnect =
confirm modal. A provider with no key still shows its card as
Not connected. Discover phases (§9.4) and Auto Post channels (§9.9) read
their connected state from here.

### 11.1 The seven groups

| Group | Providers in catalog | What it unlocks |
|---|---|---|
| **Metadata & Images** | TMDB, OMDb | Add Content lookup/autofill, Discover phases, cast/poster/banner, IMDb rating (OMDb) |
| **Video Storage** | Cloudflare R2, Bunny Stream, Oracle Worker | Upload/processing destinations (§10 types 5–6), storage usage, backups (private R2) |
| **Subtitles** | OpenSubtitles | Auto-fetch subtitles on TMDB add, subtitle availability line |
| **Email & Alerts** | Resend Email, Telegram Bot (private alerts) | Forgot-password/account email, owner private alerts |
| **Error / Analytics** | Sentry, Cloudflare Analytics, IndexNow | Error monitoring, traffic stats, search-engine ping on publish |
| **Social Auto Post** | Telegram Channel, Facebook Page, Discord | Auto Post channels (§9.9) |
| **Other** | Payment gateway (bKash/Nagad/card), Rewarded ad network, Google Sign-In, Apple Sign-In | Premium checkout, coin rewarded ads, social login — all honest Setup pending until owner connects |

Telegram appears twice on purpose: bot-for-alerts (Email & Alerts) and
channel-for-posts (Social Auto Post) are separate credentials/destinations
in the preview logic; the form labels them distinctly so they are never
confused. If the owner later wants one Telegram credential, that is a
one-line catalog change (§16).

### 11.2 Per-provider fields (known counts locked; rest flagged)

Field counts marked ◆ are locked in PRD/spec. Others are the minimum
honest form for that provider and must be confirmed against the real
provider console at build time (§16) — the popup still renders named
fields, never blank.

| Provider | Group | Fields | Save auto-check |
|---|---|---|---|
| TMDB ◆1 | Metadata & Images | API key / read token\* (masked) | TMDB configuration call → Ready/Failed; unlocks Discover TMDB phase |
| OMDb | Metadata & Images | API key\* (masked) | OMDb lookup call; unlocks Discover OMDb phase |
| Cloudflare R2 ◆4 | Video Storage | Account ID, Access key ID, Secret access key (masked), Bucket (+ public domain shown) | Bucket head + probe object; feeds §10 type 5 + storage card |
| Bunny Stream ◆3 | Video Storage | Library ID, API key (masked), CDN hostname | Library list call; feeds §10 type 6 + usage |
| Oracle Worker | Video Storage | Worker endpoint, Service token (masked, generated — owner copies to VM) | Heartbeat fresh → Ready; else Offline |
| OpenSubtitles ◆2 | Subtitles | API key (masked), Username/password or token (masked) | Auth/search call |
| Resend Email ◆2 | Email & Alerts | API key (masked), From address | Domain/key verify call; forgot-password depends on this |
| Telegram Bot (alerts) | Email & Alerts | Bot token (masked), Owner chat ID | `getMe` + test alert on demand (§9.9) |
| Sentry | Error / Analytics | DSN (masked) | DSN parse + test event |
| Cloudflare Analytics | Error / Analytics | Site token (masked) / account reference | Token verify; Site/SEO row state |
| IndexNow | Error / Analytics | IndexNow key (masked), Host | Key file reachable check |
| Telegram Channel | Social Auto Post | Bot token (masked), Channel handle/ID | `getMe` + channel post permission |
| Facebook Page | Social Auto Post | Page ID, Page access token (masked), token expiry shown | Page read call; Meta permission + expiry handling (§16) |
| Discord | Social Auto Post | Webhook URL or Bot token + Channel ID (masked) | Webhook/bot verify |
| Payment gateway | Other | Provider select (bKash/Nagad/card), Merchant ID, API key/secret (masked), Webhook secret (masked) | Sandbox/verify call; until then Premium pill `Gateway later`, orders stay pending-verify |
| Rewarded ad network | Other | Network select, App/unit IDs, Server callback secret (masked) | Callback signature test; coin reward server-verified only |
| Google Sign-In | Other | Client ID, Client secret (masked) | OAuth config verify; Users card `Setup pending` until Ready |
| Apple Sign-In | Other | Team ID, Key ID, Private key (masked) | Config verify; Users card `Setup pending` until Ready |

Default key-card order on the page (§9.8) is preserved for the nine
preview cards; grouped additions appear after them in group order above.
Sidebar red badge = failed + not-connected count across the catalog the
owner has chosen to surface (default: the nine preview cards — §16).

Endpoints: `GET /v1/admin/api-keys/catalog` (7 groups, providers, field
schema, connected state — popup source, never blank),
`GET /v1/admin/api-keys`, `PUT /v1/admin/api-keys/:provider`,
`DELETE /v1/admin/api-keys/:provider`.

---

## 12. Function matrix (control → action → endpoint → destination)

Every visible control. "—" endpoint = pure navigation/local UI with no
server call. No dead buttons, no toast-only clicks.

### 12.1 Shell

| Control | Action | Endpoint | Destination |
|---|---|---|---|
| Sidebar nav item (×18) | Open section | — | §4.1 route |
| Burger / scrim / Esc | Open/close drawer | — | Same page |
| Search icon / Ctrl+K | Open search popup | `GET /v1/admin/search?q=&context=` | Result → `/add-content/[sxId]` |
| Bell icon | Open alerts popup | `GET /v1/admin/alerts` | Row → fixing section/list |
| LIVE pill | Display Dhaka clock | — | — |

### 12.2 Dashboard

| Control | Action | Endpoint | Destination |
|---|---|---|---|
| Add Content (head) | New title | — | `/add-content` |
| Website running bar | Health popup | `GET /v1/admin/health` | Problem row → fixing section |
| Attention: Broken / Draft-Processing / Requests / No source | Filtered list | — | `/library?tab=…` / `/requests` |
| Catalog `Library →` | Open Library | — | `/library` |
| Storage Settings (unconnected) | Configure storage | — | `/api-keys` / `/media-server` |
| Task Add / Add season | Prefilled add | — | `/add-content` pre-filled |

### 12.3 Add Content

| Control | Action | Endpoint | Destination |
|---|---|---|---|
| Movie/Series/Animation tabs | Switch type form | — | Same page |
| Search (+Enter) | Lookup + autofill / pick list / duplicate block | `POST /v1/admin/titles/lookup` | Duplicate → existing Edit |
| Picker chips / expand / picker search | Select taxonomy | `GET /v1/admin/taxonomies` | Same form |
| New collection chip | Create collection | `POST /v1/admin/collections` | Chip selected |
| Screenshot Add image / Add link / ✕ | Add/remove screenshot | `POST /v1/admin/uploads/image`, form state | Rail updates |
| Upload image (poster/banner) / ✕ | Replace art | `POST /v1/admin/uploads/image` | Art updates |
| Clear cached images & details | Refetch metadata/art | `POST /v1/admin/titles/lookup` | Form refreshed |
| Add season / episode Add source | Episode system | `POST …/seasons`, `PUT …/episodes/:id/source` | Episode row updates |
| Source type cards (×4) | Switch source form | — | Same card |
| Embed provider buttons / New provider | Pick / create provider | `GET /v1/admin/media-providers` | New → `/media-server` |
| Choose file / drop zone | Direct upload | Signed upload via API | Progress in card |
| Remote link paste | Probe container/quality | `POST /v1/admin/probe-link` | Probe line updates |
| Save/Submit source | Save source, start processing if needed | `POST …/sources` | Status badge updates |
| Add Audio / Replace / delete track | Audio-import / track CRUD | `POST/DELETE …/tracks/…` | Track Manager updates |
| Add Subtitle / delete | Subtitle CRUD | `POST/DELETE …/tracks/…` | Track Manager updates |
| Delete watch source from R2 | Confirm + delete | `DELETE …/sources/:id` | Source cleared |
| Save marker | Skip Intro/Recap | `PUT …/skip-marker` | Toast |
| Add quality / remove / Check link | Download links + probe | `PUT …/download-links`, `POST /v1/admin/probe-link` | Rows update |
| Copy canonical / short link | Clipboard | — | Toast "Copied" |
| Adult toggle / Hero toggle | Set flags | Form state → save | Bar state |
| Save draft | Save incomplete | `POST/PUT /v1/admin/titles…` | Draft/Processing |
| Submit / Publish | Validate (amber+shake) then publish flow | `POST …/publish` | Library / live when ready |

### 12.4 Library / Discover / Rows / Requests

| Control | Action | Endpoint | Destination |
|---|---|---|---|
| Library tabs / search / pagination | Filter list 50/page | `GET /v1/admin/titles?…` | Same page |
| Broken-check Save fields / Check now | Schedule / run check | `PUT /v1/admin/broken-check`, `POST …/run` | Counts update |
| Open Draft / Processing | Jump tab | — | `/library?tab=draft-processing` |
| Row Player / Public view | Preview popups | `GET …/titles/:sxId/preview` | Popup |
| ⋯ Edit / Replace source / QR & link / Hide / Trash / Restore / Delete forever | Title actions (confirm where destructive) | §9.3 endpoints | Edit page / list updates |
| Queue reorder / process-first / pause / cancel / Retry | Job control | `POST /v1/admin/jobs/:id/…` | Queue updates live |
| Discover TMDB/OMDb tabs | Switch phase (key-gated) | `GET /v1/admin/discover/phases` | Same page |
| Discover Search | Search phase | `GET …/discover/{tmdb,omdb}/search` | Poster grid |
| Poster Add / In Library · Edit | Add prefilled / edit | — | `/add-content` / Edit |
| Hero page segmented / On-Off / slot select / ↑ ↓ ✕ | Hero config | `PUT /v1/admin/hero/:page` | Stage + preview update |
| Rows page tabs | Switch page rows | `GET /v1/admin/rows?page=` | Same page |
| Row On/Off toggle / row click popup (min titles) | Row control | `PUT /v1/admin/rows/:key` | Preview updates |
| Page-structure toggles | Serial/rows, search filters | `PUT /v1/admin/rows/structure` | Same card |
| Request Add / Review & add / Dismiss | Request handling | `POST …/requests/:id/dismiss` | Add → `/add-content` prefilled |
| Comments → (Requests) | Moderation | — | `/comments` |
| Missed-search Add | Prefilled add | — | `/add-content` pre-filled |

### 12.5 Media / API Keys / Auto Post

| Control | Action | Endpoint | Destination |
|---|---|---|---|
| Add provider | Type picker (6 types) → per-type form | `GET …/media-providers/types` | Popup |
| Save provider | Save + auto-check | `POST/PUT …/media-providers…` | Ready ✓ card / Failed + reason |
| Provider Edit | Edit popup (type locked) | `PUT …/media-providers/:id` | Popup |
| Processing in Library | Queue | — | `/library?tab=draft-processing` |
| Storage Settings (R2/Bunny) | Configure credential | — | API Keys popup |
| Orphan Delete | Confirm + delete file | `DELETE /v1/admin/orphans/:id` | Row removed |
| Download toggles/select/expiry + Save | Download gate | `PUT /v1/admin/download-settings` | Toast |
| Add API | Grouped catalog (7 groups) → provider form | `GET /v1/admin/api-keys/catalog` | Popup (never blank) |
| Key card / Configure → | Provider form | `PUT /v1/admin/api-keys/:provider` | Ready ✓ / Failed |
| Disconnect key | Confirm + remove | `DELETE /v1/admin/api-keys/:provider` | Not connected |
| Channel Configure/Connect | Channel config popup | `PUT /v1/admin/api-keys/:provider` | Connected ✓ / honest failure |
| Channel Auto post toggle | Enable/disable (disabled if not connected) | `PUT /v1/admin/auto-post` | Card state |
| One-post toggles | Trigger selection | `PUT /v1/admin/auto-post` | Toast on save |
| Template tabs / variable chips / Save template | Template editing | `PUT …/auto-post/templates/:channel` | Preview updates |
| Send test post / Send test alert | Confirm → real send | `POST …/auto-post/test-post|test-alert` | Recent posts / alert log |

### 12.6 People & Site / System

| Control | Action | Endpoint | Destination |
|---|---|---|---|
| Users tabs/search/pagination | Filter users | `GET /v1/admin/users?…` | Same page |
| User ⋯ popup actions (ban, force logout, IP ban, 2FA reset, Premium, Adult grant, message, delete) | Per-user control | §9.10 endpoints | Popup/list updates |
| Save plan / Users → | Premium plan / grant | `PUT /v1/admin/premium/plan` | Toast / `/users` |
| Payment Re-check / Activate / Dismiss; method toggles | Verification queue | §9.11 endpoints | Queue updates |
| Save coin rules / Adjust popup | Coin config/balance | `PUT /v1/admin/coin/rules`, `POST …/adjust` | Toast |
| Save referral rules / trial tabs / guard toggle | Referral config | `PUT /v1/admin/referral/rules` | Toast |
| Save guest rules | Guest ad-free/popup | `PUT /v1/admin/guest/rules` | Toast |
| Comment rules toggles; Approve/Reject/Delete | Moderation | §9.12 endpoints | Lists update, user notified |
| Publish announcement / Turn off / Save rotation | Announcements | §9.13 endpoints | Live/Previous update |
| Ad placement toggles / Save ad rules / Connect ad network | Ads config | `PUT /v1/admin/ads` | Toast / §11 Other group |
| App toggles/message/version; Apply rule / Emergency lift (confirm); View activity | App control | §9.15 endpoints | Phone preview / popup |
| Site Save; content Edit popups; View/Regenerate/Copy sitemap | Site/SEO | §9.16 endpoints | Toast / XML popup / clipboard |
| Log out everywhere / session Recognise/Log out | Sessions (confirm) | §9.17 endpoints | Login page / list updates |
| Remove passkey / View codes / Generate new | Passkeys/recovery (confirm) | §9.17 endpoints | One-time modal |
| Login/Audit filters/search/pagination | Log browsing | `GET …/security/login-activity|audit` | Same tab |
| Back up now / interval Save / Test now / Download / Restore (confirm) | Backup system | §9.18 endpoints | Copies list updates |

---

## 13. Env names (names only — owner sets fresh values, never in chat)

```text
# apps/admin
NEXT_PUBLIC_API_URL=            # https://api.mystreamx.site
ADMIN_ORIGIN=                   # https://admin.mystreamx.site

# apps/web (public phase)
NEXT_PUBLIC_API_URL=
WEB_ORIGIN=                     # https://mystreamx.site

# apps/api
DATABASE_URL=                   # fresh Postgres
DATABASE_CA_CERT=               # if provider requires CA pinning
PROVIDER_KEYS_ENCRYPTION_KEY=   # AES-256-GCM key for §11 credentials (strong, owner-generated)
SESSION_COOKIE_SECRET=
REVALIDATE_SECRET=              # API → Next.js revalidation
ADMIN_ORIGIN=
WEB_ORIGIN=
WORKER_SERVICE_TOKEN=           # Oracle worker ↔ API (also set on worker VM)

# apps/worker (Oracle VM)
API_BASE_URL=
WORKER_SERVICE_TOKEN=
```

Provider credentials (TMDB, R2, Bunny, Resend, …) are **not** env vars:
owner enters them in API Keys (§11), stored encrypted in DB. Platform
secrets above are set in the hosting dashboards by the owner, guided
step-by-step in plain Bangla. Rotating `PROVIDER_KEYS_ENCRYPTION_KEY`
makes saved credentials unreadable — re-enter + auto-check in one sitting.

---

## 14. Build order (owner lock: admin → public → API → fresh DB)

Sequence lock stands: app PAUSED; website first (admin panel, upload
system, one finalized storage); small app-driven admin changes only after
website complete. Each phase ends with owner review; a plan/architecture
change stops for approval before continuing.

| Phase | Deliverable | Gate before next phase |
|---|---|---|
| **1. Admin panel** | All 18 sections + `/login`, preview-exact (§3–§4, §9–§11), against the §8/§12 contract with honest empty states (no sample data) | Owner human-like audit PC + mobile vs locked preview: every card size, row count, popup, click destination (§15). Admin design changes only with owner ask-first (admin LOCKED) |
| **2. Public site** | Dedicated pages, hero/rows (27+personal), detail/player, accounts/profiles, premium/coin/guest, Adult two doors, SEO/sitemap/OG | Owner audit vs public preview + admin carry-over (§6.2, spec §14); admin Home preview mirrors live public |
| **3. API connections** | Express `/v1` fully wired: auth 2 doors, catalog/processing, Discover, providers/keys auto-checks, auto-post, payments, realtime SSE, worker pipeline | End-to-end test per §12 row; every control proven against real endpoint; zero console/network errors |
| **4. Fresh DB** | Postgres schema (§6) + migrations + seeds (49 genres, 75 OTT, 27 rows, taxonomies) run in order on fresh database | Owner runs SQL guided A-to-Z; counts verified; backup/restore test passes; no old data imported |
| **5. Launch** | New accounts/domains wired, keys entered fresh via §11, deploy logs reviewed (red lines named, never erased by "completed"), live visual audit in owner's browser | Screenshot audit desktop + mobile each section; differences listed, not hidden |

Note on order tension (honest): phases 1–2 build UI against this contract
before the API/DB exist, so phase 1–2 acceptance is visual + interaction
with honest empty states; nothing is claimed "working live" until phase 3
proves each §12 row end-to-end. If the owner prefers API/DB earlier, that
is a plan change needing his explicit approval.

---

## 15. Acceptance checklist (visual, PC + mobile, every control)

- [ ] Shell: 254px sidebar, groups MAIN/CONTENT/MEDIA/PEOPLE & SITE/SYSTEM
      in §4.1 order, brand once, Realtime pill, badges live/zero-hidden,
      owner footer; topbar search+CtrlK once, LIVE+Dhaka clock, bell icon
      only + popup, avatar; no PREVIEW pill, no duplicate logo/search, no
      "Admin alert" text, no bottom bar.
- [ ] Sizes: content 1320px `36/40/84`; card radius 16px padding 22px;
      tokens/type §3; side-by-side with preview at same viewport, nothing
      enlarged; breakpoints 1080/900/560 per §3.3, no overflow/clipping.
- [ ] Dashboard realtime: Website bar + health popup; 4 stats one row
      (Online Now, Plays Today ±%, Total Titles, Users +today) ticking via
      SSE; Needs attention 4 one row → correct filtered destinations;
      Recent ~12 left + Catalog 4 rows + Storage & worker right (`g21`);
      Today's tasks full-width with working Add/Add-season.
- [ ] Add Content: Movie/Series/Animation tabs; one search + year
      (name/TMDB/IMDb/OMDb detect, duplicate block); pickers Genre 49 /
      OTT 75 collapsed+search+AUTO; cast slide; screenshots; poster/banner;
      episodes Auto Add + partial publish; 4 source types + probe;
      Track Manager audio-import; Skip marker; download links + Check;
      SX ID copy; Adult+Hero above Save draft/Submit; amber+shake, no checklist.
- [ ] Library tabs/counts/search/50-page; broken-check card; row
      Player/Public view/⋯; queue reorder/pause/cancel/Retry; Trash 30d.
- [ ] Discover: TMDB/OMDb phases hidden without key; search; 7 rows,
      posters 6/4/2, rating + In Library stacked; Add/Edit destinations.
- [ ] Rows/Hero: per-page hero 4–5 slots reorder, On/Off; page tabs Home
      locked; stats; Home preview mirror (27 rows + 3 personal, rank
      badges); grouped row controls + min-titles popup.
- [ ] Requests Add/Review/Dismiss; missed searches; Comments link.
- [ ] Media Server: **Add provider shows 6 named types** (Embed, HLS/
      Direct, API Provider, Upload/Storage, Oracle + R2, Bunny Stream),
      per-type form only, save auto-check + reason; storage cards;
      performance; orphans manual delete; download settings.
- [ ] API Keys: **Add API shows 7 named groups** (Metadata & Images,
      Video Storage, Subtitles, Email & Alerts, Error / Analytics, Social
      Auto Post, Other), never blank; per-provider masked form, Ready/
      Failed only; cards order/status; disconnect confirm.
- [ ] Auto Post: Telegram/Facebook/Discord cards + config popup, honest
      Not connected; one-post toggles; templates + chips + preview;
      recent posts; private alerts + test.
- [ ] Users/Premium/Comments/Announcements/Ads/App/Site-SEO/Security/
      System per §9.10–§9.18 block order, fields, popups, destinations,
      empty states; price-0 never enables Subscribe; ads fail-closed;
      logs 30-day; backup full-DB keep-4.
- [ ] Every §12 row works PC + mobile; Save disabled-until-edited;
      destructive confirms; Ctrl+K scoped → Edit; refresh stays; Back
      never exits to public; real data only; masked keys/emails/IPs;
      Bangladesh dates/times; screenshot audit attached, differences listed.

---

## 16. Gaps & decisions owed (honest — not decided in this blueprint)

**Owner decisions still owed (keep preview controls/defaults, do not decide in code):**
1. Referral trial 3 vs 14 days (default 3). 2. Premium monthly/yearly price
(set in admin; Subscribe closed at 0). 3. Download gate premium vs signed-in
(default OFF + premium). 4. Skip Intro/Recap public button yes/no (marker
storage ships). 5. Passwordless login variant (NOT approved; needs decision
+ recovery). 6. Six-month-inactive account auto-delete. 7. Kids maximum age
value. 8. Clutter removals if any (Ads standby, Rows manual CRUD, duplicate
download switch, Telegram in two places — §11.1 keeps both, labelled).

**Missing source data (must be supplied/seeded before phase 4):**
9. Full 49 genre names and 75 OTT platform names (counts locked, lists not
in PRD/spec). 10. Full language/country/special-category/collection seed
lists. 11. Discover row query definitions (Bangla/Hindi/Pakistani/Korean
filters, trending window). 12. Trending/Top-10-BD/For-You ranking windows
and thresholds (BD views window; For You after ~10–25 titles).

**External dependencies (honest Not connected until owner provides):**
13. Payment gateway keys (bKash/Nagad/card) — orders pending-verify, money
not lost. 14. Rewarded-ad network + ad network keys. 15. Oracle worker VM
creation + R2/Bunny accounts/keys (fresh). 16. Facebook Meta permission +
page token expiry process. 17. Google/Apple sign-in setup. 18. Resend key
+ From + forgot-password test. 19. Encryption key strength/rotation
procedure for the fresh project.

**Blueprint assumptions the owner may override:**
20. Comments grouped under PEOPLE & SITE (PRD) vs CONTENT (earlier draft) —
PRD wins here. 21. One credential store for Bunny/R2/Telegram across Media
Server, API Keys, Auto Post (placement question in spec §9 resolved this
way). 22. Sidebar API-Keys badge counts the nine preview cards by default,
not the whole §11 catalog. 23. Per-provider field lists beyond ◆ counts
(§11.2) and provider probe details (§10.2) to confirm against real
consoles at build. 24. Presence window (30s heartbeat/90s expiry) and SSE
transport (§7). 25. Build-order tension note (§14): UI phases precede
API/DB, so live proof comes in phase 3.

**Never re-propose (rejected):** bulk, saved filter, extra shortcuts, undo,
Google-index page, row pin, poster A/B, one-click hide, report-broken-link,
Bangla-subtitle priority, EarnVids, CloudStream, free embed resolvers,
feedback/data-download, notification/playback/login-poster admin UI,
duplicate Ads controls, Public Site admin section, bottom bar without
owner decision, Cloudflare Stream source type, Label field on watch source.

---
*End of TRD. Companion: `docs/PRD-admin-preview-a-z.md` (visual/behaviour
detail). This file is the build blueprint; code starts only on owner word,
phase by phase (§14).*
