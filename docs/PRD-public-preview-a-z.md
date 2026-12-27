# StreamX Public Site — Product Requirements Document (Preview A–Z)

| Field | Value |
|---|---|
| Document | PRD-public-preview-a-z.md |
| Date | 2026-12-23 |
| Scope | Public website only: shell, login-first root, guest, profiles, Home / Movies / Series / Animation / OTT, hero, rows, cards, detail, player, episodes, cast/screenshots, comments, download, My List / Like / Share / Remind, search, Request Title, notifications, announcements, ads, premium / coin / referral, Adult two doors, account/settings, legal/help, branding, empty states |
| Source of truth for this PRD | ONLY the three audit files listed in §0.1. No other file, memory, or external source was used to add requirements. |
| Audited artefact | `~/workspace/ts-spaces/streamx-public-site-preview/index.html` — 4,813 lines, ~350 KB, single file |
| Status | Preview specification. The preview is 100% in-memory demo (no fetch, cookie, localStorage, or WebSocket anywhere). This PRD separates (a) locked visual/behavioural contract to rebuild, (b) preview sample data and fake-success behaviour that must NOT ship, and (c) owner decisions still pending. |

> **How to read line references.** `L####` = line in the audited preview `index.html`.
> `P:####` is the same file as cited in audit Part 3. `SPEC`, `DB`, `API` references
> appear only where audit Part 3 cited them (API spec 2026-12-22, fresh-database.sql,
> apps/api/src/index.js). They are recorded here as audited gaps, not as new requirements
> invented by this PRD.

---

## 0. Sources, cascade rule, and global principles

### 0.1 Sources used (exhaustive)

1. `~/workspace/streamx-new/docs/_audit-public-1-shell-home.md` — shell/nav, login-first
   root, guest flow, Home/Movies/Series/Animation/OTT, hero, rows, cards.
2. `~/workspace/streamx-new/docs/_audit-public-2-detail-player.md` — detail, player,
   episodes, cast, comments, download, My List/Like/Share, search, Request Title,
   notifications, announcements, ads.
3. `~/workspace/streamx-new/docs/_audit-public-3-account-api.md` — account/auth,
   premium/coin/referral, Adult, footer/legal, branding, demo data, empty states,
   API gap, DB gap.

Nothing outside these three files is a requirement in this document. Where the audits
flag a question, this PRD records it as an open/pending item (§24), it does not resolve it.

### 0.2 The cascade is layered — later rounds win (critical build rule)

- The preview `<style>` block is L27–L1497 and is **not** one clean stylesheet. It is a
  base layer (L28–L405) followed by ~14 dated "round" override layers that re-declare
  the same selectors.
- The effective (final) value of most shell/hero/row properties comes from the **last**
  layer that touches it, not the first definition.
- Any rebuild that copies only the first definition will look wrong. The audits identify
  this as exactly the failure mode of past builds.
- **Requirement:** implement the FINAL cascade values given in this PRD. Do not implement
  superseded values. Superseded values are named only so a builder can recognise and
  avoid them.

#### 0.2.1 CSS layer map (for traceability)

| Lines | Layer |
|---|---|
| L28–L50 | tokens, reset, logo (v1), preview-tag |
| L51–L73 | buttons / chips |
| L74–L104 | login v1 (card) — mostly superseded |
| L105–L127 | profiles / PIN |
| L128–L152 | nav v1 (full-width gradient bar) — superseded |
| L153–L183 | hero v1 (full-bleed) — superseded |
| L184–L230 | rows & cards v1 (overlap -7.5vw) — partly superseded |
| L231–L254 | pages/grids, OTT grid |
| L255–L405 | detail, player, search/panels/toast, account, footer v1 |
| L406–L565 | round: floating glass nav container, framed hero, glass row panels, plan banner, popups, account theme, premium, player ad |
| L566–L677 | round: borderless rows, Netflix hero frame, separate nav pills, footer/legal/help |
| L678–L789 | round: logo no-pill, motion, OTT shine, notif panel, footer 5-col, premium/coins |
| L790–L811 | owner branding picks 2026-12-22 (Wordmark A, Symbol A, Watermark B) |
| L812–L918 | round: no splash, fixed logo/nav, taller hero, hover-side arrows, announcements, OTT slide, split auth |
| L919–L966 | login: poster wall, borderless form, inline policy text |
| L967–L1048 | login tidy: real posters, one type scale |
| L1049–L1232 | premium/coins/referral, leaderboard ad, player redesign |
| L1233–L1360 | My Requests nav pill, leaderboard-in-announce, history/CW, search filters, Kids home, error/share |
| L1361–L1391 | clean polish (preview-tag placement, panel mobile, popup hiding) |
| L1392–L1451 | **audit round: tidy sizes — overrides hero/card/grid/page sizes, adds a 900px tier** |
| L1452–L1469 | audit fix 2: login readability (wall text hidden) |
| L1470–L1496 | Request Title popup |

#### 0.2.2 Worked examples of final-vs-first values (must respect)

- `.rows{margin-top:-7.5vw}` (L185) → `10px` (L452) → `6px` (L605) →
  **`-52px` at ≤900px** (L1412). Desktop rows do NOT overlap the hero;
  mobile rows overlap by 52px.
- Glass row panels (L454–L456) are fully reverted to borderless at L606.
  **Do not build glass row boxes.**
- Floating glass nav container (L408) is fully reverted to transparent + separate
  pills at L568–L581, then repositioned full-width at L816–L826.
  **There is no nav container bar in the final design.**
- Hero height: `min(92dvh,860px)/540` (L154) → `min(74dvh,720px)/500` (L438) →
  `min(76dvh,740px)` (L595) → `min(88dvh,920px)/620` (L830) →
  **final `min(82dvh,780px)`, min-height 560px (L1393)**.
  Mobile: `74dvh/500` (L176) → `60dvh/432` (L445) → `62dvh/448` (L599) →
  `80dvh/560` (L835) → **final `62dvh`, min-height 460px at ≤900px (L1408)**,
  which also covers ≤820px because it comes later.
- Card width: `clamp(128px,13.5vw,196px)` (L202) → `116px` at ≤820 (L475) →
  **final `clamp(140px,13vw,188px)` desktop, `112px` at ≤900 (L1395, L1413)**.
- Page-entry animation (`pageIn`/`riseIn`, L690–L695) is cancelled at L814
  ("website opens directly: no entrance/loading animation delay").
  **Final: no splash, no page-in animation.** Loading E is app-only (L810 comment).
- `.preview-tag` position is re-declared 5 times (L48, L433, L501, L1047,
  L1368–L1371); final rules are in §2.4. The tag itself must NOT ship (§23).

### 0.3 Preview runtime structure (context, not a production architecture mandate)

- One `<script>` L1507–L4811, `"use strict"`, no framework, no router.
- Body shell is only `<div id="app">`, `<div id="toast" role="status">`,
  `<div class="preview-tag">PREVIEW · SAMPLE DATA</div>` (L1504–L1506) plus a hidden
  SVG defs block (L1500–L1503).
- Everything else is template-string rendering into `#app` (`render()`, L3482) plus
  appended overlays/panels/search/player nodes on `document.body`.
- One delegated click handler for all `[data-act]` (L4423–L4782).
- `render()` at L4810 is the entry point. There are no URLs/routes in the preview —
  `S.view` is the route.
- Production routing/URLs are therefore **not** specified by the preview except where
  a share-link format is given (§12.4). Do not invent routes from `S.view` names
  without an owner/engineering decision recorded elsewhere.

### 0.4 Global visibility and entry gates

These two gates apply across detail/player/download/share/search/notifications and
every other surface:

1. **Entry gate.** Detail/player/search/request all bounce to the login view if
   `!S.entered`. Guest counts as entered. Full guard in §5.1.
2. **Visibility gate** `visible(t)` (L1706–L1711):
   - Adult titles are visible only if `adultGrant && adultOn && user && !kids`
     (the Adult two doors, §19).
   - Kids profile sees only `t.kids` titles.
   - `pool()` (L1712) = visible **and** non-adult. Adult therefore never appears in
     search/rows/hero/catalog even with both doors open; the Adult row (§9.5) is the
     only place adult titles surface.

### 0.5 Render side effects (every navigation)

`render()` L3482–L3526:

- Clears hero/announce/popup timers.
- Closes panels.
- Applies entry + kids guards.
- Swaps `#app` innerHTML.
- **Scrolls to top** (except `renderKeepScroll` paths).
- Starts hero rotation if a hero is present.
- Starts announce + popup-ad timers.
- Rebinds login/signup/help-search forms.
- Unknown view → error page (friendly 404), never crash (L3509).

Dispatch rules:

- Single delegated handler L4423–L4782; `closest("[data-act]")`.
- Inner buttons inside cards call `stop()` (stopPropagation) — note delegation is on
  `document`, so stopPropagation does not stop the same handler; precedence works
  because `closest` returns the innermost `[data-act]` element.
- Click with no `data-act` outside `.panel`/`#topNav` closes panels.
- Enter on `[role=button][data-act=detail]` opens detail (L4798).
- Escape closes menu/overlay/search/panels/player (L4799–L4802); in the player,
  Escape closes the player menu first, else overlay+search+panels+player (L4799–L4803).

---

## 1. Document head / shell

- L1–L2: `<!doctype html><html lang="en">`.
- L4–L6: charset utf-8; viewport `width=device-width, initial-scale=1, viewport-fit=cover`;
  `color-scheme: dark`.
- L7–L9: favicon SVG `assets/favicon-a.svg`, PNG 180 `assets/favicon-a.png`,
  apple-touch-icon 512 `assets/app-icon-a.png` (Favicon A / App Icon A picks, §21).
- L10: `theme-color #000000`. Audit Part 3 notes a minor mismatch vs bg `#060607`;
  recorded, not silently "fixed" here.
- L11–L22: description + OG/Twitter cards. Title (L23):
  `StreamX — Watch Movies, Series & Animation`.
  OG image `assets/social-banner-a.png` 1200×630 (Social A).
  Copy: "Movies, series, Bangla natok and animation in HD. Made for Bangladesh, Watch Everywhere."
  Production note from audit: OG image is a relative path (L15) — must be an absolute
  URL in production.
- L24–L26: Google Fonts, one stylesheet: **Archivo** italic+normal 500/700/800/900,
  **Manrope** 400/500/600/700/800, **Hind Siliguri** 400/600/700, `display=swap`,
  preconnect both hosts.
  Production note from audit: fonts come from the Google Fonts CDN — production should
  self-host or accept CDN + CSP entries. This is an engineering decision, not resolved here.
- Assets folder contains exactly: `favicon-a.svg/.png`, `app-icon-a.png`,
  `social-banner-a.png`, hero images `hero-neon.webp`, `hero-river.webp`,
  `hero-space.webp`, `hero-forest.webp`, wall posters
  `poster-desert/ocean/cherry/istanbul.webp` (+ 3 media-generation JSON sidecars).
  All other poster/hero art in the preview is generated CSS gradients
  (`artStyle()`, L1777) — **production must use real poster/backdrop images in the
  same slots** (§23).
- L1500–L1503: inline SVG defs —
  - `linearGradient#gradMain` stops `#FF2D55` → `#FF3B30` (.52) → `#FF9500`.
  - `symbol#sxMarkA` (viewBox 0 0 100 100): S-ribbon path
    `M74 26 C64 13, 36 12, 28 27 C20 42, 33 50, 50 54 C69 58, 80 65, 72 79 C64 93, 35 92, 25 77`,
    stroke `url(#gradMain)`, stroke-width 15, round caps.
  - This is Symbol A, reused via `<use href="#sxMarkA">` as `.sx-mark`.

---

## 2. Design tokens, base, buttons, chips (final cascade values)

### 2.1 Design tokens (L28–L35, L791)

```css
--bg:#060607; --bg2:#0b0b0d; --panel:#121215; --panel2:#17171c;
--line:rgba(255,255,255,.09); --txt:#f5f5f3; --mut:#a7a7b0; --dim:#6f6f79;
--brand:#ff2d55; --brand2:#ff5c3d; --grad:linear-gradient(92deg,#ff2d55,#ff5c3d);
--green:#2fd08c; --amber:#ffb224; --radius:12px;
--pad:clamp(16px,4vw,56px);
--bottombar:max(env(safe-area-inset-bottom,0px),var(--bottom-padding,0px));
--brand-grad:linear-gradient(92deg,#FF2D55 0%,#FF3B30 52%,#FF9500 100%); /* L791, branding round */
```

Token rules:

- `--pad` is THE horizontal page gutter everywhere (nav exceptions in §3):
  16px floor, 4vw, 56px cap.
- `--radius:12px` is defined but effectively unused; radii are hard-coded per
  component (8/10/14/16/17/18/20/24/26/99px). Do not "rationalise" radii to the token.
- `--grad` (2-stop pink→orange) is used for buttons/active states;
  `--brand-grad` (3-stop pink→red→orange) only for wordmark/caption.
  Audit Part 3 flags this as a branding leftover: buttons are **not** the locked
  3-stop gradient, and recommends unifying to `--brand-grad` in the build
  (visual diff: orange end appears). Recorded as a build decision in §21/§24 —
  a builder must not silently merge or silently keep them without that decision.
- Recurring non-token colours:
  - gold `#ffc95c` (premium/coins)
  - teal link `#54b9c5` (See-all, mark-read)
  - star `#ffc531`
  - Telegram blue gradient `linear-gradient(145deg,#37aee2,#1e96c8)`
  - input border `#33333c`
  - scrollbar thumb `#2c2c34`
- Account light theme redefines tokens under `.acct-page.theme-light` (L505):
  `--bg:#f4f4f6; --panel:#fff; --panel2:#ececf0; --line:rgba(10,10,16,.11);
  --txt:#141416; --mut:#55555f; --dim:#83838e`.
  Watching pages always stay black (L503 comment).
  Shell impact: `#topNav.light-acct` only affects logo colour, and the final branding
  round forces logo transparent-gradient anyway (L796).

### 2.2 Base (L36–L47)

- `*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}`
- `html{scroll-behavior:smooth}` (row arrows use JS smooth scroll; anchor
  scroll-margin on `.row` is 84px, L187).
- `body{margin:0;background:var(--bg);color:var(--txt);
  font-family:Manrope,"Hind Siliguri",system-ui,sans-serif;overflow-x:hidden}`.
  At ≤820px body gets `padding-bottom:calc(88px + var(--bottombar))` (L431) to clear
  the floating bottom nav.
- Display font is Archivo (500/700/800/900 + italics).
- `button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;min-height:36px}`
  — global 36px min-height; several components opt out with `min-height:0`
  (hero dots L168, ann dots L865, inline-legal L956).
- Scrollbar: `::-webkit-scrollbar{width:10px;height:0}`, thumb `#2c2c34` radius 8px.
  Row tracks hide scrollbars entirely (L195).
- `.no-scroll{overflow:hidden}` on body when overlay/player open.
- Focus: no global `:focus-visible` ring is defined except
  `.row-head .see:focus-visible` (L192) and arrow `:focus-visible` (L843–L844).
  Inputs use border-to-white on focus.
  Audit guidance: rebuild should keep at least this; adding a visible ring would be a
  design change — flag, don't silently add.

### 2.3 Logo / wordmark (final: L792–L799 + L680–L684)

- `.logo`: Archivo 900 **italic**, uppercase, letter-spacing `-.03em`,
  `padding-right:.08em` (italic overhang), full `--brand-grad` text clip,
  no border/pill/background. Base size 27px (L46) is overridden in nav.
- In top nav: **25px desktop, 20px ≤820px, 18px ≤430px** (L794, L798–L799),
  padding `8px 2px`, hover: no transform, no bg (L681).
- Footer/auth/profile logos use inline `font-size:23px` (footer, L2138/L2153/L2167)
  or `.auth-logo` sizes (§5.2). Legal logo same borderless treatment (L683–L684).
- The old `.logo b` / `.logo .x` two-tone rules (L47) are dead in the final design
  except footer caption `Stream<b>X</b>` (L633, L797) — see §21 leftover.

### 2.4 Preview tag (preview-only chrome — must NOT ship)

Final preview values, recorded only so it is recognised and removed:

- Fixed, right 10px, bottom `calc(10px + var(--bottombar))`, z-index 150,
  bg `rgba(10,10,12,.82)`, border line, mut 10px→**9.5px** (L1365), weight 700,
  ls .14em, padding 5px 9px, radius 99px, blur 8px, `pointer-events:none`, opacity .92.
- Mobile (≤820, L1368–L1371): bottom `12px+bottombar`; if `#bottomNav` present
  bottom `92px+bottombar`; hidden if `.popup-card` present; on login top 12px.
- Hidden whenever `#player`, `#overlay` or `#searchView` exists (L1386).
- Text: `PREVIEW · SAMPLE DATA`. **Requirement: remove entirely in production (§23).**

### 2.5 Buttons (L52–L63)

- `.btn`: inline-flex, gap 9px, weight 800, **16px**, padding **12px 26px**,
  radius **8px**, transition transform/background/opacity .15s;
  `:active{transform:scale(.97)}`; `[disabled]{opacity:.45;cursor:not-allowed}`.
- `.btn-play`: bg `#fff`, color `#000`; hover bg `rgba(255,255,255,.78)`.
- `.btn-glass`: bg `rgba(109,109,110,.42)`, blur 6px, white text; hover bg `.28` alpha.
- `.btn-brand`: bg `var(--grad)`, white; hover opacity .88. (Gradient leftover: §2.1/§21.)
- `.btn-ghost`: 1px border `rgba(255,255,255,.35)`, white; hover border `#fff`.
- `.icon-btn`: 42×42 circle, 2px border `rgba(255,255,255,.45)`;
  hover border white + bg `rgba(255,255,255,.1)`;
  `.on`: border brand, bg `rgba(255,45,85,.18)`, color `#ff8ba0`.
  Card-hover variant is 34×34, 1.6px border, `rgba(20,20,24,.7)` (L216).
- Hero buttons shrink at ≤820px: padding 11px 20px, 15px (L181).
  Popup/announce buttons: padding 10px 17–18px, 14px (L500, L861).
- Motion round (L701) widens transitions on
  `.btn,.icon-btn,.nav-icon,.switch,.chip,.ott-tile,.card .poster` to
  `transform/background/border-color/opacity/box-shadow .22s cubic-bezier(.2,.8,.3,1)`.

### 2.6 Chips / match / star (L64–L72)

- `.chip`: inline-flex gap 5px, **11px/800**, ls .04em, padding 3px 8px, radius 5px,
  border `rgba(255,255,255,.32)`, color `#e8e8ea`, nowrap.
- `.chip.hd` border .5 alpha; `.chip.new` bg brand, white;
  `.chip.soon` bg amber, color `#1a1200`; `.chip.ott` bg `rgba(0,0,0,.55)`, border .22.
- `.match{color:var(--green);font-weight:800}`; `.star{color:#ffc531;font-weight:800}`.
- Match % values in the preview are fake, views-derived, and use different formulas
  in hero vs card (§7.2, §10.1). Production needs a real personalisation source or a
  removal decision (§24). Do not ship the formulas as if they were real match scores.

### 2.7 Z-index stack (shell-relevant)

```
preview-tag 150
< topNav/bottomNav 200
< popup-card 260
< searchView 280
< overlay (detail/modals) 300
< panel (notif/menu) 320
< player 500
< toast 600
```

Inside hero: content/age 3, dots/arrows 4.
Rows container z 5, row-arrow z 7 (L840), poster hover z 4, badge z 3, genre/title/sx z 2.

### 2.8 Toast (L376–L378, JS L4067)

- Fixed bottom centre, `bottom:calc(30px + var(--bottombar))`
  (92px+bottombar ≤820, max-width `calc(100vw - 24px)`; audit Part 2: max-width 92vw).
- Bg `#1d1d23`, border `rgba(255,255,255,.18)`, 14.5px/700, padding 14px 22px,
  radius 12px, shadow `0 20px 50px rgba(0,0,0,.7)`, opacity/translate .3s,
  auto-hide **3200ms**. `pointer-events:none`. Non-interactive.

### 2.9 Overlay / modal primitives (shared by detail and every popup)

- `.overlay` L256: fixed inset 0, **z-index 300**, `rgba(0,0,0,.72)`,
  `overflow-y:auto`, `overscroll-behavior:contain`.
- Every popup (detail, download, share, request, rewarded) is a fresh
  `<div class="overlay" id="overlay">` appended to `document.body` + `body.no-scroll`;
  backdrop click (`e.target===el`) closes.
- `closeOverlay()` L3723–3728 removes it and only restores scroll if no
  `#player`/`#searchView`.
- Popup-card (z 260) is hidden while overlay/search/player is open (L1390).
- `.close-x` L265–266: absolute top/right 16px, 40×40 circle, bg `#141417`,
  hover `#232329`, z 5. Modals override inline to `top:14px;right:14px`.
- `.modal-card` L379–381: `width:min(460px,calc(100vw - 32px))`,
  margin `12dvh auto` (final: `8dvh auto`, padding 22px at ≤900px L1425;
  `6dvh` at ≤820px L1375 — the 900 rule is later so it wins ≤820),
  bg `#16161b`, 1px `--line`, radius 18px, padding 28px, `rise .3s`;
  h3 21px/800; p `--mut` 14.5px/1.6.
- `@keyframes rise` L258: translateY(34px)+opacity 0 → none/1.
- Icons (`const I` L1715ff, `Object.assign` L1748, L1763): play 22, playSm 15,
  pause 24, plus/check 18, thumb (Like) 17, chevD 17, chevL/R 34, search 21, bell 21,
  x 19, info 22, download 19, share 18, back 26, vol/volMute 24, subs 24, full 23,
  next 24, audio 24, pip 23, fit 23, quality 24, inbox 22, crown 22, coin 20, tg 20.
  All stroke `currentColor` (play/pause/next filled).

### 2.10 Breakpoints (complete inventory)

All max-width, plus hover/motion. Primary shell tiers: **900** (audit tidy —
hero/card/grid/page/login sizes), **820** (nav links off, bottom nav on,
hero/row/footer mobile), **430** (small phone nav/logo).

| Query | Lines | Shell-relevant effects |
|---|---|---|
| max-1000 | L753 | footer 2-col |
| max-900 | L633, L908, L959, L1018, L1407, L1461 | footer 2-col (633, superseded by 1000/560); auth split 1-col, wall cols smaller/hidden 5+, login type scale; **hero 62dvh/460, title clamp32/10vw/44, syn 14, content bottom 11%, rows margin -52, card 112, wide 210, grid minmax104, page 78/14/56, row-head/track 14px padding, footer padding 12** |
| max-820 | L49, L142, L175, L237, L378, L422, L442, L469, L501, L582, L597, L612, L729, L798, L822, L833, L866, L1047, L1324, L1366 | topNav 54px/12px pad, nav-links hidden, logo 20, bottomNav floating pills, body pb 88, hero zone 74/12/4 frame r22 hero r21 age/arrows hidden dots left, rows margin 22, card-meta wrap, announce margin 12, panel top72, toast bottom 92, preview-tag rules, kids strip/cards |
| max-760 | L1240 | My Requests icon-only |
| max-700 | L259, L269, L338, L540, L1057, L1226, L1251 | detail/player/plan |
| max-640 | L1285 | history rows |
| max-620 | L248, L675, L879, L885, L1177, L1306 | OTT tile basis 196/min118, legal padding, leaderboard, search filters |
| max-560 | L293, L295, L634, L714, L720, L754, L1085, L1107, L1112, L1493 | footer 2-col brand-full, theme toggle icon-only, request card |
| max-520 | L103, L641, L1359 | login-card dead rules, share card |
| max-480 | L1134 | referral row |
| max-430 | L433, L799, L1241, L1380 | logo 18, nav-icon 36, tg/req 34, signin 8/12/13, popup full-width inset 12 |
| hover:none | L193, L201, L468, L847, L1282 | see-all always visible; row/hero arrows removed; poster hover overlay removed; cw-remove visible |
| prefers-reduced-motion | L404, L966, L1030 | all animation/transition .01ms; wall animations off |

