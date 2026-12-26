# Audit — Public Preview PART 3: Account/Auth, Premium/Coin/Referral, Adult, Footer/Legal, Branding, Demo Data, Empty States + API Gap

Date: 2026-12-23. Sources (line refs below are to these files):
- `P` = `~/workspace/ts-spaces/streamx-public-site-preview/index.html` (4,813 lines)
- `SPEC` = `~/workspace/streamx-api-spec-2026-12-22.md` (167 lines)
- `DB` = `~/workspace/streamx-new/db/fresh-database.sql` (669 lines, 46 tables)
- `API` = `~/workspace/streamx-new/apps/api/src/index.js` (1,376 lines; only file with routes — `crypto.js`/`db.js` have none)

## 0. Verdict (read first)

1. **The preview is a complete-looking account/premium/legal surface, but 100% of it is in-memory demo.** There is no `fetch`, cookie, `localStorage`, or WebSocket anywhere in P. Every sign-in, payment, coin, PIN, device, and history action is a local state mutation + toast.
2. **The API has ZERO public endpoints.** Everything except `GET /v1/health` (API:73) and the *admin* auth trio `GET /v1/auth/status`, `POST /v1/auth/setup`, `POST /v1/auth/login`, `POST /v1/auth/logout` (API:115–169) is behind the `/v1/admin` guard (API:171–178). There is no public register/login, catalog, home, search, play, profile, premium, coin, referral, notification, request, comment, announcement, ads-config, or legal-content route. The public site cannot be wired to this API at all yet — the entire SPEC public surface (§8 below) is missing, not a subset.
3. **DB schema is much closer than the API**: users/profiles/sessions/guest/adult-grants/notifications/plans/subscriptions/payments/coin/referrals/requests/comments/my-list/history/progress/reminders tables all exist (DB:70–514). But several preview features have **no column/table at all** (§9): per-title Kids flag, likes, profile playback prefs, notification prefs, account theme, user TOTP/backup codes, OTP/reset tokens, coin check-in/rewarded-session ledger guards, payment order/idempotency.
4. **Preview numbers contradict DB seeds** on coin economics and referral trial (§5.4) — owner decision needed before build, or the UI will promise what the server won't pay.
5. Branding picks are genuinely applied (Wordmark A, Symbol A, Favicon A, Watermark B, 3-stop gradient, no splash) with two leftovers: the old 2-stop `--grad` still drives most buttons, and footer caption is not Wordmark A (§7).

---

## 1. Account / Auth

### 1.1 Sign-in / sign-up (P:2373–2466 `loginHTML`, handlers P:3513–3526, `signIn` P:3527–3536)
Present:
- Login-first root: `view:"login"`, `entered:false` (P:1609); entry guard forces login unless view is login/error/legal (P:3498); nav guard same (P:4435–4438). Legal/help never grant entry — logo not a link pre-entry, Back → Sign In (P:2335–2342), pre-entry footer has legal links only (P:2127–2149).
- Tabs Sign In / Sign Up (P:2450–2453); sign-in = email + password + Remember me + Forgot password? (P:2377–2390); sign-up = name + email + password ≥8 + "Email verification is not mandatory" note (P:2391–2398).
- Google + Apple buttons (P:2456–2459), "Continue without account →" guest button + "first 3 days ad-free, downloads need an account" note (P:2460–2461), inline Terms/Privacy/DMCA/Help consent line (P:2463).
- Poster wall behind auth (P:2399–2434): 8 sample posters, comment correctly states production = TMDB trending via server, cached 6–12h, adult-filtered, key never in browser.
- After sign-in → profile picker (P:3535).

Demo-only / must not ship as-is:
- **Sign-in accepts anything**: submit reads only email, defaults to `hasan@example.com` if empty, never reads the password (P:3514–3515). No wrong-password, banned, throttled, or 2FA-challenge state exists.
- Sign-up validates email shape + password ≥8 only (P:3519–3520); no duplicate-email, no referral-code field (SPEC audit additions require referral applied at register), no terms checkbox (consent is text only), name defaults to "Hasan" (P:3521).
- Social buttons instantly sign in as `hasan@example.com` (P:4448). No OAuth, no account-linking, no guest→account upgrade.
- Remember me is a dead checkbox (P:2385). No session persistence at all — reload = logged out, guest day resets to 1.
- Every sign-in grants Adult Door 1 (`S.adultGrant=true`, P:3530) and +50 coins once (P:3531) — sample-account behaviour that must never ship.
- Missing states: email-verify banner/resend, unverified-but-watching, account banned/suspended screen, too-many-attempts, passwordless (not approved — correctly absent).

