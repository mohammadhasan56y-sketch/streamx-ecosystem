# StreamX — TRD / Build Blueprint (Public site, fresh project)

**Status:** Blueprint only. No code is written from this document until the
owner approves the phase. **Date:** 2026-12-23 (Asia/Dhaka).
**Visual source of truth:** locked public preview
`streamx-public-site-preview` (single file, 4,813 lines), audited human-like
in three parts — shell/home/catalog, detail/player/search, account/premium.
**Written sources, priority order:**

1. `docs/_audit-public-1-shell-home.md` (584 lines — shell, login-first root,
   guest flow, hero, rows, cards, Movies/Series/Animation/OTT, breakpoints,
   every click destination; final-cascade CSS values).
2. `docs/_audit-public-2-detail-player.md` (230 lines — detail, episodes,
   cast/screenshots, comments, download, My List/Like/Share/Remind, search,
   Request Title, notifications, announcements, ads, player).
3. `docs/_audit-public-3-account-api.md` (195 lines — auth, profiles/PIN,
   settings, premium/coin/referral, Adult two doors, footer/legal, branding,
   demo data, empty states, API/DB gap analysis).
4. `docs/TRD-admin.md` (1,462 lines — stack, architecture, API conventions,
   env names, build order; this document must stay consistent with it).
5. `db/fresh-database.sql` (669 lines, 46 tables + seeds — the schema this
   TRD builds against; gaps are listed in §17, **not** edited here).
6. `apps/api/src/index.js` (1,376 lines — current endpoint inventory, §8.1).
7. `~/workspace/streamx-api-spec-2026-12-22.md` (167 lines — behaviour spec;
   where its unprefixed paths differ from §8 here, §8 wins, see §8.2).

**Fresh-project rule:** old project code, old database, old catalog data are
NOT reused. New folder, new schema, new accounts/secrets entered fresh by the
owner. Nothing in this document claims anything is live, deployed, or
verified. The preview is 100% in-memory demo (no fetch, cookie, storage, or
WebSocket anywhere in it); every behaviour below is the production contract
that replaces that demo state.

**Owner sequence lock:** app PAUSED; website first (admin panel, upload
system, one finalized storage), then app. Public site is phase 2 of
TRD-admin §14 (admin → public → API connections → fresh DB → launch). Admin
preview is LOCKED — any public requirement that implies an admin change is
noted and asked about first, never silently built into admin.

**How to read:** §1 stack/architecture · §2 production exclusions ·
§3 design tokens/shell · §4 dedicated routes · §5 rendering/SEO ·
§6 catalog rules (hero/rows/cards/detail/search) · §7 player ·
§8 API contract (`/v1/public` + `/v1/user`) · §9 auth/guest/profiles ·
§10 Adult + Kids filtering · §11 premium/coin/referral/payment ·
§12 ads gate · §13 announcements/notifications/requests/comments ·
§14 env names · §15 caching/performance · §16 security ·
§17 DB gaps to add later · §18 build order · §19 acceptance checklist ·
§20 decisions owed.

---

## 1. Stack & architecture (consistent with TRD-admin §1)

### 1.1 Stack (locked for this blueprint)

| Layer | Choice | Why / rule |
|---|---|---|
| Public site | **Next.js 16.5.1** (App Router), `apps/web`, dedicated route folder per page | SEO is a ranking requirement: metadata API, canonical slug+SX ID, sitemap/robots, ISR/revalidate, image optimisation, code-splitting. Version pinned as owner-locked; recheck date and ask-first rule stand — do not silently upgrade |
| Admin | Next.js (App Router), `apps/admin`, private, `noindex` | TRD-admin governs; public never imports admin pages |
| API | Express (Node), separate service, versioned `/v1` | One API for web + app + TV later; web/admin never talk to the DB directly |
| Database | Fresh PostgreSQL (`db/fresh-database.sql`), Drizzle retained | SQL stays visible/runnable in owner's workflow; migrations reviewed before owner runs them |
| Worker/storage | Oracle ARM VM worker (ffmpeg) + Cloudflare R2 + Bunny Stream kept | Processing/audio-import per TRD-admin; public only receives signed playback/download URLs from API |
| Auth edge | Public: own-API session cookie (§9). Admin: Cloudflare Access + admin login | Public accounts never grant admin; admin username never works on public login |
| Secrets | Env only for platform secrets; provider keys AES-256-GCM encrypted at rest in DB, masked in admin UI | Never in chat, never in Backup JSON, never returned in full by any endpoint, never in browser JS |

Priorities (binding): **users > SPEED > SEO (ranking must) > performance >
glassmorphism.** Compact precise design — widening a page never enlarges
everything. Palette/font chosen first, applied everywhere. Fixed things must
not regress or move without owner say. Narrow change rule: a named small
change changes only that element.

### 1.2 Repository layout (target, TRD-admin §1.2)

```text
streamx-new/
  apps/
    admin/        Next.js — admin.mystreamx.site (18 sections + /login)
    web/          Next.js — mystreamx.site (THIS document)
    api/          Express — api.mystreamx.site (/v1, SSE, worker callbacks)
    worker/       Oracle processing worker (download → probe → package → R2)
  packages/
    db/           Drizzle schema + migrations (fresh Postgres)
    contracts/    Shared request/response types + validation schemas
    ui-tokens/    Design tokens (admin + public share palette/type)
  docs/           PRD, TRD-admin, TRD-public (this file), deploy guides
```

Rules: one repo, separate deploy roots per app; web/admin import only
`contracts` + `ui-tokens`, never each other's pages; API is the only DB
client; worker is the only ffmpeg/R2-writer besides API-signed uploads.
`apps/web` does not exist yet (only `apps/admin` + `apps/api` on disk at
writing time) — it is created in phase 2, not assumed present.

### 1.3 Request flow

```text
Viewer browser ──▶ web (Next.js SSR/ISR) ──HTTPS+cookie──▶ api (Express) ──▶ Postgres
Viewer browser ──(client islands: player, panels, toggles)──▶ api /v1/public|user
Oracle worker ──service token──▶ api (job claim/progress/complete) ──▶ R2 / Bunny
API ──outbound──▶ TMDB / OMDb / OpenSubtitles / Resend / Telegram /
                  payment gateways / ad network / IndexNow (owner-saved keys only)
```

Admin change → API → public site + app see the same rule (no admin-only
shadow state). Every admin save that affects public pages triggers targeted
revalidation (title/row/hero/announcement paths), never a full-site purge
(§15). Signed playback/download links are minted per-request by the API and
never appear in SSR HTML, ISR cache, sitemap, or OG tags (§16).

### 1.4 Server vs client split (binding)

- **Server Components by default:** shell, hero, rows, cards, catalog grids,
  detail body, legal/help, premium/coin static copy, footer. First paint
  must contain real titles/posters (SEO + speed), not a spinner shell.
- **Client islands only where interactive:** nav panels (search, bell,
  profile menu), hero rotator controls, row arrows, popup card, detail
  action row (My List/Like/Remind toggles), comments composer, player,
  checkout modal, PIN pad, toasts. Each island is code-split; player code
  loads only on `/watch` (and detail Play navigation), never on home.
- **No client-side catalog filtering for Adult/Kids:** filtering happens in
  the API query (§10). The browser must never receive a title it may not
  see and then hide it — that leaks via view-source/network tab.
- Skeletons match final layout exactly (hero frame, card size, row height);
  lists 50/page; zero console/network errors; CSP never weakened.

---

## 2. Production exclusions (preview artefacts that must NOT ship)

From the three audits, binding on every phase:

1. No `PREVIEW · SAMPLE DATA` tag, no sample/demo titles (~170 invented
   titles, invented synopses/cast/OTT colours, hero titles, fake upcoming/
   processing timers, 8 adult seeds), numbers, or auto-filled demo values
   presented as real. Empty DB = honest empty states (§4.4).
2. No fake-success behaviours: any-password sign-in, social instant sign-in,
   Adult Door 1 auto-grant on sign-in, +50 coin sign-in grant, any-4-digit
   PIN opens, hardcoded backup codes, hardcoded VERIFIED chip / "Last
   changed 3 months ago", forgot/change-email/remove toasts that send
   nothing, `Math.random` order/txn IDs, `setTimeout` payment verification,
   fake QR square, card-number form in own modal (§11.3, §16), rewarded-ad
   timer paying coins without provider verification, `guestDay` dead demo
   switch, "Extension opens soon… after the test" copy, error-page kind
   switcher tabs, footer "Connection Problems" linking to an error page.
3. No seeded account data: profiles Hasan/Family/Rafi/Kids, coins 70,
   devices, subscription/coin history, requests, my-comments, referrals,
   1,000 notifications, detail comments on every title, announcement copy,
   fake leaderboard ads, fake player tracks/subtitle lines/mid-roll points.
   Branding assets (favicon, app icon, social banner) DO ship.
4. No hardcoded business numbers in copy (coin amounts, referral trial,
   pack prices, "5 ads = 100 coins"). All amounts render from server config
   (§8, §11) so an admin change can never desync UI text.
5. No dead/superseded preview code: login v1 card, nav v1 gradient bar,
   floating glass nav container, glass row panels, `.plan-banner`,
   standalone leaderboard ad, page-entry animations, `.shake`, auth brand
   watermark, wall title/genre/SX text (audit-1 §16). The CSS cascade is
   layered (~14 rounds); **final cascade values win** — copying first
   definitions reproduces past build failures.
6. No rough Bangla helper/explainer text in UI. Professional English UI:
   label / value / button / status. Bangla only as content (title names,
   aliases, story, announcement text). Hind Siliguri font serves Bangla
   content; there is no Bangla UI toggle unless owner orders one.
7. No splash screen on web (Loading E is app-only). Site opens directly.
   No standing checklists, no background-system UI (notification triggers,
   playback defaults, login poster wall, branding, profile/Kids rules are
   background/user-side — no admin page, no public settings for them beyond
   §9.5), no dead buttons, no toast-only clicks. Every visible control
   performs its real action (§19).
8. Provider names never shown to viewers. Viewers see quality/audio/
   subtitle facts only, never which provider/host serves a source.
9. Rejected, never re-propose: EarnVids, remote M3U8/MP4 links, VidSrc/
   2Embed/SmashyStream/Embed.su + Universal Resolver, CloudStream,
   report-broken-link, Bangla-subtitle priority, feedback/data-download,
   notification/playback/login-poster admin UI, duplicate Ads controls,
   "Public Site" admin section, Cloudflare Stream source type.
   Lawful scope: own-server/YouTube links, hosts owner uploads to via API,
   own/licensed documented-API providers. Owner pastes provider links.

---

## 3. Design tokens & shell (final cascade)

### 3.1 Tokens

```css
--bg:#060607; --bg2:#0b0b0d; --panel:#121215; --panel2:#17171c;
--line:rgba(255,255,255,.09); --txt:#f5f5f3; --mut:#a7a7b0; --dim:#6f6f79;
--brand:#ff2d55; --brand2:#ff5c3d;
--brand-grad:linear-gradient(92deg,#FF2D55 0%,#FF3B30 52%,#FF9500 100%);
--green:#2fd08c; --amber:#ffb224; --radius:12px;
--pad:clamp(16px,4vw,56px);
--bottombar:max(env(safe-area-inset-bottom,0px),var(--bottom-padding,0px));
color-scheme:dark;
```

- **Gradient unification (audit-3 §5):** the locked 3-stop `--brand-grad`
  drives ALL brand surfaces (buttons, sign-in, auth tabs, plan radio, pack
  badge, hero dots, logo). The preview's old 2-stop `--grad` still driving
  most buttons is a leftover — do not ship two gradients. Visual diff
  (orange end appears) is intended.
- Fonts: display `Archivo` (500/700/800/900 + italics), body
  `Manrope,"Hind Siliguri",system-ui`. Self-host or accept Google Fonts CDN
  with explicit CSP entries — decide once, record it; `font-display:swap`,
  subset, preload display face only.
- Buttons: `.btn` inline-flex, gap 9px, weight 800, 16px, padding
  `12px 26px`, radius 8px, min-height 36px, `:active scale(.97)`.
  `.btn-play` white bg/black text; `.btn-glass` `rgba(109,109,110,.42)` +
  blur(6px); `.btn-brand` brand gradient; `.btn-ghost` 1px white .35 border;
  disabled opacity .45.