Interaction of 900 vs 820:

- Between 821–900px, desktop nav links show but hero/cards/grid already use mobile
  sizes and rows overlap hero -52px.
- At ≤820 both tiers apply; where they conflict the 900 block (later in file) wins
  for hero height/title/content-bottom, card/wide width, grid, page padding, row padding.
- Audit risk: verify the 821–900px tablet tier in the rebuild audit (§24).

---

## 3. Shell — top navigation (final effective values)

Markup: `navHTML()` L2081–L2125. CSS final: L568–L588 (pills) + L679–L684 (logo) +
L794–L799 (logo size) + L816–L826 (position) + L1235–L1241 (My Requests pill).

### 3.1 Bar geometry

- `#topNav`: `position:fixed; top:12px; left:0; right:0; width:auto; height:60px;
  padding:0 clamp(12px,3vw,44px); gap:26px; justify-content:flex-start; z-index:200;
  background:transparent; border:0; box-shadow:none; backdrop-filter:none`
  (L816–L817, L568).
- **There is no bar background** — every item floats as its own glass pill over the
  hero/page.
- `.solid` (added on scroll > 24px, L4793–L4796): final CSS makes it identical
  (`top:12px;height:60px`, transparent, L818 + L569). Scrolling changes nothing
  visually in the final design; the class/handler exist but are a no-op.
  **Rebuild requirement: keep fixed pills; do not add a solid bar on scroll.**
  Audit open question: confirm pills-over-content on long pages (OTT/account) is
  intended with no backdrop bar (§24).
- Logo is fixed top-left aligned with hero-frame left edge (padding uses same
  `clamp(12px,3vw,44px)` as `.hero-zone`), never moves on scroll (L815 comment).
- Mobile ≤820px: `top:10px; height:54px; padding:0 12px; gap:10px` (L823);
  `.solid` same (L824).

### 3.2 Nav links (desktop only)

- `.nav-links`: flex, gap **10px**, `margin-left:4px` (L819). Hidden ≤820px (L144).
- Link button: font **15px** (L820; base 14.5px/600 L133), padding **10px 18px**,
  radius **14px**, bg `rgba(8,8,11,.66)`, border `1px solid rgba(255,255,255,.14)`,
  `backdrop-filter:blur(16px) saturate(160%)`, shadow `0 10px 30px rgba(0,0,0,.32)`,
  color `#e5e5e5`.
- Hover: color white, bg `rgba(28,28,34,.9)`, border `rgba(255,255,255,.34)`,
  radius morphs to **99px**, `translateY(-1px)` (L575).
- Active (current view): bg `rgba(255,255,255,.92)`, color `#0a0a0c`,
  border transparent, radius 99px (L576). Active is a white pill, not brand-coloured.
- `.premium-link` gold style exists (L414–L415) but **no Premium link is rendered in
  top nav** in final markup — Subscribe lives in footer/menu/announce only.
- Links rendered (normal): **Home, Movies, Series, Animation, OTT, My List** (L2112).
  Kids: Home, Animation, My List (L2094).

### 3.3 Right cluster

- `.nav-right`: `margin-left:auto`, gap **10px** desktop / 6px ≤820 / 3px ≤430
  (L821, L825, L433).
- `.nav-icon`: 42×42 circle (38 ≤820, 36 ≤430), glass pill bg/border/blur/shadow as
  links, hover bg `rgba(28,28,34,.92)` + border .34 (L578–L580).
  Icon SVGs 21px (search/bell, L1729–L1730).
- Order (normal, L2113–L2119): **Search icon → My Requests pill → Telegram icon →
  Notifications bell → avatar or Sign In**.
- My Requests pill `.nav-req` (L1235–L1241): inline-flex gap 7px, height **38px**,
  padding 0 14px, radius 99px, 13.5px/800, glass pill; icon inbox 19px
  (CSS-forced, L1237); hover bg .92 + translateY(-1px);
  `.active` (on acct-requests): border `rgba(255,45,85,.75)`,
  bg `rgba(255,45,85,.22)`;
  unread dot 8px brand with 2px black border at top 5/right 7, shown only if signed
  in AND a request is Pending (L2115).
  ≤760px: icon-only 38×38, label hidden; ≤430px: 34×34.
  **The pill goes to the acct-requests page, not the Request Title form** (§14.4) —
  a likely production confusion point: pill ≠ form trigger.
- Telegram `.nav-icon.tg`: 38×38 (34 ≤430),
  bg `linear-gradient(145deg,#37aee2,#1e96c8)`,
  shadow `0 6px 18px rgba(34,158,217,.45)`, border `rgba(255,255,255,.25)`;
  real external link `https://t.me/MyStreamX02` target _blank rel noopener (L2116).
  Icon 20px white paper-plane.
  Audit note: the handle is real and should be kept, but sourced from site config
  in production, not hard-coded in multiple places.
- Bell dot: 8px brand circle, top 7/right 8, 2px black border (L138), shown when
  `unreadCount()>0` (L2117) — including for guests (see §6.5 quirk).
- Avatar `.nav-ava` (signed in): **42×42 circle** (L581; base 34px/radius7 superseded),
  glass pill frame, inner initial Archivo 900 16px or photo `object-fit:cover`
  radius inherit (L418–L419). Background = profile colour gradient inline.
- Sign In button (guest): `.signin-btn` bg `var(--grad)`, white, 14px/800,
  padding 9px 18px, radius **99px**, shadow `0 10px 30px rgba(255,45,85,.35)`
  (L140, L582); ≤820/≤430: padding 8px 12px, 13px.
- Kids chrome (L2090–L2105): logo + `KIDS` badge + links (Home/Animation/My List) +
  Search + **Exit Kids** button + avatar.
  No My Requests, no Telegram, no bell, no Subscribe.
  Kids badge: gradient `linear-gradient(135deg,#00c9ff,#92fe9d)`, color `#04222e`,
  13px/900, ls .06em, padding 7px 14px, radius 99px (L1308).
  Exit Kids: border `1.5px solid rgba(146,254,157,.65)`, color `#b9ffd0`,
  bg `rgba(0,201,255,.1)`, 13.5px/900, padding 9px 16px, radius 99px (L1309–L1310).

### 3.4 Bottom nav (mobile ≤820px only)

Markup L2098–L2104 (Kids) / L2120–L2125 (normal). CSS final L582–L588 + L146–L151.

- Desktop: `display:none` (L141).
- ≤820px: fixed, `left:10px; right:10px; bottom:calc(10px + var(--bottombar))`,
  flex, gap **7px**, padding 0, transparent container (no bar).
- Each button is its own glass pill: flex 1, column, gap 3px, font **10.5px/700**,
  color mut, padding 6px 0 2px, bg `rgba(10,10,13,.86)`,
  border `rgba(255,255,255,.14)`, radius **16px**, blur 16px saturate 160%,
  shadow `0 14px 34px rgba(0,0,0,.5)`.
- Active: bg `rgba(255,255,255,.94)`, color `#0a0a0c`, radius **99px**,
  icon colour brand (L587–L588). Icons 22px (home/film/tv/spark/list, L1734–L1738).
- Normal items (5): **Home, Movies, Series, Animation, My List**.
  No OTT, no Search, no profile in bottom nav — those stay in the top bar on mobile.
- Kids items (4): Home, Animation, My List, Exit Kids (user icon).
- Active state only matches the exact view; on OTT/account/premium/etc. no bottom
  item is active.

### 3.5 Panels opened from nav (shell behaviour)

- `.panel` (L366): fixed `top:76px; right:var(--pad)`, z 320,
  width `min(380px,calc(100vw - 32px))`, bg `#141419`, border line, radius 16px,
  shadow `0 30px 80px rgba(0,0,0,.75)`, animation `panelIn .28s` (L698).
  ≤820: `top:72px; left:12px; right:12px; width:auto` (L729, L1375).
- Menu panel width overridden inline to `min(270px,calc(100vw - 32px))` (L4049).
  Menu items `.menu-item` (L373–L375): flex gap 12, padding 13px 20px, 14.5px/600,
  hover bg `rgba(255,255,255,.05)`; `.ava-sm` 32×32 radius 6.
- Notif panel: see §15.1 for final dimensions/behaviour.
- Toggle behaviour: clicking bell/avatar again closes (L4027, L4048);
  clicking anywhere outside `.panel` and `#topNav` closes panels (L4430);
  `render()` closes panels (L3484). Only one panel at a time (`closePanels()` first).

### 3.6 Nav / footer / global click destinations

| Control | data-act / href | Destination / effect |
|---|---|---|
| Logo (top, entered legal, kids) | nav home | Home view; resets gridCount/rowsMode; scroll top |
| Home/Movies/Series/Animation/OTT/My List (top + bottom) | nav {view} | That view (guard: not entered → login+toast; kids whitelist → home) |
| Search icon | search | Search overlay (§13); closes panels |
| My Requests pill | nav acct-requests | My Requests account page (guests too in preview — §6.5) |
| Telegram icon / footer Join / announce Join | href t.me/MyStreamX02 _blank | External |
| Bell | notif | Toggle notifications panel (§15) |
| Avatar | menu | Toggle profile menu panel |
| Sign In pill (guest) | nav login | Login view (authMode unchanged) |
| Exit Kids (top/bottom/footer/menu) | profiles | Profiles gate (guest → login) |
| Footer My List / Watch History / Account | nav … | Respective views |
| Footer Switch Profile | profiles | Profiles gate |
| Footer Sign In / Create Account | nav login / signup | Login sign-in / login sign-up mode (L4700) |
| Footer Subscribe / Earn Coins | nav premium / coins | Premium / Coins pages |
| Footer Refer a Friend | referral | Coins view + smooth-scroll to #referralCard (entered only, L4598) |
| Footer Request Title | request | Request popup directly (never via search, L4588) — §14 |
| Footer Help/Legal links | legal {page} | help/terms/privacy/dmca/cookies/refund standalone; remembers legalFrom |
| Footer Connection Problems | errorpage offline | Error view (offline kind) — demo affordance, see §4 |
| Legal switch pills | legal {page} | Switch legal page |
| Legal Back / Back to Sign In | legalback | Previous view or login |
| Menu: profile rows | profile {i} | PIN screen or set profile → home + toast |
| Menu: Subscribe (+coins) / Account / My List / Watch History | nav … | Respective views |
| Menu: Sign Out | signout | Clear session → login |
| Kids menu: My List / Exit Kids | nav mylist / profiles | — |
| Notif item | notifopen {id} | Mark read, close panels/search, open detail |
| Notif Mark read / Mark all read | notifread / notifreadall | Mark + toast "auto-removes in 3 days", list re-render keep scroll |
| Toast | — | Non-interactive |

Profile menu detail (audit Part 3): per-profile My List/likes/Continue/History/prefs
swap on switch (P:1688–1702); profile menu switcher (P:4060–4068);
Kids menu = My List + Exit Kids only, no direct adult-profile switch, no sign-out
inside Kids (P:4050–4057); Kids view whitelist in render (P:3499).

---

## 4. Footer (final)

Markup `footerHTML()` L2126–L2198. CSS L620–L635 + L752–L754 + L1319–L1324 (kids).

- `.site-footer`: margin-top 34px, padding `0 var(--pad) calc(38px + var(--bottombar))`,
  13.5px dim. ≤900: padding `0 12px calc(30px + var(--bottombar))` (L1420).
- `.footer-shell`: radius **24px**, border `rgba(255,255,255,.12)`,
  bg radial pink `rgba(255,45,85,.16)` top-left + radial orange `rgba(255,92,61,.12)`
  top-right + `linear-gradient(160deg,#141419,#0b0b0e)`,
  padding `34px clamp(20px,3.5vw,42px) 24px`,
  shadow `0 26px 70px rgba(0,0,0,.45)`, overflow hidden.
  ≤560: padding 26px 20px 20px, radius 20px (L634).
- `.footer-top`: grid **`1.35fr 1fr 1.1fr .85fr 1fr`**, gap 30px (L752).
  ≤1000px: 2 cols (L753). ≤560px: 2 cols gap 22px, brand spans full width
  (L754 — overrides the 1-col rule at L634).
- Brand col: logo 23px, blurb mut 14px lh 1.65 max-width 320px:
  "Movies, series, Bangla natok and animation in HD — with Bangla & Hindi dub, on
  phone, TV and computer."
  + Telegram pill `.footer-tg` (blue gradient, padding 10px 16px, radius 99px,
  13.5px/800, shadow, hover translateY(-1px)) linking t.me/MyStreamX02.
- Columns (entered, normal) — no duplicate links (L751 comment):
  - **My StreamX**: My List; signed-in: Watch History, Switch Profile, Account /
    guest: Sign In, Create Account.
  - **Subscribe**: Subscribe, Earn Coins, Refer a Friend.
  - **Support**: Request Title, Help Center, Connection Problems.
  - **Legal**: Terms & Conditions, Privacy Policy, DMCA, Cookie Policy, Refund Policy.
- Col head: 12px, ls .16em, uppercase, white, margin 4px 0 13px.
  Link: block, mut 14px, padding 6px 0, hover white + `translateX(3px)`, no underline.
- `.footer-base`: flex space-between wrap gap 14, border-top `rgba(255,255,255,.09)`,
  margin-top 30, padding-top 20.
  Caption exact: `© 2026 StreamX — Made for Bangladesh, Watch Everywhere`
  (`.footer-caption` 14px/700 `#e8e8ea`, X in brand-grad).
  There is no `.footer-note` rendered in final markup (CSS L632 dead).
  Branding leftover: caption `Stream<b>X</b>` uses gradient only on X — not Wordmark A;
  make it plain text or full wordmark (§21).
- **Pre-entry footer** (legal/help before entry, L2129–L2149): brand + Legal col only,
  grid `1.35fr 1fr` inline, **no Telegram, no My StreamX/Subscribe/Support** —
  nothing that bypasses sign-in.
- **Kids footer** (L2151–L2160): shell flex wrap gap 20, logo 23px + KIDS badge,
  "Only age-appropriate animation and family titles live here.",
  right side Help Center + Exit Kids.
- Audit flag: footer "Connection Problems" opens the offline error page (L2184) —
  a demo affordance; production footer shouldn't link to an error page (keep Help
  only) unless the owner wants it (§24).

---

## 5. Login-first root (`/` equivalent) + profiles gate

State: `S.view:"login", S.entered:false` (L1609). `render()` L4810 boots straight
into login. **There is no splash/loading screen** (L810, L813–L814). No web splash;
Loading E is app-only.

### 5.1 Entry guard (critical logic)

- `render()` L3485: if `!S.entered` and view is not login/error/legal/help →
  forced to `login`. Legal/help/error can never open home.
  (Audit Part 3 cites the same guard at P:3498 as login/error/legal.)
- `nav` action L4437–L4439: if not entered and target ≠ login → login + toast
  "Sign in, or continue as guest, to start watching."
- Legal top bar pre-entry: logo is a non-clickable `<span>`, back button is brand
  "Back to Sign In" (L2334–L2342). Entered: logo → home, ghost "← Back" → previous
  view (`S.legalFrom`, L4442–L4447).
- `signout` (L4518): entered=false, user/profile null, adult doors closed,
  plan free, premium cleared → login.

### 5.2 Login layout — final effective values

Markup `loginHTML()` L2373–L2467. CSS layers L74–L104 → L886–L918 → L919–L966 →
L967–L1030 → L1401–L1451 → L1452–L1469. Final:

- `#loginView`: `min-height:100dvh`, flex column, position relative, overflow hidden,
  bg `#060607` (L75, L920). Old `.login-bg/.login-top/.login-main/.login-card`
  (L76–L103) are **dead** — not in final markup. Do not rebuild them.
- **Poster wall** `.poster-wall` (L921, L974): absolute, `inset:-10% -4%`, flex
  gap **16px**, centred, `transform:rotate(-4deg) scale(1.07)`, pointer-events none,
  `filter:brightness(.82) saturate(1.05)` (L1456; ≤900 brightness .72, L1462).
  - 6 columns `.wall-col`: flex-basis `clamp(124px,15vw,190px)` (L975);
    staggered top margins: col2 -46, col3 +34, col4 -70, col5 +22, col6 -34
    (L976–L978).
    ≤900: basis `clamp(100px,28vw,136px)` (L1019; later audit
    `clamp(92px,26vw,124px)` L1449) and columns 5+ hidden (L960).
  - Each column track animates vertically: durations `[72,54,84,60,90,64]s` (L2416),
    odd columns reverse (`wallDown`), linear infinite, duplicated set for loop
    (L2428–L2431). Set: 6 posters, gap 16, padding-bottom 16.
  - Poster: aspect 2/3, radius **14px**,
    shadow `0 18px 44px rgba(0,0,0,.6), inset 0 0 0 1px rgba(255,255,255,.14)`,
    float animation `wallFloat` translateY -4→5px + tilt, 6–10s alternate
    (L927–L928, L2419).
    Image `.wp-img`: cover, `object-position:var(--px) var(--py)`,
    `filter:saturate(1.08)`, Ken Burns zoom/pan 13–23s alternate (L980–L985, L2420).
    8 sample posters cycle with 6 crop presets (L2405–L2417):
    desert/ocean/cherry/forest/river/space/istanbul/neon.
  - **Wall text is hidden in final design**:
    `.wp-title,.wp-genre,.wp-sx{display:none}` (L1455) even though markup still emits
    them (L2422–L2424). Poster wall = pure artwork.
  - Production note in CSS comment L967–L973: server fetches TMDB trending (movie+TV)
    with server-side key only, caches ~6–12h, adult-filtered, served via own API/CDN;
    fallback last cache → own catalog; admin source control later
    (TMDB trending / own catalog / manual).
    Adult + not-ready titles never on wall (L2403–L2404 comment).
  - Reduced motion: wall track/poster/img animations off (L966, L1030).
- **Shade** `.login-shade` final (L1457): two radial scrims centred on brand (24%)
  and form (72%) — `rgba(5,5,7,.94)→.72 58%→.25 86%` / `.92→.68→.22` — plus linear
  `rgba(6,6,7,.88), .35 22%, .35 64%, .97`.
  ≤900 (L1463): plain linear `.90, .78 30%, .82 62%, .97`.
  Posters stay vivid at edges; centre carries text.
- **Split** `.auth-split` final (L993, L1405): relative z 2, grid **1fr 1fr**,
  align centre, max-width **1120px**, width 100%, margin auto, flex 1.
  ≤900: 1 column, align start (L1019, L1464).
  - Brand side `.auth-brand`: padding `40px clamp(24px,4vw,56px)` (L994);
    ≤900 `24px 20px 2px` (L1465). Old brand bg image/watermark hidden (L940).
    Content max-width 520 (L893):
    logo `.auth-logo` **30px** margin-bottom 26 (L995; ≤900 24px/mb 11, L1434);
    H2 Archivo 900 `clamp(34px,3.8vw,44px)` lh 1.08 ls -1.2px mb 14
    (L1406; ≤900 27px, L1466): "Movies, series & Bangla natok in HD.";
    paragraph 15px lh 1.6 `#e2e2e6` max 420 mb 22 (L997; ≤900 13.5px):
    "Phone, TV and computer — with Bangla & Hindi dub.";
    points list gap 11, 14px/700, green check icons (L998–L999):
    "Profiles, My List and downloads with an account" /
    "Zero ads with Premium — or earn coins" /
    "Bangla natok, Korean, Turkish & animation".
    Points hidden ≤900 (L912). Heavy text-shadows (L941, L1458–L1459).
  - Form side `.auth-form-side`: grid place-items centre,
    padding `32px clamp(18px,3.5vw,48px)` (L1000);
    ≤900 `14px 20px 16px` align start (L1467).
  - **Form has no box**: `.auth-card` transparent, no border/radius/shadow/blur,
    padding 8px 4px (L943; ≤900 4px 2px), width `min(392px,100%)` (L1407).
    Readability comes from shade + input backgrounds.
- **Auth tabs**: flex gap 4, bg `rgba(9,9,12,.58)` blur 8, border line, radius 12,
  padding 4, mb 20 (L904, L948, L1004). Button flex 1, padding 10, radius 9,
  14.5px/900, mut; `.on`: bg `var(--grad)`, white,
  shadow `0 8px 22px rgba(255,45,85,.35)`.
  Labels Sign In / Sign Up, role tablist/tab + aria-selected (L2449–L2452).
- **Sign-in form** (L2380–L2390): H1 "Welcome back" Archivo 800 **26px** ls -.5 mb 5
  (L1002; ≤900 22px); sub 14px mut→`#dcdce2` lh 1.55 mb 20:
  "Profiles, My List, downloads and coins — on every device."
  Fields: label 12.5px/700 `#ececf0` mb 6; input width 100%,
  bg **`rgba(8,8,11,.88)`**, border `#33333c`, radius **10px**,
  padding **13px 15px**, 15px, focus border white (L1007; ≤900 padding 11/13, 14.5px).
  Email + Password (autocomplete email/current-password).
  Submit `.auth-submit`: full width, brand gradient, padding 13px 26px, 15.5px, mt 4
  (L1008).
  Row: Remember me checkbox 17px accent brand (checked) + Forgot password?
  link-button 13px (`.forgot-link` L1362).
  Preview submit handler (L3514–L3516): any email (or default sample) signs in —
  **password not checked in preview; production must validate** (§23).
- **Sign-up form** (L2392–L2401): H1 "Create your account",
  sub "One account for web and app.", Name/Email/Password (≥8 chars placeholder),
  submit "Sign Up with Email",
  note "Email verification is not mandatory to start watching."
  Validation (L3518–L3523): email regex `.+@.+\..+`, password ≥8, else toast + focus.
  Success toast "+50 sign-in coins" (economics pending, §18.4).
  Audit gaps: no duplicate-email state, no referral-code field (audit notes referral
  must be applied at register), no terms checkbox (consent is text only),
  name defaults to "Hasan" in preview (P:3521) — must not ship.
- **Social**: divider `.or` "OR CONTINUE WITH" 11px ls .12em dim with hairlines,
  margin 18px 0 12px (L1010). Grid 2 cols gap 10; button padding 11, radius 10,
  14px/700, bg `rgba(8,8,11,.72)` blur 8, border line, hover bg `rgba(255,255,255,.14)`;
  Google G 19px 4-colour SVG, Apple 18px white SVG (L2375–L2376, L2455–L2458).
  Preview social instantly signs in as the sample account — no OAuth, no
  account-linking, no guest→account upgrade (§23).
- **Guest button** `.guest-btn`: full width, mt 12, padding 12, radius 10,
  dashed border `rgba(255,255,255,.3)`, 14.5px/800, bg `rgba(8,8,11,.72)` blur;
  hover border white + bg `rgba(255,255,255,.06)`.
  Label exact: **"Continue without account →"** (L2460).
- Guest note (L2461): 12.5px lh 1.6 centred `#d2d2da`:
  "Guests watch everything — **first 3 days ad-free**. Downloads need an account."