### 1.2 Forgot / reset (P:3389–3403, handler P:4593–4597)
- Modal: email → "Send Reset Link", validates email shape, toast claims link sent to that exact address (enumerates accounts; production must return a neutral "if that email exists…" message).
- **No reset page exists**: no token landing, new-password form, expired/used-link state. Help text promises "we email you a reset link" (P:2309) and SPEC says Resend OTP (SPEC Auth) — link-vs-OTP is undecided in the preview (forgot = link, delete-account = code, change-email = code). Pick one mechanism per flow before build.
- No rate-limit/cooldown/resend UI.

### 1.3 Guest (P:1620, 2530–2535, 2541–2555, 2611–2620, 4445–4447)
- Guest watches everything except Adult; `adsActive()` = guestDay>3 (P:2534); announcement slide shows "Day N of 3 ad-free" then "Ad-free days finished" (P:2550–2552); sign-in popup on entry after day 3 (P:2611–2620), dismiss → kept in announcement strip (P:4578–4582).
- Demo-only: `guestDay` is a hardcoded `1` that never increments; there is a `guestday` action handler (P:4575–4577) with **no UI element emitting it** (dead demo switch). Production needs server guest session (`guest_sessions.first_seen_at`, DB:109–117 exists) — client clock/cookie alone is resettable and would make 3-day ad-free infinite.
- Guest restrictions correctly enforced in UI: no download (P:3743–3749), no My List/like/remind/comment/request-tracking/coins/profiles (signinBody gates, §1.5); guests still see notifications limited to new titles/episodes (P:3990).

### 1.4 Profiles — Free 3 / Premium 5 + Kids + PIN (P:1665–1704, 2468–2530, 2844–2865, 4045–4071)
Present and correct in logic:
- `profileLimit()` = 5 only if **subscription** active, coin days don't unlock (P:1676–1677); Kids excluded from count and never locked (P:1678–1682); over-limit profiles lock with PREMIUM badge instead of deleting (P:2476, 2850–2851); Add Profile at limit → Subscribe prompt, at 5 → "maximum" (P:2487–2504); picker shows "N of 3/5 + Kids" (P:2481–2483).
- Per-profile My List / likes / Continue / History / prefs swap on switch (P:1688–1702); profile menu switcher (P:4060–4068); Kids menu = My List + Exit Kids only, no direct adult-profile switch, no sign-out inside Kids (P:4050–4057); Kids view whitelist in render (P:3499).
- PIN pad UI (P:2522–2530), PIN badge (P:2476). Add Profile modal (P:2505–2520), photo pick per profile (P:4627–4641, object-URL only).
- Account → Profiles list with Switch / Add Photo / locked state (P:2844–2865).

Gaps / demo-only:
- **Any 4-digit PIN opens** (P:4464, comment admits it). No PIN set/change/remove UI anywhere, no wrong-PIN state, no attempt limit, no "forgot PIN" (account-password) path. Help/Terms promise main profile sets PINs (P:2209, 2310) — UI doesn't exist.
- No rename/edit/delete profile, no main-profile designation UI (DB has `is_main`, DB:91; preview has no concept), no profile colour/avatar choice on create (auto colour, P:4479), no photo crop/remove, Kids profile cannot be created/deleted/renamed (it just exists in seed, P:1672) — a real account with no Kids profile has no way to add one.
- Duplicate name silently suffixed (P:4477); empty name auto "Profile N" (P:4476) — decide if that's wanted.
- Seed profiles Hasan/Family/Rafi/Kids (P:1668–1673) are demo data (§6).

### 1.5 Settings (account shell P:2777–2843; sub-pages P:2844–3030)
Account home (P:2802–2843): profile header + plan line + coin pill + Add/Change Photo + Subscribe; menu = Profiles, Watch History, Content Controls, Playback, Account & Security, Notifications, My Requests, My Comments; Subscription group = Subscribe, Subscription History; Coins & Referral group = Earn Coins; Sign Out (P:4498–4499 — resets plan/premium/adult, back to login). Guest sees same shell with Sign In + Subscribe and plan line "Guest · Day N of 3 ad-free" (P:2804, 2816) — sub-pages then gate with `signinBody` (P:2785–2789): Profiles/Content/Playback/Security/Notifications/Comments/History all gate; My Requests guest variant still offers Request Title (P:2995–2999). Account theme black/white toggle on account pages only, watching pages stay black (P:2778–2782, 4585–4586) — matches SPEC "theme black/white (account only)".