- `.icon-btn` 42×42 circle, 2px white .45 border; `.on` (My List/Like/
  Remind active) border `--brand`, bg `rgba(255,45,85,.18)`, color
  `#ff8ba0`. Card-hover variant 34×34.
- Chips: 11px/800, padding `3px 8px`, radius 5px; `.new` brand bg,
  `.soon` amber bg dark text, `.ott` black .55. Match green 800, star
  `#ffc531` 800 — but match % and ratings render only from real data (§5.4).
- Z-order: popup-card 260 < search 280 < overlay 300 < panels 320 <
  player 500 < toast 600. Toast bottom-centre, auto-hide 3200ms.
- Branding picks (owner 2026-12-22): Wordmark A (Archivo 900 italic
  uppercase full-gradient, no pill), Symbol A (S ribbon), Favicon A,
  Watermark B (S-mark only, top-right, no pill — poster/wide/player),
  App Icon A, Social A (OG/Twitter 1200×630, absolute URL in production).
  Footer caption is plain text or full wordmark — never gradient-X only.
  `theme-color` matches `--bg`.

### 3.2 Top navigation (final effective values, audit-1 §3)

- `#topNav`: fixed, `top:12px`, height 60px, padding
  `0 clamp(12px,3vw,44px)`, gap 26px, z 200, **transparent, no bar** —
  every item floats as its own glass pill over hero/page. Scroll `.solid`
  class is a visual no-op in final design: keep fixed pills, do **not** add
  a solid bar on scroll. Mobile ≤820px: top 10px, height 54px, padding
  `0 12px`.
- Nav links (desktop only, hidden ≤820px): **Home, Movies, Series,
  Animation, OTT, My List**. Kids profile: Home, Animation, My List.
  Link: 15px, padding `10px 18px`, radius 14px, bg `rgba(8,8,11,.66)`,
  border white .14, blur(16px) saturate(160%). Hover radius morphs to 99px.
  Active: white .92 bg, dark text, radius 99px (not brand-coloured).
  No Premium link in top nav — Subscribe lives in footer/menu/announce.
- Right cluster order: **Search icon → My Requests pill → Telegram icon →
  Notifications bell → avatar or Sign In**. Nav icons 42×42 glass circles
  (38 ≤820, 36 ≤430). My Requests pill height 38px, unread dot only if
  signed in AND a request is Pending; ≤760px icon-only. Telegram is a real
  external link (`https://t.me/MyStreamX02`, `_blank`, `rel=noopener`)
  rendered from site config (§8), blue gradient tile. Bell dot when unread
  > 0 — **guests: new-arrivals only, real data or no dot** (preview guest
  bell/My Requests sample behaviour is an open question, §20; production
  default: guests see bell with guest notifications only, My Requests pill
  gates to sign-in). Avatar 42×42 circle, profile photo or initial.
  Guest Sign In: brand gradient pill.
- Kids chrome: logo + KIDS badge (cyan→green gradient), Home/Animation/
  My List, Search, **Exit Kids**, avatar. No My Requests, Telegram, bell,
  or Subscribe. Exit Kids requires main-profile PIN/password path (§9.4) —
  never a one-tap escape to adult profiles.
- Bottom nav mobile ≤820px only: floating pills, body padding-bottom 88px
  + safe-area. Desktop has no bottom bar.
- Panels from nav (search overlay, bell panel, profile menu) are client
  islands over the current route; opening/closing never changes route
  except explicit navigation (§4.3).

### 3.3 Footer (audit-1 §4, audit-3 §4)