- **Legal running text** `.login-legal-text` final (L1014, L1407): max-width **720px**,
  centred, 12.5px lh 1.75, color `#d6d6de`,
  padding `2px 24px calc(26px + var(--bottombar))`;
  ≤900 11.5px lh 1.7 padding-bottom `76px+bottombar` (L1447).
  Copy (L2465): "By continuing, you agree to our **Terms & Conditions** and
  **Privacy Policy**. See also **DMCA** and **Help Center** — no sign-in needed."
  Inline links `.inline-legal`: color `#ff8299`, 800, underline 1.5px offset 3,
  padding 2px, radius 4, hover white on `rgba(255,45,85,.30)` (L956–L957).
  No Cookie/Refund links on login (footer/legal switch has them).

### 5.3 Sign-in / sign-up / social destination (preview behaviour)

`signIn(email,name)` L3527–L3535: entered=true, user set,
**adultGrant=true, adultOn=false** (sample: Door 1 granted, Door 2 off),
+50 coins once (`signinBonusGiven`), announce/popup state reset, `seedPersonal()`,
view → **profiles**.
Social = same signIn + toast "Signed in with Google/Apple" (L4454).

Production requirements implied by the audit (must NOT copy the preview literally):

- Sign-in must validate the password; wrong-password, banned, throttled, and
  2FA-challenge states do not exist in the preview and must be designed.
- Remember me is a dead checkbox in the preview (P:2385). No session persistence
  exists — reload = logged out, guest day resets to 1. Production needs real sessions.
- Every preview sign-in grants Adult Door 1 and +50 coins once — sample-account
  behaviour that must never ship (§19, §23).
- Missing states: email-verify banner/resend, unverified-but-watching,
  account banned/suspended screen, too-many-attempts.
  Passwordless is not approved and is correctly absent — do not add it.

### 5.4 Forgot / reset password

- Modal (P:3389–3403, handler P:4593–4597): email → "Send Reset Link",
  validates email shape, toast claims a link was sent to that exact address.
  **Production must return a neutral "if that email exists…" message** (the preview
  enumerates accounts).
- **No reset page exists in the preview**: no token landing, new-password form,
  expired/used-link state.
- Help text promises "we email you a reset link" (P:2309) while the audited SPEC
  says Resend OTP — link-vs-OTP is undecided in the preview (forgot = link,
  delete-account = code, change-email = code).
  **Pick one mechanism per flow before build (§24).**
- No rate-limit/cooldown/resend UI in the preview.

### 5.5 Profiles gate ("Who's watching?")

Markup `profilesHTML()` L2468–L2486. CSS L106–L127 + L1253–L1257.

- `#profileView`: min-height 100dvh, grid centre,
  padding `40px 18px calc(50px + var(--bottombar))`,
  bg radial pink `rgba(255,45,85,.14)` top + `--bg` (L106).
- Wrap max 860 centred; logo mb 34; H1 Archivo 800 `clamp(30px,5vw,46px)` ls -.5 mb 8;
  sub mut mb 38: "Each profile keeps its own My List, Watch History, Continue
  Watching and recommendations."
- Tiles flex wrap gap `clamp(14px,3vw,30px)` centred; tile width `clamp(96px,15vw,138px)`;
  avatar aspect 1, radius 14, Archivo 900 44px white initial (Kids = "K", photo if set),
  border 3px transparent; hover border white + translateY(-3px);
  name 15.5px/600 mut → white on hover, mt 11.
- PIN badge: absolute bottom/right 8, bg `rgba(0,0,0,.6)`, radius 6, 10px/800,
  lock icon 12px + "PIN" (Hasan only in sample, L1669).
- Lock badge (over plan limit): bg `rgba(0,0,0,.68)`, border gold .65,
  color `#ffc95c`, 10px/900 ls .06em, "PREMIUM" (L1255).
- Add Profile tile: dashed border `rgba(255,255,255,.32)`, "+" 52px weight 300 mut
  (L1253–L1254).
- Limit line `.profile-limit` 14px mut mt 26:
  Free "Free plan · N of 3 profiles + Kids · Premium gives 5 profiles" (gold);
  Premium "Premium · N of 5 profiles + Kids" (L2480–L2482).
- Limit logic: `profileLimit()` = 5 only if **subscription** active, else 3;
  Kids excluded from count and never locked (L1676–L1682);
  **coin ad-free days do NOT unlock profiles**.
  Over-limit profiles lock with the PREMIUM badge instead of being deleted
  (P:2476, 2850–2851) — e.g. after premium expiry.
- MANAGE PROFILES button: border `rgba(255,255,255,.35)`, mut, padding 11px 26px,
  radius 8, 13.5px/700 ls .08em, mt 44 → account view.
- Sample profiles (L1668–L1673): Hasan (pink/orange grad, PIN), Family (blue),
  Rafi (green), Kids (cyan/green, kids:true). **Demo data — must not ship (§23).**
  Colour pool for added profiles: purple/pink, orange/yellow, blue/teal,
  orange/red (L1674–L1675).
- PIN screen `pinHTML()` L2522–L2529: H1 "Enter PIN", dots 16px border .5 fill white,
  pad grid 3×72px gap 12, buttons 72px circle panel bg 24px/700;
  layout 1-9, blank, 0, ⌫; BACK button → profiles.
  Preview accepts **any 4 digits** (L4473, condition is tautological) —
  **production must verify the real PIN**. Shake animation exists (L125–L126) but is
  never triggered in final JS.
- Add Profile modal / limit modal: `.modal-card` width `min(460px,calc(100vw - 32px))`,
  margin 12dvh auto (8dvh ≤900, 6dvh ≤820), bg `#16161b`, radius 18,
  padding 28 (22 ≤900) (L380, L1422).
  Over-limit Free → Subscribe upsell → premium view;
  Premium max (5) → "Got It" / "maximum" (L2487–L2520, P:2487–2504).
- Per-profile state swaps on switch: My List / likes / Continue / History / prefs
  (`S.myListByProfile`, `likesByProfile`, `prefsByProfile`; `setProfile` L1696–1702).
- Photo pick per profile exists in preview (P:4627–4641, object-URL only) —
  production needs upload/storage; no crop/remove in preview.

Profile gaps / demo-only (audit Part 3) — production must close or explicitly defer:

- No PIN set/change/remove UI anywhere, no wrong-PIN state, no attempt limit,
  no "forgot PIN" (account-password) path. Help/Terms promise the main profile
  sets PINs (P:2209, 2310) — that UI doesn't exist in the preview.
- No rename/edit/delete profile, no main-profile designation UI (the audited DB has
  `is_main`; preview has no concept), no profile colour/avatar choice on create
  (auto colour, P:4479).
- Kids profile cannot be created/deleted/renamed in the preview (it just exists in
  seed, P:1672) — a real account with no Kids profile has no way to add one.
- Duplicate name silently suffixed (P:4477); empty name auto "Profile N" (P:4476) —
  decide if that's wanted (§24).

### 5.6 Login / profiles click destinations

| Control | Effect |
|---|---|
| Sign In / Sign Up tabs (authmode) | Switch form, re-render (wall restarts) |
| Sign In submit | signIn → profiles (preview: password unchecked — must validate) |
| Sign Up submit | Validate email/password → signIn → profiles + toast |
| Forgot password? (forgot) | Forgot-password modal (§5.4) |
| Google / Apple (social) | signIn → profiles + toast (preview instant — must be real OAuth) |
| Continue without account → (guest) | Guest home (§6.1) |
| Inline Terms/Privacy/DMCA/Help (legal) | Legal/help standalone, no entry |
| Profile tile (profile) | Locked → limit modal; PIN → PIN screen; else set profile → home |
| Add Profile tile (addprofile) | Add modal or limit modal |
| Add Profile confirm | Create profile (dedup name), close, stay on profiles, toast |
| MANAGE PROFILES | nav account |
| PIN pad digits/⌫ (pin) | Fill dots; 4 digits → home (preview any PIN — must verify) |
| PIN BACK (profiles) | Profiles gate |
| Limit modal Subscribe / Got It / Not Now / X | premium / close / close / close |

---

## 6. Guest flow (exact)

### 6.1 Entry

Guest button → `guest` action L4450–L4453: entered=true, user=null, profile=null,
adultGrant/adultOn=false, popup/announce reset, view=**home** (no profiles screen),
toast if day ≤3: "Welcome to StreamX — watching as guest, ad-free."
Guest nav shows the Sign In pill instead of avatar; everything else (search,
My Requests, Telegram, bell) is still rendered.

### 6.2 What guests CAN do

- Browse home/movies/series/animation/OTT, hero Play/More Info, card tap → detail,
  hover Play, search, notifications panel, My Requests page, legal/help, footer
  Subscribe/Earn Coins pages (viewable), Request Title popup, play titles (§11).
- `personalRowsHTML()` returns "" for guests (L1912) — no For You / Continue Watching /
  Because You Watched.
- Hero personalisation off: why-line is generic (L2019, §7.2).

### 6.3 Guest 3-day ad-free rule, ads, and reminder logic

- `S.guestDay` default **1** (L1620). Nothing auto-increments it in the preview;
  only the demo `guestday` action sets it (L4575), and audit Part 3 notes there is
  **no UI element emitting it** (dead demo switch).
- **Production requirement:** day count from first guest entry, server/device
  persisted. Audit Part 3: production needs a server guest session
  (`guest_sessions.first_seen_at` exists in the audited DB) — client clock/cookie
  alone is resettable and would make 3-day ad-free infinite.
- `adsActive()` L2531–L2536 (the single ads gate, §17.1):
  Kids never; Premium never; guest: `guestDay > 3`; signed-in free: always true.
- Announce plan slide, guest (L2550–L2557):
  - Day ≤3: "GUEST / Day N of 3 ad-free / Watch everything with no ads. After day 3,
    ads turn on and a small sign-in reminder appears on every entry. Guests cannot
    download." + Sign In button.
  - Day >3: "Ad-free days finished / Ads are now on…" + Sign In.
- Popup card, guest (L2611–L2620): only if `guestDay>3 && !guestPopupDismissed`,
  **home page only** (popupHTML appended only in homeHTML L2657; catalog/OTT/mylist
  do not render it). "Enjoying StreamX?" + Sign In / Keep Watching.
  Closing (either X or Keep Watching) sets guestPopupDismissed, moves the reminder
  into the announcement rotator as first slide (`popupInAnnounce`, L4578–L4582),
  toast "Kept in the announcement area above the rows."
  Next guest entry resets dismissed=false (L4451) → reminder shows on every entry,
  per spec.
- Leaderboard ad slides appear in the announce rotator only when `adsActive()`
  (L2571–L2579, §16/§17).
- Guest restrictions correctly enforced in preview UI: no download, no
  My List/like/remind/comment/request-tracking/coins/profiles;
  guests still see notifications limited to new titles/episodes (P:3990, §15).

### 6.4 Guest gates (click → forced login)

These actions toast + jump to the login view (losing current place — no return-to
in the preview; whether production preserves return-to is not specified by the audits):

- My List add/remove (card hover, hero, detail): "Sign in to save titles to My List." (L4533)
- Like: "Sign in to like titles." (L4540)
- Remind Me (upcoming): "Sign in and we will notify you the moment it lands." (L4545)
- Download confirm: "Downloads need a signed-in account."
  (L4551; download popup itself opens first — §12.3)
- Comment post: toast only "Comments need an account." (L4568, no redirect)
- Subscribe / pay tile / redeem / rewarded / daily / copy referral: → login
  (L4628, L4704, L4632, L4649, L4697, L4605)
- Profiles / Add Profile / profile pick: → login (L4455, L4460, L4479)
- My List page itself is viewable as guest (empty state + "Sign in to keep your list
  on every device.", no lib tabs, L2712–L2721).
  Watch History page as guest = sign-in empty state (L2723–L2732).
- Adult: never visible to guests (`adultVisible()` requires user + grant + toggle +
  not Kids, L1705; `visible()` filters adult out, L1706–L1711;
  `pool()` excludes adult always, L1712).

### 6.5 Guest-visible quirks to decide in rebuild (preview behaviour, flagging not fixing)

1. Bell + My Requests render for guests with sample data; the notif panel opens with
   seeded notifications, My Requests opens acct-requests with sample requests.
   Production presumably: guests get new-arrival notifications only / requests need
   an account — the preview does not enforce it in the shell.
   (Audit Part 2/3 do specify guest notification filtering to newTitles+newEpisodes,
   §15.2; the sample-data rendering is the quirk.)
2. Footer guest column offers Subscribe/Earn Coins/Refer a Friend; Refer → coins
   view (entered guest allowed, L4598–L4602), coin actions then gate to login.
3. Guest My List heart/+ state: `S.myList` is a live Set even for guests, but every
   add path gates to login first, so it stays empty.
4. Guest account shell: guest sees the account shell with Sign In + Subscribe and
   plan line "Guest · Day N of 3 ad-free" (P:2804, 2816); sub-pages then gate with
   `signinBody` (§20.1). My Requests guest variant still offers Request Title.

---

## 7. Hero (Home / Movies / Series / Animation; NOT on OTT)

Markup `heroHTML(view)` L2027–L2059. CSS final §0.2 + L154–L183 base + L436–L450 +
L591–L603 + L828–L838 + L1393–L1394 + L1408–L1411.

### 7.1 Frame / zone

- `.hero-zone`: padding **`84px clamp(12px,3vw,44px) 8px`** (L829;
  ≤820 `74px 12px 4px` L834).
  Background: radial tone2 at 84% -6% (85%×70%), radial tone at 6% 0% (60%×55%),
  linear tone → transparent 62% → `--bg`; transition background .8s (L592, L829).
  Tone vars set inline per slide from `toneOf()` (L2021–L2026, L2053): known titles
  mapped (Neon Dhaka 348/18, Nodir Manush 174/42, Orbital 222/262, Lumi 142/196),
  else title hue / hue+55; alphas .34/.26/.20 —
  "light tone only: soft wash outside the frame, never a highlighted border" (L2024).
  The named-title tone map is sample data; the wash-outside-frame rule is the contract.
- `.hero-frame`: padding **1px** (gradient hairline), radius **26px**,
  bg `linear-gradient(135deg,rgba(255,255,255,.20),rgba(255,45,85,.14) 34%,
  rgba(255,255,255,.05) 58%,rgba(255,92,61,.12))`,
  shadow `0 30px 80px rgba(0,0,0,.55), 0 10px 38px var(--toneGlow)` (L830).
  ≤820 radius 22px (L599).
- `.hero`: height **`min(82dvh,780px)`, min-height 560px**, radius **25px**
  (L1393, L831), overflow hidden, bg black, position relative.
  ≤900: **62dvh / min 460px** (L1408); ≤820 radius 21px (L600).
- Slides `.hero-slide`: absolute inset 0, opacity 0→1 transition **.9s ease**,
  pointer-events none unless `.on` (L155–L156). Bg img/art absolute cover (L157).
  Shade final (L595):
  `linear-gradient(90deg,rgba(6,6,7,.9) 0,rgba(6,6,7,.42) 44%,transparent 70%),
  linear-gradient(0deg,rgba(6,6,7,.96) 0,transparent 34%),
  linear-gradient(180deg,rgba(6,6,7,.5),transparent 26%)`.

### 7.2 Slide content

- `.hero-content`: left `clamp(20px,4vw,52px)` (L439), bottom **10%**
  (L832; ≤900 11% L1411 — overrides ≤820 62px), max-width `min(620px,86vw)`, z 3.
  ≤820: left/right 20px, max-width none (L446).
- Kicker row: flex gap 9, 12.5px/800, ls **.32em**, mb 14, wrap on mobile (L1378).
  Contents: S-mark 22×22 drop-shadow (L801), type label `SERIES` / `ANIMATION` /
  `FILM` (L2037), why-pill `.hero-why`: ls .02em, normal case, 12.5px/800,
  color `#ffd9e1`, bg `rgba(8,8,11,.55)`, border .22, padding 5px 11px, radius 99px,
  blur 6 (L833; 11.5px ≤820).
  - Why text `heroWhy()` L2011–L2020:
    signed-in+profile: "Picked for {profile} · trending in {genre}" /
    "· because you watch this" / "· new & trending" / "· trending now".
    Guest: "New & trending in Bangladesh" / "Trending in Bangladesh".
- Title `.hero-title`: Archivo 900 **`clamp(40px,5.6vw,72px)`** lh .98 ls -1.5px mb 16,
  shadow `0 6px 34px rgba(0,0,0,.65)` (L1394, L162).
  ≤900 `clamp(32px,10vw,44px)` (L1409).
  Rendered as `<h1>` per slide (5 h1s in DOM — SEO rebuild should keep one h1 /
  demote inactive slides; also catalog H1 sits below the hero, §8.4/§24).
- Meta row: flex wrap gap 8, 14.5px/700, mb 14 (L163): green Match %
  (`93+(views%6)` — fake, §2.6), year, age chip, duration, quality HD chip,
  OTT chip (if any), genres joined " · " in `#d7d7dc` (L2040–L2046).
- Synopsis `.hero-syn`: `clamp(15px,1.5vw,18px)` lh 1.55 `#e9e9ec`, mb 24,
  3-line clamp, shadow (L164); ≤900 14px (L1410).
- Actions: flex gap 12 wrap (L165):
  **Play** (btn-play, play icon 22px) → player;
  **More Info** (btn-glass, info icon 22px) → detail;
  **My List icon-btn** 42px (+/check, `.on` state) (L2048–L2050).
  Guest My List click gates to login (§6.4).
- Age tab `.hero-age`: absolute right 0, bottom 24%, bg `rgba(20,20,24,.55)`,
  border-left 3px white, padding **7px 30px 7px 13px**, 14.5px/700, blur 4
  (L166, L440). Hidden ≤820 (L178).

### 7.3 Hero selection / rotation logic

- `heroSet(view)` L2003–L2010: pool (visible, non-adult) + ready only;
  type filter: movies→`type==="movie"` only (animation-movie excluded),
  series→`type==="series"` only, animation→isAnim, home→all.
  Sorted by `heroScore` desc, **top 5**.
- `heroScore` L1996–L2002: `views/900 + (isNew?7:0) + (newEp?5:0) + (heroImg?6:0)
  + rating`, plus per-profile taste: +11 per matching watched genre,
  +8 matching industry. Guests: no taste bonus.
  Kids: pool already kids-only, so hero is animation; empty set → no hero rendered
  (L2030). Hero absent must not crash (§22).
- Rotation: auto-advance every **6500ms** (`heroStart` L2073, restarted by `heroGo`
  L2060–L2072 and on every render L3510).
  Dots: right 28px bottom 26px (L441, L598), button **26×4px** radius 99
  bg `rgba(255,255,255,.32)`, gap 7; active dot fill animates `--grad` scaleX 0→1
  over **6.5s linear** (L167–L171) matching the timer.
  ≤820 dots left 20px bottom 26px (L447).
- Arrows: 48×84, top 50% translateY, radius 10, z 4, prev left 8 / next right 8
  (L172–L174); **invisible until that side itself is hovered/focused**
  (opacity 0; `.hero:hover .hero-arrow` stays 0;
  `.hero-arrow:hover` opacity 1 bg `rgba(0,0,0,.45)`, L845–L846).
  `hover:none` → display none (swipe only; note: **no JS swipe handler for hero** —
  touch users use dots. Keep-or-add-swipe is an open design question, §24).
  Chevron icons 34px.
- Slide change also swaps zone tone vars (L2064–L2066) and restarts dot fill
  (reflow trick L2068).
- Upcoming/processing/adult titles can never be hero (ready + pool filters).

### 7.4 Hero / announce / popup click destinations

| Control | Effect |
|---|---|
| Hero Play (play) | Player for title ep 1 (resumes saved pct via player logic, §11) |
| Hero More Info (detail) | Detail overlay (§10) |
| Hero My List icon (mylist) | Toggle list; guest → login+toast; refresh in place keep scroll |
| Hero prev/next arrows (hero ±1) | Slide change + timer restart (hover-side only, desktop) |
| Hero dots (herodot) | Go to slide + timer restart |
| Announce Sign In / Subscribe / Premium / Browse Series | nav login/premium/premium/series |
| Announce Join Telegram | External t.me/MyStreamX02 |
| Announce Remove Ads — Subscribe | nav premium |
| Announce X (annclose) | Dismiss that slide kind for session |
| Announce dots (anndot) | Go to slide + restart rotation |
| Popup Sign In / Subscribe | nav login / premium |
| Popup Keep Watching / X (closepopup) | Dismiss popup, move reminder into announce, toast |
| Popup Watch Ad +20 (rewarded) | Rewarded ad modal (§17.5); X locked 5s first |

---

## 8. Dedicated pages — Home / Movies / Series / Animation / OTT

### 8.1 Home page composition

`homeHTML()` L2647–L2658: nav + hero(home) + announce + rows + footer + popup.

- Rows container order: personal rows (§9.4) → Adult row (§9.5) → the 27 home rows
  (§9.3).
- Popup card is appended after the footer on **Home only** (§17.4).
- Kids home instead (L2648–L2656): nav(kids) + hero(home, kids pool) + kids-strip +
  rows(kids-rows: personal + KIDS_ROWS) + footer(kids). **No announce, no popup.**
  Kids strip: margin `14px var(--pad) 8px` (12/12/4 ≤820), padding 16/20, radius 18,
  border `rgba(146,254,157,.35)`, gradient cyan/green/pink wash;
  badge + "Safe watching for kids / Animation and family titles only — no ads, no
  Premium prompts." + Exit Kids (L1311–L1313).

### 8.2 Catalog pages: Movies / Series / Animation

Markup `catalogHTML(view)` L2659–L2680. One function, three configs:

- movies = `type==="movie"`, series = `type==="series"`,
  animation = isAnim (movie+series).
- **Movies excludes animation-movie; Series excludes animation-series;
  Animation includes both** (animation is fully separate).
- Kids whitelist blocks movies/series/OTT (render L3486 forces home) — kids only
  reach animation + home + mylist.

Structure: nav + **hero(view)** + announce + title/toggle bar + body + footer.
**No popup card.**

- Title bar (inline styles L2674–L2679): padding `10px var(--pad) 0`,
  flex space-between wrap gap 16, z 5.
  H1 Archivo 800 `clamp(26px,3.4vw,38px)` margin 0: "Movies"/"Series"/"Animation".
  Toggle wrap: "Serial" label + switch + "Rows" label; active label white,
  inactive dim; switch 52×29 (`.switch` L241–L244: bg `#2c2c34`, knob 23 white
  top/left 3, `.on` bg brand knob left 26, transition .25s spring).
  `role=switch` aria-checked. ≤820 toggle font 13.5 gap 9 (L484).
- **Serial mode (default, `rowsMode:false`)**:
  `<main class="page" style="padding-top:34px">` — overrides page top padding
  104→34 because hero+announce already offset.
  Grid `.grid`: `repeat(auto-fill,minmax(158px,1fr))` gap **20px 12px**
  (L1397; ≤900 minmax 104 gap 16/9).
  Items = all matching pool titles sorted views desc (`rowItems(conf,0)` no limit),
  shown `slice(0,gridCount)`, initial **gridCount 24**.
  Load More (ghost btn, centred mt 38): label `Load More ({remaining} more)`,
  click **+50** (`loadmore` L4526, renderKeepScroll). Hidden when all shown.
- **Rows mode**: `<main class="rows" style="margin-top:14px">`.
  Animation → ANIM_ROWS as-is (§9.6).
  Movies/Series → HOME_ROWS filtered to those with a predicate, each predicate ANDed
  with the type config (L2664–L2665) — so Top10/OTT special kinds drop out
  (Top10 pred null filtered; OTT row becomes a plain row named "OTT Platform"
  without the Explore link because kind is not passed).
  Thin rows (<3) hidden. Toggling preserves scroll (renderKeepScroll L4527).
- Nav click resets `gridCount=24, rowsMode=false` every time (L4440) — returning to
  a catalog always starts Serial/24.
- `.page` base (OTT/MyList/account use full): padding `104px var(--pad) 70px`,
  min-height 100dvh; ≤820 top 84; ≤900 `78px 14px 56px`.
  H1 `clamp(28px,3.4vw,40px)` Archivo 800 ls -.8 mb 6;
  `.sub` mut 15.5 mb 26 (L232–L237, L1396).

### 8.3 OTT page

Markup `ottHTML()` L2681–L2705. **No hero, no announce, no popup** — nav + page + footer.

- H1 "OTT Platforms", sub: "Every platform in one place. Pick a logo, or browse
  everything mixed together."
- Pool: `pool().filter(ott && ready && !isAnim)` (L2682) — animation OTT titles
  excluded; adult excluded via pool.
  Tiles only for platforms with ≥1 title (L2683), in OTTS definition order.
  OTT page with 0 platforms needs an empty state (§22) — the preview has none.
- Tile row `.ott-row` (L873–L879): relative, mb 34; track flex gap 14,
  overflow-x auto, padding `6px 2px 14px`, snap proximity, scrollbar hidden;
  arrows same hover-side pattern (prev left 2/next right 2, scroll 82%).
- Tile `.ott-tile`: flex-basis **238px** (196 ≤620), min-height **132px** (118 ≤620),
  radius **16px**, padding `30px 20px 20px`, border line, flex column end,
  text-left, overflow hidden, transition transform/border .2s;
  hover translateY(-4px) border .4 + shine sweep `::after` gradient
  translateX -120%→120% .65s + logo translateY(-3px) scale(1.03) (L706–L709).
  Selected `.sel`: border white + inset 1px white ring (L252).
- Logo text `.ott-logo`: Archivo 900 **27px** ls -.5 lh 1.05 shadow;
  count `.ott-count` 13px/700 `rgba(255,255,255,.82)` mt 7: "{n} titles".
- First tile always **All OTT**: bg `linear-gradient(135deg,#2b0a14,#57102a 55%,#12040a)`,
  logo white "All OTT", count "{total} titles · everything mixed" (L2690–L2692).
  Default filter = All (mixed). One mixed OTT row on Home (§9.3 row 4) links here.
- Platform definitions `OTTS` L1510–L1523 (name / logo text / fg / bg gradient):
  Netflix NETFLIX #e50914; Prime Video "prime video" #7fd4ff; Chorki #ffd23f;
  Hoichoi #ff4d6d; Bongo BONGO #3ddc97; Disney+ #cfe6ff; HBO Max "max" #9a7bff;
  ZEE5 #ff8a3d; SonyLIV "Sony LIV" #4cc9f0; Apple TV+ " Apple TV+" (leading space in
  source) #f5f5f3; Binge #ff5c8a; Toffee #ffb224.
  Backgrounds are dark 135deg 3-stop gradients per platform (exact values L1511–L1522).
  The 12-platform list with brand colours is preview sample data (§23) — production
  platforms come from real catalog/admin data; tiles render only when titles exist.