- **Content Controls** (P:2866–2886): see §3.
- **Playback** (P:2894–2942), per profile: autoplay next, skip-intro Auto/Manual/Off, autoplay previews, speed, PiP, double-tap skip 5/10/15/30s, player template Classic/Glass/Minimal, timeline colour (6), Dialogue Boost, popup-ads-in-player permanently OFF/disabled (P:2920–2921 — matches SPEC), subtitle language/size/style/background + live preview (P:2923–2931), audio language, quality, data saver, downloads toggle + download quality. All persist only in `S.prefsByProfile` memory (P:1632, 1690); select-change toast "Saved for {profile}" (P:4803–4808). Note: Skip Intro setting exists while owner decision is still pending — keep behind the marker-field decision.
- **Account & Security** (P:2943–2973): email + hardcoded VERIFIED chip + Change (modal P:3430–3443: new email + password → "confirmation code sent" toast, **no code-entry step**); password "Last changed 3 months ago" hardcoded (P:2956) + Change modal with current/new/again, ≥8, match check (P:3416–3429, 4600–4606 — current password never verified); 2FA toggle is just a pref flag (P:2958–2959); Backup Codes modal shows **6 hardcoded codes to everyone** (P:3404–3415) + copy handler repeats them (P:4599) — critical must-not-ship; Devices list (seed §6) with per-device Sign Out + Sign Out All Others (P:2961–2967, 4589–4592); Remove Account card + modal password + 6-digit email code (P:2968–2971, 3444–3459) but confirm handler only toasts **"Your account was not removed."** (P:4649–4653) and no code is ever sent — the flow is a façade; also no grace-period/export, no Google/Apple-only account variant (no password to confirm with).
- **Notifications settings** (P:2974–2994): master + 6 types (new titles/episodes/requests/comments/premium/announcements), panel explainer "mark read → removed 3 days later". **Contradiction to flag**: locked rule says notifications are fully automatic and opt-out/quiet/per-type no longer block; preview ships per-type opt-outs and Privacy/Help promise them (P:2247, 2253). Owner must re-confirm which wins before build. Notification panel itself: seeded 1,000 items (P:3946–3978), guest filtered to new titles/episodes, mark-read/all, auto-remove note, empty state (P:4007–4010) — all demo (§6).
- **My Requests** (P:2995–3013) / **My Comments** (P:3014–3027, filter All/Approved/In Review/Rejected): seeded rows, empty states exist (§6.2). Request submit prepends locally; comment suspicious-pattern hold (links/spam regex, P:4550) mirrors auto-approve + review-queue rule.
- **Subscription History** (P:3046–3055): payments + coin history combined; seeded (§6).

Missing settings surface: name edit, email-verify resend, language/Bangla UI toggle (site is English-only; Hind Siliguri font loaded P:26 but no Bangla strings), data download (correctly removed per lock), connected Google/Apple management, session "this device" is seed not real.

---

## 2. Premium / Coin / Referral / Subscribe

### 2.1 Subscribe (P:3153–3222 `premiumHTML`, checkout P:3089–3119, pay handlers P:4715–4744)
Present: Netflix-style Free vs Premium radio cards (P:3165–3182), comparison table (popup/pre/mid-roll ads, profiles 3+Kids vs 5+Kids, downloads, coins, billing — P:3183–3195), plan status pill incl. guest day count (P:3061–3065, 3159), "How payment works" 3 steps + method tiles (P:3207–3217), subscription history embedded (P:3218–3221), extend state when active (P:3199–3205: "Extension opens soon… after the test" — demo copy, must not ship).
- Price is honestly absent: "Monthly · price announced at launch" (P:3177, 3107) — correct while owner hasn't set price; production must render admin price and **disable Subscribe when price null/0 or not on sale** (DB guard comment DB:348–349; preview has no such guard because price doesn't exist in preview).
- Only **monthly** is sold in preview; DB seeds monthly + yearly (DB:641–645). Decide: yearly card in UI or drop yearly plan.
- Checkout modal: 5 methods — bKash, Nagad, Mobile Banking (Rocket/Upay), Debit/Credit Card, Online Payment (P:3056–3060) — vs DB `payments.method` CHECK only `bkash|nagad|card` (DB:374) and settings seed card:false (DB premium settings). Preview promises methods the schema/settings reject.
- **Card number/expiry/CVC inputs in StreamX's own modal (P:3094–3100) must never ship** — card entry must be gateway-hosted/redirect (PCI). QR box is a fake CSS square (P:3104).
- Payment states are well modelled: pending → verified auto-activate +30d (P:4722–4729), pending-unverified "reserved, not lost, re-checking, activated or refunded" + Re-check button (P:3079–3086, 4737–4744), payfail demo link "Paid, but Premium is not active yet?" (P:3114). But order/txn IDs are `Math.random` client-side (P:4717–4719) — production order must be created server-side before money moves (SPEC: POST /subscribe/order), webhook-verified, idempotent, never double-charge.
- Premium = ad-free + auto-expire, no auto-renew (copy consistent P:2214, 2319, 2290). `activatePremium` stacks from current expiry (P:3066–3070) — but UI blocks extending while active (P:4708), contradiction to resolve.