Variants: **pre-entry** (brand + Legal column only, no bypass paths, logo
not a link), **Kids** (brand + KIDS badge, Help + Exit Kids only), **full**
(brand + Telegram, My StreamX, Subscribe [Subscribe/Earn Coins/Refer a
Friend], Support [Request Title/Help], Legal [Terms/Privacy/DMCA/Cookies/
Refund], caption "© {year} StreamX — Made for Bangladesh, Watch
Everywhere"). Guest vs signed-in My StreamX column swaps Sign In/Create
Account ↔ Watch History/Switch Profile/Account. No "Connection Problems"
error-page link. Footer 5-col desktop, 2-col ≤560px brand full-width.
All footer destinations are dedicated routes (§4), never pseudo-pages.

### 3.4 Breakpoints (complete inventory, audit-1 §13)

Key tiers: **≤900px** (hero `62dvh`/min 460, title clamp 32/10vw/44, rows
overlap hero `-52px`, card 112px, wide 210px, grid minmax 104px) and
**≤820px** (nav-links hidden, bottom nav, hero frame radius 22, dots left,
age/arrows hidden, toast bottom 92px). Between 821–900px desktop nav shows
with mobile hero/cards — verify tablet widths in rebuild audit. Further
tiers ≤760 (My Requests icon-only), ≤700 (detail/player/plan), ≤640,
≤620 (OTT tile, legal, leaderboard, search filters), ≤560 (footer 2-col),
≤480, ≤430 (logo 18, icons 36/34). `hover:none`: see-all always visible,
row/hero arrows removed, poster hover overlay removed, CW-remove visible.
`prefers-reduced-motion`: all animation/transition .01ms. Inputs 16px on
mobile (no iOS zoom). Desktop rows do **not** overlap hero (margin 6px);
only ≤900px overlaps -52px. Glass row panels and floating nav container
are reverted designs — do not build them.

---

## 4. Dedicated routes (`apps/web`, App Router)

### 4.1 Route table (every page is a real route — never query-param pseudo-pages)

| Route | Page | Render | Auth | Index |
|---|---|---|---|---|
| `/` | Login-first root (sign-in/sign-up/guest entry, poster wall) | SSR, dynamic | none; signed-in → redirect `/profiles` or `/home` | index, canonical `/` |
| `/profiles` | "Who's watching?" picker + PIN pad + Add Profile | SSR + island | user session | noindex |
| `/home` | Home: hero + announcement strip + rows (27 + personal) | ISR + personal islands | guest or user | index |
| `/movies` | Movies: own hero + serial grid / rows toggle | ISR | guest or user | index |
| `/series` | Series: own hero + serial grid / rows toggle | ISR | guest or user | index |
| `/animation` | Animation: own hero/rows, fully separate | ISR | guest or user | index |
| `/ott` | OTT platforms (only platforms with titles), All = mixed | ISR | guest or user | index |
| `/ott/[platform]` | One platform's titles | ISR | guest or user | index |
| `/title/[slugSx]` | Title detail full page (see §4.2, §6.5) | ISR/SSR | guest or user; Adult 404 unless doors open | index unless Adult/Upcoming rules §5 |
| `/watch/[slugSx]` | Player page (`?ep=` season-episode selector only) | SSR shell + client player, no-store | guest or user; Adult/Kids re-checked server-side | noindex |
| `/search` | Search + filters (`?q=&type=&genre=&year=&language=`) | SSR | guest or user | noindex (thin/duplicate) |
| `/rows/[row]` | See All for one row, 50/page Load More | ISR | guest or user | index if row public |
| `/collections/[slug]` | Collection page | ISR | guest or user | index |
| `/upcoming` | Upcoming (future-dated, no source) | ISR | guest or user | index |
| `/coming-soon` | Processing titles, approx timer only | SSR, short revalidate | guest or user | noindex |
| `/my-list` | Active profile My List | SSR dynamic | user + profile; guest → sign-in gate | noindex |
| `/history` | Watch History (remove one / clear all) | SSR dynamic | user + profile | noindex |
| `/account` | Account home (profile header, plan, coin, menu) | SSR dynamic | user; guest variant with gates | noindex |
| `/account/profiles` | Profiles list, switch/add/photo/locked | dynamic | user | noindex |
| `/account/content-controls` | Adult Door 1 status + Door 2 toggle; Kids card | dynamic | user | noindex |
| `/account/playback` | Per-profile playback prefs | dynamic | user | noindex |
| `/account/security` | Email/password/2FA/devices/delete account | dynamic | user | noindex |
| `/account/notifications` | Notification settings (see §13.2 decision) | dynamic | user | noindex |
| `/account/requests` | My Requests + Request Title entry | dynamic | user; guest variant offers Request Title → sign-in | noindex |
| `/account/comments` | My Comments (All/Approved/In Review/Rejected) | dynamic | user | noindex |
| `/account/subscription` | Subscription status + history | dynamic | user | noindex |
| `/premium` | Subscribe (Free vs Premium, plans, checkout entry) | SSR (prices from API) | guest may view; checkout needs user | index |
| `/coins` | Earn Coins wallet, tasks, redeem packs | dynamic | user; guest wallet 0 + disabled tasks | noindex |
| `/referral` | Refer a Friend (link/code/stats/history) | dynamic | user | noindex |
| `/invite/[code]` | Referral landing → sign-up with code applied | SSR | none | noindex |
| `/help` | Help Center (categories, FAQs, live search filter) | ISR | none, pre-entry allowed | index |
| `/terms` `/privacy` `/dmca` `/cookies` `/refund` | Legal pages (admin-published content) | ISR | none, pre-entry allowed | index |
| `/reset-password` | Reset landing (token or OTP — §9.2 decision) | dynamic | none | noindex |
| `/offline` + `not-found` | Offline / true 404 (junk routes, unknown SX ID) | static | none | noindex |

Route rules:

- Genre/language/year are **filters** on `/search` and catalog pages, never
  `/genre/action`-style pseudo-pages, unless owner later orders dedicated
  landing pages for SEO (plan change, approval first).
- `/watch/[slugSx]` episode selection uses `?ep=S{season}E{episode}` (a
  selector, not a pseudo-page); canonical points to `/title/[slugSx]`.
- Wrong-type title URL (e.g. movie slug under a series path if such paths
  ever exist) → 301 to canonical `/title/[slugSx]`. Junk/unknown → true
  HTTP 404 with branded not-found page, never soft-404 200.
- Refresh stays on page; Back never exits to login from inside the site
  (except explicit sign-out). Deep links to `/title/...`, `/movies` etc.
  from search engines/social must render for guests without forcing login
  first — login-first applies to root `/` entry, not to indexed deep links
  (guests watch everything except Adult, §9.3). Pre-entry legal/help never
  grant entry; Back returns to origin.
- Kids profile route whitelist enforced server-side: Kids session hitting
  `/movies`, `/premium`, `/account/*` (except exit path) redirects to Kids
  home. Client hiding alone is not enforcement.

### 4.2 Detail: full page, preview-styled (honest note)

Preview detail is a modal overlay (`min(900px,100%)`, 16/9 hero, full-screen
sheet ≤700px). Production detail is the dedicated route
`/title/[slugSx]` styled as the preview detail (backdrop + poster + one
Play, no autoplay — owner reversal lock), because SEO/share/OG require a
real URL. Card click navigates to the route (with prefetch); it does not
open a modal that lacks a URL. If owner later wants modal-over-list with
route interception (Next.js parallel/intercepting routes), that is an
enhancement on top of the same route, never instead of it — canonical URL,
SSR metadata, and direct-load rendering stay identical.

### 4.3 Overlays vs routes

Overlays (client islands, no route): search panel (also reachable as
`/search` for shareable queries), bell panel, profile menu, download popup,
share popup, Request Title popup, rewarded-ad modal, checkout modal, PIN
pad, sign-in reminder popup, announcement popup card. Rules: one overlay at
a time (no stacking), backdrop click + Escape close (player menu first),
body scroll lock while open, closing download/share returns to detail
context (share has explicit Back to Title; download must too — preview gap
fixed). Request Title opens the request popup **directly** from every entry
point (nav/footer/account/search-no-results) — never via search/filter/
search box (owner lock). Search-not-found opens the same popup prefilled.

### 4.4 Empty / error / loading states (production-complete)

Present in preview, keep: My List empty, history empty + guest gate,
requests empty, comments filter empty, subscription/coin history empty,
notifications empty, help search no-match, search no-results + Request CTA,
rows hide below minimum, hero absent → no crash, Adult row absent when
empty, sign-in-required cards for gated account pages, 404/offline page.
Missing in preview, **required in production** (audit-3 §6.2): referral
history 0-state, single-device state, only-main-profile picker, Kids
catalog empty (never blank home), **completely empty catalog** (fresh DB
launch state: hero+rows hidden must show a "catalog coming soon" state with
nav/footer, never a blank page), OTT 0 platforms, premium price-not-set /
not-on-sale state, payment method unavailable state, coin earn unavailable
(no rewarded provider), comments 0 on a title, API-down state for account
pages (route failures to error UI with retry, never infinite spinner),
wrong-password / banned / throttled / 2FA-challenge auth states,
email-verify banner + resend (gradual, not mandatory).

---

## 5. Rendering, SEO, metadata, sitemap, structured data (real data only)

### 5.1 Rendering strategy per route class

- **ISR (revalidate on admin save + time fallback):** `/home` public shell,
  `/movies`, `/series`, `/animation`, `/ott`, `/ott/[platform]`,
  `/title/[slugSx]`, `/rows/[row]`, `/collections/[slug]`, `/upcoming`,
  `/premium` (plan copy), `/help`, legal pages. Personalisation (For You,
  Continue, My List state, Adult row, guest day count, ads decision) is
  **never baked into ISR HTML** — it loads via authenticated API islands
  after first paint, or via dynamic SSR segment where layout requires it.
  Cached HTML must be safe for every visitor: no Adult titles, no signed
  URLs, no user data, no ad decisions.
- **Dynamic SSR (no-store):** `/`, `/profiles`, `/watch/*`, `/search`,
  `/my-list`, `/history`, `/account/*`, `/coins`, `/referral`,
  `/coming-soon` (timers), `/reset-password`.
- **Static:** offline, not-found shell, branding assets.
- Images: Next.js image optimisation, poster/banner from R2/TMDB URLs,
  `sizes` per breakpoint tier, hero banner `priority`, row posters lazy,
  blur placeholder from real poster only. TV poster auto-larger, no
  separate upload (admin rule).

### 5.2 Metadata (Next.js Metadata API, server-generated)

- Every indexable route: unique `<title>`, meta description, canonical
  (absolute), Open Graph + Twitter card (Social A default; title pages use
  real banner/poster, absolute URL), robots directives per §4.1.
- Title page: `{Title} ({Year}) — Watch on StreamX` pattern (owner may
  tune copy once, then lock); description from real story (truncated,
  never invented); canonical `/title/{slug}-{sxId}` (§6.1); OG type
  `video.movie` / `video.tv_show` by real type.
- **Adult titles: noindex, no OG share card, no sitemap entry, generic
  metadata even when doors open.** Share popup for Adult is suppressed
  server-side. Adult never in hero, poster wall, search suggestions, or
  share cards unless both doors open — and even then never in indexable
  HTML.
- Upcoming titles: indexable detail (Coming Soon + Remind Me), no Play
  structured data, release date only if real. Processing titles: detail
  reachable, `noindex` until published (timer is approximate, not a
  promise to index).
- Heading structure fixed without visual change: exactly one `<h1>` per
  page (preview hero `<h1>`×5 + catalog H1 is a defect, audit-1 §17).
  Hero slide titles are `<p>`/`<h2>` visually identical; page H1 is the
  catalog/page name.
- `lang="en"`; Bangla content spans carry `lang="bn"` where practical.

### 5.3 Sitemap, robots, IndexNow

- `sitemap.xml` generated server-side from DB (API or web route handler
  reading API): home, catalog, OTT + platforms with titles, rows,
  collections, every published non-Adult title (canonical slug+SX ID),
  upcoming, premium, help, legal. Split sitemap index if title count
  requires it. `lastmod` from real `updated_at`/`published_at`.
- SX ID auto-included; sitemap regenerates on publish/unpublish/trash and
  on admin Site/SEO trigger (TRD-admin §9.16). IndexNow ping on publish
  only when connected (settings `seo.indexnow_connected`); publish then
  check in Bing — never claim indexed without evidence.
- `robots.txt`: allow indexable routes; disallow `/account`, `/watch`,
  `/search`, `/profiles`, `/coins`, `/referral`, `/invite`, `/api`
  equivalents; sitemap URL declared. Admin subdomain fully `noindex` +
  robots disallow (TRD-admin).
- Search Console + Bing verification via admin Site/SEO settings, not
  hardcoded tags. Structured-data/sitemap status shown honestly in admin
  (connected / not connected), never faked.

### 5.4 Structured data — real TMDB/DB data only

- `Movie` / `TVSeries` JSON-LD on title pages **only** from real fields:
  name, original name, description (story), image (poster), datePublished
  (release_date), duration (runtime_min), genre list, director/cast only
  if present in `cast_members` with real names, `aggregateRating` only
  from real `tmdb_rating`/`imdb_rating` with source named — never invented
  rating counts. Omit any field whose data is absent; empty structured
  data is better than fake structured data.
- `WebSite` + `SearchAction` on home; `BreadcrumbList` on title/catalog;
  `ItemList` on row/OTT pages from real listed titles only.
- **Match % is not structured data and not fake:** preview match formulas
  (views-derived, hero vs card differ) must not ship. Production either
  computes a real per-profile personalisation score server-side (For You
  signal, §6.3) and labels it Match, or omits Match entirely for guests/
  cold profiles. Decision recorded before build (§20). Ratings show real
  TMDB/IMDb values only; no rating → no star, never a placeholder number.
- Badges from real data only: New / New Episode ≤30 days (from
  `published_at`/episode dates), age rating permanent, quality/audio chips
  before Play, subtitle chips only with real subtitle tracks (preview
  hardcoded English+Bangla chips must not ship).

---

## 6. Catalog rules (hero, rows, cards, detail, search)

### 6.1 Identity: slug + SX ID

Every title has an SX ID (`SX1001` pattern, sequence-backed, never reused)
and slug; canonical URL is `/title/{slug}-{sxId}`. Bare SX ID short link
(`/title/SX1001` or search by SX ID) resolves/301s to canonical. Slug
collision impossible by construction (unique slug+SX pair in DB). Unknown
title/SX ID → true 404. SX ID shown in detail facts + admin; searchable
exactly (§6.6).

### 6.2 Hero (per page, owner lock)

- Hero per page: Home (Movie+Series mixed), Movies, Series, Animation each
  own hero + On/Off (settings `hero` seed: all true); OTT has **no** hero.
  4–5 banners slide-by-slide from `hero_slides` (admin-ordered), per-title
  Hero On/Off in Add Content beside Adult. Admin Home preview mirrors live
  rows/hero (cards not clickable there).
- Final size: `min(82dvh,780px)`, min-height 560px desktop; ≤900px
  `62dvh`, min-height 460px. Framed hero (zone padding
  `clamp(12px,3vw,44px)` aligning logo edge), dots on mobile, arrows on
  hover desktop, no touch-swipe in preview — keep or add swipe is a design
  decision (§20), default keep preview behaviour.
- Hero eligibility server-side: published, hero-flagged, not Adult, not
  Kids-ineligible on Kids home, not Upcoming-without-source (future-dated
  **with** source is playable and hero-eligible). Personalised hero per
  profile category for signed-in users (background system, no admin UI
  beyond hero On/Off + slide order); guests get admin order.
- Slide content: banner, title, meta (year/age/duration/quality/real
  rating), story excerpt, Play + More Info (+ My List where preview shows
  it). Play goes to `/watch/...` first playable source; More Info to
  detail route.

### 6.3 Rows (automatic, server-computed)

- ~70 automatic rows system-wide; home shows 27 seeded rows + 3 personal
  rows (For You, Continue Watching, Because You Watched) in exact seeded
  order (DB seeds: New on StreamX, Trending Now, Top 10 Bangladesh, OTT
  Platform, Upcoming, Bangla Cinema, Kolkata Bangla, Bangla Natok,
  Hollywood, Bollywood, Korean, Turkish, Pakistani Drama, Pakistani
  Movies, Korean/Hollywood/Turkish Bangla Dub, Hindi Dub, Action, Drama,
  Comedy, Crime, Romance, Family, Horror, Science Fiction, Adventure).
  Bengali = Bangla. New category/language/platform auto-creates its row.
- Rules enforced **server-side** (preview predicates allowed duplicates and
  Upcoming/Processing leaking into genre rows — production must not):
  empty rows hidden; row minimum (default 6, owner On/Off + minimum per
  row); home cap 24 rows, min 6 titles; **one card one home row** (New on
  StreamX exempt; See All shows all categories); ONE mixed OTT row on home
  (no per-platform rows; OTT icon → `/ott`); New on StreamX by upload
  order only; Top 10 Bangladesh by BD views (`views.country_code='BD'`),
  small rank number, never manual; Trending by real view window (window
  threshold is a §20 decision); Animation fully separate (own hero/rows/
  type, never in other sections, no Bangla row there).
- Personal rows per profile, cloud-stored (never device-local): For You
  top for signed-in users after ~10–25 watched titles (threshold §20),
  not for guests; Continue Watching from `watch_progress`; Because You
  Watched from history genres. Personal rows load via user API island,
  never ISR cache.
- Row placement: Add Content shows only that type's rows, auto-selected
  from language/genre/OTT/dub/country, owner manually On/Off each
  (`title_rows.auto_selected` records origin). Rows/hero slide-by-slide;
  section pages serial-by-serial + Load More by default, toggle to row
  form (settings `rows_structure`).
- Upcoming row: Upcoming titles only. Adult row: Home only, only when both
  doors open (§10), empty → no row. Kids rows: kid-flagged titles only
  (§10.2; DB gap §17.1 blocks this until flag exists).
- Row geometry final: borderless (no glass panels), card
  `clamp(140px,13vw,188px)` desktop / 112px ≤900px, wide (CW) card,
  rank card for Top 10, Kids card scale larger. Hover overlay desktop
  (play, My List, Like, chevron to detail); touch: tap → detail.

### 6.4 Catalog pages: Movies / Series / Animation / OTT

- Movies/Series/Animation: own hero (§6.2), then serial grid (50/page,
  Load More) by default with owner toggle to rows form; filters
  (genre/year/language/quality) server-side; Animation never mixes into
  Movies/Series and vice versa. Type mapping: `movie`, `series`,
  `animation_movie`, `animation_series` (DB CHECK) — Movies page shows
  `movie` only, Series `series` only, Animation both animation types.
- OTT page: platform tiles only for platforms that have titles; All =
  mixed grid; `/ott/[platform]` dedicated page. One mixed OTT row on home
  links here. Platform names/logos from seeded taxonomy (75 OTT list owed,
  TRD-admin §16) — tiles render only with real titles behind them.
- Catalog H1 + intro copy real and minimal; no keyword-stuffed filler.

### 6.5 Title detail (`/title/[slugSx]`, audit-2 §1–§6)

Layout preview-exact as a page: 16/9 backdrop hero, title Archivo 900
clamp(32px,5vw,56px) (26px ≤820), shade gradients, body padding
`8px clamp(18px,4.5vw,48px) 44px`, two columns `1.7fr 1fr` (1 col ≤700).
Section order: meta+synopsis+audio/subs | facts → Episodes (series) →
Cast → leaderboard ad slot A → Screenshots → leaderboard ad slot B →
More Like This (6) → Comments. Ad slots render only when ads gate open
(§12); otherwise sections close up with no empty boxes.

Action row by status (exact):
- **Ready:** Play (first playable source/episode 1) + My List + Like +
  Download + Share icon buttons. Kids: Download and Share omitted.
- **Upcoming** (future-dated, no source): Remind Me / Reminder Set +
  COMING SOON chip with release date + Share. No Play, rating, My List,
  Like, Download. Disabled CTA semantics; searchable; Upcoming row only;
  must not count as missing source until after release date.
- **Processing:** disabled Coming Soon + "Ready in {approx}" amber text +
  Remind + Share. Approx timer from processing job state, labelled
  approximate, never a countdown promise.
- Future-dated **with** source is playable normally (not Upcoming).

Meta/facts: real rating, year, age chip, duration, quality chip, NEW /
NEW EPISODE badges ≤30 days; synopsis; Audio chips from real tracks;
Subtitle chips from real subtitle tracks only; facts: Cast (first 3 +
more), Genres, Platform (only if OTT), StreamX ID. Cast rail and
screenshots rail slide horizontally; cast smaller, many cast. Season
numbers MANUAL (admin); episodes list per season with partial publish:
ready episodes playable, unreleased = Upcoming episode, never blocks
publish (Bachelor Point pattern). Episode row: number, name, runtime,
air date, status; click ready episode → `/watch/...?ep=...`.

My List / Like / Remind toggles: per profile, cloud, optimistic UI with
server confirmation + rollback on error; guest click → sign-in gate (never
silent local save). Share popup: canonical link copy + native share;
Adult share suppressed (§5.2). Download popup: quality options from real
`download_links`, signed URL on confirm, entitlement gate §11.4; guest →
sign-in; embed sources never downloadable; flagged own/licensed only.

More Like This: 6 titles, same animation-ness, shared genre or industry,
ready only; Adult detail → other ready Adult titles (doors already open);
never leaks Adult into non-Adult detail.

Comments on detail: account required to post; auto-approve; system-
suspicious (links/abuse/spam pattern) → Review queue, user notified on
approve/reject; owner can delete published. Comment list paginated,
profile name/avatar, relative time Asia/Dhaka. Kids profile: no comments
(neither read composer nor post; read policy §20 default hide section).
Guest: read published comments, composer gates to sign-in.

### 6.6 Search (`/search` + overlay, audit-2 §7)

- Query matches title, original title, Bangla aliases, cast, and exact
  SX ID. Filters: type/genre/year/language (settings
  `rows_structure.search_filters`). Upcoming searchable; Adult hidden
  unless both doors open; Kids search kid-flagged only.
- Debounced input, recent searches per profile (cloud) + trending searches
  from real query counts only; zero-result searches recorded server-side
  (`search_misses`) for admin; no-results state offers Request Title popup
  prefilled with query. Search results 50/page. `/search` noindex;
  overlay search and `/search` share one API contract (§8).
- Search must be fast: indexed `lower(title)` + trigram/full-text as DB
  grows (gap §17); rate-limited (§16).

### 6.7 Announcement strip + popup card (audit-1 §8, audit-2 §10–§11)

Below hero on home/catalog: rotating slides (announcement / premium /
telegram / leaderboard-ad) per admin rotation settings
(`announcement_rotation`: rotate 6s, slide enable flags), audience-filtered
(guest/free/premium — DB gap §17), dismiss per session, guest day-count
slide ("Day N of 3 ad-free" → "Ad-free days finished"). Popup card
(floating, z 260, hidden while overlay/search/player open): guest sign-in
reminder after day 3 on every entry (dismiss → kept in announcement
strip), premium/announcement promos per config. House slides are not ads
and are not gated by `adsActive()` except leaderboard-ad slide (§12).
Zero slides → strip renders nothing, no empty box.

---
## 7. Player (`/watch/[slugSx]`, audit-2 §12)

### 7.1 Entry, guards, resume

- Entry: detail Play, hero Play, episode click, Continue Watching click.
  Continue Watching click resumes exact saved position — **no Resume/From
  Start popup or button** (owner lock; restart = drag timeline to start).
  Play opens first playable source (episode 1 / first ready episode).
- Server guard before any source URL is minted: title visible to this
  viewer (Adult doors, Kids flag, status published/ready, episode ready),
  guest/user entitlement, download vs watch distinction. Guard failure →
  404 (Adult/hidden) or honest unavailable state (processing/upcoming),
  never a leaked URL.
- Progress saved periodically (per profile; guest progress device-local
  only and labelled as such if shown) via progress endpoint; ≥95% watched
  → leaves Continue Watching, stays in history. Next Episode data +
  autoplay-next pref; Skip Intro/Recap markers stored
  (`skip_intro_start/end_sec`, `recap_end_sec`) — public button ships only
  on owner decision (§20); marker storage ships regardless.

### 7.2 Custom player (own HLS)

- hls.js on non-Safari, native HLS on Safari/iOS. 1080p-first ABR ladder,
  quality menu (Auto + real renditions), audio track menu (real tracks,
  Dialogue Boost flag where track supports it), subtitle menu (real
  tracks, per-profile style/size/background prefs with live preview in
  settings), speed, PiP, fit, fullscreen, volume/mute, seek bar with
  buffered indicator (real buffered ranges — preview fixed 72% must not
  ship), double-tap skip seconds pref (5/10/15/30), keyboard shortcuts,
  gestures (tap toggle chrome, double-tap seek, swipe volume/brightness
  where preview defines them), back button top-left, title/episode label,
  Watermark B top-right, S-logo embed rule below.
- Player templates Classic/Glass/Minimal + timeline colour per profile
  prefs. Chrome auto-hides; menus (quality/audio/subtitles/speed) are
  real lists from play response, never sample track lists.
- Signed HLS URL short-lived, minted by play endpoint, `Cache-Control:
  no-store`, never in HTML/ISR/OG/sitemap/logs. Token expiry mid-playback
  handled by silent re-mint + resume at position, not an error screen.
- Player errors: honest retry state, error event reported to API
  (`app_events` kind player_error), broken source flagged for admin
  broken-check; automatic fallback to next ready source where one exists,
  without showing provider names.

### 7.3 Embed player (provider iframe)

- Embed = bare iframe, **sandbox exact-host**: `sandbox` attribute with
  only the tokens that host requires, `allow` minimal (autoplay/fullscreen
  only as needed), `referrerpolicy` strict, CSP `frame-src` allowlist of
  exact provider hosts (never `*`). S-logo overlay website only.
- Embed chrome reduced: top bar + watermark + bottom bar (back, title,
  fullscreen) — no seek/play/menus/subtitles/gestures (host controls its
  own playback). Note pill: "Starts after the ad" → "Playing".
- Embed gets **one pre-roll only, never mid/end ads** (§12). Embed never
  downloadable, never offline. Embed URL minted server-side per play
  request; provider template secrets never reach browser beyond the final
  embed URL for that title/episode.

### 7.4 View counting

Play/view events counted **server-side** on play-endpoint success +
heartbeat validation; client cannot forge counts. Country from request
(BD views → Top 10 Bangladesh, Trending). One view per viewer/title/
window dedupe rule recorded in code + admin-visible definition; guest
views counted with guest key. Views feed rows (§6.3), dashboard Plays
Today, and personalisation — one counting path, no double-count from
resume/heartbeat.

---

## 8. API contract — Express `/v1/public` + `/v1/user`

### 8.1 Current inventory (honest baseline)

`apps/api/src/index.js` today exposes **zero public endpoints**. Existing:
`GET /v1/health`; admin auth `GET /v1/auth/status`, `POST /v1/auth/setup`,
`POST /v1/auth/login`, `POST /v1/auth/logout` (admin table, cookie
`sx_admin`, 24h, throttle 10 attempts/15min); then everything behind the
`/v1/admin` guard (dashboard, alerts, search, titles CRUD + nested
episodes/sources/tracks/download-links, discover, rows/hero, requests,
comments, media-providers, api-keys, auto-post, users, premium-coin,
announcements, ads, app, site-seo, security, system/backup, processing).
CORS already allows `WEB_ORIGIN` with credentials, but there is nothing for
the web origin to call. **This section is the contract to build**, not a
description of live routes. Nothing here is claimed built or verified.

### 8.2 Naming reconciliation

TRD-admin §8 locks: admin `/v1/admin/*`, public `/v1/public/*`, worker
`/v1/worker/*`, webhooks `/v1/webhooks/*`. The 2026-12-22 API spec used
unprefixed paths (`/v1/home`, `/v1/titles/...`). This TRD locks the
prefixed form and splits public surface by auth class:

- `/v1/public/*` — no account required (guest cookie optional/issued).
  Catalog, search, detail, play/download decision, plans, ads config,
  announcements, site config, legal content, poster wall, guest session,
  auth entry points (register/login/forgot/reset/OAuth callbacks).
- `/v1/user/*` — user session required (profile-scoped where stated).
  Profiles, personal lists/history/progress, requests, comments write,
  notifications, account/security, subscription/orders, coin, referral.
- `/v1/webhooks/*` — provider callbacks, signature-verified, no cookie.
- Admin auth stays `/v1/auth/*` (existing); public auth lives under
  `/v1/public/auth/*` so the two doors can never be confused in code,
  logs, or cookies. App/TV later reuse the same `/v1/public|user` contract
  with bearer token instead of cookie (same handlers, auth adapter).

### 8.3 Conventions (TRD-admin §8, extended for public)

- Base `https://api.mystreamx.site/v1`. JSON only. Errors
  `{ error: { code, message } }` — professional English message safe to
  show in UI; validation errors name the field. (Current API mixes
  `{error}` / `{error,code}`; public build normalises to this shape and
  admin migrates to it — one error shape system-wide.)
- Lists: cursor pagination for feeds/notifications/comments
  (`?cursor=&limit=50`, response `{ items, next_cursor }`); page
  pagination for grids (`?page=&per_page=50` max 50, `{ items, total,
  page, per_page }`). Search `?q=`. Mutations return updated entity +
  recomputed counts the UI shows (unread, balance, list state) so UI never
  guesses.
- Auth column legend: `—` none · `guest` guest cookie (issued if absent)
  · `user` user session · `profile` user session + active profile
  (header/cookie `sx_profile`, ownership-checked) · `sig` webhook
  signature. Every `user`/`profile` handler re-checks ban + IP-ban.
- Idempotency: payment order creation, webhook activation, coin redeem/
  check-in/rewarded claim, referral apply require idempotency key or
  natural unique constraint (§11, §17); double-submit never double-charges
  or double-credits.
- Rate limits: auth, search, play minting, coin, payment, comment/request
  writes (§16). Provider 429/403-rate-limit outbound = hard stop for that
  provider job, surface Failed + reason, no retry storm.
- Honesty rule (existing API): no DB → lists return empty +
  `connected:false`; writes 501 `db_not_connected`; no provider key →
  `not_connected`, never fake success. Public UI renders honest empty/
  unavailable states from these flags (§4.4).
- All timestamps ISO 8601 UTC in API; UI formats Asia/Dhaka. Money BDT
  numeric, never float-formatted client-side. IDs: SX ID public, UUID
  internal (UUIDs in user-scoped paths only where ownership-checked).

### 8.4 Catalog / discovery endpoints

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/v1/public/site/config` | — | — | `{ site_name, tagline, telegram_url, social, branding }` from settings `site`; no secrets |
| GET | `/v1/public/home` | guest | `?profile=` optional | `{ hero:[slides], announcements:[slides], rows:[{slug,name,items:[card]}] }` public rows only; personal/Adult rows excluded (user endpoint) |
| GET | `/v1/user/home/personal` | profile | — | `{ for_you, continue_watching, because_you_watched, adult_row? }` each row or null; Adult row only if both doors open |
| GET | `/v1/public/pages/:page` | guest | `movies\|series\|animation`, `?view=serial\|rows&page=&genre=&year=&language=` | `{ hero, view, items\|rows, total, page }` |
| GET | `/v1/public/ott` | guest | — | `{ platforms:[{slug,name,logo,title_count}], mixed:[card] }` platforms with titles only |
| GET | `/v1/public/ott/:platform` | guest | `?page=` | `{ platform, items, total, page }`; unknown/empty platform 404 |
| GET | `/v1/public/titles/:slugSx` | guest | slug-SX, SX ID, or slug | Detail object §6.5 (meta, facts, episodes by season, cast, screenshots, tracks summary, status, actions allowed); Adult/hidden → 404 unless doors open via user variant below |
| GET | `/v1/user/titles/:slugSx` | profile | — | Same detail + `{ in_my_list, liked, reminded, progress, adult_visible }`; Adult detail only if both doors open, else 404 |
| GET | `/v1/public/titles/:slugSx/related` | guest | — | `{ items:[card ×6] }` More Like This, visibility-filtered |
| GET | `/v1/public/rows/:row/titles` | guest | `?page=` | `{ row, items, total, page }` See All, 50/page |
| GET | `/v1/public/collections/:slug` | guest | `?page=` | `{ collection, items, total, page }` |
| GET | `/v1/public/search` | guest | `?q=&type=&genre=&year=&language=&page=` | `{ items, total, page, suggestions }`; SX ID exact match first; zero-result logged server-side |
| GET | `/v1/public/filters` | guest | `?type=` | `{ types, genres, years, languages }` only values with visible titles |
| GET | `/v1/public/upcoming` | guest | `?page=` | `{ items }` future-dated no-source only, release-date order |
| GET | `/v1/public/coming-soon` | guest | — | `{ items:[{card, approx_ready_at}] }` processing only, approx labelled |
| GET | `/v1/public/announcements` | guest | audience from cookie/session | `{ slides, rotate_seconds }` audience-filtered, schedule-filtered |
| GET | `/v1/public/content/:page` | — | `help\|terms\|privacy\|dmca\|cookie\|refund` | `{ page, title, body_html, updated_at }` published version only; unpublished → honest empty + 404 for legal direct hit policy §13.3 |
| GET | `/v1/public/auth/poster-wall` | — | — | `{ posters:[url] }` TMDB trending cached 6–12h, Adult/Upcoming-filtered, key never in browser; not connected → empty + flag, login renders gradient wall |

Card object (shared): `{ sx_id, slug, canonical_path, title, type, year,
age_rating, quality, duration_min, poster_url, banner_url?, rating?,
badges:[new|new_episode|soon], status, ott? }` — Adult cards only ever in
`adult_row`/Adult detail related; Kids responses contain kid-flagged only.

### 8.5 Play / download endpoints

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/v1/public/titles/:slugSx/play` | guest | `{ episode_id?, quality? }` | Play object below; guest allowed except Adult (404) |
| POST | `/v1/user/titles/:slugSx/play` | profile | `{ episode_id?, quality? }` | Play object + resume/progress/prefs; Adult only if both doors open |
| POST | `/v1/user/titles/:slugSx/download` | profile | `{ episode_id?, quality }` | `{ download_url (signed, short-lived), quality, size_label, format }`; gate §11.4; embed/own-licensed violations → 403 with reason code |
| POST | `/v1/user/progress` | profile | `{ title_sx, episode_id?, position_sec, duration_sec }` | `{ ok, continue_watching:bool }`; periodic, 95% rule server-side |
| POST | `/v1/public/play/heartbeat` | guest | `{ play_token }` | `{ ok }` view-count validation; token minted in play response, single-title scoped |

Play object: `{ kind:"hls"\|"embed", url (signed, no-store), sandbox_host?
(embed exact host), episode:{season,episode,name}?, resume_sec, tracks:
{audio:[],subtitles:[]}, qualities:[], skip_intro?:{start,end},
next_episode?, ads:{ decision, placements } (§12), play_token,
expires_at }`. Source kind decided server-side (plays-first provider,
ready status, container probe); provider name never returned. Upcoming/
processing title → 409 `{code:"not_ready", status, approx_ready_at?}`,
never a URL.

### 8.6 Auth / guest / profile endpoints

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/v1/public/guest/session` | — | — (cookie if present) | `{ guest_day, ad_free_until, show_signin_popup, ads_active }`; issues/refreshes guest cookie §9.3 |
| GET | `/v1/public/auth/me` | guest | — | `{ state:"guest"\|"user", user?, profiles?, active_profile?, plan, coin_ad_free_until?, adult_door1 }` |
| POST | `/v1/public/auth/register` | guest | `{ name, email, password, referral_code? }` | 201 + user session cookie; duplicate email 409; referral applied §11.5; guest→account link §9.3 |
| POST | `/v1/public/auth/login` | guest | `{ email, password, remember }` | User session cookie + profile list; wrong/banned/throttled/2FA-challenge distinct codes |
| POST | `/v1/public/auth/logout` | user | — | Clears user+profile cookies; guest clock untouched |
| POST | `/v1/public/auth/forgot` | — | `{ email }` | Neutral "if that email exists…" always 200; Resend send server-side |
| POST | `/v1/public/auth/reset` | — | `{ token\|otp, new_password }` | Session invalidated everywhere; mechanism §9.2 decision |
| POST | `/v1/public/auth/verify-email` | user | `{ otp }` | `{ email_verified:true }`; gradual, not mandatory to watch |
| POST | `/v1/public/auth/verify-email/resend` | user | — | Cooldown-enforced resend |
| GET | `/v1/public/auth/google` + callback | — | OAuth redirect flow | Session cookie or link-required state; not connected → honest unavailable |
| GET | `/v1/public/auth/apple` + callback | — | OAuth redirect flow | Same; Apple email-relay handled |
| POST | `/v1/user/auth/2fa/setup` | user | `{ password }` | `{ secret_qr, backup_codes_once }` codes shown once, hashed at rest |
| POST | `/v1/user/auth/2fa/verify` | user | `{ code }` | `{ two_factor:true }` |
| POST | `/v1/user/auth/2fa/disable` | user | `{ password, code }` | `{ two_factor:false }` |
| GET | `/v1/user/profiles` | user | — | `{ profiles, limit, plan }` incl. locked/Kids flags |
| POST | `/v1/user/profiles` | user | `{ name, is_kids?, pin?, avatar? }` | 201 profile; limit Free 3/Premium 5 + Kids enforced server-side |
| PUT | `/v1/user/profiles/:id` | user | `{ name?, pin?, avatar_url? }` | Updated profile; main-profile rules §9.4 |
| DELETE | `/v1/user/profiles/:id` | user | `{ password }` | Deleted; main/Kids protections §9.4 |
| POST | `/v1/user/profiles/:id/switch` | user | `{ pin? }` | Sets profile cookie; PIN verify + attempt limit; locked profile → 403 premium-required |
| POST | `/v1/user/profiles/:id/photo` | user | multipart image | `{ avatar_url }` stored R2, validated type/size, EXIF stripped |
| GET/PUT | `/v1/user/profiles/:id/prefs` | user | playback/subtitle/audio/quality/template/timeline/skip/PiP/downloads | `{ prefs }` per profile (§17 gap: prefs storage) |
| GET/PUT | `/v1/user/profiles/:id/content-controls` | user | `{ adult_enabled }` | `{ door1_granted, door2_enabled, adult_visible }`; PUT rejected if Door 1 closed or Kids |

### 8.7 Personal endpoints (profile-scoped)

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/v1/user/my-list` | profile | `?page=` | `{ items:[card], total }` |
| POST/DELETE | `/v1/user/my-list/:slugSx` | profile | — | `{ in_my_list:bool, count }` idempotent toggle-set |
| POST/DELETE | `/v1/user/likes/:slugSx` | profile | — | `{ liked:bool }` (§17 gap: likes table) |
| GET | `/v1/user/history` | profile | `?cursor=` | `{ items:[{card, episode?, watched_at, progress_pct}] }` |
| DELETE | `/v1/user/history/:id` | profile | — | `{ ok }` remove one |
| DELETE | `/v1/user/history` | profile | confirm flag | `{ ok, cleared:n }` clear all |
| GET | `/v1/user/continue-watching` | profile | — | `{ items:[wide card + resume_sec] }` |
| POST/DELETE | `/v1/user/reminders/:slugSx` | profile | — | `{ reminded:bool }`; release → notification |
| POST | `/v1/user/requests` | user | `{ title, quality?, year?, type?, opinion? }` | 201 request; duplicate merges + count; status pending |
| GET | `/v1/user/requests` | user | `?cursor=` | `{ items:[{title,status,created_at,fulfilled_path?}] }` status mapped Added/Pending/Rejected |
| GET | `/v1/public/titles/:slugSx/comments` | guest | `?cursor=` | `{ items:[{profile_name,avatar,body,created_at}], next_cursor }` published only |
| POST | `/v1/user/titles/:slugSx/comments` | profile | `{ body }` | 201 `{ comment, status:"published"\|"in_review" }` auto-approve vs suspicious-hold |
| GET | `/v1/user/comments` | user | `?filter=all\|approved\|in_review\|rejected` | `{ items }` own comments with title ref |
| GET | `/v1/user/notifications` | user | `?cursor=` | `{ items, unread_count, next_cursor }` |
| GET | `/v1/public/notifications` | guest | `?cursor=` | Guest new-arrivals only |
| POST | `/v1/user/notifications/read` | user | `{ ids? \| all:true }` | `{ unread_count }`; read → auto-remove after 3 days (job) |

### 8.8 Account / security endpoints

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET/PUT | `/v1/user/account` | user | `{ name?, theme? }` | Account object; theme black/white account-pages only |
| POST | `/v1/user/account/email/change` | user | `{ new_email, password }` | Sends OTP to new email; no change until confirm |
| POST | `/v1/user/account/email/confirm` | user | `{ otp }` | `{ email, email_verified }`; security notification |
| POST | `/v1/user/account/password` | user | `{ current, new }` | `{ ok, password_changed_at }`; other sessions revoked |
| GET | `/v1/user/account/devices` | user | — | `{ sessions:[{device,browser,ip_masked,last_seen,current}] }` |
| DELETE | `/v1/user/account/devices/:id` | user | — | Revoke one session |
| POST | `/v1/user/account/devices/revoke-others` | user | — | `{ revoked:n }` |
| POST | `/v1/user/account/delete/request` | user | `{ password }` | Sends email OTP; neutral errors |
| POST | `/v1/user/account/delete/confirm` | user | `{ otp }` | Account deleted/anonymised per §9.6; cookies cleared |

### 8.9 Premium / coin / referral / ads endpoints

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/v1/public/plans` | guest | — | `{ plans:[{slug,name,duration_days,price_bdt,on_sale,profile_limit,ad_free,download}], methods, guest }`; price null/0 or not on sale → `subscribe_enabled:false` |
| POST | `/v1/user/subscribe/order` | user | `{ plan_slug, method, idempotency_key }` | `{ order_id, amount_bdt, method, checkout:{redirect_url\|instructions}, status:"pending" }` created **before** money moves |
| GET | `/v1/user/subscribe/orders/:id` | user | — | `{ status:"pending"\|"verified"\|"needs_recheck"\|"failed"\|"refunded", message }` pending = verification pending, never pay again |
| POST | `/v1/user/subscribe/orders/:id/recheck` | user | `{ txn_id? }` | `{ status }` queues reconciliation; rate-limited |
| POST | `/v1/webhooks/payment/:provider` | sig | provider payload | 200 ack; signature + idempotency + match logic §11.3 |
| GET | `/v1/user/subscription` | user | — | `{ plan, status, expires_at, coin_ad_free_until, payments:[history+txn masked] }` |
| GET | `/v1/user/coin` | user | `?cursor=` | `{ balance, packs, earn_config, ad_free_until, ledger:[...] }` all amounts from settings |
| POST | `/v1/user/coin/check-in` | user | idempotency (user+date) | `{ credited, balance }` once/day server-enforced |
| POST | `/v1/user/coin/redeem` | user | `{ days:1\|2\|3\|7, idempotency_key }` | `{ balance, ad_free_until }`; max-7-days-from-now cap server-enforced |
| POST | `/v1/user/ads/rewarded/start` | user | — | `{ session_id, provider_config }` or unavailable state; daily cap checked |
| POST | `/v1/webhooks/rewarded/:provider` | sig | completion callback | Credits coin only on verified completion; anti-fraud §12 |
| GET | `/v1/user/referral` | user | — | `{ code, link, stats, history:[masked] }` server-issued random code |
| GET | `/v1/public/ads/config` | guest | audience from cookie/session | `{ ads_active, placements, caps }` server decision §12; premium/coin/guest-ad-free → inactive |
| POST | `/v1/public/ads/events` | guest | `{ placement, kind:"impression"\|"click" }` | `{ ok }` income stats; validated, rate-limited, no PII |

Realtime: SSE channel for notifications + ads-config invalidation
(`/v1/user/events`, session-authenticated) reusing TRD-admin §7 transport;
polling fallback with backoff. Push-token register is app-phase, not web.

---
## 9. Auth, guest clock, profiles

### 9.1 Cookies & sessions

| Cookie | Purpose | Attributes | Lifetime |
|---|---|---|---|
| `sx_user` | Public user session (token hash in `user_sessions`) | HttpOnly, Secure (prod), SameSite=Lax, Path=/, host-only API domain via web proxy/rewrites or shared parent domain — one pattern chosen at build, recorded | 30 days (DB default); Remember-me off → session cookie + shorter server expiry |
| `sx_profile` | Active profile id (ownership re-checked every request; never trusted alone) | HttpOnly, Secure, SameSite=Lax | With user session |
| `sx_guest` | Guest device key (hashed into `guest_sessions.guest_key`) | HttpOnly, Secure, SameSite=Lax | 1 year rolling; clock lives server-side (§9.3) |
| `sx_admin` | Admin session (existing, TRD-admin §5) | HttpOnly, Secure, SameSite=Lax | 24h; never accepted by public routes |

- Tokens: random, SHA-256 hashed at rest (existing `crypto.js` pattern),
  rotated on login/password change, revoked on logout/ban/delete.
  Passwords scrypt-hashed (existing helper); PINs scrypt-hashed
  (`profiles.pin_hash`). Public login rejects admin username; admin login
  rejects public emails — separate tables, separate cookies, no loophole.
- Login throttle: 10 failures / 15 min per IP+identity (existing admin
  pattern extended to public), progressive delay, security notification
  on new-device login + too-many-attempts (automatic triggers §13).
- Banned user (`users.status='banned'`) or IP-banned (`ip_bans`): sessions
  revoked, login returns banned state, guest access from banned IP blocked
  per admin rule. Ban/premium/security notices are automatic — never
  template-sent by owner; manual message = custom to ONE user; **no
  all-user broadcast** (title/episode/announcement automatic).

### 9.2 Register / login / forgot / social

- Register: name + email + password ≥8 + optional referral code; email
  verification **not mandatory** to watch (banner + resend, gradual);
  consent line links Terms/Privacy/DMCA/Help inline. Duplicate email →
  honest 409 with sign-in path. No default name/email fallbacks.
- Login: email + password + Remember me (real) + Forgot password.
  After sign-in → profile picker (or straight to last profile if single
  profile + no PIN — owner-visible behaviour, keep preview picker default).
- Forgot/reset: **link-vs-OTP decision owed** (§20; preview forgot=link,
  delete/change-email=code, spec says Resend OTP). Pick one mechanism per
  flow before build. Either way: neutral response (no account enumeration),
  hashed single-use token/OTP with expiry + attempt limit (§17 gap),
  Resend delivery, reset revokes all sessions, expired/used state page.
  Resend key/From confirmed + forgot test owed before launch.
- Google/Apple: real OAuth only when client IDs configured in API Keys;
  otherwise buttons render honest unavailable/disabled, never instant
  sign-in. Account linking by verified email with explicit confirm;
  guest→account upgrade preserves guest history linkage
  (`guest_sessions.converted_user_id`). Passwordless login variant NOT
  approved — no build without owner decision + recovery design.
- 2FA (user): TOTP setup/verify/disable + backup codes shown once, hashed
  at rest (§17 gap). Login with 2FA → challenge state, limited-scope
  pending session until code verified.

### 9.3 Guest flow & 3-day clock (server-side)

- Continue without account → `/home` as guest. Guests watch everything
  except Adult; never blocked. Guest first 3 days ad-free, then ads
  automatic + small sign-in popup every entry (owner lock 2026-12-22).
- Clock: `guest_sessions.first_seen_at` server timestamp keyed by hashed
  guest cookie. Client clock/cookie alone is resettable and would make
  ad-free infinite — server row is the source of truth. `guest_day`,
  `ad_free_until`, `show_signin_popup`, `ads_active` computed by API from
  settings `guest` (`ad_free_days:3`, `signin_popup:"every_entry"`) and
  returned by guest-session + ads-config endpoints; UI never computes day
  count itself. Clearing cookies creates a new guest (accepted limitation,
  recorded honestly; IP+device signals may soften abuse later, §20).
- Guest gates (click → sign-in, return-to after login): download, My List,
  Like, Remind, comment post, request tracking, coins, profiles, history.
  Guest-visible: catalog, detail, play, search, announcements, guest
  notifications (new arrivals only), premium page view, legal/help.
- Guest→account: register/login links guest session; guest watch progress
  (if any stored) merges into main profile or is discarded with notice —
  pick one, record it; never silently duplicate.

### 9.4 Profiles (Free 3 / Premium 5 + Kids + PIN)

- Limits enforced server-side from active subscription plan
  (`premium_plans.profile_limit`): Free 3 + Kids, Premium 5 + Kids. Coin
  ad-free days never raise profile limit. Premium expiry: over-limit
  profiles **lock** (PREMIUM badge), never delete; Kids never locked;
  re-subscribe unlocks. Add Profile at Free limit → Subscribe prompt; at
  absolute max → maximum message. Picker shows "N of 3/5 + Kids".
- Per-profile cloud state: My List, Likes, Continue, History, prefs,
  content controls (Door 2), notifications read state where applicable.
  Switch swaps all of it; nothing profile-scoped in device-local storage.
- PIN: set/change/remove UI (main profile controls all), verify on switch
  to PIN profile, wrong-PIN state + attempt limit + forgot-PIN via account
  password. Any-4-digit-opens is demo and must not ship. Kids exit
  requires main-profile PIN/password.
- Profile CRUD complete: create (incl. Kids profile creation — preview
  seed-only Kids is a gap), rename, photo (R2 upload, crop/remove), colour/
  avatar choice, delete (confirm + password for main-adjacent actions),
  main-profile designation (`is_main`, exactly one, controls all).
  Duplicate names: explicit validation message, never silent suffix.
- Kids profile: kid-flagged titles only (§10.2), no ads, no comments, no
  premium push, Kids chrome (§3.2), search kid-only, route whitelist
  (§4.1). Kids max age value owner-set (§20).

### 9.5 Account settings surface

Account home menu: Profiles, Watch History, Content Controls, Playback,
Account & Security, Notifications, My Requests, My Comments; Subscription
group: Subscribe, Subscription History; Coins & Referral: Earn Coins;
Sign Out. Guest sees same shell with Sign In + Subscribe + guest day line;
sub-pages gate with sign-in card (My Requests guest variant still offers
Request Title → sign-in). Theme black/white on account pages only, watching
pages stay black (persisted per account, §17 gap). Playback prefs per
profile: autoplay next, skip-intro mode (behind §20 decision), autoplay
previews, speed, PiP, double-tap skip, template, timeline colour, Dialogue
Boost, subtitle language/size/style/background + live preview, audio
language, quality, data saver, downloads toggle + quality. Popup-ads-in-
player permanently OFF/disabled (owner lock). Security page: email +
real verified state + change (OTP confirm step exists), password +
real `password_changed_at` + change (current verified), 2FA real, devices
real sessions with per-device sign-out + sign-out-others, remove account
(password + email OTP, actually deletes §9.6). No data-download/feedback
(removed by lock). Name edit included; connected Google/Apple management
when OAuth ships.

### 9.6 Delete account

Password + email OTP confirm → delete/anonymise user, profiles, sessions,
personal lists/history/comments (or anonymise comments per policy recorded
at build), coin wallet, referrals (invitee link nulled), notifications.
Payments/subscription records retained only as legally/financially required,
detached from identity where possible. Google/Apple-only accounts (no
password) confirm via OAuth re-auth + email OTP. No grace-period/export
unless owner orders it. Confirmation email via Resend. 6-month-inactive
auto-delete: owner decision owed (§20), not built by default.

---

## 10. Adult two doors + Kids filtering (server-side, binding)

### 10.1 Adult

- Rule: `adult_visible = adult_grant (Door 1, admin per user) AND
  profiles.adult_enabled (Door 2, per profile) AND signed-in AND NOT Kids`.
  TMDB 18+ age rating alone is public (violence); only owner's manual
  Adult toggle (`titles.adult`) hides a title. Door 2 stored **per
  profile** (preview global toggle is a defect); switching profile
  re-evaluates. Door 2 toggle disabled until Door 1 granted; Kids sees no
  Adult section. No "request access" button (would advertise existence;
  locked rule is hidden everywhere) unless owner reverses.
- Enforcement point: **every API query** — home rows, catalog, OTT, search,
  filters, related, hero, poster wall, announcements targeting, detail,
  play, download, comments, sitemap, structured data, share/OG. Default
  predicate `adult=false`; Adult included only in the specific user
  endpoints (personal home Adult row, Adult detail/play) after both-door
  check. ISR HTML never contains Adult titles. Direct Adult URL without
  doors → 404 (not 403; existence not confirmed).
- Admin grant/revoke via Users section (`adult_grants` table exists);
  grant/revoke audited; revoke takes effect immediately (next request),
  including active playback re-mint denial.
- Whether turning Door 2 on requires PIN/password re-confirm: preview no;
  owner decision §20, default keep preview (no re-confirm) until ordered.

### 10.2 Kids

- Kids profile sees **kid-flagged titles only**; age rating alone never
  qualifies. Per-title Kids flag in Add Content required — **DB gap:
  `titles` has no kids column** (§17.1). Until flag + admin toggle exist,
  Kids home cannot be honestly populated; build order (§18) puts schema
  addition before Kids wiring. No ads/comments/premium push/Telegram in
  Kids; Kids search kid-only; Kids detail omits Download/Share.

---

## 11. Premium / coin / referral / payment

### 11.1 Plans & subscribe page

Two categories Free/Premium, durations = packs. Free = ads (popup/pre/
mid-roll per §12), Premium = ad-free, auto-expire, **no auto-renew**,
Netflix-style Subscribe page: Free vs Premium cards, comparison table
(ads, profiles 3+Kids vs 5+Kids, downloads, coins, billing), plan status
pill incl. guest day count, "How payment works" steps, method tiles,
subscription history. Prices/durations/limits render from
`premium_plans` + settings `premium`; **Subscribe disabled when price
null/0 or `on_sale=false`** (DB guard; preview honestly shows "price
announced at launch" — production renders admin price or that state).
Monthly seeded; yearly seeded but preview sells monthly only — yearly card
in UI or drop yearly plan is owner decision (§20). Extend-while-active:
stack from current expiry (server logic) with UI allowing extension —
resolve preview contradiction in favour of stacking + visible new expiry.
Premium price owner-set in admin; no gateway keys = orders pending-verify,
money not lost, honest copy.

### 11.2 Coin wallet

- Earn only server-verified: daily check-in, rewarded ad completed
  (provider-verified callback), referral (most), sign-in bonus if owner
  keeps it. Redeem 1/2/3/7-day ad-free packs, **max 7 days from now** cap
  server-enforced; coin days set ad-free without touching subscription
  expiry or profile limit. Ledger/history visible; balance never negative
  (DB CHECK + transactional debit).
- **Economics contradiction must be resolved before coin endpoints build**
  (audit-3 §2.4): preview+spec agree rewarded +20, check-in +10, sign-in
  +50 once, referral +200, packs 100/180/250/500; DB seed says rewarded 5
  (max 20/day), check-in 5, referral 50, invitee coin 20, trial 3 days.
  Owner decides (§20); then seed/settings fixed once and UI reads every
  amount from `GET /v1/user/coin` config. Hardcoding any amount in UI copy
  is a defect.
- Guards (§17 gaps): check-in unique (user+date), rewarded session table
  (start/complete/cap/anti-fraud, hourly cooldown enforced server-side —
  preview set `nextRewardedAt` but never enforced), sign-in bonus
  once-only constraint, daily rewarded cap shown + enforced, provider
  no-fill/failure state honest (no coin, retry later).

### 11.3 Payment order, checkout, webhook, mismatch queue

- Flow: `POST /subscribe/order` creates server order (order ID before
  money moves) → checkout per method → webhook verifies → auto-activate.
  Methods: bKash/Nagad/card per settings `premium.methods` (seed bkash/
  nagad true, card false). Preview's 5 methods (incl. Mobile Banking
  Rocket/Upay, Online Payment) exceed DB CHECK `bkash|nagad|card` —
  owner decision (§20): extend schema+settings or trim UI to 3. UI renders
  only enabled methods; unavailable method state honest.
- **No card fields in StreamX's own modal — ever.** Card entry is
  gateway-hosted page/redirect/iframe from the payment provider (PCI
  scope stays with gateway). Preview card number/expiry/CVC inputs and
  fake QR must never ship. bKash/Nagad via their hosted checkout/OTP flow;
  manual txn-ID submission only if owner explicitly chooses that model,
  labelled as verification-pending.
- Webhook (`/v1/webhooks/payment/:provider`): signature verification,
  idempotency (provider txn ID unique), amount/plan/user match against
  order, replay-safe. Match → subscription activated/stacked, payment
  `verified`, premium-activated notification (automatic), receipt history
  with masked txn ID. **Mismatch / paid-but-not-detected → payment
  verification queue** (`needs_recheck`): user sees "reserved, not lost,
  re-checking, activated or refunded" + Re-check button; admin re-check/
  activate/refund in Premium & Coin; **never pay again** copy + guard
  (second order for same plan while one needs_recheck warns/blocks per
  recorded rule). Payment states complete: pending / verified /
  needs_recheck / failed / refunded (§17 schema gap). Gateway merchant
  accounts + keys/webhook secrets not yet obtained — until then checkout
  renders honest not-connected state, orders cannot take money.
- Rate-limit order/recheck; audit-log activation/refund; secrets in API
  Keys encrypted store, never env-in-chat, never browser.

### 11.4 Download entitlement

Both website and app (app later); gate premium vs signed-in **undecided,
default OFF + premium** (settings `download:{enabled:false,gate:"premium"}`).
Flagged own/licensed titles only (`download_enabled` + `own_or_licensed`),
embed never downloadable, guest never. Quality options from real
`download_links` (manual except R2 auto-fill), signed URL, web = browser
download (no web download list; offline list app-only). HLS offline not
implemented — do not promise. Format probed (MP4 only for iPhone-safe
downloads; MKV warning where format is not MP4).

### 11.5 Referral

Server-issued random unique code (`users.referral_code`), link
`mystreamx.site/invite/{code}`, copy/share (Web Share + copy fallback),
stats (total/credited/earned), masked history with status chips, true
0-state. Invite landing → sign-up with code applied; reward only after
referred user active (recorded activation definition), fraud checks
(same device/IP velocity, self-referral block, held state). Invitee trial
**14 vs 3 days undecided** (code/seed default 3); trial grant via
`premium_subscriptions.source='referral_trial'`, visible to invitee.
Referral history visible to user; coin amounts from config (§11.2).

---

## 12. Ads gate (server config, fail-closed)

- Single server decision: `ads_active(viewer)` computed by API from
  settings `ads` + `ad_placements` + viewer state. Ads show only when ALL
  true: network connected, placement enabled, viewer not Premium, not
  coin-ad-free, not Kids, and (guest → day > ad_free_days; free user →
  true). Premium/coin-ad-free = no ads anywhere. **Fail-closed:** default
  placements disabled, `network_connected:false` seed; missing config =
  no ads, never placeholder/fake creatives.
- Placements (seeded slugs): `strip_under_hero` (announcement-area
  leaderboard slide), `detail_above_screenshots`,
  `detail_below_screenshots`, `own_player` (pre/mid/post per admin timing),
  `embed_player` (pre-roll only), `rewarded_ad` (coin). Popup card ads
  (`popup_ads` setting) + player popup switch OFF by lock. Caps/timers/
  mid-roll minutes from settings `ads`; rewarded prompt mode from settings.
- Play response carries ad decision + placement timing; player never
  decides ads client-side. Embed: one pre-roll then autoplay, never mid/
  end. Custom player: admin-timed pre/mid/post. Skip rules per network
  config (rewarded unskippable until verified complete; modal cannot be
  backdrop-dismissed early — preview gap fixed).
- Ad code/tags served from server config only (admin Ads/Income), rendered
  in sandboxed slots with CSP entries per network; no ad script may block
  first paint (lazy, below-fold/player-time load). Impression/click events
  to `/v1/public/ads/events` for income stats; revenue reconciliation
  admin-side. Rewarded completion only via provider callback (§11.2).
- Announcement/plan/telegram slides are house content, not ads, not gated
  by `ads_active` except leaderboard slide. Guest sign-in reminder is
  house content. Ads income STAYS as a feature; standby/empty config is an
  honest state, not a broken page.

---

## 13. Announcements, notifications, requests, comments, legal

### 13.1 Announcements

Admin CRUD (title/message/show website+app/duration/status/schedule) +
rotation settings; public strip audience/schedule-filtered (§6.7). DB gaps:
audience (guest/free/premium), order, slide kind (§17). Built-in slides
must be admin-editable — never hardcoded public slides with empty admin
(past live defect). Dismissal per session; announcement never blocks
playback.

### 13.2 Notifications (automatic triggers)

Triggers automatic: new title/episode (guests: new arrivals only; account:
logged-in), request fulfilled/rejected (that user), comment approve/reject,
premium activated/expiring/expired, ban, security (new device, password/
email change). Manual = custom message to ONE user only; no broadcast.
Panel: cursor list, unread count, mark read/all → auto-remove 3 days after
read (background job; `remove_at` gap §17), item links to title/account
destination, empty state. **Contradiction to resolve (§20):** locked rule
says notifications fully automatic, opt-out/quiet/per-type no longer block;
preview ships per-type opt-outs + Privacy/Help promise them. Owner
re-confirms which wins before build; UI/legal copy follow the decision.

### 13.3 Requests, comments, legal/help content

- Requests: popup fields title/quality/year/type/opinion; submit merges
  duplicates with count; My Requests status history (Added/Pending/
  Rejected mapped from fulfilled/pending/dismissed); notification on
  added/rejected; admin one-click add/reject. Guest submit gates to
  sign-in with prefill preserved.
- Comments: §6.5 rules; suspicious hold reasons recorded
  (external_link/abuse/spam_pattern); length limit enforced; My Comments
  filters; notifications on moderation outcome.
- Legal/help: admin-editable Help/Terms/Privacy/DMCA/Cookie/Refund
  (draft/preview/publish in Site/SEO), served by content endpoint, ISR
  pages, `Last updated` from publish date. Seed current preview text into
  admin pages at build — never ship JS strings. Pre-ship content gaps
  (audit-3 §4): DMCA designated agent + takedown email, Privacy payment/
  ad-cookie/retention/children's-data/contact sections, Terms governing
  law (Bangladesh), account age requirement, coin expiry, referral trial
  length. Help FAQ numbers generated from config or manually synced on
  every economics change (recorded checklist item).

---
## 14. Env names (names only — owner sets fresh values, never in chat)

Consistent with TRD-admin §13; public additions marked ◆.

```text
# apps/web (public)
NEXT_PUBLIC_API_URL=            # https://api.mystreamx.site
NEXT_PUBLIC_SITE_URL=           # ◆ https://mystreamx.site (canonical/OG/sitemap base)
WEB_ORIGIN=                     # https://mystreamx.site
REVALIDATE_SECRET=              # ◆ shared with API for targeted ISR revalidation calls

# apps/admin
NEXT_PUBLIC_API_URL=
ADMIN_ORIGIN=                   # https://admin.mystreamx.site

# apps/api
DATABASE_URL=
DATABASE_CA_CERT=               # if provider requires CA pinning
DATABASE_SSL=                   # existing db.js flag
PROVIDER_KEYS_ENCRYPTION_KEY=   # AES-256-GCM key for API-Keys credentials (strong, owner-generated)
SESSION_COOKIE_SECRET=          # cookie signing where applicable
REVALIDATE_SECRET=              # ◆ must match apps/web
ADMIN_ORIGIN=
WEB_ORIGIN=
WORKER_SERVICE_TOKEN=
PORT=                           # existing, default 4000
NODE_ENV=                       # production enables Secure cookies

# apps/worker (Oracle VM)
API_BASE_URL=
WORKER_SERVICE_TOKEN=
```

Provider credentials (TMDB, R2, Bunny, Resend, payment gateways, ad
network, Google/Apple OAuth, Telegram…) are **not** env vars: owner enters
them in admin API Keys, stored AES-256-GCM encrypted in DB, masked in UI.
Platform secrets above are set in hosting dashboards by owner, guided
step-by-step in plain Bangla. Rotating `PROVIDER_KEYS_ENCRYPTION_KEY`
makes saved credentials unreadable — re-enter + auto-check in one sitting.
No secret value ever appears in chat, docs, Backup JSON, or browser JS;
`NEXT_PUBLIC_*` contains URLs only.

---

## 15. Caching & performance

- **ISR + targeted revalidation:** admin save (title publish/edit/trash,
  row/hero change, announcement, plan price, legal publish, OTT taxonomy)
  → API calls web revalidation with `REVALIDATE_SECRET` for exact paths/
  tags (`title:{sx}`, `home`, `page:movies`, `ott:{platform}`, `legal:
  {page}`…). Time-based fallback revalidate (e.g. home/catalog 300s,
  title 3600s, legal 86400s — tuned at build, recorded). Never full-site
  purge for a single-title change.
- **API caching:** home/catalog/OTT/filters/site-config/ads-config
  responses cacheable at CDN/edge only in their guest-public form
  (`Cache-Control: public, s-maxage=…, stale-while-revalidate=…`);
  any response containing user/profile/Adult/ad-decision/signed-URL data
  is `private, no-store`. Vary on cookie presence where guest vs user
  payloads share a URL — prefer separate endpoints (§8) over Vary tricks.
- **Images/media:** poster/banner via image CDN optimisation, AVIF/WebP,
  responsive `sizes`, lazy below fold, hero priority + preload. R2 public
  bucket for poster/banner (no subtitles there); private backup bucket
  never public. HLS segments via R2/Bunny CDN with signed manifest access.
- **JS budget:** Server Components default; player + hls.js dynamic-import
  on `/watch` only; panels/modals lazy; no catalog data duplicated into JS
  bundles. Route prefetch for detail/catalog cards. Font subset + swap.
- **DB/query:** indexes exist for status/type/title, sources, comments,
  views, subscriptions, audit (fresh SQL); public queries must use them —
  row computation batched (one query per page, not per row N+1), card
  fields only (never `SELECT *` titles into list payloads), pagination
  everywhere (50/page). Supabase egress watched (past restriction risk);
  ISR + edge cache is the egress defence — public page views must not each
  hit Postgres.
- **Budgets (verify, don't assert):** LCP hero poster/banner optimised,
  CLS zero from skeletons matching final sizes, INP from islands only.
  Lighthouse + real-device (owner iPhone) check in acceptance (§19);
  numbers recorded from measurement, never promised in advance.
- Background jobs (no admin UI): premium/coin auto-expire, notification
  triggers + read-removal, payment reconciliation re-check, broken-source
  scheduled check, sitemap/IndexNow on publish, log auto-delete 30d, Trash
  permanent-delete 30d, poster-wall cache refresh 6–12h, For You/hero
  personalisation scoring, processing retries (TRD-admin).

---

## 16. Security

- **No card fields in own modal** (§11.3): gateway-hosted checkout only;
  StreamX never sees, stores, logs, or transmits PAN/expiry/CVC. Payment
  webhook signature + idempotency; order amount server-computed from plan,
  never client-supplied.
- **Signed links out of HTML/cache:** play/download URLs minted per
  request, short-lived, `no-store`, absent from SSR/ISR/OG/sitemap/logs/
  analytics. Embed sandbox exact-host + CSP `frame-src` allowlist (§7.3).
  CSP never weakened to make a provider work — provider that needs weak
  CSP is not integrated until owner decides with consequences stated.
- **Auth:** HttpOnly/Secure/SameSite cookies (§9.1), hashed tokens,
  scrypt passwords/PINs, throttling, ban/IP-ban checks on every user
  route, CSRF defence for cookie-authenticated mutations (SameSite=Lax +
  origin check / token where cross-site POST possible; webhooks exempt by
  signature, never by cookie).
- **Authorisation:** profile ownership checked server-side on every
  profile-scoped route (IDOR = defect); Adult/Kids filtering server-side
  (§10); admin routes unreachable with public session and vice versa;
  worker token scoped to worker routes only.
- **Input/output:** validation schemas shared via `packages/contracts`;
  comment/request/body length limits; HTML in legal/announcement content
  sanitised server-side (allowlist); user text escaped in UI; image upload
  type/size validation + EXIF strip; search query length cap.
- **Rate limits:** login/register/forgot/reset, search, play minting,
  download, coin check-in/redeem/rewarded start, payment order/recheck,
  comment/request writes, ads events. 429 responses honest with retry
  guidance; provider rate-limit hard-stop rule (§8.3).
- **Secrets:** encrypted at rest, masked in admin, write-only via API,
  never in chat/docs/backup/browser. Sentry error reporting with PII
  scrubbing (no cookies/tokens/emails in events). Audit log for admin
  actions affecting public (grant, payment activate/refund, coin adjust).
- **Privacy:** masked emails/IPs/txn IDs in admin; referral history masked;
  ad events carry no PII; analytics only when connected + disclosed in
  Privacy. Zero console/network errors in acceptance — errors are fixed,
  not suppressed.

---

## 17. DB gaps to add later (list only — do not edit SQL in this task)

Schema present (46 tables): admins/sessions/passkeys/recovery/login
activity; users/profiles/user+guest sessions/adult grants/IP bans/
notifications; titles/episodes/providers/sources/tracks/download links/
rows/title-rows/hero slides; requests/search misses/comments; plans/
subscriptions/payments/coin wallets+transactions/referrals; announcements/
ad placements+events; API keys/auto-post log; views/history/progress/
my-list/reminders; uploads/processing/backups/audit/app events/settings;
seeds for 27+3 rows, plans (price unset), ad placements (disabled),
settings defaults. Gaps below need a reviewed migration + owner-run SQL
before the dependent feature builds (§18). **This TRD does not edit
`fresh-database.sql`.**

1. **Kids flag:** `titles.kids boolean` (+ admin Add Content toggle, index)
   — Kids profile filtering impossible without it; age rating must not
   substitute.
2. **Likes:** `likes (profile_id, title_id, created_at, PK pair)` — Like
   toggle + For You signal currently unstoreable.
3. **Profile prefs:** `profile_prefs (profile_id PK, prefs jsonb)` or
   columns for playback/subtitle/template/timeline/skip/PiP/downloads;
   **notification prefs** (only if §13.2 decision keeps opt-outs);
   **account theme** column on users; profile `sort_order`/colour.
4. **User 2FA:** `users.totp_secret_encrypted`, user backup codes table
   (hashed, single-use); `passkeys.user_id` FK + uniqueness per user if
   user passkeys ship.
5. **OTP/token table:** purpose (reset/verify/change-email/delete),
   hashed code/token, expiry, attempts, consumed-at — for §9.2/§9.5 flows.
6. **Payments:** order id (public SX-PAY style), idempotency key unique,
   provider/gateway ref, `txn_id` unique where present, statuses
   pending/failed/refunded added, method CHECK extended only if §11.3
   decision adds methods.
7. **Coin guards:** check-in unique (user+date) [ledger partial unique or
   table], rewarded sessions (start/complete/provider ref/cap), sign-in
   bonus once-only constraint, `coin_transactions.reason` CHECK.
8. **Referrals:** status mapping/extension (pending/joined/verified/
   credited/held), trial subscription linkage, fraud/device signals.
9. **Notifications:** `remove_at` (read+3d), link/title reference,
   audience for guest new-arrivals, type CHECK.
10. **Announcements/ads:** announcement audience/order/slide-kind;
    ad placement config/caps columns or settings-schema lock (ads config
    currently settings JSON only — acceptable if schema-validated).
11. **Legal content:** draft/publish/version/updated-by for pages; help FAQ
    structured home (categories/questions/order) or validated JSON schema.
12. **Misc:** users ban reason/expiry, `password_changed_at`, last-login
    device; watch_history uniqueness/dedupe rule; requests/comments status
    mapping locked in API (dismissed→Rejected, fulfilled→Added,
    published→Approved) or CHECK extended; search trigram/full-text index
    as catalog grows; genre (49) / OTT (75) / language / country taxonomy
    seed lists owed (counts locked, lists not in sources).

Seed-number fix (coin/referral economics §11.2) rides with the same
migration once owner decides — settings values, not schema.

---

## 18. Build order (owner lock: admin → public → API → fresh DB)

Sequence lock stands: app PAUSED; website first. Each phase ends with owner
review; plan/architecture change stops for approval. Within public phase,
order below follows audit dependencies (decisions → schema → auth →
catalog → personal → money). UI built against §8 contract with honest
empty states first; nothing claimed "working live" until API phase proves
each endpoint end-to-end.

| Step | Deliverable | Gate |
|---|---|---|
| P0. Decisions | §20 items answered or explicitly defaulted (economics, trial, yearly, methods, forgot mechanism, notifications opt-out, Match %, Skip Intro, download gate, swipe) | Owner answers recorded; defaults in code match record |
| P1. Schema additions | §17 migration file (kids, likes, prefs, OTP, payment order, coin guards…) + seed fixes; owner runs SQL guided A-to-Z | Counts/constraints verified; backup before run |
| P2. Web shell + routes | `apps/web` Next.js 16.5.1, tokens/branding, nav/footer/bottom nav, all §4 routes with skeletons + empty states, legal/help rendering | Visual audit PC+mobile vs preview, every destination |
| P3. Public API: catalog | `/v1/public` site/home/pages/OTT/title/related/rows/collections/search/filters/upcoming/announcements/content/poster-wall + Adult/Kids predicates + SEO/sitemap | Guest deep-link + sitemap + metadata verified; Adult leak test |
| P4. Auth + guest + profiles | Guest clock, register/login/forgot/reset, profiles/PIN/photo/prefs/content-controls, account/security/devices/delete | Auth states incl. banned/throttled/2FA; profile limit/lock tests |
| P5. Detail + player | Detail actions, episodes, comments read/write, play minting HLS+embed sandbox, progress/history/continue, download gate, view counting | Playback on owner devices; signed-link absence in HTML; resume exact |
| P6. Personal + social | My List/Like/Remind, requests, notifications + triggers, search misses | Toggle persistence across devices; notification matrix |
| P7. Money | Plans, order/checkout/webhook/mismatch queue, coin check-in/rewarded/redeem, referral/invite, ads config/events + placements | Sandbox gateway test; mismatch drill; coin cap/idempotency tests; ads fail-closed test |
| P8. Hardening + launch | CSP/rate limits, caching/revalidation, performance pass, Sentry, IndexNow, deploy log review (red lines named, never erased), live visual audit in owner's browser | §19 checklist signed item by item; differences listed, not hidden |

Admin implications (ask-first, admin LOCKED): Kids toggle in Add Content,
payment queue fields, announcement audience/order, legal draft/publish —
each noted to owner before admin change. Small app-driven admin changes
only after website complete.

---

## 19. Acceptance checklist (visual + functional, PC + mobile, every control)

- [ ] Shell: floating glass pills, no nav bar, no scroll-solid change;
  links Home/Movies/Series/Animation/OTT/My List; right cluster order
  Search→My Requests→Telegram→Bell→Avatar/Sign In; Kids chrome correct;
  bottom nav mobile only; footer 3 variants; no PREVIEW tag, no splash,
  no duplicate logo/search; gradient unified 3-stop; breakpoints
  900/820/760/700/620/560/430 verified, 821–900 tablet checked, no
  overflow/clipping, reduced-motion respected.
- [ ] Root/profiles: login-first `/`, poster wall real/cached/filtered or
  honest gradient, sign-in/up validation + wrong/banned/throttled/2FA
  states, guest entry + day line, picker limits/lock/Kids/PIN wrong+limit,
  deep links render for guests, legal pre-entry without granting entry.
- [ ] Home/catalog/OTT: hero per page 4–5 slides On/Off, announcement
  rotation + dismiss + guest slide, 27+personal rows order/minimum/hide-
  empty/one-card-one-row/one mixed OTT row, Top 10 BD rank, cards final
  sizes, Movies/Series/Animation serial+Load More+rows toggle, OTT
  platforms-with-titles only, empty-catalog + Kids-empty + OTT-empty
  states honest.
- [ ] Detail: preview-exact page, action row by ready/upcoming/processing,
  episodes partial publish, cast/screenshots rails, real audio/subtitle
  chips only, More Like This 6, comments auto-approve/hold/notify,
  download popup gate+qualities, share canonical (Adult suppressed),
  My List/Like/Remind guest gates + persistence.
- [ ] Player: HLS ABR 1080p-first, native Safari/iOS, menus real tracks,
  prefs applied, resume exact with no Resume popup, Continue 95% rule,
  Next Episode, embed sandbox exact-host + reduced chrome + one pre-roll,
  signed URLs absent from HTML/cache/logs, error retry + fallback,
  view counting server-side.
- [ ] Search/requests/notifications: SX ID + alias + filters, Adult/Kids
  filtering, zero-result logged + Request popup prefilled, Request popup
  direct from every entry, My Requests statuses, bell guest/user scopes,
  mark-read + 3-day removal, automatic triggers matrix, no broadcast UI.
- [ ] Account: profiles CRUD/photo/PIN/main rules, content controls doors,
  playback prefs persist per profile, email/password change real OTP/
  verify, 2FA + backup codes once, devices revoke, delete account real,
  theme account-only, history remove/clear.
- [ ] Premium/coin/referral: price-0/not-on-sale disables Subscribe,
  order-before-money, gateway-hosted card (no own card fields), webhook
  match auto-activate, mismatch queue + never-pay-again, coin amounts all
  from config, check-in/rewarded caps + verified credit only, redeem
  max-7, referral code/link/invite/history/0-state, trial per decision.
- [ ] Ads: fail-closed default, premium/coin/Kids/guest-day gating,
  placements strip/detail×2/own-player/embed-pre-only/rewarded, popup
  switches OFF, events recorded, no fake creatives, no first-paint block.
- [ ] SEO/perf/security: one H1/page, canonical slug+SX, OG absolute,
  Adult noindex/no-sitemap/no-OG, sitemap real titles + lastmod, robots,
  structured data real-only (no fake rating/Match), ISR personalisation
  absent from cache, targeted revalidation on admin save, Lighthouse +
  owner-device pass recorded, CSP strict, rate limits, zero console/
  network errors, Bangladesh dates/times, screenshot audit attached,
  differences listed not hidden.

---

## 20. Gaps & decisions owed (honest — not decided in this blueprint)

**Owner decisions still owed (keep preview controls/defaults, do not decide
in code):**
1. Coin economics: rewarded/check-in/sign-in/referral amounts (preview+spec
   vs DB seed, §11.2). 2. Referral trial 14 vs 3 days (default 3).
3. Premium monthly/yearly price (set in admin; Subscribe closed at 0) +
   yearly card yes/no. 4. Payment methods: trim to bKash/Nagad/card or
   extend schema for Rocket/Upay/online. 5. Forgot mechanism link vs OTP
   (per flow). 6. Notifications opt-outs vs fully-automatic lock (§13.2).
7. Match %: real personalisation score or omit. 8. Skip Intro/Recap public
   button yes/no (marker storage ships). 9. Download gate premium vs
   signed-in (default OFF + premium). 10. Hero touch-swipe keep/add.
11. Guest bell/My Requests production behaviour (default §3.2).
12. Door 2 re-confirm (PIN/password) yes/no. 13. Kids maximum age value;
    Kids comments read policy. 14. Passwordless login (NOT approved).
15. Six-month-inactive auto-delete. 16. Trending/Top-10/For You windows
    and thresholds. 17. Guest progress merge on register. 18. Clutter
    removals if any (Ads standby, duplicate download switch, Telegram in
    two places).

**External dependencies (honest Not connected until owner provides):**
19. Payment gateway merchant accounts + keys/webhook secrets
    (bKash/Nagad/card). 20. Ad network + rewarded-ad provider + verified
    callback. 21. Google/Apple OAuth client IDs. 22. Resend key + From +
    forgot-password test. 23. TMDB key for poster wall/Discover (fresh
    entry), R2/Bunny fresh keys, Oracle worker VM. 24. DMCA agent/takedown
    email + legal content completion (§13.3). 25. Genre 49 / OTT 75 /
    language/country taxonomy lists.

**Blueprint assumptions owner may override:**
26. Detail as full page styled as preview modal (§4.2), intercepting-route
    modal as later enhancement only. 27. Public auth under
    `/v1/public/auth/*`, personal under `/v1/user/*` (§8.2) superseding
    spec's unprefixed paths. 28. Cookie pattern (API host-only via web
    proxy vs shared parent domain) chosen at build. 29. ISR revalidate
    intervals (§15) tuned at build. 30. Build-order tension: UI phases
    precede full API proof; live claims only after P7/P8 gates.

**Never re-propose:** §2 item 9 list in full.

---
*End of TRD. Companions: `docs/TRD-admin.md` (admin blueprint),
`docs/_audit-public-1-shell-home.md`, `docs/_audit-public-2-detail-player.md`,
`docs/_audit-public-3-account-api.md` (visual/behaviour detail). This file
is the public build blueprint; code starts only on owner word, phase by
phase (§18).*