- Below: H2 21px/800 mb 18: "All OTT Titles" or platform name.
  Grid same as catalog, sorted views desc, slice gridCount (24, +50 Load More ghost,
  label plain "Load More" L2702).
- Tile click `ott` action: set filter, reset gridCount 24, renderKeepScroll (L4528).
  Clicking the selected tile again does not toggle off; All OTT is the reset.
- Old `.ott-grid` CSS (L247–L248) is dead — final is a slide track, never stacked
  (L873 comment). Do not rebuild the grid.

### 8.4 Page-level notes

- Announcement rotator placement: Home + catalog pages, between hero and rows/title
  bar (L2657, L2673). **Not on OTT, My List, account.** Kids: never (L2581). §16.
- Heading structure: hero renders an `<h1>` per slide and catalog pages add their own
  H1 below the hero. SEO rebuild should fix heading structure without visual change
  (§24).

---

## 9. Rows system

Markup `rowHTML/personalRowsHTML/adultRowHTML` L1889–L1963. CSS final L185–L201 base +
L451–L485 + L604–L618 + L839–L847 + L1178–L1181 + L1395–L1396 + L1412–L1418.

### 9.1 Row geometry (final, borderless)

- `.rows`: relative z 5, margin-top **6px** desktop, **-52px ≤900** (overlap hero
  base), padding-bottom 36px (L452, L605, L1412).
  `.rows.flat` (padding-top 104) exists but is unused by final home/catalog markup.
- `.row`: margin `0 0 30px` (22px ≤820), padding 0, **no bg/border/radius/shadow/blur**
  (L606, L613), position relative, scroll-margin-top 84px.
  Glass row panels are reverted — do not build them (§0.2.2).
- `.row-head`: flex baseline wrap gap 12 (8 ≤820), padding `0 var(--pad)`
  (0 14px ≤900), mb 11. H2 `clamp(17px,1.6vw,20px)`/800 ls -.2 (16.5px ≤900).
  Optional chip (For You profile/why, Adult 18+) aligns centre (L188).
- See-all `.see`: 12.5px/800 `#54b9c5`, padding 6px 2px, opacity 0 +
  translateX(-6px), revealed on row hover / focus-visible / hover:none (L191–L193).
  **Only two rows render it**: OTT row → "Explore All OTT ›" (nav ott),
  Continue Watching → "Watch History ›". All other rows have **no** See All
  (L1904–L1907).
- `.row-track`: flex gap **9px** (8 ≤820), overflow-x auto / y hidden,
  padding `6px var(--pad) 10px` (≤900 `4px 14px 8px`), scroll-snap x proximity,
  scrollbar hidden, `-webkit-overflow-scrolling:touch`.
- Arrows `.row-arrow`: **58×78px** (L1179), top 50% translateY(-50%),
  prev left 6 / next right 6, radius 13, z 7, opacity 0, transparent;
  visible **only when the arrow itself is hovered/focused**: opacity 1,
  bg `rgba(8,8,11,.74)`, blur 8 (L840–L844, L1180–L1181).
  Row hover alone does NOT show them. `hover:none` → display none.
  Click scrolls the track by **82% of track width**, smooth (L4523–L4525).
  Chevron 34px, hover scale 1.35 rule (L200) still applies.
- Row entrance animation cancelled (L814); nth-child delays L691–L692 are dead.

### 9.2 Row data rules (preview predicates)

- `rowItems(pred,limit)` L1884–L1888: pool-filtered, sorted **views desc**, sliced.
  Normal rows limit **18**, personal rows **14**, Top 10 limit 10.
- **Empty/thin rows hidden**: fewer than 3 items → row omitted entirely
  (L1893, L1899; personal ≥3 checks L1920/L1944).
  Adult row omitted if not visible/empty.
- Duplicates across rows are allowed in the preview (same title in New + Trending +
  genre + industry). One-card-one-home-row is **NOT** implemented in preview predicates.
- Sort is always views desc — "New on StreamX" is not upload-order in the preview
  (isNew flag + views).
- Audit warning: production row rules (one-card-one-row, status handling) must be
  applied server-side while keeping the visual order/names below. The preview
  predicates are a visual sample, not the production data contract (§24).

### 9.3 Home rows — the 27 rows, exact order (normal, signed-in or guest)

`HOME_ROWS` (L1834–L1862), rendered after personal rows and the Adult row:

| # | Row | Preview predicate |
|---|---|---|
| 1 | New on StreamX | `isNew && !anim` |
| 2 | Trending Now | ready, !anim, views>4200 |
| 3 | **Top 10 in Bangladesh** | rank cards (§10.3) |
| 4 | **OTT Platform** | ready, has ott, !anim; "Explore All OTT ›" |
| 5 | Upcoming | upcoming, !anim |
| 6 | Bangla Cinema | bangla + movie |
| 7 | Kolkata Bangla | industry |
| 8 | Bangla Natok | industry |
| 9 | Hollywood | no dub |
| 10 | Bollywood | industry |
| 11 | Korean | no dub |
| 12 | Turkish | no dub |
| 13 | Pakistani Drama | industry |
| 14 | Pakistani Movies | industry |
| 15 | Korean Bangla Dub | dub |
| 16 | Hollywood Bangla Dub | dub |
| 17 | Turkish Bangla Dub | dub |
| 18 | Hindi Dub | !anim |
| 19 | Action | genre: ready + !anim + genre |
| 20 | Drama | genre |
| 21 | Comedy | genre |
| 22 | Crime | genre |
| 23 | Romance | genre |
| 24 | Family | genre |
| 25 | Horror | genre |
| 26 | Science Fiction | genre |
| 27 | Adventure | genre |

Rules:

- Animation never appears in home rows (all predicates exclude isAnim, including
  Upcoming and New).
- Upcoming/processing titles appear only where the predicate allows status.
  In the preview, New/industry/genre rows without a ready check can include
  upcoming/processing sample titles (e.g. the Bangla Cinema predicate has no status
  filter) — flagged as a preview leak in §9.2/§24, not a production rule to copy.
- Top 10 uses rank cards; the OTT row is one mixed row (no per-platform home rows)
  with the Explore All OTT link to the OTT page (§8.3).

### 9.4 Personal rows (per profile)

`personalRowsHTML()` L1911–L1951. Guest/no-profile → "".
Order on Home: **For You → Continue Watching → Because You Watched**, before the
Adult row and the 27 rows.

- **For You**: needs watched genres/industries for the profile; ready titles matching
  genre OR industry (kids: anim only, else !anim), limit 14, ≥3.
  Head chip: `{profile} · {genre1 & genre2}`.
- **Continue Watching for {profile}**: from `S.continueWatching` (per-profile),
  wide cards (§10.2), See-all "Watch History ›".
  Card click = play at saved ep/pct, **no Resume popup** (L1823–L1830 comment);
  X removes from history+CW (`historyremove`).
- **Because You Watched {anchor}**: anchor = most recent history title visible;
  same anim-ness, shared genre or industry, excludes anchor, limit 14, ≥3.
- Sample taste seeds L1624–L1631 + history seeds L3536–L3568 are preview only (§23).
  Continue-Watching empty on Home = row hidden (correct empty behaviour, §22).

### 9.5 Adult row

`adultRowHTML()` L1952–L1962: section#adultRow, head "Adult" + chip.new "18+",
cards from `adultItems()` (adult + ready, views desc, no limit).
Visible only `adultGrant && adultOn && user && !kids` (L1705).
Adult titles are excluded from pool/hero/search/catalog everywhere else;
badge on card is "18+" (L1789). Full two-doors contract in §19.

### 9.6 Animation / Kids row sets

- `ANIM_ROWS` L1863–L1873 (9): New Animation · Animation Movies (no dub) ·
  Animation Series (no dub) · Hindi Dub Animation · Bangla Dub Animation ·
  Family Animation · Adventure Animation · Comedy Animation · Upcoming Animation.
- `KIDS_ROWS` L1874–L1883 (8): New for Kids · Animation Movies · Animation Series ·
  Bangla Dub · Hindi Dub · Family Favourites · Adventure · Funny Animation.
  (No Upcoming row for kids.)
- Kids catalog empty = rows just vanish → blank home in the preview; production
  needs a Kids empty state (§22).

### 9.7 Rows / cards / catalog / OTT click destinations

| Control | Effect |
|---|---|
| Card body / rank card (detail) | Detail overlay (close panels/search first) |
| Card hover Play (play) | Player ep 1 |
| Card hover My List (mylist) | Toggle; guest → login |
| Card hover Like (like) | Toggle like + toast; guest → login |
| Card hover Details chevron (detail) | Detail overlay |
| Wide CW card body (play, ep) | Player at saved ep/pct, no resume prompt |
| CW remove X (historyremove) | Remove history+CW entry, toast, keep scroll |
| Row prev/next arrows (scrollrow ±1) | Scroll track 82% width smooth (rows, OTT track, shots/cast in detail) |
| OTT row Explore All OTT › | nav ott |
| CW row Watch History › | nav watch-history |
| Serial/Rows switch (rowsmode) | Toggle catalog mode, keep scroll |
| Load More (loadmore) | gridCount +50, keep scroll |
| OTT tile (ott) | Filter platform/All, reset count 24, keep scroll |
| My List empty Browse Titles | nav home |
| Kids strip Exit Kids | profiles |

---

## 10. Cards

Markup `posterHTML/cardHTML/wideCardHTML` L1796–L1831, badge L1788–L1795,
art L1777–L1786. CSS L202–L230 + L463–L485 + L803–L808 + L1395 + L1413–L1415.

### 10.1 Poster card (standard)

- `.card`: flex none, width **`clamp(140px,13vw,188px)`**, **112px ≤900**,
  snap-align start, cursor pointer, text-left, padding 0.
  Role button, tabindex 0, aria-label title. In `.grid` width auto.
- `.poster`: relative, **aspect 2/3**, radius **10px**, overflow hidden,
  bg `#1a1a20`, transition transform .28s `cubic-bezier(.2,.8,.3,1.2)` + shadow .28s.
  Card hover: `translateY(-5px) scale(1.035)`,
  shadow `0 18px 40px rgba(0,0,0,.65)`, z 2 (L203–L204).
- Art layer `.art`: absolute inset 0, generated gradient by hue/pattern (4 patterns,
  L1779–L1784) in preview; `::after` shade
  `linear-gradient(180deg,transparent 42%,rgba(0,0,0,.82))` (L206).
  **Production: poster image cover in the same box.**
- Genre label `.p-genre`: top 10 left 11 (9/9 ≤820), 9.5px/800 (8.5 ≤820),
  ls .22em, uppercase, `rgba(255,255,255,.85)`, shadow,
  max-width `calc(100% - 40px)`, ellipsis (L208, L804).
  Text: first genre + " · {dub} Dub" if dubbed (L1799).
- Watermark B `.p-sx`: top 8 right 8, **S-mark only, no pill** (L803–L807):
  svg 20×20 (wide card 24×24), opacity .92, drop-shadow.
  Never over title/genre/badge (genre max-width reserves space).
- Badge `.p-badge`: left 0, **top 38px** (34 ≤820 — moved from bottom, L466),
  bg brand, white, 10px/800 (9 ≤820), ls .06em, padding 3px 8px,
  radius `0 4px 4px 0`, ellipsis max `calc(100% - 16px)`.
  Variants: soon amber/dark text, ep white/black.
  Priority (L1789–L1794): adult "18+" > upcoming "COMING {RELEASE}" >
  processing "COMING SOON" > newEp "NEW EPISODE" > isNew "NEW" > none.
- Title on poster `.p-title`: left/right 11 (9 ≤820), bottom 11 (9),
  Archivo 800 `clamp(15px,1.35vw,19px)` (14px ≤820), lh 1.12, ls -.3, shadow,
  max-height 3.4em overflow hidden (L207, L467).
- Hover overlay `.p-hover`: inset 0 z 4, gradient transparent 30% → `rgba(0,0,0,.88)`,
  opacity 0→1 .22s, flex column end, padding 12 (L213–L214).
  **`hover:none` → display none** (L468): touch users get no hover actions;
  tap opens detail.
  - Actions row gap 7 mb 9: Play (white dot), My List (+/check, .on),
    Like (thumb, .on), Details chevron-down pushed right (`margin-left:auto`).
    Icon-btns 34×34 border 1.6 bg `rgba(20,20,24,.7)`; play-dot white/black
    (L215–L217). Icons: playSm 15, plus/check 18, thumb 17, chevD 17.
  - Meta line `.m`: 11.5px/700 `#ddd` flex wrap gap 7:
    upcoming → soon chip with release date;
    else Match % (`92+(views%7)` — fake, differs from hero formula), age chip,
    duration, quality HD chip (L1808).
- Below poster `.card-meta`: flex gap 7 centre, mt 8, 12px/600 mut, padding 0 2px
  (≤820 wrap, 11.5px). Title span `#e8e8ea`/700 ellipsis flex 1;
  right: star rating `★ {rating}` gold, or release text if rating 0 (upcoming)
  (L1817).
- Progress (when opts.progress): h 4, bg `rgba(255,255,255,.25)`, radius 99, mt 8,
  fill brand width % (L221–L222).

### 10.2 Wide card (Continue Watching)

- `.wide-card`: width `clamp(240px,27vw,380px)`, **210px ≤900**, relative, snap start.
  Poster aspect **16/9**, title `clamp(17px,1.6vw,22px)`, watermark 24px.
- Whole card `data-act="play"` with ep (L1825) — but inner hover buttons
  (play/mylist/like/detail) and remove X stopPropagation via the action handler
  `stop()` for play/mylist/like/detail/historyremove, so they win over card click.
  Card body click resumes at the saved position; no Resume/From-Start popup.
- Remove `.cw-remove`: absolute top/right 8 z 3, 30×30 circle,
  bg `rgba(8,8,11,.72)`, border .35, opacity 0 → hover/focus/hover:none 1
  (L1279–L1283). X icon 19px.
- Meta: title + `E{ep}` if ep>1 + `{pct}% watched` (`.cw-left` mut/700) + progress bar.

### 10.3 Rank card (Top 10 in Bangladesh)

- `.rank-card`: flex align-end, snap start, cursor pointer.
  Number Archivo 900 `clamp(120px,13vw,196px)` lh .78, fill `#0d0d10`,
  **-webkit-text-stroke 4px #59595f**, ls -.08em, margin-right **-14px**
  (poster overlaps number), z 0; hover stroke brand (L224–L225).
  ≤820: 96px, mr -10, stroke 3px (L478).
- Inner `.card` z 1 (span, not div), poster + meta title only (no rating, L1894).
  Whole rank card click → detail; hover inner buttons still work (stopPropagation).

### 10.4 Kids card scale

`.kids-rows .card` width `clamp(170px,19vw,250px)`
(≤820 `min(46vw,205px)`, ≤900 `min(42vw,180px)` — 900 rule later wins),
poster radius 16, title `clamp(17px,1.6vw,22px)`, row h2 24px (20 ≤900),
grid minmax 190 (132 ≤900) (L1315–L1319, L1415–L1416).

### 10.5 Sample title data shape (preview only — production data contract hints)

Title object `mk()` L1541–L1558: `id:"SX"+n` (from 1001), title,
type movie/series/animation-movie/animation-series,
industry bangla/kolkata/natok/hollywood/bollywood/korean/turkish/pak-drama/
pak-movie/animation, genres[1-2], year, rating, dur ("2 Seasons"/"2h 21m"),
ott name|null, hue, pattern 0-3, quality 720p/1080p/4K, age 7+/13+/16+/18+,
audio[], dub null/Bangla/Hindi, status ready/upcoming/processing, release,
isNew, newEp, adult, heroImg, syn, views, kids, episodes {season,ready,total},
timer, downloadable.

- Catalog built by 17 `group()` calls + 4 hero titles + 7 upcoming + 2 processing +
  8 adult (L1562–L1605). Duplicate titles across dub groups are separate records
  (e.g. Seoul Winter ×3).
- Genres (10): Action, Drama, Comedy, Crime, Romance, Family, Horror,
  Science Fiction, Adventure, Thriller (L1524).
- State `S` L1608–L1664: view/entered/user/profile, per-profile
  myList/likes/CW/history/prefs maps, ottFilter/gridCount/rowsMode, adult doors,
  plan/premium/coins, guestDay/popup flags, authMode, annIdx/dismissed, pay state,
  watched taste, photos, notif prefs, devices, histories, requests, comments.
  All in-memory; refresh resets to login.
- SX IDs start at SX1001 from a counter (P:1525, 1545) — collides with the real
  sequence if copied (§23). The SX ID format itself is a real contract (§12.4).

---

## 11. Title detail

`openDetail(id)` L3635–L3722.

### 11.1 Entry points / guards

Entry points into detail:

- Card body click / Enter key: `.card[data-act="detail"]` L1816,
  dispatcher L4508 (`stop(); closePanels(); closeSearch(); openDetail(id)`),
  Enter handler L4798.
- Card hover chevron-down icon-btn `data-act="detail"` (margin-left:auto) L1808.
- Hero "More Info" glass button L2045.
- More-Like-This card L3712.
- Share popup "Back to Title" L3814.
- Notification item `notifopen` L4617.

Guards (L3636–L3639): unknown id → no-op; not entered → login;
not visible → toast "This title is not available on this profile."
`closeOverlay()` first (replaces any open popup, incl. itself from More Like This —
no stacking/history).

### 11.2 Layout / exact sizes (CSS L255–L312, final override L1400)

- `.detail`: **width `min(900px,100%)`** (L1400 overrides 920px L257),
  margin `26px auto 60px`, bg `#141417`, radius 16px, overflow hidden,
  shadow `0 40px 110px rgba(0,0,0,.8)`, `rise .35s cubic-bezier(.2,.9,.3,1)`.
  ≤700px: margin 0, radius 0, `min-height:100dvh` (full-screen sheet) L259.
- `.detail-hero` L260–L264: relative, **aspect-ratio 16/9**, bg black;
  img/`.bg-art` absolute cover;
  shade = `linear-gradient(0deg,#141417 0,transparent 42%)` +
  `linear-gradient(90deg,rgba(0,0,0,.55),transparent 55%)`.
  Content absolute `left:clamp(18px,4.5vw,48px); bottom:7%; right:18px; z-index:2`.
  Title h2 Archivo 900, `clamp(32px,5vw,56px)`, letter-spacing −1px, lh 1,
  margin-bottom 18px, shadow `0 6px 30px rgba(0,0,0,.7)`;
  ≤820px fixed **26px** L1378. Close-x top-right of hero L3668.
- `.detail-body` L267: padding `8px clamp(18px,4.5vw,48px) 44px`.
- `.detail-cols` L268–L269: grid `1.7fr 1fr`, gap 34px; ≤700px 1 column gap 18px.
- `.meta-line` L270: flex wrap gap 9px, 14.5px/700, margin-bottom 14px.
- `.syn` L271: 15.5px, lh 1.65, `#e6e6e9`, margin-bottom 18px.
- `.fact` L272–L273: 13.5px `--dim` lh 1.5 margin-bottom 9px; `b` `#d7d7dc` 600.
- `.detail-sec` L274–L275: margin-top 34px; h3 20px/800 margin-bottom 16px.
- **Section order** in body L3673–L3718:
  cols (meta+synopsis+audio/subs | facts) → Episodes (series only) → Cast →
  leaderboard ad #0 → Screenshots → leaderboard ad #1 → More Like This → Comments.
  Detail ads therefore never sit above the fold/meta; they bracket Screenshots,
  before More Like This/Comments (§17.3).

### 11.3 Hero action row by status (L3644–L3661) — exact composition

- **ready**: `[▶ Play]` `.btn.btn-play` `data-act="play"` (no data-ep → episode 1)
  + icon-btn My List (plus/check, `.on` if in list) + icon-btn Like (thumb, `.on`
  if liked) + icon-btn Download + icon-btn Share.
  **Kids profile: Download and Share omitted entirely** L3658–L3659
  (Play/My List/Like remain).
- **upcoming** (future, no source): `[🔔 Remind Me / Reminder Set]` `.btn.btn-play`
  `data-act="remind"` (label flips, no `.on` class)
  + chip `.soon` inline 13px padding `8px 13px` "COMING SOON · {release}"
  + Share icon-btn. No Play, no My List/Like/Download.