### 2.2 Coins (P:3223–3300 `coinsHTML`, handlers P:4655–4678, 4698–4714)
Present: wallet balance + progress to next pack + coin-days-left (P:3232–3241); earn tasks — rewarded ad +20 (5s unskippable modal P:3460–3482, claim P:4673–4676, hourly `nextRewardedAt` set but **never enforced** on the Watch Ad button), daily check-in +10 once/day flag (P:4700–4705, resets on reload), sign-in bonus +50 once (P:3251–3255), referral +200 "most coins" (P:3256–3260); redeem packs 1/100, 2/180, 3/250, 7/500 (P:3028) with MAXIMUM badge, insufficient-balance disabled state, hard cap: redeem rejected if total coin ad-free would exceed 7 days from now (P:4660–4664) — matches locked max-7 rule; coin days set `plan:"premium"` for ads-off but `subUntilTs` untouched so profiles don't unlock (P:4668–4670) — correct separation.
Gaps: no daily rewarded cap shown/enforced (SPEC: daily cap + anti-fraud; DB seed max 20/day), no rewarded-provider failure/no-fill state, balance/history are seed + local mutations, guest sees wallet 0 + disabled tasks (good) but referral Copy Link button still enabled for guest → bounces to login (P:3259, 4679).

### 2.3 Referral (P:3029–3030, 3119–3152, 3276–3295)
Present: link `mystreamx.site/invite/SX-{NAME}-2481` + code, copy/share (Web Share fallback copy, P:4683–4692), stats (total/credited/earned), masked history with Joined/Verified/Coin-credited chips (P:3120–3152). Code is **derived from name + fixed 2481** (P:3029) — guessable, collides, must be server-issued random (DB `users.referral_code` unique, DB:80). No landing/apply flow: invite link target doesn't exist in preview, sign-up has no code field, trial activation state not shown to invitee. Referral history is seed (§6); empty state missing (new user with 0 referrals still sees 5 fake people — in production this section needs a true empty state, §6.2).

### 2.4 Economics contradictions — preview vs DB seed vs SPEC (owner decision required)
| Item | Preview P | DB seed | SPEC audit note |
|---|---|---|---|
| Rewarded ad | +20 (P:3236, 4673) | 5, max 20/day | 20 |
| Daily check-in | +10 (P:3248) | 5 (`daily_signin_coin`) | — |
| Sign-in bonus | +50 once (P:3254) | not seeded | — |
| Referral inviter | +200 (P:3258) | 50 (`coin_per_referral`) | 200 |
| Referral invitee | 14-day ad-free trial (P:3280) | trial_days 3, new_user_coin 20 | TBD 14 vs 3 |
| Packs 1/2/3/7d | 100/180/250/500 (P:3028) | same | same |
| Guest ad-free | 3 days | 3 | 3 |
Preview + SPEC agree; DB seed is the outlier. Fix seed (or owner re-decides) before any coin endpoint is built, and make UI read all amounts from server config — preview hardcodes every number in copy, so an admin change would silently desync UI text (e.g. "5 ads = 100 coins", P:3246).

---

## 3. Adult two doors
Present and logically correct:
- Rule: `adultVisible() = adultGrant && adultOn && user && !isKids` (P:1705); `visible()` hides adult from every pool/row/search/detail/player path (P:1706–1713; player re-checks P:4099); Adult row only on Home, only when both doors open, empty → no row (P:1952–1965, 2657); adult titles seeded 8, age 18+, excluded from OTT/hero/poster-wall (P:1595–1602, 2405).
- Content Controls UI (P:2875–2886): Door 1 "Admin access" read-only ON/OFF chip; Door 2 toggle **disabled until Door 1 granted**; both open → "View Adult Row on Home" deep-link (handler P:4569–4571); Kids profile sees Kids card only, no Adult section (P:2869–2874); toggle handler re-checks grant+user+not-kids (P:4567–4568).
- Copy consistent everywhere: Terms (P:2220), Help (P:2313) "never in search or normal rows".
Demo/gaps:
- Door 1 is auto-granted to every sign-in (P:3530) — production: `adult_grants` row only via admin (DB:119–123 exists; admin grant endpoint exists API:910 `PUT /v1/admin/users/:id`, verify it covers grant/revoke).
- **Door 2 is global, not per-profile**: single `S.adultOn` (P:1614) despite label "18+ on this profile" (P:2880). Switching profile keeps it on. DB correctly has `profiles.adult_enabled` per profile (DB:93). Build must store per profile and re-evaluate on switch; also decide: does turning on require PIN/password re-confirm? Preview: no.
- No age-verification step (by design — grant is owner's manual decision), no "request access" path for ungranted users (toggle just disabled, no explanation beyond chip) — decide if silent is intended (locked rule: hidden everywhere; a request button would advertise existence).
- Adult comments seeded separately (P:3585–3588); adult detail/share/OG must stay suppressed server-side (SPEC) — preview share has no adult check visible in Part 3 scope; verify in detail audit.

---

## 4. Footer / Legal
Footer variants (P:2125–2199): pre-entry (brand + Legal column only, no bypass paths), Kids (brand+KIDS badge, Help + Exit Kids only), full (brand + Telegram `t.me/MyStreamX02`, My StreamX, Subscribe [Subscribe/Earn Coins/Refer a Friend], Support [Request Title/Help/Connection Problems], Legal [Terms/Privacy/DMCA/Cookies/Refund], caption "© 2026 StreamX — Made for Bangladesh, Watch Everywhere"). Guest vs signed-in My StreamX column swaps Sign In/Create Account ↔ Watch History/Switch Profile/Account (P:2170–2175). Note: footer "Connection Problems" opens the offline error page (P:2184) — demo affordance; production footer shouldn't link to an error page (keep Help only) unless owner wants it.
Legal pages (P:2201–2372): Terms, Privacy, DMCA, Cookie, Refund bodies + Help Center (4 categories, 18 FAQs, live search filter + no-match empty state P:2358–2371); legal switcher tabs (P:2329–2332); "Last updated 22 December 2026" hardcoded (P:2351); accessible pre-entry from login consent line and footer, back returns to origin (P:4439–4444).
Content quality: bodies are coherent and match locked rules (guest 3 days, profiles 3/5+Kids, coin max 7, adult two doors, delete = password+email code, comment review notify, no auto-renew). Gaps before ship:
- DMCA has no designated agent name/email/address, no repeat-infringer specifics; contact is "Help Center or Telegram" (P:2265) — needs a real takedown email.
- Privacy omits: payment data (bKash/Nagad/card via gateway), ad-network cookies/identifiers, data retention periods, children's data (Kids profiles), contact for privacy requests; claims notification opt-outs (§1.5 contradiction) and 2FA (not built).
- Terms omits: governing law (Bangladesh), age requirement for account, Premium price/refund cross-ref is thin, coin expiry (do coins expire? undecided), referral trial length not stated (14 vs 3 pending).
- All legal/help text is hardcoded in JS (P:2202–2327). SPEC requires admin-editable Help/Terms/Privacy/DMCA (draft/preview/publish) + `GET /content/{help|terms|privacy|dmca|cookie|refund}` public. DB stores them as empty strings in `settings.pages` (seed) — no versioning/draft columns. Build must seed current preview text into admin pages, not ship JS strings, and `Last updated` must come from publish date.
- Help answers hardcode coin numbers (+20/+200/14 days, P:2318–2319) — same desync risk as §2.4; generate from config or accept manual sync.

---

## 5. Branding picks applied?
Yes, with leftovers:
- **Gradient** `#FF2D55→#FF3B30→#FF9500`: `--brand-grad:linear-gradient(92deg,#FF2D55 0%,#FF3B30 52%,#FF9500 100%)` (P:791); SVG `gradMain` same stops (P:1501); favicon SVG same (assets/favicon-a.svg).
- **Wordmark A**: `.logo` Archivo 900 italic uppercase full-gradient, no border/pill (P:792–799, overriding earlier pill styles P:570, 679–684); used in nav (P:2108), auth (P:2438), profiles (P:2471), footer (P:2134/2164), legal (P:2340–2341), Kids nav/footer with KIDS badge (P:2091, 2153).
- **Symbol A** (S ribbon): `#sxMarkA` symbol (P:1502), used hero kicker (P:2034), poster watermark, auth poster wall (P:2424), share card (P:3796), player watermark (P:4124).
- **Favicon A**: `assets/favicon-a.svg` + `favicon-a.png` 180 (P:7–8); **App Icon A** as apple-touch-icon 512 (P:9); **Social A** `social-banner-a.png` OG/Twitter 1200×630 (P:15–22). Assets exist on disk.
- **Watermark B**: S-mark only, top-right, no pill — poster (P:803–807, rendered P:1801), wide card, player top-right (P:808–809). Auth watermark CSS exists but is `display:none` in final round (P:892, 940) — fine.
- **No web splash**: comment + `animation:none` entrance kill (P:810–814); site opens directly on login; Loading E correctly app-only. No splash markup/JS anywhere.
Leftovers / risks:
- Old 2-stop `--grad:linear-gradient(92deg,#ff2d55,#ff5c3d)` (P:31) still drives `.btn-brand`, sign-in button, auth tabs, plan radio, pack badge, error code, hero dots (P:58, 140, 906, 1063, 1109, 1332) — buttons are **not** the locked 3-stop gradient. Unify to `--brand-grad` in build (visual diff: orange end appears).
- Footer caption `Stream<b>X</b>` (P:2147, 2195) uses gradient only on X via `.footer-caption b` (P:796) — not Wordmark A; make it plain text or full wordmark.
- `.logo b`/`.logo .x` dead rules (P:46–47); theme-color `#000000` (P:10) vs bg `#060607` (P:29) minor mismatch; fonts from Google Fonts CDN (P:24–26) — production should self-host or accept CDN + CSP entries; OG image is relative path (P:15) — must be absolute URL in production.

---

## 6. Sample/demo data that must NOT ship
Preview is honestly tagged `PREVIEW · SAMPLE DATA` (P:1506) — tag itself must not ship. Full inventory:
1. **Catalog**: ~170 invented titles via `group()`/`mk()` with seeded-RNG year/rating/quality/age/views/OTT (P:1509–1607), invented synopses per genre (P:1527–1538), cast pool of 24 invented names (P:1540), 12 OTT platforms with brand colours (P:1510–1523), hero titles Neon Dhaka/Nodir Manush/Orbital/Lumi (P:1575–1585), 7 upcoming + 2 processing with fake timers (P:1590–1594), 8 adult titles (P:1598–1602), duplicate titles across dub groups (same title = separate SX IDs), episode counts/names/durations generated (P:1603–1605, 3593–3605). SX IDs start SX1001 from counter (P:1525, 1545) — collides with real sequence if copied.
2. **Assets**: hero-*.webp / poster-*.webp AI artwork (8 files) + media-generation JSON sidecars in assets/ — poster wall (P:2406–2415) and heroes must come from TMDB/R2. (Branding assets favicon/app-icon/social-banner DO ship.)
3. **Account seed**: profiles Hasan/Family/Rafi/Kids + PIN flag (P:1668–1673), watched-genre seeds per profile (P:1624–1631), per-profile history/continue/my-list seeds incl. Nusrat/Guest Room profiles that don't exist in picker (P:3537–3576), coins 70 start (P:1619), devices iPhone 16 Pro Max/Windows PC/Android TV with fake activity (P:1635–1640), sub history 3 payments with fake order/txn IDs (P:1641–1645), coin history 5 rows (P:1646–1652), requests 3 (P:1653–1657), my-comments 4 (P:1658–1663), referrals 5 masked people (P:3121–3127), notifications 1,000 generated (P:3946–3978), detail comments Rahim/Sharmin/Tanvir on every title (P:3582–3592), announcement copy + 2 fake leaderboard ads "Weekend offer / New season, new phone" (P:2565–2574), player audio/subtitle/quality track lists + subtitle lines (P:4077–4083), mid-roll points (P:4075).
4. **Fake-success behaviours**: any-password sign-in, social instant sign-in, Adult Door 1 auto-grant, +50 coins, any-PIN opens, hardcoded backup codes (P:3406), VERIFIED chip, "Last changed 3 months ago", forgot/change-email/remove toasts without sending anything, random order/txn IDs + setTimeout payment verification (P:4722–4744), fake QR, card form, rewarded-ad 5s timer paying real coins, guestDay dead switch, "Extension opens soon… after the test" copy (P:3204), footer Connection Problems → error page, error-page kind switcher tabs (P:3833 — verify not shipped as user UI), `switchdemo` action name (P:4572).
5. **Hardcoded business numbers** in copy (§2.4) and Telegram handle `t.me/MyStreamX02` (real, keep — but from site config, SPEC `GET /site/config`).

### 6.2 Empty states — present vs missing
Present: My List empty (P:2719–2721), guest history gate (P:2727–2730), history empty (P:2763–2766), requests empty (P:3009), comments filter empty (P:3025), sub history empty (P:3032), coin history empty (P:3040), notifications empty (P:4007–4010), help search no-match (P:2367), search no-results + request CTA (P:3919–3920), rows hide below 3 items (P:1894, 1898), hero absent → no crash (P:2029), adult row absent when empty (P:1954), sign-in-required cards for every gated account page (P:2785–2789), 404/offline/error page (P:3819–3845).
Missing / needed for production: referral history 0-state (seed masks it), devices 1-device state (partially: sign-out-others hidden P:2967), profiles = only main profile (picker with 1 + Add), Kids catalog empty (kids rows just vanish → blank home), home/catalog completely empty (new DB: hero+rows all hidden = blank page with nav/footer — needs "catalog coming soon" state; this is the actual launch state on fresh DB), OTT page 0 platforms, announcements 0 slides (handled: returns "" P:2583 — ok), premium price-not-set / not-on-sale state, payment method unavailable state, coin earn unavailable (no rewarded provider), search before typing (hint exists P:3862 — ok), comments 0 on a title (seed always fills), continue-watching empty on home (row hidden — ok), offline/API-down state for account pages (error page exists but nothing routes API failures to it).

---

## 7. API — what exists (complete list)
`API` routes: health (73); admin auth status/setup/login/logout (115/125/140/161, admin table only, cookie `sx_admin`, 24h, login throttle 10/15min API:84–95); then `/v1/admin/*` guard (171) and: dashboard (180), alerts (257), search (267), titles CRUD + restore (307–421), nested episodes/sources/tracks/download-links CRUD (431–476), discover TMDB/OMDb (513), rows + rows-structure + hero/:page (566–604), requests (629/643), comments + rules settings (660–676), media-providers CRUD (692–738), download-settings + broken-check settings + broken-check/run (745–751), api-keys (778–812), auto-post + settings + test (825–839), users list/detail/update/delete (861–963), premium-coin + plans/:slug + coin/referral/guest/premium settings + payments/:id + coin-adjust (971–1047), announcements CRUD + rotation settings (1064–1088), ads + placements/:slug + rules settings (1100–1125), app + settings (1128–1149), site-seo + site/seo/pages settings + sitemap/regenerate (1152–1174), security + sessions/passkeys/recovery-codes/settings (1184–1247), system + backup CRUD/restore-test (1251–1321), processing list/update (1334–1342), 404 JSON (1362). Settings helper = GET/PUT merge into `settings` table (API:58–71).
Admin-side coverage is broad; **none of it is reachable by the public site** (admin session required; public user cookie doesn't exist). CORS origins include WEB_ORIGIN (API:20–23) but there is nothing for web origin to call.

## 8. API — public endpoints MISSING (vs SPEC + preview needs)
Everything below is absent from `API`. Grouped by preview surface:
- **Catalog/home**: `GET /v1/home?profileId` (hero+27 rows+personal+adult row+announcement strip), `GET /v1/pages/{movies|series|animation}`, `GET /v1/ott`, `GET /v1/ott/{platform}`, `GET /v1/titles/{slugOrSxId}`, `GET /v1/titles/{id}/related`, `GET /v1/rows/{row}/titles`, `GET /v1/collections/{slug}`, `GET /v1/search` (+SX-ID, filters, zero-result logging), `GET /v1/filters`, `GET /v1/upcoming`, `GET /v1/coming-soon`, true-404 for unknown title.
- **Play/download**: `POST /v1/titles/{id}/play` (signed URL, episodeId, source kind embed-vs-HLS+sandbox host, tracks, resume, ad decision, next-episode, skip-intro markers), `POST /v1/titles/{id}/download` (quality options, signed URL, entitlement gate), view/play event counting (BD → Top 10).
- **Auth**: `POST /v1/auth/register|login|logout` (public users — current ones are admin), `POST /v1/auth/forgot|reset`, email verify + resend, `POST /v1/auth/google|apple`, guest session create/status (3-day clock + popup flag), guest→account upgrade/link, `GET /v1/auth/me|status` for public, `GET /v1/auth/poster-wall`, 2FA setup/verify/disable + backup codes (user), passkey register/login (user).
- **Profiles/account**: CRUD `/v1/profiles` (limit Free3/Premium5+Kids enforced server-side, PIN set/verify/change, photo upload→R2, main-profile rules, premium-expiry lock), profile switch, per-profile prefs GET/PUT (playback/subtitle/audio/quality/template/timeline/skip/PiP/downloads), content-controls GET/PUT (Door 2 per profile + Door 1 status), account GET/PUT (name, theme), email change + OTP confirm, password change, devices/sessions list + revoke + revoke-others, delete account (password+email OTP request+confirm), notification prefs GET/PUT (if opt-outs survive §1.5 decision).
- **Personal**: My List POST/DELETE + GET, Like toggle, progress POST (periodic, 95% rule), history GET/DELETE one/clear, Continue GET, remind POST/DELETE, requests POST + `GET /v1/me/requests`, comments GET title / POST / `GET /v1/me/comments`, notifications GET (cursor) + mark-read/all (+3-day removal job).
- **Premium/coin/referral/ads**: `GET /v1/plans` (price/on-sale/profile-limit), `POST /v1/subscribe/order`, checkout init per method, `POST /v1/webhooks/payment` (signature+idempotency), `GET /v1/subscribe/orders/{id}`, `GET /v1/me/subscription` + payment history, `GET /v1/me/coin` (balance+ledger), `POST /v1/coin/check-in`, sign-in bonus claim, `POST /v1/coin/redeem` (packs, max-7 cap), `POST /v1/ads/rewarded/start` + verified completion callback (cap/anti-fraud), `GET /v1/me/referral` (code/link/history/stats), referral apply at register, `GET /v1/ads/config`, `POST /v1/ads/events`, `GET /v1/announcements`, `GET /v1/site/config`, `GET /v1/content/{help|terms|privacy|dmca|cookie|refund}`.
- **Cross-cutting**: public session middleware + ban/IP-ban check, rate limits (auth/payment/coin), cursor pagination 50/page, error shape `{code,message}` (API currently `{error}` / `{error,code}` mixed), SSE/WS realtime (processing/notifications/ads config), push-token register (app phase), Oracle worker internal API (claim/heartbeat/progress/complete/fail) — admin processing list/update exists, worker side doesn't.

## 9. DB — tables present vs gaps for Part 3
Present (46 tables): admins, admin_sessions, passkeys, recovery_codes, login_activity (20–68); users (email unique, login_method email/google/apple/guest, status active/banned, email_verified_at, referral_code, referred_by — 70–85), profiles (is_kids, is_main, pin_hash, adult_enabled, avatar_url — 86–98), user_sessions (99–108), guest_sessions (109–117), adult_grants (119–123), ip_bans (125–132), notifications (133–142); titles/episodes/media_providers/sources/tracks/download_links/rows/title_rows/hero_slides (144–302); requests, search_misses, comments (303–341); premium_plans (price nullable, on_sale, profile_limit — 343–356), premium_subscriptions (source payment/coin/referral_trial/admin_grant — 357–368), payments (369–382), coin_wallets, coin_transactions, referrals (383–408); announcements, ad_placements, ad_events (409–440); api_keys, auto_post_log, views, watch_history, watch_progress, my_list, reminders, uploads, processing_jobs, backups, audit_log, app_events, settings (441–583); seeds rows/plans/ad-placements/settings (585–667).
Gaps (preview/SPEC feature → no schema):
1. **titles has no `kids` flag** (144–189) — Kids profile "kid-flagged only" (SPEC audit) cannot be implemented; age_rating alone must not qualify. Add `kids boolean` (+ admin toggle).
2. **No likes table** — preview likes + For You signal (P:1612) unstoreable.
3. **No profile prefs** (playback/subtitle/template/timeline/skip/PiP/downloads, P:1683–1687), **no notification prefs**, **no account theme** column (users 70–85), no profile colour/order/locked flag (lock can be derived from limit+order — needs `sort_order`/`created_at` ordering rule; created_at exists).
4. **User 2FA**: `admins.totp_secret_encrypted` only (DB:25); users have none; `recovery_codes` admin-only (51–58); `passkeys.user_id` has **no FK** (42) and no uniqueness per user.
5. **No OTP/token table** for forgot/reset, email-verify, change-email, delete-account codes (purpose, hash, expiry, attempts).
6. **Payments**: no order id (preview SX-PAY-####), no idempotency key, no provider/gateway ref, status only needs_recheck/verified/dismissed (376–377) — no pending/failed/refunded, method CHECK excludes preview's mobile-banking/online (374), txn_id not unique.
7. **Coin guards**: no check-in uniqueness (user+date), no rewarded-session table (start/complete/cap/anti-fraud), sign-in bonus once-only not enforceable except via ledger query; `coin_transactions.reason` free text (394).
8. **Referrals**: status pending/joined/held (403) vs preview Joined/Verified/Coin credited; no trial-grant linkage (premium_subscriptions source covers it), no fraud/device signals.
9. **Notifications**: no `remove_at`/read-removal, no link/title ref, no audience (guest new-arrivals), type free text (137).
10. **Announcements**: no audience (guest/free/premium), order, or slide kind (409–423) vs rotation settings seed with announcement/premium/telegram slides; **ad_placements** has no code/config/caps (424–430) — ads config lives in settings JSON only.
11. **Legal content**: `settings.pages` empty strings, no draft/publish/version/updated-by; help FAQs have no home at all.
12. Misc: users no ban reason/expiry, no password_changed_at (preview shows it), no last-login device; watch_history no unique (dup rows) and no pct (progress separate — ok); requests status pending/dismissed/fulfilled/in_library (311–312) vs preview Added/Pending/Rejected — map dismissed→Rejected, fulfilled→Added in API; comments status published/in_review/rejected/deleted (336–337) vs preview Approved/In review/Rejected — map published→Approved.

## 10. Build order implied by this audit (Part 3 only)
1. Owner decisions: coin economics + referral trial (§2.4), notification opt-outs vs automatic lock (§1.5), yearly plan (§2.1), payment methods (§2.1), forgot link-vs-OTP (§1.2), Door-2 re-confirm (§3).
2. Schema additions §9 (kids flag, likes, prefs, OTP, order/idempotency, coin guards) + fix coin/referral seed numbers.
3. Public auth + guest session + profiles/PIN + account/security endpoints; then catalog/home/search/detail/play; then personal (list/history/progress/requests/comments/notifications); then plans/order/webhook/coin/referral/ads/announcements/content.
4. Wire preview screens to API with real empty/error/loading states (§6.2 missing list), delete all §6 demo data/behaviours, unify gradient (§5), seed legal/help into admin pages.
No code was built for this audit.