- **processing**: disabled `[▶ Coming Soon]` btn-play
  + amber 700 text "Ready in {timer} (approx.)"
  + Remind icon-btn (`.on` if reminded) + Share icon-btn.

Status semantics: upcoming = future-dated with no source (Coming Soon + Remind Me
only); processing = source being prepared (disabled Coming Soon + approximate timer).
The preview's fake timers must not ship (§23).

### 11.4 Meta / facts content (L3675–L3693)

- Meta line: upcoming → chip.soon "COMING {RELEASE}";
  else `{93+(views%6)}% Match` (green, fake — §2.6) + `★ {rating.toFixed(1)}`.
  Then year, age chip, duration, quality chip.hd, `NEW` chip.new if `isNew && ready`,
  `NEW EPISODE` white chip if `newEp`.
- Synopsis paragraph.
- Audio/Subtitles meta-line (13.5px, omitted for upcoming):
  "Audio:" + one chip per `t.audio`;
  "Subtitles:" + hardcoded chips **English, Bangla**
  (**preview sample — production must use real subtitle data only**).
- Right column facts: `Cast: {first 3}, more` · `Genres: {join ", "}` ·
  `Platform: {ott}` (only if ott) · `StreamX ID: {t.id}` (e.g. SX1001-style, L1544).

### 11.5 Episodes / seasons

`episodesHTML(t)` L3587–L3605, CSS L283–L293.

- Rendered only if `t.episodes` (series/animation-series; sample data
  `{season,ready,total}` L1577, L1587, auto-seeded L1605: season 1–2,
  ready 6–15, total = ready + 0–3).
- **Single-season display only — there is NO season selector/dropdown in the preview.**
  Header: h3 "Episodes", meta-line chip `Season {season}` + muted text
  "{ready} of {total} episodes available" L3602–L3604.
  Production multi-season switching is **not specified by this preview** (§24).
- Episode row `.ep`: full-width button, flex gap 16px, padding `16px 10px`,
  top border `--line`, radius 6px, hover `rgba(255,255,255,.045)`.
  Number `.num` 22px/600 `#d7d7dc` width 30px center.
  Thumb 128px 16/9 radius 7px (≤560px: 96px, num 22px/18px L293) with centered
  40×40 ring (2px white border, `rgba(0,0,0,.35)`) + playSm icon —
  ring only on ready episodes.
  Info: title 15px (sample names cycle 12: "The Beginning"…"Finale" L3589),
  synopsis 13.5px `--mut` lh 1.5 2-line clamp
  (ready = title synopsis; upcoming = "Upcoming episode — releases soon. The series
  is already live with the ready episodes.").
  Right `.dur` 13.5px muted: ready = `{38+i*3}m`; upcoming = chip.soon "UPCOMING".
  Upcoming row opacity .62.
- Click: ready → `data-act="play" data-ep="{i}"` → player at that episode.
  Upcoming → `data-act="toast"` "Episode {i} is upcoming — we will notify you when
  it lands." (no remind-per-episode).
- **Partial publish contract:** ready episodes are playable, the rest are listed as
  Upcoming, and the series is already live. Unreleased episodes never block publish.

### 11.6 Cast & screenshots

L3694–L3709, CSS L276–L282, L881–L885.

- Cast: `castOf(t)` L3571–L3575 returns up to 10 names (deterministic sample).
  `.cast-track` flex gap 12px overflow-x auto, scrollbar hidden, padding-bottom 8px.
  `.cast` width 88px center; `.face` **72×72 circle**, Archivo 800 22px initials,
  gradient `hsl(hue+i*47 70% 45%)→hsl(+60 70% 30%)`, margin-bottom 8px;
  name 12.5px lh 1.3; role 11.5px `--dim` cycling Lead/Supporting/Lead/Supporting/Guest.
  **No arrows on cast track, cast items are not clickable** (plain divs).
  (Dispatcher `scrollrow` L4503 does support `.cast-track` if arrows were added.)
  Cast names/roles/faces are sample data (§23); production uses real cast data.
- Screenshots: 8 sample tiles L3704.
  `.shot-wrap` relative; `.shot-track` scroll-snap x proximity,
  padding `2px 2px 10px`; `.shot` **width 300px** (final, L883; was 262px L282),
  16/9, radius 10px, snap-start; ≤620px **238px** L885.
  Prev/next `.row-arrow` buttons `data-act="scrollrow" data-dir="-1|1"` L3701/L3706,
  left/right 4px; arrow final style L840–L847+L1179–L1181: 58px wide (78px tall),
  vertically centered, opacity 0, visible only when hovering the arrow itself
  (`rgba(8,8,11,.74)` + blur), `display:none` on `(hover:none)` — mobile = swipe.
  Scroll amount = 82% of track width, smooth L4504.
  Shots not clickable (no lightbox in preview).

### 11.7 More Like This

L3640–L3642, L3710–L3717, CSS L294–L300.

- 6 titles: adult detail → other ready adult titles;
  else ready, same animation-ness, sharing a genre OR same industry,
  via `rowItems(...,6)`.
- `.more-grid`: `repeat(auto-fill,minmax(190px,1fr))` gap 14px; ≤560px 2 columns.
  `.more-card` bg `#1f1f24` radius 10px; poster aspect 16/9 radius 0;
  body padding `13px 14px 15px`; title 15px;
  meta 12.5px (`{90+(views%8)}% Match` — fake, age chip, year);
  synopsis 13px `--mut` lh 1.55, 3-line clamp.
  Whole card = button `data-act="detail"` → replaces overlay with that title
  (scroll resets to top).

### 11.8 Comments

`commentsHTML(t)` L3606–L3621, CSS L301–L312; post handler L4547–L4557.

- **Kids profile: whole Comments section omitted** L3607.
- Form (signed-in): `.comment-form` flex gap 12px;
  40×40 circle avatar (profile color, initial, Archivo 800);
  textarea `#commentText` flex 1, bg `#1c1c21`, 1px `#33333c`, radius 10px,
  padding `12px 14px`, min-height 48px, resize vertical, focus border white,
  placeholder "Add a comment…";
  Post button `.btn-brand` padding `12px 20px` 14.5px, align-self flex-start,
  `data-act="comment"`.
- Guest: `.signin-note` bg `#1c1c21`, border `--line`, radius 12px, padding 18px,
  flex space-between wrap gap 16px;
  text "Comments need an account. Guests can watch everything." 14.5px muted;
  button "Sign In to Comment" `.btn-brand` `11px 20px` 14.5px →
  `data-act="nav" data-view="login"`.
- List: `.comment` flex gap 13px padding `15px 0` top border; 40×40 face;
  name 14px; time `--dim` 12px margin-left 8px; text 14.5px `#e2e2e6` lh 1.55;
  pending line `.pending` amber 12px/700
  "Held for review — only you can see this until approved."
  Sample seed: 3 comments (2 for adult) L3576–L3586 — must not ship.
  Comments = 0 on a title has no preview state (seed always fills) — production
  needs a true zero state (§22).
- Post logic:
  - Guest/Kids → toast "Comments need an account."
  - Empty → focus textarea, no toast.
  - Suspicious regex `/(https?:|www\.|free money|earn \$|click here|whatsapp)/i`
    → `pending:true`, status "In review",
    toast "Comment held for review — you will be notified either way."
  - Else auto-approved, toast "Comment posted."
  - New comment unshifted (color `#ff2d55`, "Just now"), mirrored into
    `S.myComments`, detail re-opened and overlay scrolled to bottom.
- **Comment contract:** account required; auto-approve by default; system-suspicious
  → review queue, held comment visible only to its author, author notified either way.
- No edit/delete/reply/like on comments in the preview; no character limit shown.
  Whether production adds any of these is not specified by the audits.

---

## 12. Download, My List, Like, Remind, Share

### 12.1 My List (`data-act="mylist"` L4511–L4516)

- Surfaces: detail icon-btn L3656; hero icon-btn L2046; card-hover icon-btn L1806.
  State per-profile Set (`S.myListByProfile`, swapped in `setProfile` L1696–L1702;
  seeded L3567–L3569 — seed must not ship).
- Guest click → toast "Sign in to save titles to My List." + close overlay + go login.
- Toggle → toast "Added to My List" / "Removed from My List",
  `refreshInPlace()` L4780–L4786 (re-opens detail preserving overlay scroll,
  else re-renders preserving page scroll). Icon plus↔check, `.on` styling.
- My List page L2712–L2722: h1, sub "Saved for {profile} · syncs across web and app."
  (guest: "Sign in to keep your list on every device."),
  lib-tabs My List / Watch History (signed-in only, `.lib-tabs` pills L1270–L1272:
  padding `10px 18px` radius 99px, `.on` white/black), grid of cards,
  empty state "Your list is empty / Tap + on any title…" + Browse Titles → home.
- Nav entry points: top link + bottom-nav (mobile) + footer + profile menu
  L2110, L2123, L2173, L4061.

### 12.2 Like (`data-act="like"` L4517–L4520) and Remind (`data-act="remind"` L4521–L4525)

- Like surfaces: detail + card-hover icon-btns only (not hero).
  Per-profile Set `likesByProfile` L1697.
  Guest → toast "Sign in to like titles." + login.
  Like → toast "Thanks — we will recommend more like this."; unlike → silent.
  No count displayed anywhere; feeds personalization only. Refresh-in-place as above.
  Audit DB gap: no likes table exists in the audited schema (§25).
- Remind: upcoming/processing detail only.
  Guest → toast "Sign in and we will notify you the moment it lands." + login.
  Toggle toasts "We will notify you the moment it lands." / "Reminder removed".

### 12.3 Download popup

`openDownload(id)` L3729–L3760, CSS L382–L386; handler L4526–L4528.

- Entry: detail Download icon-btn only (ready titles, non-Kids).
- Guards L3730–L3732: not visible or not ready → toast
  "This title is not available for download.";
  signed-in Kids or `!t.downloadable` (flag default true L1556) → toast
  "Downloads are not available on the Kids profile." / "This title is streaming-only."
  Ordering quirk: a **guest** clicking a non-downloadable title gets the sign-in card
  (the downloadable check only applies when `S.user`).
- Replaces the detail overlay (closeOverlay first — Back returns nowhere;
  closing download lands on the page behind, detail is gone).
  Audit gap: closing download/share does not return to detail (share has an explicit
  Back to Title; download does not).
- Signed-in card: `.modal-card` (460px), h3 "Download",
  p "{title} · {dur}. Choose a quality — the download starts in your browser."
  Three `.dl-opt` rows L3743:
  **1080p** "Full HD · best quality" **1.4 GB**;
  **720p** "HD · balanced" **780 MB**;
  **480p** "Data saver" **390 MB** (sample sizes — production sizes must be real).
  `.dl-opt`: flex gap 14px, padding 15px, 1px `--line`, radius 12px,
  margin-bottom 11px; hover border `rgba(255,255,255,.45)` + `rgba(255,255,255,.04)`;
  brand-colored download icon; b 15.5px, span `--mut` 13px,
  `.sz` margin-left auto 800 13.5px muted nowrap.
  Click `data-act="dlgo" data-q` → close + toast
  "Download started in your browser · {q}"
  (guest/Kids re-check → toast "Downloads need a signed-in account.").
  No progress UI, no download list (Help text L2323 confirms: browser download,
  app keeps its own offline list).
- Guest card: h3 "Sign in to download",
  p "Guests can watch everything, but downloads need a signed-in account — on web
  and in the app.", full-width brand "Sign In" → login view;
  full-width ghost "Keep Watching as Guest" margin-top 10px → close.
- Download entitlement beyond "signed-in + downloadable flag + non-Kids"
  (e.g. premium-vs-signed-in gate) is **not decided in the audits** (§24).
  Playback prefs include a downloads toggle + download quality (§20.3).

### 12.4 Share (`openShare(id)` L3779–L3821, CSS L1339–L1359; handlers L4529–L4537)

- Entry: detail Share icon-btn (all statuses incl. upcoming/processing;
  hidden in Kids ready-state, and guard L3781: not visible or Kids → toast
  "This title is not available on this profile."). Replaces detail overlay.
- Card `.share-card`: `width:min(540px,calc(100vw - 32px))`, margin `7dvh auto`
  (≤520px padding 18px, margin-top 4dvh L1359), bg `#16161b`, border `--line`,
  radius 20px, padding 24px. h3 "Share this title" 21px/800 margin-right 34px;
  p "This is how your link will look when you share it." 14.5px muted.
- Preview card `.share-preview` border `rgba(255,255,255,.16)` radius 16px
  bg `#0d0d10`:
  `.share-media` 16/9 backdrop + shade
  `linear-gradient(180deg,rgba(0,0,0,.28),transparent 38%,transparent 62%,rgba(0,0,0,.55))`,
  SX mark 32×32 top 12px/right 14px;
  `.share-body` padding `16px 18px 18px`:
  site line "STREAMX · {SX ID}" 11px/900 ls .16em brand uppercase;
  h4 "{title} ({year})" Archivo 800 21px;
  meta 13.5px/600 muted gap `6px 12px` (upcoming: COMING chip + year;
  else ★rating, year, dur; + age chip, genres " · ",
  type label Movie/Series/Animation Movie/Animation Series L3764);
  synopsis 14px lh 1.6 2-line clamp;
  URL `#ff8ba0` 800 13.5px break-all, shown without `https://`.
- **Link contract (real, keep):**
  `https://mystreamx.site/title/{slug}-{sx-id-lowercase}` L3770
  (slug = title lowercased, non-alnum→`-`).
  Readonly input `#shareLinkInput` bg `#101014` border `#33333c` radius 10px
  padding `13px 14px` 13.5px muted; focus → white border/text + select-all L3819–L3820.
- Actions `.share-actions` flex gap 10px wrap; buttons flex 1 min-width 150px
  padding `13px 18px` 15px centered:
  brand "Copy Link" (`copyshare` → clipboard + toast
  "Share link copied — poster and details travel with it." L3771–L3775,
  toast even on clipboard failure — production should not claim success on failure)
  and ghost "Share…" (`nativeshare` →
  `navigator.share({title:"{title} ({year}) · StreamX",
  text:"{title} — {genres} · Watch on StreamX", url})`, fallback copy).
  Below: full-width ghost "Back to Title" margin-top 10px → re-opens detail.
- Adult detail/share/OG must stay suppressed server-side; audit Part 3 notes the
  preview share has no adult check visible in its scope — verify (§19/§24).

---

## 13. Player

`openPlayer` L4087–L4115, `playerHTML` L4116–L4180,
CSS L313–L359 + L808–L809, L1183–L1232.

### 13.1 Entry / guards / resume

- Entry: detail Play (ep 1), episode row (ep i), card-hover play-dot L1805,
  hero Play L2044, Continue-Watching wide card / history thumb (`data-ep` saved)
  L1826, L2739. Dispatcher `play` L4510.
- Guards L4089–L4093: not entered → login; not visible → toast;
  upcoming → toast "Coming {release} — tap Remind Me and we will notify you.";
  processing → toast "Still processing — ready in {timer} (approx.)."
  Closes overlay/search/panels.
- **No Resume/From-Start popup**: starts at the saved % for that profile
  (`savedPct`, position = dur×pct) L4099–L4104; drag the timeline to restart.
  Sample durations: series 2700s, movie 5400s L4097.
- Defaults from profile prefs L4105–L4110 (audio track match, subtitle,
  quality/Data Saver, speed, intro flag reset).
- If `adsActive()` → pre-roll first, else autoplay L4113–L4114.
  Next-episode also re-runs pre-roll L4300 (§17.6).

### 13.2 Chrome layout / sizes

- `#player` fixed inset 0 z 500 black flex column L314.
  `.player-stage` relative flex 1 overflow hidden; backdrop cover;
  playing = kenburns 40s scale 1→1.09 translateX −1.2% L317–L318
  (**preview stand-in for video** — real HLS/embed, ABR, signed URLs are production
  concerns outside this preview);
  vignette radial transparent 55% → `rgba(0,0,0,.55)` L319.
- Watermark SX 27×27, absolute top 78px right `clamp(16px,3.5vw,44px)`, opacity .92,
  drop-shadow, pointer-events none L808–L809 (both player types). Watermark B (§21).
- Top bar `.player-top` absolute, flex gap 16px,
  padding `20px clamp(16px,3.5vw,44px)`, gradient `rgba(0,0,0,.75)→transparent`,
  transition opacity .3s; back `.p-btn` (26px icon); title 19px/800 shadow;
  sub-line `#cfcfd6` 13.5px/600: series "Season {s} · Episode {ep}",
  movie "{year} · {genres}", + " · Partner player" if embed;
  quality chip.hd margin-left auto showing `qualityLabel()`
  (Auto·1080p / Data Saver·480p / raw) L4122.
- Center big-play 88×88 circle `rgba(0,0,0,.5)` 2px `rgba(255,255,255,.85)` blur 4px;
  hover scale 1.07 bg `rgba(255,45,85,.75)` L324–L325;
  while playing opacity 0 + pointer-events none, icon swaps play/pause L4266–L4267.
- Bottom `.player-bottom` absolute,
  padding `0 clamp(16px,3.5vw,44px) calc(16px + var(--bottombar))`,
  gradient `rgba(0,0,0,.85)→transparent`.
  Times row `.p-times` flex space-between 13px/800 `#e8e8ea` margin-bottom 2px:
  current left, `-remaining` `#cfcfd6` right L1186 (replaces old inline `.p-time`).
- Seek `.seek` height 22px flex center pointer; rail 4px `rgba(255,255,255,.3)`
  radius 99px; buffered `rgba(255,255,255,.45)` (sample 72% — must be real);
  fill + knob use `--tl` timeline color (default `#ff2d55`, pref-selectable)
  L1183–L1185; knob 15×15 scale 0 → 1 on seek hover L329–L332.
  Drag: pointerdown+move on window, position = x-ratio × dur,
  clears next-ep card if <90% L4315–L4330.
- Controls `.player-controls` flex gap 6px margin-top 4px
  (≤700px gap 0 final L1229; ≤700 earlier gap 1px).
  `.p-btn` 44×44 circle hover `rgba(255,255,255,.14)`
  (≤700px final 34×42 L1230; minimal template 38×38).
  Order L4162–L4176: play/pause · mute (hidden ≤700px via `.vol-btn` L341) ·
  DIALOGUE BOOST chip if pref (10px/900 `#0b0b0d` on `#ffc95c` radius 99px
  padding `3px 8px`) ·
  speed label button (Archivo 900 14px min-width 44px, hidden ≤700px `.hide-mobile-p`) ·
  title (margin-left auto, 800 15px, max-width 34vw ellipsis; hidden ≤700px) ·
  next-episode (series only) · audio · subtitles · quality · fit ·
  PiP (only if pref, hidden mobile) · fullscreen.
  **No ±10s buttons in chrome** (seek-by case exists L4740 but no button emits it;
  skipping is gesture/keyboard only).
- Templates via pref `playerTemplate` (Classic default):
  `tpl-glass` bottom/top become floating glass bars inset 14px radius 22px blur 18px
  L1214–L1217;
  `tpl-minimal` thinner gradient, p-btn 38px, rail 3px, top padding-top 12px
  L1218–L1221.
  Fit modes Fill/Contain/Stretch cycle on the fit button L4762–L4766
  (`data-fit` object-fit rules L1200–L1201), toast "Screen fit: {fit}".

### 13.3 Player menus

`playerMenu` L4391–L4421, CSS L343–L348 + L1202–L1213, L1252.

- One at a time (audio/sub/quality/speed), toggle on re-click,
  any outside click closes L4424–L4426, Escape closes menu before player.
- `.menu-pop` absolute bottom `calc(100% + 12px)` right 0,
  bg `rgba(16,16,20,.97)`, border `--line`, radius 13px, padding 10px,
  **min-width 252px** final (was 228px), max-height 62vh overflow auto,
  shadow `0 24px 60px rgba(0,0,0,.7)`, z 9;
  **≤700px becomes a fixed sheet** left/right 12px
  bottom `calc(104px + var(--bottombar))` max-height 52dvh L1252
  (supersedes 232px/right −8px L1230).
  H4 12px ls .14em muted uppercase margin `4px 10px 9px`.
  Item button flex gap 10px padding 10px radius 8px 14.5px/600,
  hover `rgba(255,255,255,.09)`; tick slot 18px brand "✓"; small right-aligned dim 700.
- **Audio**: Dialogue Boost row first (`.boost-row` amber-tinted border/radius 10px
  padding `11px 10px`; b 14.5px, span 12px muted; switch 52px) then tracks L4082:
  Original/Hindi/English "AAC 5.1 · High Quality",
  Bangla/Urdu/Arabic "AAC Stereo" (sample track list — production from real tracks).
  Pick → toast "Audio: {name} · {quality}", saved to prefs L4748–L4750.
  Boost toggle re-renders player keeping the audio menu open L4767–L4769.
- **Subtitles**: Off/Bangla/English/Hindi/Urdu/Arabic L4083 (sample list).
  Subtitle line `.subtitle-line` absolute left 50% translateX, bottom 13%, z 3,
  bg `rgba(0,0,0,.72)`, padding `5px 16px`, radius 6px,
  `clamp(15px,2vw,21px)`/700, max-width 88vw, pointer-events none;
  shows only while playing and sub≠Off, sample line rotates every 6s L4253–L4257;
  size/style/bg from prefs via `subPreviewStyle()` L4160.
- **Quality**: header "Quality · now {label}";
  Auto "Up to 1080p", Data Saver "360p–480p", 480p SD, 720p HD, 1080p Full HD,
  4K Ultra HD L4084. Pick saves pref + dataSaver flag, toast "Quality: {label}".
- **Speed**: 0.5/0.75/1(Normal)/1.25/1.5/2 L4415 + tip text 12px muted
  "Tip: press & hold the video for 2x — drag right for up to 5x, left to slow down."
  Pick updates speed button label, toast "Speed: {x}".
- Mute toggles icon/aria + toast "Muted"/"Sound on" L4758–L4761.
  PiP button → toast only in preview L4626.
  Fullscreen requests on `#player`, exits if already fullscreen, failure toast
  L4770–L4775.

### 13.4 Gestures / keyboard

`bindPlayerGestures` L4331–L4386; keys L4804–L4808. Custom player only
(embed: no gestures).

- Tap center (<40%..60% width = center) → play/pause after 270ms single-tap delay;
  tap side → toggle `.controls-hidden` (top/bottom opacity 0 + pointer-events none
  L1199).
- Double-tap same side <320ms → ∓ skipSecs (pref, default 10s L4086) + ripple
  overlay 38% width radial white .20, Archivo 900 19px "−10s"/"+10s",
  .55s animation L1193–L1198.
- Press-hold 350ms → 2x with speed badge (top 16% center, Archivo 900 22px pill
  `rgba(8,8,11,.78)` blur 8px padding `10px 22px`);
  drag horizontally adjusts 1x–5x in 0.5 steps (`2+dx/90`) L4362–L4364;
  release restores.
- Buttons/bottom/top/menus/ad/next-ep excluded from gestures.
- Keyboard: Space play/pause, ←/→ ∓skipSecs.

### 13.5 Skip Intro / Next Episode

- Skip Intro button `.skip-intro` absolute right `clamp(16px,3.5vw,44px)`
  bottom 128px z 6, `rgba(0,0,0,.55)` 1.5px `rgba(255,255,255,.75)` border, 800,
  padding `11px 20px`, radius 6px, blur 4px; hover white/black L349–L350.
  Visible only series, playing, **4s < pos < 75s**, pref not Auto/Off L4250–L4252;
  Auto pref jumps to 78s + toast "Intro skipped automatically" once;
  manual click → pos 78 + toast "Intro skipped" L4741.
  Audit notes: the Skip Intro setting exists while the owner decision is still
  pending — keep it behind the marker-field decision (§24). Preview timings
  (4–75s window, jump to 78s) are sample values, not real intro markers.
- Next-ep card `.next-ep` absolute right clamp bottom 118px z 6
  width `min(330px,84vw)`, bg `rgba(14,14,18,.94)`, border `--line`, radius 14px,
  padding 16px, `rise .35s`;
  eyebrow 11px/800 ls .1em muted ("NEXT EPISODE IN 10" counting, or "NEXT EPISODE"),
  title 16.5px "E{n+1} · {name}", synopsis 13px muted lh 1.5,
  buttons Play Now (btn-play `10px 16px` 14px) / Cancel (btn-glass) gap 9px L351–L356.
  Trigger: pct>92% or end, series with a ready next episode only
  (at last ready episode: no card; manual next → toast
  "You are all caught up. New episodes land here first.") L4273–L4302.
  Autoplay-next pref: 10s countdown then `nextEpisode()`; Cancel clears timer+card.
  Next episode resets pos/intro/mid-rolls, re-renders chrome, pre-roll if ads,
  toast "Now playing Episode {n}".
- Tick 250ms, pos += speed/4 L4228–L4237.
- Close (back button top or embed bottom, Escape): clears timers,
  saves history if pos>10s and signed-in profile (pct + episode;
  ≥95% = finished/history-only semantics in `upsertHistory`),
  removes player, restores scroll, re-renders if on home/watch-history L4303–L4314.

### 13.6 Embed / partner variant

- `embedOf`: has OTT and `views%3===0` sample rule L4085 — **the selection rule is
  sample data**; production embed-vs-HLS comes from the title's real source.
- `.embed-frame` absolute inset `64px clamp(14px,4vw,64px) 84px`
  (≤700px `58px 10px 78px`) radius 18px border `rgba(255,255,255,.22)` black;
  note pill bottom-left `rgba(8,8,11,.72)` radius 99px padding `7px 14px`
  12.5px/800 — "Starts after the ad" → "Playing" after pre-roll L4129, L4223–L4225.
- Chrome reduced: top bar + watermark + bottom bar with back, title, fullscreen only —
  **no seek/play/menus/subtitles/gestures** L4125–L4142.
  Sub-line gains " · Partner player" (§13.2).
- Embed gets **one pre-roll only, never mid/end ads** L4193–L4195, L4231 (§17.6).

### 13.7 Per-profile playback preference defaults (sample state)

Prefs defaults L1684–L1687, all per-profile:
autoplayNext true, skipIntro "Manual (show button)", subtitle English,
subSize Medium, subStyle White, subBg Semi-transparent, audio Original,
quality Auto, dataSaver false, speed 1x, pip true, skipSec "10 seconds",
tlColor `#ff2d55`, playerTemplate Classic, dialogueBoost false.
Settings surface for these is §20.3. Audit DB gap: no profile-prefs storage exists
in the audited schema (§25).

---

## 14. Search and Request Title

### 14.1 Search

`openSearch()` L3848–L3938, CSS L361–L365, L1292–L1308, L1391, L1426.

- Entry: nav search icon-btn (42px, icon 21) L2111; Kids nav same L2094.
  Dispatcher `search`/`closesearch` L4558–L4559.
  Guard: not entered → login. Closes panels; removes any existing `#searchView`
  (singleton).
- Container `#searchView`: fixed inset 0, **z 280**, bg final `#060607`
  (L1391 overrides `rgba(6,6,7,.97)` L361), overflow-y auto,
  padding `26px var(--pad) 70px` (≤900px `18px 14px 60px` L1426), `rise .3s`.
  Close-x static top-right (flex-end row) L3861.
- `.search-box`: flex gap 14px, max-width **860px**, margin `26px auto 8px`,
  bg `#16161b`, 1.5px `#33333c`, radius 14px, padding `6px 8px 6px 20px`;
  focus-within border white.
  Input flex 1, transparent, `clamp(17px,2.4vw,22px)`/600, padding `12px 0`,
  placeholder "Titles, genres, Bangla natok, OTT…", type=search.
  Hint `.search-hint` max-width 860px margin `12px auto 30px` `--dim` 13.5px
  "Search by title, genre, language or StreamX ID." — hidden once query/filter
  active L3907.
- Filters `.search-filters` max-width 1060px margin `20px auto 2px` grid gap 11px;
  rows Type / Genre / Year / Language;
  `.sf-label` width final **92px** (L1392; was 78px) 12px/900 ls .08em uppercase
  `--dim` padding-top 8px (≤620px full width L1308);
  chips gap 7px, `.sf-chip` padding `8px 14px` radius 99px
  border `rgba(255,255,255,.2)` bg `rgba(255,255,255,.05)` muted 800 13.5px;
  `.on` white bg black text.
  Options: Type All/Movies/Series/Animation;
  Genre All Genres + genres present in pool;
  Year All Years + years desc;
  Language All Languages + `langOf` set sorted L3854–L3856, L3880–L3885.
  Local state `F={type,genre,year,lang}` resets every open;
  chip/clear clicks are locally bound with `stopPropagation` L3927–L3934 (not data-act).
- Bar `.sf-bar` max-width 1060px margin `18px auto 22px` flex gap 12px:
  `.search-count` muted 700 14px (b white);
  `.sf-clear` margin-left auto padding `8px 15px` radius 99px
  border `rgba(255,45,85,.6)` color `#ff8ba0` 800 13.5px, disabled opacity .35 —
  enabled iff query or any filter; clear resets filters+input, refocuses.
- Results `#searchResults` max-width 1180px centered; `.grid` of standard cards
  (click → detail, which closes search L4508).
  Matching L3889–L3904: filters ANDed; query split on whitespace, **every** word
  must substring-match haystack = title + SX ID + genres + OTT + industry
  (hyphen→space) + "{dub} dub" + type + year + languages, lowercased;
  sort views desc.
  Pool excludes adult always L3851; Kids pool = kids titles only.
  Upcoming/processing titles **are** searchable (no status filter).
  SX ID search is therefore part of the contract.
- Empty query + no filters: count "**{pool}** titles · trending searches",
  h2 "Trending Searches" 20px/800, grid of 12 ready titles
  (`rowItems(ready,12)`) L3908–L3913.
- With query/filters: count "**{n}** result(s) for “{q}” · {active filter labels}".
- No results: `.empty` (padding `80px 20px` center muted; h2 Archivo 28px white
  L403–L404):
  - Query: h2 `No results for “{q}”`,
    p "This title is not on StreamX yet. Send a request and our team will review it.",
    brand **Request Title** button
    `data-act="request" data-q="{trimmed query}"
    data-type="{Movie|Series|Animation from Type filter, else ''}"`
    (omitted in Kids) + ghost Clear Filters.
  - Filter-only: h2 "No titles match these filters",
    p "Try a different year, genre or language — or clear the filters to see
    everything.", Clear Filters only L3919–L3924.
- Live re-run on every `input` event L3935; input autofocused L3937.
  No debounce, no recent-search history, no voice search in the preview.
  (Production debounce/history are not specified by the audits.)

### 14.2 Request Title popup — direct popup contract

`openRequestTitle(prefill)` L3300–L3388, CSS L1470–L1497.
This section is a **contract**: production must match the wiring exactly in effect,
whatever the framework equivalent is.

#### 14.2.1 Wiring (verified in source)

1. **Every trigger is a plain button with `data-act="request"`**:
   - footer Support column L2182;
   - My Requests page (guest card L2998, signed-in L3010);
   - search no-results L3922 (adds `data-q`, `data-type`);
   - success-state "Request Another Title" L3379.
   There is **no** href, no route change, no search-box involvement
   (comment L1470, L3297–L3299, L4560–L4563:
   "direct, never via search/filter, title never goes into the search box").
   **Requirement: Request Title opens the request popup directly. It must never
   route via search, a filter, or the search box, and the requested title must
   never be written into the search box.**
2. The **single delegated dispatcher** case L4560–L4563:
   `openRequestTitle({title:el.dataset.q||"", type:el.dataset.type||""})`.
   Diagnostic consequence recorded by the audit: a production failure where "the
   form does not open" means one of —
   trigger missing `data-act="request"` (or its framework-equivalent handler);
   the delegated/global handler not bound, or a parent `stopPropagation`/overlay
   intercepting the click;
   or `openRequestTitle` early-returning (see guards) / throwing before append.
   In the preview nothing else can swallow it: chips inside the form use a **local**
   listener on the overlay element L3332–L3341, and the form submit is locally bound
   L3355 — neither depends on the global dispatcher except the close/nav/
   request-another buttons inside.
3. Guards L3302–L3304:
   - `!S.entered` → silently goes to login view (form never opens — by design
     pre-entry);
   - Kids profile → toast "Title requests are not available on the Kids profile."
     and no form;
   - Guest (entered, no user) **can** open and submit.
   Then `closePanels(); closeSearch(); closeOverlay();` — the form replaces
   search/detail.
4. Build: creates `div.overlay#overlay`,
   innerHTML = `.modal-card.req-card[role=dialog][aria-modal=true]`,
   appends to body, adds `no-scroll`, focuses the title input and puts the caret at
   the end of the prefill L3385–L3387.
   Backdrop click closes; close-x `data-act="close"`.

#### 14.2.2 Card / fields (exact)

- `.req-card` width `min(520px,calc(100vw - 32px))`, margin `7dvh auto`
  (≤560px `4dvh auto`, padding `22px 18px` L1493–L1496);
  inherits modal-card bg/radius/padding;
  h3 "Request Title" margin-right 36px;
  p "Missing something on StreamX? Tell us what to add — our team reviews every request."
- Form `#reqForm[novalidate]`, fields `.req-field` margin-bottom 16px;
  label 12.5px/800 `--mut` margin-bottom 7px,
  optional marker `<i>(optional)</i>` dim 600:
  1. **Title** (required) `#reqTitle` text, autocomplete off,
     placeholder "Movie, series or animation name", prefilled from search query.
  2. **Type** chip radiogroup: Movie / Series / Animation;
     default from prefill if valid else **Movie** L3305.
  3. **Release year** (optional) `#reqYear` number, inputmode numeric,
     min 1900 max 2035, placeholder "e.g. 2025".
  4. **Quality you want** chip radiogroup: 480p / 720p / **1080p (default)** / 4K L3306.
  5. **Your opinion** (optional) `#reqOpinion` textarea
     placeholder "Language, dub or subtitle you want — or anything else about this title".
- Inputs L1476–L1479: width 100%, bg `rgba(22,22,27,.85)`, 1px `#33333c`,
  radius 10px, padding `13px 14px`, 15.5px, focus border white,
  `.err` border `--brand`; textarea min-height 84px lh 1.55 resize vertical.
- Chips `.req-chips` flex wrap gap 8px; button padding `10px 17px`
  (≤560px `9px 14px` 13.5px) radius 99px border `rgba(255,255,255,.24)`
  bg `rgba(255,255,255,.05)` muted 800 14px; `.on` white bg black text;
  `role=radio` + `aria-checked` toggled in the local handler;
  type=button (never submits).
- Error `<p class="req-error" role="alert">` hidden by default;
  `.show` block, `#ff8ba0` 13.5px/700 lh 1.5 margin `-4px 0 14px` L1484–L1485.
- Submit: full-width brand "Send Request" (`.btn` 16px, width 100% centered inline).

#### 14.2.3 Validation

L3355–L3363:

- Title trim empty → error "Please enter the title you want us to add." + `.err` + focus.
- Year present but not `^\d{4}$` or outside 1900–2035 →
  "Please enter a valid release year, for example 2025."
- Typing in title/year clears its `.err` and hides the error L3351–L3354.
- Opinion unvalidated, no length caps anywhere in the preview.

#### 14.2.4 Success state

Same card innerHTML swapped, overlay scrollTop=0,
toast `Request sent for “{title}” — our team will review it.`:

- `.req-success` centered; 66×66 green circle check
  (bg `rgba(47,208,140,.15)`, 1.5px `rgba(47,208,140,.6)`, icon 30px);
  h3 "Request sent";
  p signed-in "“{title}” is with our team. We will notify you when it is added or
  rejected — track it in My Requests." /
  guest "…Sign in to track it in My Requests and get notified when it is added.";
  summary chips (type, year if given, quality chip.hd, `PENDING` chip.soon)
  gap 7px centered;
  actions grid gap 10px full-width buttons:
  brand "View My Requests" → `nav acct-requests` (signed-in) or
  "Sign In to Track" → login (guest);
  ghost "Request Another Title" (`data-act="request"`, reopens a fresh form);
  ghost "Done" (close).

#### 14.2.5 Data written / My Requests rendering

- Preview writes (in-memory only): unshift
  `{title,type,year|null,quality,opinion|null,status:"Pending",when:"Just now",
  note:"In review. We will notify you when it is added or rejected."}`
  into `S.requests` L3364–L3366. Production must persist via API (§25).
- My Requests page L2994–L3012 renders title, "type · year · quality", note,
  quoted opinion, status chip, when; guest sees sign-in body + request card.
  Seeded requests (Added/Pending/Rejected) are demo data (§23).
  Audit DB mapping note: DB request statuses pending/dismissed/fulfilled/in_library
  vs preview Added/Pending/Rejected — map dismissed→Rejected, fulfilled→Added in API.
- Top-nav My Requests pill (§3.3) goes to the **acct-requests page, not the form**.
  Form triggers are footer / My-Requests-page / search-empty only.
  Help FAQ L2324 describes exactly this flow and must stay consistent.

---

## 15. Notifications

Panel L3945–L4044, CSS L366–L373 + final L728–L749; settings L2973–L2993.

### 15.1 Panel

- Entry: nav bell icon-btn L2114 with 8px brand dot (top 7 right 8, 2px black
  border L137) iff `unreadCount()>0`;
  also Account→Notifications "Open Notifications" button L2990.
  Kids nav has **no bell** L2090–L2107.
- Toggle: `openNotif` L4026–L4044 — if already open, closes (was-flag);
  closes other panels first.
- Panel `.panel` L366: fixed top 76px right `var(--pad)`, z 320,
  width `min(380px,calc(100vw - 32px))`, bg `#141419`, border `--line`, radius 16px,
  shadow `0 30px 80px rgba(0,0,0,.75)`, `rise .25s`.
  Final overrides: `.notif-panel` flex column width `min(410px,calc(100vw - 24px))`,
  max-height `calc(100dvh - 104px)` L728;
  ≤820px panel top 72px, left/right 12px width auto L1373,
  notif max-height `calc(100dvh - 176px)` L729.
  Click outside panel/nav closes L4429; Escape closes.
- Header `.notif-head` flex gap 10px padding `15px 18px 13px` bottom border:
  h3 "Notifications" 16.5px/800;
  unread count pill brand bg white 11px/900 padding `3px 8px` radius 99px
  (hidden at 0);
  "Mark all read" margin-left auto `#54b9c5` 800 13px padding `7px 4px`,
  hover underline (hidden at 0 unread).
- List `.notif-list` flex 1 overflow-y auto, thin scrollbar 6px thumb `#34343e`.
  Item `.notif-item` flex gap 12px padding `14px 16px`,
  bottom border `rgba(255,255,255,.05)`, hover `rgba(255,255,255,.04)`;
  read = opacity .66.
  Unread dot 9×9 brand, margin-top 6px, ring `0 0 0 3px rgba(255,45,85,.18)` L746.
  Thumb 74px 16/9 radius 7px.
  Main button flex 1 left: msg 14px/700 lh 1.4;
  age `--dim` 12.5px margin-top 3px ("Just now"/"N hours ago"/days/weeks/months
  L3973–L3981);
  read note `#8f8f9a` 11.5px/700 "Read · auto-removes in N day(s)".
  Unread items get a "Mark read" button `#54b9c5` 12px/800 padding `7px 8px`
  radius 8px border `rgba(84,185,197,.35)` L747–L748.
- Footer `.notif-foot` padding `11px 18px` top border, dim 12px/700 center:
  "Showing {shown} of {total}".

### 15.2 Behaviour / filtering

- Initial 40 shown (`S.notifShown=40`), infinite scroll +40 when within 240px of
  the bottom L4038–L4043, scroll preserved on re-render.
- Sample seed = 1000 items L3945–L3972 (types newEpisodes/requests/comments/
  newTitles/premium/announcements) — **demo data, must not ship**.
- Filtering `visibleNotifications` L3982–L3990:
  - title must be visible (§0.4);
  - **guest sees only newTitles + newEpisodes**;
  - signed-in respects `notifPrefs` master + per-type (defaults all true L1633) —
    see the contradiction flag in §15.3.
- Item click `notifopen` → mark read (removeIn=3), close panels+search, open detail
  L4617.
- `notifread` → mark + toast "Marked read — auto-removes in 3 days.";
  `notifreadall` → all read + toast "All marked read — they auto-remove in 3 days."
  L4613–L4616.
  **Contract: unread notifications stay; after mark-read they auto-remove 3 days later.**
- Empty state: "No notifications. Turn types on in Account → Notifications."
  14px muted padding `34px 22px`.

### 15.3 Notification settings — contradiction to resolve before build

Settings page L2973–L2993: master "All notifications" + toggles
New titles / New episodes / Request updates / Comment updates / Premium & coins /
Announcements (descriptions in source);
sub-toggles disabled at opacity .35 when master off;
note card "Unread notifications stay here. After you mark one read, it is removed
3 days later."

**Contradiction flagged by audit Part 3:** the locked rule recorded there says
notifications are fully automatic and opt-out/quiet/per-type no longer block;
the preview ships per-type opt-outs and Privacy/Help promise them (P:2247, 2253).
**Owner must re-confirm which wins before build (§24).**
This PRD does not resolve it. The panel behaviour in §15.1–15.2 is required either
way; whether per-type prefs gate delivery depends on that decision.
Audit DB gap: no notification-prefs storage, no `remove_at`/read-removal, no
link/title ref, no audience (guest new-arrivals), type is free text (§25).

---

## 16. Announcements (rotating area)

L2539–L2608, CSS L849–L867 + L1169, L1244–L1246; placement L2657, L2673.

### 16.1 Placement / geometry

- Placement: directly under hero on **Home and catalog pages
  (Movies/Series/Animation)** only — `heroHTML + announceHTML() + rows/grid`.
  Not on OTT/My List/account/detail/search. Kids: returns "" L2581.
- `.announce` margin `14px var(--pad) 22px` (≤820px `12px 12px 18px`).
  Slides stacked via grid `1/1`;
  `.ann-slide` flex gap 14px wrap align center, padding `15px 54px 15px 18px`
  (≤820px `14px 46px 14px 15px`, min-height 104px; ≤430px padding-right 44px),
  radius 17px, min-height 86px,
  bg `linear-gradient(120deg,rgba(255,201,92,.13),rgba(255,45,85,.09) 60%,
  rgba(255,255,255,.04))`, border `rgba(255,201,92,.30)`, blur 14px;
  inactive opacity 0/visibility hidden/translateY(6px), transition .45s.
- Tag `.ann-tag` block 10px/900 ls .16em `#ffc95c` margin-bottom 3px;
  b 15px; span muted 13.5px lh 1.5; spacer flex 1;
  CTA `.ann-btn` padding `10px 18px` 14px.
  Coin pill (plan slide): gold bg `rgba(255,201,92,.15)`, border .45,
  color forced `#ffc95c` inline on dark, 14px/900, radius 99 (L527).
- Dismiss `.ann-x` absolute top/right 10px 34×34 circle muted,
  hover white/`rgba(255,255,255,.1)`.
  Dismissed keys persist in state for the session (`annDismissed`);
  dismissing `popup` also clears popupInAnnounce (L4701–L4704).
  All dismissed → rotator disappears. 0 slides → returns "" (handled, L2583).
- Dots `.ann-dots` gap 6px center margin-top 9px; button 22×4px radius 99px
  `rgba(255,255,255,.25)`, `.on` = `var(--grad)` (background-image on the dot).
- Rotation: auto-advance **5200ms** L2603, pause on mouseenter/focusin,
  resume on leave/focusout; dot click `anndot` jumps + restarts timer L4694;
  dismiss `annclose` records key in `S.annDismissed`, resets index 0,
  re-renders keeping scroll L4695–L4699.
  Dismissals reset on sign-in/guest-entry L3532, L4446.
  Timer cleared on every render (L3483).

### 16.2 Slide inventory, in order (`announceSlides` L2539–L2579)

Each slide has a key:

1. `popup` (only after the floating popup was closed, §17.4):
   guest tag SIGN-IN REMINDER "Enjoying StreamX?" + Sign In → login;
   free user tag AD · FREE PLAN "Watch without ads" + Subscribe → premium.
2. `plan` (always):
   guest ≤day3 tag GUEST "Day {n} of 3 ad-free" + Sign In;
   guest day4+ "Ad-free days finished" + Sign In;
   premium tag PREMIUM "Premium · Ad-free … ends {date}" + coin pill +
   ghost Premium → premium;
   free tag FREE PLAN "Free plan · Ads on" + coin pill + Subscribe → premium.
3. `news`: tag ANNOUNCEMENT "New episodes land here first"
   + ghost Browse Series → series.
   Full copy (audit Part 1): "ANNOUNCEMENT / New episodes land here first /
   Ready episodes publish now, the rest are added as they arrive…" + Browse Series.
4. `ad0`,`ad1` (only `adsActive()`): `.ann-ad` variant bg amber-tinted,
   border final `1.5px rgba(255,178,36,.65)` + inset ring L1244;
   tag AD (amber), sample creatives "Weekend offer" / "New season, new phone",
   ghost CTA "Remove Ads — Subscribe" → premium.
   Comment L2568/L2572: one slide per admin-placed leaderboard ad, as many as
   admin places.
   (`.ann-ad .ad-size` dashed size badge style exists L1245 but is not emitted by
   current JS. `.leaderboard-ad` standalone 728px style L1171–L1177 is not used by
   final announce markup — ads live inside announce.)
5. `banner`: `.ann-banner` blue gradient
   `linear-gradient(115deg,rgba(55,174,226,.28),rgba(30,150,200,.14) 55%,
   rgba(255,45,85,.12))` border `rgba(55,174,226,.45)`,
   tag STREAMX ON TELEGRAM `#8fd8f7`,
   CTA anchor `.ann-tg` Telegram gradient → `https://t.me/MyStreamX02`
   target _blank rel noopener.

- All internal CTAs are `data-act="nav" data-view="login|premium|series"`
  (dispatcher L4435: closes overlay/search/panels, entry guard, sets view,
  resets grid).
- Announcement copy in the preview is sample/house copy; production announcements
  must be admin-driven (audit API gap: announcements CRUD exists admin-side only;
  no public `GET /v1/announcements`, §25).
  Audit DB gap: announcements have no audience (guest/free/premium), order, or
  slide kind in the audited schema (§25).
- Not ads: plan/news/Telegram slides and the guest sign-in reminder are house
  content, not gated by `adsActive()` except as noted.

---

## 17. Ads — gate and every placement

### 17.1 The gate `adsActive()` (L2531–L2536)

```
Kids profile            → never
Premium active          → never   (plan==="premium" && premiumUntilTs>now,
                                   including coin ad-free days)
Guest                   → only when guestDay > 3
Signed-in free          → always
```

This single gate drives announcement ad slides, detail leaderboard ads, and player
pre/mid-roll. The floating rewarded popup has its own conditions (§17.4).
**Requirement: one gate, evaluated consistently everywhere; no placement invents
its own premium/guest/Kids logic.**

### 17.2 Announcement-area leaderboard slides

See §16.2 slide 4 (Home + catalog, under hero, rotating). Only when `adsActive()`.

### 17.3 Detail leaderboard ads

`leaderboardAdHTML(n)` L3622–L3634, CSS L1170–L1177+L1246.

- Two slots inside detail body: after Cast (n=0) L3698 and after Screenshots (n=1)
  L3708 — never above the fold/meta, bracketing screenshots, before
  More Like This/Comments (§11.2).
- `.leaderboard-ad`: margin `30px auto 4px`, **max-width 728px, min-height 90px**
  (≤620px 104px, padding `14px 16px`), radius 14px,
  border final `1.5px rgba(255,178,36,.6)` + inset ring,
  bg `linear-gradient(115deg,rgba(255,178,36,.18),rgba(255,45,85,.12) 60%,
  rgba(255,255,255,.04))`, flex gap 16px padding `16px 20px` wrap.
- Content: `.ad-label` "AD" (10px/900 ls .16em amber L500), b 16px,
  span muted 13px lh 1.5, spacer, ghost ann-btn "Remove Ads — Subscribe" → premium.
  Creatives cycle the same two samples by `n%2` — sample creatives must not ship.
- Returns "" when ads inactive (no empty slot).

### 17.4 Floating popup card

`popupHTML` L2609–L2634, CSS L494–L500, L868–L872; timer L2635–L2646.

- Placement: appended after footer on **Home only** L2657 (not catalog).
  `.popup-card` fixed left `clamp(12px,3vw,44px)`,
  bottom `calc(24px + var(--bottombar))`
  (≤820px bottom 98px padding 16px; ≤430px left/right 12px width auto),
  z 260, width `min(360px,calc(100vw - 24px))`, bg `rgba(18,18,23,.94)`,
  border `rgba(255,255,255,.18)`, radius 18px, padding 19px, blur 16px, `rise .35s`;
  h3 17px/800 margin-right 28px; p muted 13.5px lh 1.55;
  close `.x` 34×34 top/right 10px; buttons padding `10px 17px` 14px.
  Hidden while overlay/search/player open L1390.
- **Guest variant** (guest, day>3, not dismissed): "Enjoying StreamX?" + copy +
  brand Sign In → login + glass Keep Watching (`closepopup`). §6.3.
- **Free-user rewarded variant** (signed-in, not premium, not dismissed,
  `now>=nextRewardedAt`): label "REWARDED AD · FREE PLAN",
  h3 "Watch one ad, earn 20 coins", copy, brand "Watch Ad · +20" (`rewarded`),
  ghost Subscribe → premium, amber timer text "Close in 5" counting 5→0 each 1s;
  **close X disabled (opacity .35) until the timer ends**, then label
  "You can close this ad now" L2635–L2646.
  Shows only if signed-in, not premium, not dismissed, `nextRewardedAt` passed
  (~hourly).
- Close behaviour `closepopup` L4578–L4582:
  free user → dismissed + `nextRewardedAt = now+1h`;
  guest → dismissed;
  **both** set `popupInAnnounce=true`, announcement index 0, un-dismiss the `popup`
  slide, toast "Kept in the announcement area above the rows." —
  closing the floater moves it into the rotating announcement area (§16.2 slide 1),
  it does not vanish.

### 17.5 Rewarded ad modal

`openRewardedAd` L3459–L3480; claim L4675–L4678.

- From popup "Watch Ad" (also Coins page `rewarded` L4674; guest → login).
- `.modal-card` centered text: label REWARDED AD, h3 "Your ad is playing",
  p "Reward unlocks when the timer ends — this ad cannot be skipped or closed early.",
  countdown Archivo 900 44px from 5,
  `.ad-progress` 8px track `rgba(255,255,255,.14)`
  fill `linear-gradient(90deg,#ffc95c,#ff5c3d)` width transition .9s linear;
  claim button full-width brand disabled "Reward in N…" →
  at 0 "Done" + enabled "Claim +20 Coins".
- **No close X** (backdrop click still closes via the overlay listener —
  preview quirk; production must not let a backdrop click defeat an unskippable
  rewarded ad, nor pay without verified completion).
- Claim: +20 coins, `nextRewardedAt=now+1h`, coin-history entry, close,
  toast "+20 coins — balance {n}."; Kids/guest claim blocked.
- Audit gaps: no daily rewarded cap shown/enforced in the preview UI
  (audited SPEC: daily cap + anti-fraud; audited DB seed max 20/day — economics
  pending §18.4), no rewarded-provider failure/no-fill state,
  hourly `nextRewardedAt` set but **never enforced** on the Coins-page Watch Ad button.
  The 5s timer paying coins is a fake-success behaviour (§23) — production reward
  requires verified provider completion.

### 17.6 Player pre-roll / mid-roll

`showPlayerAd` L4189–L4218, CSS L559–L563, L871–L872, L1247–L1248.

- `.ad-overlay` absolute inset 0 z 8 grid center padding 20px,
  radial amber glow + `rgba(5,5,8,.88)` blur 6px L559.
  `.ad-card` width `min(520px,100%)` center, bg `rgba(18,18,23,.94)`,
  border `rgba(255,201,92,.4)`, radius 22px, padding `34px 28px`;
  label "AD · PRE-ROLL/MID-ROLL"; h3 Archivo 900 29px sample "Weekend offer";
  p muted 14.5px lh 1.6; progress bar (§17.5 style) margin-bottom 20px;
  buttons gap 11px centered wrap: skip/countdown + brand "Subscribe" (crown icon)
  → closes player, goes premium L4690.
- Timing L4196–L4217:
  **pre-roll total 12s, skip enabled at 5s** ("Skip in N" disabled glass → "Skip Ad");
  **mid-roll total 5s, non-skippable** ("Back in N" amber timer, auto-resume).
  End/skip → clear slot, resume play.
- Mid-roll points `MID_ROLL_POINTS=[1/3,2/3]` L4076
  (comment: count/timing admin-set; preview shows two),
  custom player only, fires when crossing a point within a +30s window,
  once each per episode L4231–L4233.
- Embed/partner variant gets **one pre-roll only, never mid/end ads**
  L4193–L4195, L4231 (§13.6).
- Next-episode playback re-runs pre-roll when ads are active (§13.1).
- Playback prefs include "popup-ads-in-player permanently OFF/disabled"
  (P:2920–2921) — there is no user setting that enables popup ads in the player.

---

## 18. Premium / Coin / Referral / Subscribe

### 18.1 Subscribe page

P:3153–3222 `premiumHTML`, checkout P:3089–3119, pay handlers P:4715–4744.

Present in preview:

- Netflix-style Free vs Premium radio cards (P:3165–3182).
- Comparison table (popup/pre/mid-roll ads, profiles 3+Kids vs 5+Kids, downloads,
  coins, billing — P:3183–3195).
- Plan status pill incl. guest day count (P:3061–3065, 3159).
- "How payment works" 3 steps + method tiles (P:3207–3217).
- Subscription history embedded (P:3218–3221).
- Extend state when active (P:3199–3205: "Extension opens soon… after the test" —
  **demo copy, must not ship**).

Requirements / gaps:

- Price is honestly absent in the preview: "Monthly · price announced at launch"
  (P:3177, 3107) — correct while the owner hasn't set a price.
  **Production must render the admin price and disable Subscribe when price is
  null/0 or not on sale** (audited DB guard comment; preview has no such guard
  because price doesn't exist in the preview).
  A premium price-not-set / not-on-sale empty state is required (§22).
- Only **monthly** is sold in the preview; the audited DB seeds monthly + yearly.
  Decide: yearly card in UI or drop the yearly plan (§24).
- Premium = ad-free + auto-expire, **no auto-renew** (copy consistent
  P:2214, 2319, 2290).
- `activatePremium` stacks from current expiry (P:3066–3070) — but the UI blocks
  extending while active (P:4708). Contradiction to resolve (§24).
- Coin ad-free days set `plan:"premium"` for ads-off but do not touch the
  subscription expiry, so profiles don't unlock (P:4668–4670) — correct separation,
  keep it (§5.5, §18.2).

### 18.2 Checkout / payment

- Checkout modal: 5 methods — bKash, Nagad, Mobile Banking (Rocket/Upay),
  Debit/Credit Card, Online Payment (P:3056–3060) — vs the audited DB
  `payments.method` CHECK only `bkash|nagad|card` and settings seed card:false.
  **The preview promises methods the schema/settings reject.** Decide the real
  method set before build (§24); a payment-method-unavailable state is required (§22).
- **Card number/expiry/CVC inputs in StreamX's own modal (P:3094–3100) must never
  ship** — card entry must be gateway-hosted/redirect (PCI).
  The QR box is a fake CSS square (P:3104) — must not ship.
- Payment states are well modelled in the preview and are the contract:
  - pending → verified → auto-activate +30d (P:4722–4729);
  - pending-unverified "reserved, not lost, re-checking, activated or refunded"
    + Re-check button (P:3079–3086, 4737–4744).
    **Money taken but not detected = pending re-check, never pay again.**
  - payfail demo link "Paid, but Premium is not active yet?" (P:3114) —
    demo affordance; production needs the real equivalent path or none.
- Order/txn IDs are `Math.random` client-side in the preview (P:4717–4719) —
  **production order must be created server-side before money moves**,
  webhook-verified, idempotent, never double-charge.
  `setTimeout` payment verification (P:4722–4744) is fake-success (§23).
- Audit DB gaps: no order id, no idempotency key, no provider/gateway ref,
  payment status lacks pending/failed/refunded, txn_id not unique (§25).

### 18.3 Coins

P:3223–3300 `coinsHTML`, handlers P:4655–4678, 4698–4714.

Present in preview:

- Wallet balance + progress to next pack + coin-days-left (P:3232–3241).
- Earn tasks:
  - rewarded ad +20 (5s unskippable modal §17.5, claim P:4673–4676,
    hourly `nextRewardedAt` set but never enforced on the Watch Ad button);
  - daily check-in +10 once/day flag (P:4700–4705, resets on reload in preview);
  - sign-in bonus +50 once (P:3251–3255);
  - referral +200 "most coins" (P:3256–3260).
- Redeem packs **1d/100, 2d/180, 3d/250, 7d/500** (P:3028) with MAXIMUM badge,
  insufficient-balance disabled state, hard cap: redeem rejected if total coin
  ad-free would exceed **7 days from now** (P:4660–4664) — matches the locked
  max-7 rule.
- Guest sees wallet 0 + disabled tasks (good), but the referral Copy Link button is
  still enabled for guest → bounces to login (P:3259, 4679).
- Coin history + subscription history combined view (§20.5); seeded rows must not ship.
- Coin earn unavailable (no rewarded provider) needs a state (§22).

Gaps: no daily rewarded cap shown/enforced, no rewarded-provider failure/no-fill
state, balance/history are seed + local mutations.
Audit DB gaps: no check-in uniqueness (user+date), no rewarded-session table
(start/complete/cap/anti-fraud), sign-in bonus once-only not enforceable except via
ledger query, `coin_transactions.reason` free text (§25).

### 18.4 Coin / referral economics — contradictions (owner decision required)

Preview numbers contradict the audited DB seeds. **Owner decision needed before
build, or the UI will promise what the server won't pay.**

| Item | Preview P | DB seed (audited) | SPEC audit note |
|---|---|---|---|
| Rewarded ad | +20 (P:3236, 4673) | 5, max 20/day | 20 |
| Daily check-in | +10 (P:3248) | 5 (`daily_signin_coin`) | — |
| Sign-in bonus | +50 once (P:3254) | not seeded | — |
| Referral inviter | +200 (P:3258) | 50 (`coin_per_referral`) | 200 |
| Referral invitee | 14-day ad-free trial (P:3280) | trial_days 3, new_user_coin 20 | TBD 14 vs 3 |
| Packs 1/2/3/7d | 100/180/250/500 (P:3028) | same | same |
| Guest ad-free | 3 days | 3 | 3 |

- Preview + SPEC agree; the DB seed is the outlier. Fix the seed (or owner
  re-decides) before any coin endpoint is built.
- **Make the UI read all amounts from server config** — the preview hardcodes every
  number in copy, so an admin change would silently desync UI text
  (e.g. "5 ads = 100 coins", P:3246). Help answers hardcode the same numbers
  (+20/+200/14 days, P:2318–2319) — generate from config or accept manual sync.
- Referral trial length (14 vs 3 days) is undecided and also unstated in Terms.
- Coin expiry (do coins expire?) is undecided and unstated in Terms (§24).

### 18.5 Referral

P:3029–3030, 3119–3152, 3276–3295.

Present in preview:

- Link `mystreamx.site/invite/SX-{NAME}-2481` + code, copy/share
  (Web Share fallback copy, P:4683–4692).
- Stats (total/credited/earned), masked history with Joined/Verified/Coin-credited
  chips (P:3120–3152). Referral history is visible to the user.
- Footer "Refer a Friend" → coins view scrolled to #referralCard (§3.6).

Gaps / must-not-ship:

- Code is **derived from name + fixed 2481** (P:3029) — guessable, collides;
  **must be server-issued random** (audited DB `users.referral_code` unique).
- No landing/apply flow: the invite link target doesn't exist in the preview,
  sign-up has no code field (§5.2), trial activation state is not shown to the invitee.
- Referral history is seed (5 masked people); the empty state is missing —
  a new user with 0 referrals still sees 5 fake people in the preview.
  Production needs a true 0-state (§22).
- Audit DB gap: referral status pending/joined/held vs preview
  Joined/Verified/Coin credited; no trial-grant linkage field beyond subscription
  source; no fraud/device signals (§25).

---

## 19. Adult two doors

### 19.1 Rule (present and logically correct in preview)

- `adultVisible() = adultGrant && adultOn && user && !isKids` (P:1705).
  **Door 1** = admin grant to the user. **Door 2** = the user's own 18+ toggle.
  Both doors must be open, the viewer must be signed in, and the profile must not
  be Kids.
- `visible()` hides adult from every pool/row/search/detail/player path
  (P:1706–1713; player re-checks P:4099).
- Adult row only on Home, only when both doors open, empty → no row
  (P:1952–1965, 2657) (§9.5).
- Adult titles seeded 8, age 18+, excluded from OTT/hero/poster-wall (P:1595–1602, 2405).
  Seed titles must not ship; the exclusion rule must.
- Copy consistent everywhere: Terms (P:2220), Help (P:2313)
  "never in search or normal rows".
- Card badge "18+" has top badge priority (§10.1).
- Adult detail → More Like This shows other ready adult titles only (§11.7).
- Adult comments seeded separately (P:3585–3588) — seed must not ship.

### 19.2 Content Controls UI

P:2875–2886 (see also §20.2):

- Door 1 "Admin access" read-only ON/OFF chip.
- Door 2 toggle **disabled until Door 1 is granted**.
- Both open → "View Adult Row on Home" deep-link (handler P:4569–4571).
- Kids profile sees the Kids card only, no Adult section (P:2869–2874).
- Toggle handler re-checks grant+user+not-kids (P:4567–4568).

### 19.3 Demo/gaps — production requirements

- Door 1 is auto-granted to every preview sign-in (P:3530) — **must never ship**.
  Production: grant row only via admin (audited DB `adult_grants` exists;
  verify the admin user-update endpoint covers grant/revoke).
- **Door 2 is global in the preview, not per-profile**: single `S.adultOn` (P:1614)
  despite the label "18+ on this profile" (P:2880). Switching profile keeps it on.
  The audited DB correctly has `profiles.adult_enabled` per profile.
  **Build must store Door 2 per profile and re-evaluate on switch.**
  Also decide: does turning it on require PIN/password re-confirm? Preview: no (§24).
- No age-verification step (by design — grant is the owner's manual decision),
  no "request access" path for ungranted users (toggle just disabled, no explanation
  beyond the chip) — decide if silent is intended; a request button would advertise
  existence (§24).
- Adult detail/share/OG must stay suppressed server-side; the preview share has no
  adult check visible in audit Part 3's scope — verify (§12.4).
- Guests and Kids can never see adult titles under any state (§6.4, §0.4).

---

## 20. Account / settings

Account shell P:2777–2843; sub-pages P:2844–3030.

### 20.1 Account home

- Profile header + plan line + coin pill + Add/Change Photo + Subscribe (P:2802–2843).
- Menu: Profiles, Watch History, Content Controls, Playback, Account & Security,
  Notifications, My Requests, My Comments;
  Subscription group: Subscribe, Subscription History;
  Coins & Referral group: Earn Coins;
  Sign Out (P:4498–4499 — resets plan/premium/adult, back to login).
- Guest sees the same shell with Sign In + Subscribe and plan line
  "Guest · Day N of 3 ad-free" (P:2804, 2816) — sub-pages then gate with
  `signinBody` (P:2785–2789):
  Profiles/Content/Playback/Security/Notifications/Comments/History all gate;
  My Requests guest variant still offers Request Title (P:2995–2999).
  Sign-in-required cards for every gated account page are a required empty/gate
  state (§22).
- Account theme black/white toggle on account pages only; watching pages stay black
  (P:2778–2782, 4585–4586). Light-theme tokens in §2.1.
  Audit DB gap: no account-theme column in the audited schema (§25).
- Missing surface: name edit, email-verify resend, language/Bangla UI toggle
  (site is English-only; Hind Siliguri font loaded P:26 but no Bangla strings),
  connected Google/Apple management.
  Data download is correctly absent (removed per lock recorded in the audit).

### 20.2 Profiles / Content Controls (account)

- Account → Profiles list with Switch / Add Photo / locked state (P:2844–2865).
  Profile rules, limits, PIN: §5.5.
- Content Controls (P:2866–2886): Adult two doors (§19.2); Kids profile sees the
  Kids card only.

### 20.3 Playback settings (per profile)

P:2894–2942. All persist only in `S.prefsByProfile` memory in the preview
(P:1632, 1690); select-change toast "Saved for {profile}" (P:4803–4808).
Production must persist per profile (§13.7 defaults).

Settings present:

- autoplay next;
- skip-intro Auto/Manual/Off (owner decision pending, §13.5/§24);
- autoplay previews;
- speed;
- PiP;
- double-tap skip 5/10/15/30s;
- player template Classic/Glass/Minimal (§13.2);
- timeline colour (6) (§13.2 seek `--tl`);
- Dialogue Boost (§13.3);
- popup-ads-in-player permanently OFF/disabled (P:2920–2921);
- subtitle language/size/style/background + live preview (P:2923–2931);
- audio language;
- quality;
- data saver;
- downloads toggle + download quality.

### 20.4 Account & Security

P:2943–2973. Preview state vs production requirement:

- Email + hardcoded VERIFIED chip + Change (modal P:3430–3443:
  new email + password → "confirmation code sent" toast, **no code-entry step**).
  VERIFIED chip is fake-success (§23); production needs real verification state,
  change-email code entry, and email-verify resend.
- Password "Last changed 3 months ago" hardcoded (P:2956) + Change modal with
  current/new/again, ≥8, match check (P:3416–3429, 4600–4606 —
  **current password never verified in preview**).
  Audit DB gap: no `password_changed_at` in the audited schema.
- 2FA toggle is just a pref flag (P:2958–2959) — not built.
  Privacy copy claiming 2FA must not ship ahead of the feature (§21 legal gaps).
  Audit DB gap: user TOTP/backup codes have no schema (admin-only) (§25).
- Backup Codes modal shows **6 hardcoded codes to everyone** (P:3404–3415) +
  copy handler repeats them (P:4599) — **critical must-not-ship**.
- Devices list (seed, §23) with per-device Sign Out + Sign Out All Others
  (P:2961–2967, 4589–4592). "This device" is seed, not real.
  Devices 1-device state is partially handled (sign-out-others hidden P:2967).
- Remove Account card + modal password + 6-digit email code (P:2968–2971, 3444–3459)
  but the confirm handler only toasts **"Your account was not removed."**
  (P:4649–4653) and no code is ever sent — **the flow is a façade**.
  Production contract from legal copy: delete = password + email code.
  Missing: grace-period/export decision, Google/Apple-only account variant
  (no password to confirm with).
- Forgot/change-email/remove toasts without sending anything are fake-success (§23).

### 20.5 My Requests / My Comments / histories

- **My Requests** (P:2995–3013): §14.2.5. Empty state exists (P:3009).
- **My Comments** (P:3014–3027): filter All/Approved/In Review/Rejected;
  seeded rows must not ship; comments filter empty state exists (P:3025).
  Status mapping note: audited DB published/in_review/rejected/deleted vs preview
  Approved/In review/Rejected — map published→Approved (§25).
  Suspicious-pattern hold (§11.8) mirrors auto-approve + review-queue.
- **Subscription History** (P:3046–3055): payments + coin history combined; seeded.
  Sub-history empty (P:3032) and coin-history empty (P:3040) states exist.
- **Watch History**: lib-tab with My List (§12.1); guest = sign-in empty state
  (L2723–L2732); history empty state exists (P:2763–2766).
  History thumb click plays at saved ep/pct (§13.1); CW remove also removes history
  (§10.2). History rows breakpoint max-640 (L1285).
- Notifications settings: §15.3 (contradiction pending).

---

## 21. Legal / Help and branding picks

### 21.1 Legal / Help pages

P:2201–2372.

- Terms, Privacy, DMCA, Cookie, Refund bodies + Help Center
  (4 categories, 18 FAQs, live search filter + no-match empty state P:2358–2371).
- Legal switcher tabs (P:2329–2332).
- "Last updated 22 December 2026" hardcoded (P:2351) — production date must come
  from publish date.
- Accessible pre-entry from the login consent line and footer; back returns to
  origin (P:4439–4444); pre-entry logo is not a link and Back → Sign In (§5.1).
- Content quality (audit): bodies are coherent and match the locked rules recorded
  in the audits (guest 3 days, profiles 3/5+Kids, coin max 7, adult two doors,
  delete = password+email code, comment review notify, no auto-renew).

Gaps before ship:

- DMCA has no designated agent name/email/address, no repeat-infringer specifics;
  contact is "Help Center or Telegram" (P:2265) — needs a real takedown email.
- Privacy omits: payment data (bKash/Nagad/card via gateway), ad-network
  cookies/identifiers, data retention periods, children's data (Kids profiles),
  contact for privacy requests;
  claims notification opt-outs (§15.3 contradiction) and 2FA (not built).
- Terms omits: governing law (Bangladesh), age requirement for account,
  Premium price/refund cross-ref is thin, coin expiry (undecided),
  referral trial length not stated (14 vs 3 pending).
- All legal/help text is hardcoded in JS (P:2202–2327).
  The audited SPEC requires admin-editable Help/Terms/Privacy/DMCA
  (draft/preview/publish) + a public content endpoint;
  the audited DB stores them as empty strings in `settings.pages` with no
  versioning/draft columns, and help FAQs have no home at all (§25).
  **Build must seed the current preview text into admin pages, not ship JS strings.**
- Help answers hardcode coin numbers — config-desync risk (§18.4).
  Help FAQ on Request Title (L2324) and downloads (L2323) must stay consistent
  with §14.2 and §12.3.

### 21.2 Branding picks applied

Yes, with leftovers (audit Part 3 §5):

- **Gradient** `#FF2D55→#FF3B30→#FF9500`:
  `--brand-grad:linear-gradient(92deg,#FF2D55 0%,#FF3B30 52%,#FF9500 100%)` (P:791);
  SVG `gradMain` same stops (P:1501); favicon SVG same (assets/favicon-a.svg).
- **Wordmark A**: `.logo` Archivo 900 italic uppercase full-gradient, no border/pill
  (P:792–799, overriding earlier pill styles P:570, 679–684);
  used in nav (P:2108), auth (P:2438), profiles (P:2471), footer (P:2134/2164),
  legal (P:2340–2341), Kids nav/footer with KIDS badge (P:2091, 2153). §2.3.
- **Symbol A** (S ribbon): `#sxMarkA` symbol (P:1502), used hero kicker (P:2034),
  poster watermark, auth poster wall (P:2424), share card (P:3796),
  player watermark (P:4124). §1.
- **Favicon A**: `assets/favicon-a.svg` + `favicon-a.png` 180 (P:7–8);
  **App Icon A** as apple-touch-icon 512 (P:9);
  **Social A** `social-banner-a.png` OG/Twitter 1200×630 (P:15–22).
  Assets exist on disk. Branding assets DO ship (§23).
- **Watermark B**: S-mark only, top-right, no pill — poster (P:803–807, rendered
  P:1801), wide card, player top-right (P:808–809). §10.1, §13.2.
  Auth watermark CSS exists but is `display:none` in the final round (P:892, 940) — fine.
- **No web splash**: comment + `animation:none` entrance kill (P:810–814);
  site opens directly on login; Loading E correctly app-only.
  No splash markup/JS anywhere. Do not add one.

Leftovers / risks:

- Old 2-stop `--grad:linear-gradient(92deg,#ff2d55,#ff5c3d)` (P:31) still drives
  `.btn-brand`, sign-in button, auth tabs, plan radio, pack badge, error code,
  hero dots (P:58, 140, 906, 1063, 1109, 1332) — buttons are **not** the locked
  3-stop gradient. Audit recommendation: unify to `--brand-grad` in the build
  (visual diff: orange end appears). Recorded as a build decision (§24).
- Footer caption `Stream<b>X</b>` (P:2147, 2195) uses gradient only on X via
  `.footer-caption b` (P:796) — not Wordmark A; make it plain text or full wordmark.
- `.logo b`/`.logo .x` dead rules (P:46–47);
  theme-color `#000000` (P:10) vs bg `#060607` (P:29) minor mismatch;
  fonts from Google Fonts CDN (P:24–26) — self-host or accept CDN + CSP;
  OG image relative path (P:15) — must be absolute in production.

---

## 22. Empty states — present vs missing

### 22.1 Present in preview (keep)

- My List empty (P:2719–2721) — "Your list is empty / Tap + on any title…" +
  Browse Titles → home (§12.1).
- Guest history gate (P:2727–2730) and history empty (P:2763–2766).
- My Requests empty (P:3009).
- My Comments filter empty (P:3025).
- Subscription history empty (P:3032); coin history empty (P:3040).
- Notifications empty (P:4007–4010) — §15.2.
- Help search no-match (P:2367).
- Search no-results + Request Title CTA (P:3919–3920) and filter-only no-match —
  §14.1.
- Rows hide below 3 items (P:1894, 1898) — §9.2.
- Hero absent → no crash (P:2029) — §7.3.
- Adult row absent when empty/not visible (P:1954) — §9.5.
- Sign-in-required cards for every gated account page (P:2785–2789) — §20.1.
- 404/offline/error page (P:3819–3845); unknown view → friendly 404 (§0.5).
  Error-page kind switcher tabs (P:3833) — verify not shipped as user UI (§23).
- Announcements 0 slides → returns "" (P:2583) — handled (§16.1).
- Search before typing: hint exists (P:3862) + Trending Searches (§14.1).
- Continue-Watching empty on Home: row hidden — correct (§9.4).

### 22.2 Missing / needed for production (must add)

- **Referral history 0-state** (seed masks it) — §18.5.
- Devices 1-device state (partially: sign-out-others hidden P:2967).
- Profiles = only main profile (picker with 1 + Add).
- **Kids catalog empty** (kids rows just vanish → blank home).
- **Home/catalog completely empty** (new DB: hero+rows all hidden = blank page with
  nav/footer — needs a "catalog coming soon" state; the audit notes this is the
  actual launch state on a fresh DB).
- OTT page 0 platforms.
- **Premium price-not-set / not-on-sale state** — §18.1.
- Payment method unavailable state — §18.2.
- Coin earn unavailable (no rewarded provider) — §18.3.
- Comments 0 on a title (seed always fills) — §11.8.
- Offline/API-down state for account pages (error page exists but nothing routes
  API failures to it).
- Auth states: wrong password, banned/suspended, too-many-attempts,
  email-verify banner/resend, reset-token expired/used — §5.3/§5.4.
- PIN states: wrong PIN, attempt limit, forgot PIN — §5.5.
- Rewarded-provider failure/no-fill — §17.5.

---

## 23. Must-not-ship demo list

The preview is honestly tagged `PREVIEW · SAMPLE DATA` (P:1506) — **the tag itself
must not ship** (§2.4). Full inventory from the audits; every item below must be
removed/replaced with real data or real behaviour before launch.

### 23.1 Sample catalog and assets

1. ~170 invented titles via `group()`/`mk()` with seeded-RNG
   year/rating/quality/age/views/OTT (P:1509–1607).
2. Invented synopses per genre (P:1527–1538).
3. Cast pool of 24 invented names (P:1540); deterministic cast/roles (§11.6).
4. 12 OTT platforms with brand colours (P:1510–1523) as a fixed list (§8.3).
5. Hero titles Neon Dhaka/Nodir Manush/Orbital/Lumi (P:1575–1585) and their
   tone-map entries (§7.1).
6. 7 upcoming + 2 processing titles with fake timers (P:1590–1594).
7. 8 adult seed titles (P:1598–1602).
8. Duplicate titles across dub groups (same title = separate SX IDs).
9. Generated episode counts/names/durations (P:1603–1605, 3593–3605).
10. SX IDs from a counter starting SX1001 (P:1525, 1545) — collides with the real
    sequence if copied. (SX ID format itself is a contract, §12.4.)
11. Hero/poster AI artwork `hero-*.webp` / `poster-*.webp` (8 files) + 3
    media-generation JSON sidecars — poster wall and heroes must come from
    TMDB/R2/real catalog art.
    **Branding assets (favicon/app-icon/social-banner) DO ship.**
12. Generated CSS-gradient poster art (`artStyle()`, §10.1) as a substitute for
    real posters/backdrops.
13. Fake Match % formulas (hero/card/More-Like-This, §2.6), sample ratings/views.
14. Hardcoded detail subtitle chips English+Bangla (§11.4).
15. 8 screenshot gradient tiles (§11.6); player audio/subtitle/quality track lists
    and rotating subtitle lines (P:4077–4083); buffered bar fixed 72%;
    embed chosen by `views%3`; kenburns backdrop as "video" (§13).
16. Download sizes 1.4 GB / 780 MB / 390 MB (§12.3).
17. Announcement sample copy + 2 fake leaderboard ad creatives
    "Weekend offer / New season, new phone" (P:2565–2574); player ad sample
    creative; mid-roll points as fixed sample (§17.6).

### 23.2 Sample account / personal data

18. Profiles Hasan/Family/Rafi/Kids + PIN flag (P:1668–1673).
19. Watched-genre taste seeds per profile (P:1624–1631).
20. Per-profile history/continue/my-list seeds, incl. Nusrat/Guest Room profiles
    that don't exist in the picker (P:3537–3576).
21. Coins 70 starting balance (P:1619).
22. Devices iPhone 16 Pro Max/Windows PC/Android TV with fake activity (P:1635–1640).
23. Subscription history: 3 payments with fake order/txn IDs (P:1641–1645).
24. Coin history: 5 rows (P:1646–1652).
25. Requests: 3 seeded Added/Pending/Rejected (P:1653–1657).
26. My-comments: 4 seeded (P:1658–1663); detail comments Rahim/Sharmin/Tanvir on
    every title (P:3582–3592); adult comment seeds.
27. Referrals: 5 masked people (P:3121–3127); name-derived referral code (§18.5).
28. Notifications: 1,000 generated items (P:3946–3978).

### 23.3 Fake-success behaviours

29. Any-password sign-in; sign-up name default "Hasan"; social instant sign-in
    as the sample account (§5.2/§5.3).
30. Adult Door 1 auto-grant on every sign-in (§19.3).
31. +50 sign-in coins as an unconditional preview grant (economics pending §18.4;
    the once-only ledger enforcement must be real).
32. Any-4-digit PIN opens (§5.5).
33. Hardcoded backup codes shown to everyone (P:3406) — critical.
34. Hardcoded VERIFIED chip; "Last changed 3 months ago" (§20.4).
35. Forgot/change-email/remove-account toasts without sending anything;
    remove-account confirm that only toasts "Your account was not removed."
36. Random client-side order/txn IDs + `setTimeout` payment verification;
    fake QR square; card number/expiry/CVC form in StreamX's own modal (§18.2).
37. Rewarded-ad 5s timer paying real coins without verified completion;
    backdrop-dismissible "unskippable" rewarded modal (§17.5).
38. `guestDay` hardcoded 1 + dead `guestday` switch with no UI emitter (§6.3).
39. Remember-me dead checkbox; no session persistence (§5.3).
40. "Extension opens soon… after the test" premium copy (P:3204).
41. Footer Connection Problems → error page as a shipped footer link (§4).
42. Error-page kind switcher tabs as user UI (P:3833 — verify not shipped).
43. `switchdemo` action name (P:4572) and any other demo switch.
44. Hardcoded business numbers in copy (coin/referral/trial amounts, §18.4) —
    read from server config.
45. Telegram handle hard-coded in multiple places — keep `t.me/MyStreamX02`,
    source it from site config.
46. Copy-link success toast on clipboard failure (§12.4).

### 23.4 Dead / superseded code (do not rebuild)

- Login v1 card/bg/top/main (L76–L103), `.login-legal` pill row (L637–L641) —
  replaced by split + running text.
- Nav v1 gradient bar + solid blur (L129–L130), floating container (L408–L409),
  logo pill (L570) — replaced by separate pills + borderless logo.
- Hero v1 full-bleed sizes, glass row panels + nth tints (L454–L456),
  `.rows.flat`, `.plan-banner` (L487–L492, replaced by announce), `.ott-grid`,
  `.footer-note`, `.premium-link`, `.logo b/.x` (except caption),
  page-in animations, `.shake` (unused), `.leaderboard-ad` standalone in announce
  context (ads live inside announce), auth brand bg/watermark (hidden L940),
  wall title/genre/sx text (hidden L1455).
- `S.bannerDismissed` / `closebanner` action exist but no banner markup uses them
  in final home (announce replaced it).
- `.premium-link` gold nav style with no rendered link (§3.2).
- Seek-by dispatcher case with no emitting button (§13.2) — gesture/keyboard only.

---

## 24. Owner decisions pending

Nothing in this section is decided by this PRD. Each item blocks or changes the
build area named. (Audit Part 3 build order starts with these decisions.)

### 24.1 Money / economics

1. **Coin economics**: rewarded +20 vs DB 5 (max 20/day); daily check-in +10 vs 5;
   sign-in bonus +50 (unseeded); referral inviter +200 vs 50. (§18.4)
2. **Referral invitee trial: 14 days vs 3 days** (+ new_user_coin 20 in DB seed).
   Also unstated in Terms. (§18.4/§18.5)
3. **Premium price** (admin-set; Subscribe disabled at null/0/not-on-sale) and
   **yearly plan**: yearly card in UI or drop yearly? (§18.1)
4. **Payment methods**: preview 5 methods vs DB bkash/nagad/card + card:false.
   (§18.2)
5. **Premium extension while active**: stacking logic exists, UI blocks it. (§18.1)
6. **Coin expiry**: do coins expire? Unstated in Terms. (§18.4)
7. **Download gate**: signed-in only (preview) vs premium-gated. (§12.3)

### 24.2 Account / auth / notifications

8. **Notification opt-outs vs automatic lock**: per-type toggles in preview +
   Privacy/Help promises vs the locked fully-automatic rule. Which wins? (§15.3)
9. **Forgot-password mechanism**: reset link vs OTP; one mechanism per flow
   (forgot/change-email/delete). (§5.4)
10. **Adult Door 2 re-confirm**: PIN/password required to turn on, or not?
    Preview: no. (§19.3)
11. **Adult access request path**: silent disabled toggle (preview) vs a request
    affordance that advertises existence. (§19.3)
12. **Skip Intro**: setting exists in preview; keep behind the marker-field
    decision. (§13.5/§20.3)
13. Profile creation details: duplicate-name suffixing, empty-name auto
    "Profile N", colour/avatar choice, Kids profile create/delete/rename,
    main-profile designation, PIN set/change/forgot flows. (§5.5)
14. Delete-account grace period/export; Google/Apple-only account variant. (§20.4)
15. Guest shell: bell/My Requests rendering for guests with real data
    (new-arrivals-only notifications; request tracking needs account). (§6.5)
16. Guest gate return-to: preview loses the user's place on forced login;
    preserve return-to or not. (§6.4)

### 24.3 Design / product behaviour

17. **Gradient unification**: keep 2-stop `--grad` for buttons or unify to the
    locked 3-stop `--brand-grad` (visual diff). Footer caption wordmark fix. (§21.2)
18. Hero touch-swipe: dots only on mobile (preview) vs add swipe (design change).
    (§7.3)
19. Match %: real personalisation source or remove the % everywhere. (§2.6)
20. Row data rules server-side: one-card-one-home-row, status leakage into
    industry/genre rows, "New on StreamX" ordering — while keeping visual
    order/names. (§9.2/§9.3)
21. Multi-season episode switching UI (absent in preview). (§11.5)
22. Nav pills over long pages with no backdrop bar (`.solid` is a visual no-op) —
    confirm intended. (§3.1)
23. 821–900px tablet tier (desktop nav + mobile hero/cards) — verify in rebuild
    audit. (§2.10)
24. SEO heading structure: 5 hero `<h1>`s + catalog H1 below hero — fix without
    visual change. (§7.2/§8.4)
25. Focus-visible ring: keep preview minimum or add a visible ring (design change).
    (§2.2)
26. Footer "Connection Problems" link: remove (audit recommendation) or keep. (§4)
27. Legal content completion: DMCA agent/takedown email, Privacy payment/ad/
    retention/children's-data/contact, Terms governing law/account age/price-refund.
    (§21.1)

---

## 25. API / DB gaps recorded by the audits (build prerequisites)

This section records audit Part 3's gap analysis. It does not design the API;
it states what the preview needs that the audited backend does not yet provide,
so the public build is not started against a backend that cannot serve it.

### 25.1 API verdict (audited)

- The preview is 100% in-memory demo: no fetch/cookie/localStorage/WebSocket.
- The audited API has **zero public endpoints**: everything except
  `GET /v1/health` and the *admin* auth trio is behind the `/v1/admin` guard.
  No public register/login, catalog, home, search, play, profile, premium, coin,
  referral, notification, request, comment, announcement, ads-config, or
  legal-content route exists. **The public site cannot be wired to that API yet.**
- Admin-side coverage is broad (dashboard, titles/episodes/sources/tracks,
  discover, rows/hero, requests, comments, providers, users, premium-coin,
  announcements, ads, app, site-seo, security, system/backup, processing),
  but none of it is reachable by the public site (admin session required).

### 25.2 Missing public endpoints (grouped by preview surface)

- **Catalog/home**: home (hero+27 rows+personal+adult row+announcement strip),
  movies/series/animation pages, OTT + platform, title by slug/SX ID, related,
  row titles, collections, search (+SX ID, filters, zero-result logging), filters,
  upcoming, coming-soon, true-404 for unknown title.
- **Play/download**: play (signed URL, episode, embed-vs-HLS + sandbox host, tracks,
  resume, ad decision, next-episode, skip-intro markers),
  download (quality options, signed URL, entitlement gate),
  view/play event counting (BD → Top 10).
- **Auth**: public register/login/logout, forgot/reset, email verify + resend,
  Google/Apple, guest session create/status (3-day clock + popup flag),
  guest→account upgrade/link, public me/status, poster-wall,
  user 2FA + backup codes, user passkeys.
- **Profiles/account**: profile CRUD (Free3/Premium5+Kids enforced server-side,
  PIN set/verify/change, photo upload, main-profile rules, premium-expiry lock),
  profile switch, per-profile prefs, content-controls (Door 2 per profile +
  Door 1 status), account name/theme, email change + OTP, password change,
  devices/sessions + revoke, delete account (password+email OTP),
  notification prefs (if opt-outs survive §24.2 item 8).
- **Personal**: My List, Like, progress (periodic, 95% rule), history,
  Continue, remind, requests + my-requests, comments + my-comments,
  notifications (cursor) + mark-read/all (+3-day removal job).
- **Premium/coin/referral/ads**: plans (price/on-sale/profile-limit),
  subscribe order, checkout per method, payment webhook (signature+idempotency),
  order status, my subscription + payment history, coin balance+ledger,
  check-in, sign-in bonus claim, redeem (packs, max-7 cap),
  rewarded start + verified completion (cap/anti-fraud),
  referral code/link/history/stats + apply at register,
  ads config + ad events, announcements, site config,
  legal/help content.
- **Cross-cutting**: public session middleware + ban/IP-ban check,
  rate limits (auth/payment/coin), cursor pagination 50/page,
  consistent error shape, realtime (processing/notifications/ads config),
  push-token register (app phase), worker internal API.

### 25.3 DB schema gaps (preview feature → no schema in audited DB)

Present (46 tables, audited): admins/sessions/passkeys/recovery/login-activity;
users, profiles, user_sessions, guest_sessions, adult_grants, ip_bans,
notifications; titles/episodes/providers/sources/tracks/download-links/rows/
title_rows/hero_slides; requests, search_misses, comments;
premium_plans/subscriptions/payments, coin_wallets/transactions, referrals;
announcements, ad_placements/events; api_keys, auto_post_log, views,
watch_history/progress, my_list, reminders, uploads, processing_jobs, backups,
audit_log, app_events, settings; seeds for rows/plans/ad-placements/settings.

Gaps:

1. **titles has no `kids` flag** — Kids "kid-flagged only" cannot be implemented;
   age_rating alone must not qualify. Add `kids boolean` (+ admin toggle).
2. **No likes table** — likes + For You signal unstoreable.
3. **No profile prefs** (playback/subtitle/template/timeline/skip/PiP/downloads),
   **no notification prefs**, **no account theme** column,
   no profile colour/order/locked flag (lock derivable from limit+order;
   needs an ordering rule).
4. **User 2FA**: TOTP secret is admin-only; recovery codes admin-only;
   passkeys user_id has no FK/uniqueness per user.
5. **No OTP/token table** for forgot/reset, email-verify, change-email,
   delete-account codes (purpose, hash, expiry, attempts).
6. **Payments**: no order id, no idempotency key, no provider/gateway ref,
   status lacks pending/failed/refunded, method CHECK excludes preview's
   mobile-banking/online, txn_id not unique.
7. **Coin guards**: no check-in uniqueness, no rewarded-session table,
   sign-in bonus once-only not enforceable except via ledger query,
   transaction reason free text.
8. **Referrals**: status vocabulary mismatch vs preview, no trial-grant linkage,
   no fraud/device signals.
9. **Notifications**: no remove_at/read-removal, no link/title ref, no audience,
   type free text.
10. **Announcements**: no audience/order/slide-kind;
    ad_placements has no code/config/caps (ads config in settings JSON only).
11. **Legal content**: `settings.pages` empty strings, no draft/publish/version;
    help FAQs have no home.
12. Misc: users no ban reason/expiry, no password_changed_at, no last-login device;
    watch_history no unique constraint; request/comment status vocabularies need
    API mapping (§14.2.5, §20.5).

### 25.4 Build order implied by the audits

1. Owner decisions (§24): coin economics + referral trial, notification opt-outs,
   yearly plan, payment methods, forgot link-vs-OTP, Door-2 re-confirm.
2. Schema additions (§25.3) + fix coin/referral seed numbers.
3. Public auth + guest session + profiles/PIN + account/security endpoints;
   then catalog/home/search/detail/play;
   then personal (list/history/progress/requests/comments/notifications);
   then plans/order/webhook/coin/referral/ads/announcements/content.
4. Wire preview screens to the API with real empty/error/loading states (§22.2),
   delete all demo data/behaviours (§23), unify gradient per decision (§21.2),
   seed legal/help into admin pages (§21.1).

---

## 26. Acceptance checklist (preview-parity verification)

A rebuild is preview-exact only when all of the following are verified visually
and behaviourally — a passing build/battery alone is not proof:

- [ ] Final cascade values used everywhere (§0.2, §2); no superseded nav bar,
      glass row panels, hero sizes, card widths, or login card.
- [ ] No splash, no page-in animation; site opens directly on login (§5).
- [ ] Login-first guard: no path from legal/help/error/pre-entry footer into home
      (§5.1); poster wall pure artwork, borderless form, guest button exact label.
- [ ] Guest: home without profiles, 3-day ad-free from a server-persisted clock,
      day-4+ ads + sign-in popup on every entry, popup→announce move (§6).
- [ ] Profiles: Free 3 / Premium 5 + Kids, coin days don't unlock, over-limit lock
      badge, real PIN verification (§5.5).
- [ ] Home: hero (top 5, 6.5s rotation, hover-side arrows, dots) + announce +
      personal rows + Adult row (both doors only) + 27 rows in exact order (§7–§9).
- [ ] Movies/Series exclude animation; Animation separate; Serial default 24,
      Load More +50, Rows toggle; OTT mixed default, tiles only with titles (§8).
- [ ] Cards: poster/wide/rank/Kids sizes, badge priority, Watermark B, hover
      actions desktop-only, tap→detail on touch (§10).
- [ ] Detail: status action rows (ready/upcoming/processing), section order with
      ads bracketing screenshots, partial-publish episodes, cast/screenshots,
      More Like This, comments auto-approve + suspicious hold (§11).
- [ ] Player: resume without popup, chrome order, menus, gestures/keyboard,
      Skip Intro/Next Episode, embed reduced chrome, pre/mid-roll rules (§13, §17.6).
- [ ] Search: filters, SX ID, trending empty state, no-results Request CTA (§14.1).
- [ ] **Request Title opens the popup directly from footer / My Requests /
      search-empty / success state — never via search/filter/search box** (§14.2).
- [ ] Notifications: panel, guest filtering, mark-read 3-day removal (§15).
- [ ] Announcements: placement, slide order/kinds, 5.2s rotation, dismiss (§16).
- [ ] Ads: single `adsActive()` gate; Kids/Premium never; guest day>3 (§17.1).
- [ ] Premium/coin/referral: price guard, server-side order, pending re-check,
      max-7 coin cap, server-issued referral code, config-driven amounts (§18).
- [ ] Adult: both doors, per-profile Door 2, hidden from search/rows/hero/OTT/
      poster-wall, Kids/guest never (§19).
- [ ] Account/settings incl. playback prefs, security flows real (no façade),
      legal/help admin-seeded with publish dates (§20–§21).
- [ ] Branding: Wordmark A, Symbol A, Favicon A, App Icon A, Social A,
      Watermark B, 3-stop gradient per decision (§21.2).
- [ ] Empty states present + missing ones added (§22).
- [ ] **Zero demo data/behaviour from §23 in the shipped build** (incl. preview tag).
- [ ] Owner decisions in §24 recorded before the affected area is built.

---

*End of PRD. Sources: the three audit files in §0.1 only.*
