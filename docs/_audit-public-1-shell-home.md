# StreamX PUBLIC preview audit — PART 1: shell/nav, login-first root, guest flow, home/movies/series/animation/OTT, hero, rows, cards

Source audited (read-only, not edited): `~/workspace/ts-spaces/streamx-public-site-preview/index.html`
— 4,813 lines, ~350 KB, single file. Line refs below are to that file (`L####`).

Scope of this part: document shell, design tokens, nav (top/bottom/footer), login-first
root + profiles gate, guest flow, Home / Movies / Series / Animation / OTT pages, hero,
announcement rotator, popup card, rows, cards (poster / wide / rank), breakpoints, and
every button/click destination reachable from those surfaces. Detail modal, player,
search internals, account/premium/coins internals are other parts; here they appear only
as click destinations.

---

## 0. How to read this file — the cascade is layered, later rounds win

The `<style>` block is L27–L1497 and is **not** one clean stylesheet. It is a base layer
(L28–L405) followed by ~14 dated "round" override layers that re-declare the same
selectors. The effective (final) value of most shell/hero/row properties comes from the
**last** layer that touches it, not the first definition. Any rebuild that copies only
the first definition will look wrong (this is exactly the failure mode of past builds).

Layer map (CSS):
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

Consequences a builder must respect:
- `.rows{margin-top:-7.5vw}` (L185) → `10px` (L452) → `6px` (L605) → **`-52px` at ≤900px** (L1412). Desktop rows do NOT overlap the hero; mobile rows overlap by 52px.
- Glass row panels (L454–L456) are fully reverted to borderless at L606. Do not build glass row boxes.
- Floating glass nav container (L408) is fully reverted to transparent + separate pills at L568–L581, then repositioned full-width at L816–L826. There is no nav container bar in the final design.
- Hero height: `min(92dvh,860px)/540` (L154) → `min(74dvh,720px)/500` (L438) → `min(76dvh,740px)` (L595) → `min(88dvh,920px)/620` (L830) → **final `min(82dvh,780px)`, min-height 560px (L1393)**. Mobile: `74dvh/500` (L176) → `60dvh/432` (L445) → `62dvh/448` (L599) → `80dvh/560` (L835) → **final `62dvh`, min-height 460px at ≤900px (L1408)**, which also covers ≤820px because it comes later.
- Card width: `clamp(128px,13.5vw,196px)` (L202) → `116px` at ≤820 (L475) → **final `clamp(140px,13vw,188px)` desktop, `112px` at ≤900 (L1395, L1413)**.
- Page-entry animation (`pageIn`/`riseIn`, L690–L695) is cancelled at L814 ("website opens directly: no entrance/loading animation delay"). Final: no splash, no page-in animation. Loading E is app-only (L810 comment).
- `.preview-tag` position is re-declared 5 times (L48, L433, L501, L1047, L1368–L1371); final rules in §2.4.

JS structure: one `<script>` L1507–L4811, `"use strict"`, no framework, no router.
Body shell is only `<div id="app">`, `<div id="toast" role="status">`,
`<div class="preview-tag">PREVIEW · SAMPLE DATA</div>` (L1504–L1506) plus a hidden SVG
defs block (L1500–L1503). Everything else is template-string rendering into `#app`
(`render()`, L3482) plus appended overlays/panels/search/player nodes on `document.body`.
One delegated click handler for all `[data-act]` (L4423–L4782). `render()` at L4810 is
the entry point. There are no URLs/routes in the preview — `S.view` is the route.

---

## 1. Document head / shell

- L1–L2: `<!doctype html><html lang="en">`.
- L4–L6: charset utf-8; viewport `width=device-width, initial-scale=1, viewport-fit=cover`; `color-scheme: dark`.
- L7–L9: favicon SVG `assets/favicon-a.svg`, PNG 180 `assets/favicon-a.png`, apple-touch-icon 512 `assets/app-icon-a.png` (Favicon A / App Icon A picks).
- L10: `theme-color #000000`.
- L11–L22: description + OG/Twitter cards. Title (L23): `StreamX — Watch Movies, Series & Animation`. OG image `assets/social-banner-a.png` 1200×630 (Social A). Copy: "Movies, series, Bangla natok and animation in HD. Made for Bangladesh, Watch Everywhere."
- L24–L26: Google Fonts, one stylesheet: **Archivo** italic+normal 500/700/800/900, **Manrope** 400/500/600/700/800, **Hind Siliguri** 400/600/700, `display=swap`, preconnect both hosts.
- Assets folder contains exactly: `favicon-a.svg/.png`, `app-icon-a.png`, `social-banner-a.png`, hero images `hero-neon.webp`, `hero-river.webp`, `hero-space.webp`, `hero-forest.webp`, wall posters `poster-desert/ocean/cherry/istanbul.webp` (+ 3 media-generation JSON sidecars). All other poster/hero art in the preview is generated CSS gradients (`artStyle()`, L1777) — production must use real poster/backdrop images in the same slots.
- L1500–L1503: inline SVG defs — `linearGradient#gradMain` stops `#FF2D55` → `#FF3B30` (.52) → `#FF9500`, and `symbol#sxMarkA` (viewBox 0 0 100 100): S-ribbon path `M74 26 C64 13, 36 12, 28 27 C20 42, 33 50, 50 54 C69 58, 80 65, 72 79 C64 93, 35 92, 25 77`, stroke `url(#gradMain)`, stroke-width 15, round caps. This is Symbol A, reused via `<use href="#sxMarkA">` as `.sx-mark`.

## 2. Tokens, base, buttons, chips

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
Notes:
- `--pad` is THE horizontal page gutter everywhere (nav exceptions below): 16px floor, 4vw, 56px cap.
- `--radius:12px` is defined but effectively unused; radii are hard-coded per component (8/10/14/16/17/18/20/24/26/99px).
- `--grad` (2-stop pink→orange) is used for buttons/active states; `--brand-grad` (3-stop pink→red→orange) only for wordmark/caption. Do not merge them.
- Recurring non-token colours: gold `#ffc95c` (premium/coins), teal link `#54b9c5` (See-all, mark-read), star `#ffc531`, Telegram blue gradient `linear-gradient(145deg,#37aee2,#1e96c8)`, input border `#33333c`, scrollbar thumb `#2c2c34`.
- Account light theme redefines tokens under `.acct-page.theme-light` (L505): `--bg:#f4f4f6; --panel:#fff; --panel2:#ececf0; --line:rgba(10,10,16,.11); --txt:#141416; --mut:#55555f; --dim:#83838e`. Watching pages always stay black (L503 comment). Shell impact: `#topNav.light-acct` only affects logo colour, and final branding round forces logo transparent-gradient anyway (L796).

### 2.2 Base (L36–L47)
- `*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}`
- `html{scroll-behavior:smooth}` (row arrows use JS smooth scroll; anchor scroll-margin on `.row` is 84px, L187).
- `body{margin:0;background:var(--bg);color:var(--txt);font-family:Manrope,"Hind Siliguri",system-ui,sans-serif;overflow-x:hidden}`. At ≤820px body gets `padding-bottom:calc(88px + var(--bottombar))` (L431) to clear the floating bottom nav.
- `button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;min-height:36px}` — global 36px min-height; several components opt out with `min-height:0` (hero dots L168, ann dots L865, inline-legal L956).
- Scrollbar: `::-webkit-scrollbar{width:10px;height:0}`, thumb `#2c2c34` radius 8px. Row tracks hide scrollbars entirely (L195).
- `.no-scroll{overflow:hidden}` on body when overlay/player open.
- Focus: no global `:focus-visible` ring is defined except `.row-head .see:focus-visible` (L192) and arrow `:focus-visible` (L843–L844). Inputs use border-to-white on focus. (Rebuild should keep at least this; adding a visible ring would be a design change — flag, don't silently add.)

### 2.3 Logo / wordmark (final: L792–L799 + L680–L684)
- `.logo`: Archivo 900 **italic**, uppercase, letter-spacing `-.03em`, `padding-right:.08em` (italic overhang), full `--brand-grad` text clip, no border/pill/background. Base size 27px (L46) is overridden in nav.
- In top nav: **25px desktop, 20px ≤820px, 18px ≤430px** (L794, L798–L799), padding `8px 2px`, hover: no transform, no bg (L681).
- Footer/auth/profile logos use inline `font-size:23px` (footer, L2138/L2153/L2167) or `.auth-logo` sizes (§5). Legal logo same borderless treatment (L683–L684).
- The old `.logo b` / `.logo .x` two-tone rules (L47) are dead in final design except footer caption `Stream<b>X</b>` (L633, L797).

### 2.4 Preview tag (preview-only chrome — must NOT ship)
Final: fixed, right 10px, bottom `calc(10px + var(--bottombar))`, z-index 150, bg `rgba(10,10,12,.82)`, border line, mut 10px→**9.5px** (L1365), weight 700, ls .14em, padding 5px 9px, radius 99px, blur 8px, `pointer-events:none`, opacity .92. Mobile (≤820, L1368–L1371): bottom `12px+bottombar`; if `#bottomNav` present bottom `92px+bottombar`; hidden if `.popup-card` present; on login top 12px. Hidden whenever `#player`, `#overlay` or `#searchView` exists (L1386).

### 2.5 Buttons (L52–L63)
- `.btn`: inline-flex, gap 9px, weight 800, **16px**, padding **12px 26px**, radius **8px**, transition transform/background/opacity .15s; `:active{transform:scale(.97)}`; `[disabled]{opacity:.45;cursor:not-allowed}`.
- `.btn-play`: bg `#fff`, color `#000`; hover bg `rgba(255,255,255,.78)`.
- `.btn-glass`: bg `rgba(109,109,110,.42)`, blur 6px, white text; hover bg `.28` alpha.
- `.btn-brand`: bg `var(--grad)`, white; hover opacity .88.
- `.btn-ghost`: 1px border `rgba(255,255,255,.35)`, white; hover border `#fff`.
- `.icon-btn`: 42×42 circle, 2px border `rgba(255,255,255,.45)`; hover border white + bg `rgba(255,255,255,.1)`; `.on`: border brand, bg `rgba(255,45,85,.18)`, color `#ff8ba0`.
- Hero buttons shrink at ≤820px: padding 11px 20px, 15px (L181). Popup/announce buttons: padding 10px 17–18px, 14px (L500, L861).
- Motion round (L701) widens transitions on `.btn,.icon-btn,.nav-icon,.switch,.chip,.ott-tile,.card .poster` to `transform/background/border-color/opacity/box-shadow .22s cubic-bezier(.2,.8,.3,1)`.

### 2.6 Chips / match / star (L64–L72)
- `.chip`: inline-flex gap 5px, **11px/800**, ls .04em, padding 3px 8px, radius 5px, border `rgba(255,255,255,.32)`, color `#e8e8ea`, nowrap.
- `.chip.hd` border .5 alpha; `.chip.new` bg brand, white; `.chip.soon` bg amber, color `#1a1200`; `.chip.ott` bg `rgba(0,0,0,.55)`, border .22.
- `.match{color:var(--green);font-weight:800}`; `.star{color:#ffc531;font-weight:800}`.

### 2.7 Z-index stack (shell-relevant)
preview-tag 150 < topNav/bottomNav **200** < popup-card 260 < searchView 280 < overlay (detail/modals) 300 < panel (notif/menu) 320 < player 500 < toast 600.
Inside hero: content/age 3, dots/arrows 4. Rows container z 5, row-arrow z 7 (L840), poster hover z 4, badge z 3, genre/title/sx z 2.

### 2.8 Toast (L376–L378, JS L4067)
Fixed bottom centre, `bottom:calc(30px + var(--bottombar))` (92px+bottombar ≤820, max-width `calc(100vw - 24px)`), bg `#1d1d23`, border `rgba(255,255,255,.18)`, 14.5px/700, padding 14px 22px, radius 12px, shadow `0 20px 50px rgba(0,0,0,.7)`, opacity/translate .3s, auto-hide **3200ms**. `pointer-events:none`.

## 3. Top navigation (final effective values)

Markup: `navHTML()` L2081–L2125. CSS final: L568–L588 (pills) + L679–L684 (logo) +
L794–L799 (logo size) + L816–L826 (position) + L1235–L1241 (My Requests pill).

### 3.1 Bar geometry
- `#topNav`: `position:fixed; top:12px; left:0; right:0; width:auto; height:60px; padding:0 clamp(12px,3vw,44px); gap:26px; justify-content:flex-start; z-index:200; background:transparent; border:0; box-shadow:none; backdrop-filter:none` (L816–L817, L568). **There is no bar background** — every item floats as its own glass pill over the hero/page.
- `.solid` (added on scroll > 24px, L4793–L4796): final CSS makes it identical (`top:12px;height:60px`, transparent, L818 + L569). Scrolling changes nothing visually in the final design; the class/handler exist but are a no-op. Rebuild: keep fixed pills; do not add a solid bar on scroll.
- Logo is fixed top-left aligned with hero-frame left edge (padding uses same `clamp(12px,3vw,44px)` as `.hero-zone`), never moves on scroll (L815 comment).
- Mobile ≤820px: `top:10px; height:54px; padding:0 12px; gap:10px` (L823); `.solid` same (L824).

### 3.2 Nav links (desktop only)
- `.nav-links`: flex, gap **10px**, `margin-left:4px` (L819). Hidden ≤820px (L144).
- Link button: font **15px** (L820; base 14.5px/600 L133), padding **10px 18px**, radius **14px**, bg `rgba(8,8,11,.66)`, border `1px solid rgba(255,255,255,.14)`, `backdrop-filter:blur(16px) saturate(160%)`, shadow `0 10px 30px rgba(0,0,0,.32)`, color `#e5e5e5`.
- Hover: color white, bg `rgba(28,28,34,.9)`, border `rgba(255,255,255,.34)`, radius morphs to **99px**, `translateY(-1px)` (L575).
- Active (current view): bg `rgba(255,255,255,.92)`, color `#0a0a0c`, border transparent, radius 99px (L576). Note: active is a white pill, not brand-coloured.
- `.premium-link` gold style exists (L414–L415) but **no Premium link is rendered in top nav** in final markup — Subscribe lives in footer/menu/announce only.
- Links rendered (normal): **Home, Movies, Series, Animation, OTT, My List** (L2112). Kids: Home, Animation, My List (L2094).

### 3.3 Right cluster
- `.nav-right`: `margin-left:auto`, gap **10px** desktop / 6px ≤820 / 3px ≤430 (L821, L825, L433).
- `.nav-icon`: 42×42 circle (38 ≤820, 36 ≤430), glass pill bg/border/blur/shadow as links, hover bg `rgba(28,28,34,.92)` + border .34 (L578–L580). Icon SVGs 21px (search/bell, L1729–L1730).
- Order (normal, L2113–L2119): **Search icon → My Requests pill → Telegram icon → Notifications bell → avatar or Sign In**.
- My Requests pill `.nav-req` (L1235–L1241): inline-flex gap 7px, height **38px**, padding 0 14px, radius 99px, 13.5px/800, glass pill; icon inbox 19px (CSS-forced, L1237); hover bg .92 + translateY(-1px); `.active` (on acct-requests): border `rgba(255,45,85,.75)`, bg `rgba(255,45,85,.22)`; unread dot 8px brand with 2px black border at top 5/right 7, shown only if signed in AND a request is Pending (L2115). ≤760px: icon-only 38×38, label hidden; ≤430px: 34×34.
- Telegram `.nav-icon.tg`: 38×38 (34 ≤430), bg `linear-gradient(145deg,#37aee2,#1e96c8)`, shadow `0 6px 18px rgba(34,158,217,.45)`, border `rgba(255,255,255,.25)`; real external link `https://t.me/MyStreamX02` target _blank rel noopener (L2116). Icon 20px white paper-plane.
- Bell dot: 8px brand circle, top 7/right 8, 2px black border (L138), shown when `unreadCount()>0` (L2117) — including for guests (see §6.4).
- Avatar `.nav-ava` (signed in): **42×42 circle** (L581; base 34px/radius7 superseded), glass pill frame, inner initial Archivo 900 16px or photo `object-fit:cover` radius inherit (L418–L419). Background = profile colour gradient inline.
- Sign In button (guest): `.signin-btn` bg `var(--grad)`, white, 14px/800, padding 9px 18px, radius **99px**, shadow `0 10px 30px rgba(255,45,85,.35)` (L140, L582); ≤820/≤430: padding 8px 12px, 13px.
- Kids chrome (L2090–L2105): logo + `KIDS` badge + links (Home/Animation/My List) + Search + **Exit Kids** button + avatar. No My Requests, no Telegram, no bell, no Subscribe. Kids badge: gradient `linear-gradient(135deg,#00c9ff,#92fe9d)`, color `#04222e`, 13px/900, ls .06em, padding 7px 14px, radius 99px (L1308). Exit Kids: border `1.5px solid rgba(146,254,157,.65)`, color `#b9ffd0`, bg `rgba(0,201,255,.1)`, 13.5px/900, padding 9px 16px, radius 99px (L1309–L1310).

### 3.4 Bottom nav (mobile ≤820px only)
Markup L2098–L2104 (Kids) / L2120–L2125 (normal). CSS final L582–L588 + L146–L151.
- Desktop: `display:none` (L141).
- ≤820px: fixed, `left:10px; right:10px; bottom:calc(10px + var(--bottombar))`, flex, gap **7px**, padding 0, transparent container (no bar).
- Each button is its own glass pill: flex 1, column, gap 3px, font **10.5px/700**, color mut, padding 6px 0 2px, bg `rgba(10,10,13,.86)`, border `rgba(255,255,255,.14)`, radius **16px**, blur 16px saturate 160%, shadow `0 14px 34px rgba(0,0,0,.5)`.
- Active: bg `rgba(255,255,255,.94)`, color `#0a0a0c`, radius **99px**, icon colour brand (L587–L588). Icons 22px (home/film/tv/spark/list, L1734–L1738).
- Normal items (5): **Home, Movies, Series, Animation, My List**. No OTT, no Search, no profile in bottom nav — those stay in top bar on mobile.
- Kids items (4): Home, Animation, My List, Exit Kids (user icon).
- Active state only matches exact view; on OTT/account/premium/etc. no bottom item is active.

### 3.5 Panels opened from nav (shell behaviour)
- `.panel` (L366): fixed `top:76px; right:var(--pad)`, z 320, width `min(380px,calc(100vw - 32px))`, bg `#141419`, border line, radius 16px, shadow `0 30px 80px rgba(0,0,0,.75)`, animation `panelIn .28s` (L698). ≤820: `top:72px; left:12px; right:12px; width:auto` (L729, L1375).
- Menu panel width overridden inline to `min(270px,calc(100vw - 32px))` (L4049). Menu items `.menu-item` (L373–L375): flex gap 12, padding 13px 20px, 14.5px/600, hover bg `rgba(255,255,255,.05)`; `.ava-sm` 32×32 radius 6.
- Notif panel `.panel.notif-panel` (L728–L750): width `min(410px,calc(100vw - 24px))`, max-height `calc(100dvh - 104px)` (176px deduction ≤820), flex column: fixed head (title 16.5px + count pill brand 11px/900 + Mark all read teal 13px), scrollable list, fixed foot (12px dim centred). Item: flex gap 12, padding 14px 16px, thumb 74px 16/9 radius 7, title 14px/1.4, time 12.5px dim, unread dot 9px brand + ring, Mark read teal outline button; read items opacity .66.
- Toggle behaviour: clicking bell/avatar again closes (L4027, L4048); clicking anywhere outside `.panel` and `#topNav` closes panels (L4430); `render()` closes panels (L3484). Only one panel at a time (`closePanels()` first).

## 4. Footer (final)

Markup `footerHTML()` L2126–L2198. CSS L620–L635 + L752–L754 + L1319–L1324 (kids).
- `.site-footer`: margin-top 34px, padding `0 var(--pad) calc(38px + var(--bottombar))`, 13.5px dim. ≤900: padding `0 12px calc(30px + var(--bottombar))` (L1420).
- `.footer-shell`: radius **24px**, border `rgba(255,255,255,.12)`, bg radial pink `rgba(255,45,85,.16)` top-left + radial orange `rgba(255,92,61,.12)` top-right + `linear-gradient(160deg,#141419,#0b0b0e)`, padding `34px clamp(20px,3.5vw,42px) 24px`, shadow `0 26px 70px rgba(0,0,0,.45)`, overflow hidden. ≤560: padding 26px 20px 20px, radius 20px (L634).
- `.footer-top`: grid **`1.35fr 1fr 1.1fr .85fr 1fr`**, gap 30px (L752). ≤1000px: 2 cols (L753). ≤560px: 2 cols gap 22px, brand spans full width (L754 — overrides the 1-col rule at L634).
- Brand col: logo 23px, blurb mut 14px lh 1.65 max-width 320px: "Movies, series, Bangla natok and animation in HD — with Bangla & Hindi dub, on phone, TV and computer." + Telegram pill `.footer-tg` (blue gradient, padding 10px 16px, radius 99px, 13.5px/800, shadow, hover translateY(-1px)) linking t.me/MyStreamX02.
- Columns (entered, normal): **My StreamX** (My List; signed-in: Watch History, Switch Profile, Account / guest: Sign In, Create Account), **Subscribe** (Subscribe, Earn Coins, Refer a Friend), **Support** (Request Title, Help Center, Connection Problems), **Legal** (Terms & Conditions, Privacy Policy, DMCA, Cookie Policy, Refund Policy). No duplicate links (L751 comment). Col head: 12px, ls .16em, uppercase, white, margin 4px 0 13px. Link: block, mut 14px, padding 6px 0, hover white + `translateX(3px)`, no underline.
- `.footer-base`: flex space-between wrap gap 14, border-top `rgba(255,255,255,.09)`, margin-top 30, padding-top 20. Caption exact: `© 2026 StreamX — Made for Bangladesh, Watch Everywhere` (`.footer-caption` 14px/700 `#e8e8ea`, X in brand-grad). There is no `.footer-note` rendered in final markup (CSS L632 dead).
- Pre-entry footer (legal/help before entry, L2129–L2149): brand + Legal col only, grid `1.35fr 1fr` inline, **no Telegram, no My StreamX/Subscribe/Support** — nothing that bypasses sign-in.
- Kids footer (L2151–L2160): shell flex wrap gap 20, logo 23px + KIDS badge, "Only age-appropriate animation and family titles live here.", right side Help Center + Exit Kids.

## 5. Login-first root (`/` equivalent) + profiles gate

State: `S.view:"login", S.entered:false` (L1609). `render()` L4810 boots straight into
login. There is no splash/loading screen (L810, L813–L814).

### 5.1 Entry guard (critical logic)
- `render()` L3485: if `!S.entered` and view is not login/error/legal/help → forced to `login`. Legal/help/error can never open home.
- `nav` action L4437–L4439: if not entered and target ≠ login → login + toast "Sign in, or continue as guest, to start watching."
- Legal top bar pre-entry: logo is a non-clickable `<span>`, back button is brand "Back to Sign In" (L2334–L2342). Entered: logo → home, ghost "← Back" → previous view (`S.legalFrom`, L4442–L4447).
- `signout` (L4518): entered=false, user/profile null, adult doors closed, plan free, premium cleared → login.

### 5.2 Login layout — final effective values
Markup `loginHTML()` L2373–L2467. CSS layers L74–L104 → L886–L918 → L919–L966 →
L967–L1030 → L1401–L1451 → L1452–L1469. Final:
- `#loginView`: `min-height:100dvh`, flex column, position relative, overflow hidden, bg `#060607` (L75, L920). Old `.login-bg/.login-top/.login-main/.login-card` (L76–L103) are **dead** — not in final markup.
- **Poster wall** `.poster-wall` (L921, L974): absolute, `inset:-10% -4%`, flex gap **16px**, centred, `transform:rotate(-4deg) scale(1.07)`, pointer-events none, `filter:brightness(.82) saturate(1.05)` (L1456; ≤900 brightness .72, L1462).
  - 6 columns `.wall-col`: flex-basis `clamp(124px,15vw,190px)` (L975); staggered top margins: col2 -46, col3 +34, col4 -70, col5 +22, col6 -34 (L976–L978). ≤900: basis `clamp(100px,28vw,136px)` (L1019; later audit `clamp(92px,26vw,124px)` L1449) and columns 5+ hidden (L960).
  - Each column track animates vertically: durations `[72,54,84,60,90,64]s` (L2416), odd columns reverse (`wallDown`), linear infinite, duplicated set for loop (L2428–L2431). Set: 6 posters, gap 16, padding-bottom 16.
  - Poster: aspect 2/3, radius **14px**, shadow `0 18px 44px rgba(0,0,0,.6), inset 0 0 0 1px rgba(255,255,255,.14)`, float animation `wallFloat` translateY -4→5px + tilt, 6–10s alternate (L927–L928, L2419). Image `.wp-img`: cover, `object-position:var(--px) var(--py)`, `filter:saturate(1.08)`, Ken Burns zoom/pan 13–23s alternate (L980–L985, L2420). 8 sample posters cycle with 6 crop presets (L2405–L2417): desert/ocean/cherry/forest/river/space/istanbul/neon.
  - **Wall text is hidden in final design**: `.wp-title,.wp-genre,.wp-sx{display:none}` (L1455) even though markup still emits them (L2422–L2424). Poster wall = pure artwork.
  - Production note in CSS comment L967–L973: server fetches TMDB trending (movie+TV) with server-side key only, caches ~6–12h, adult-filtered, served via own API/CDN; fallback last cache → own catalog; admin source control later (TMDB trending / own catalog / manual). Adult + not-ready titles never on wall (L2403–L2404 comment).
  - Reduced motion: wall track/poster/img animations off (L966, L1030).
- **Shade** `.login-shade` final (L1457): two radial scrims centred on brand (24%) and form (72%) — `rgba(5,5,7,.94)→.72 58%→.25 86%` / `.92→.68→.22` — plus linear `rgba(6,6,7,.88), .35 22%, .35 64%, .97`. ≤900 (L1463): plain linear `.90, .78 30%, .82 62%, .97`. Posters stay vivid at edges; centre carries text.
- **Split** `.auth-split` final (L993, L1405): relative z 2, grid **1fr 1fr**, align centre, max-width **1120px**, width 100%, margin auto, flex 1. ≤900: 1 column, align start (L1019, L1464).
  - Brand side `.auth-brand`: padding `40px clamp(24px,4vw,56px)` (L994); ≤900 `24px 20px 2px` (L1465). Old brand bg image/watermark hidden (L940). Content max-width 520 (L893): logo `.auth-logo` **30px** margin-bottom 26 (L995; ≤900 24px/mb 11, L1434); H2 Archivo 900 `clamp(34px,3.8vw,44px)` lh 1.08 ls -1.2px mb 14 (L1406; ≤900 27px, L1466): "Movies, series & Bangla natok in HD."; paragraph 15px lh 1.6 `#e2e2e6` max 420 mb 22 (L997; ≤900 13.5px): "Phone, TV and computer — with Bangla & Hindi dub."; points list gap 11, 14px/700, green check icons (L998–L999): "Profiles, My List and downloads with an account" / "Zero ads with Premium — or earn coins" / "Bangla natok, Korean, Turkish & animation". Points hidden ≤900 (L912). Heavy text-shadows (L941, L1458–L1459).
  - Form side `.auth-form-side`: grid place-items centre, padding `32px clamp(18px,3.5vw,48px)` (L1000); ≤900 `14px 20px 16px` align start (L1467).
  - **Form has no box**: `.auth-card` transparent, no border/radius/shadow/blur, padding 8px 4px (L943; ≤900 4px 2px), width `min(392px,100%)` (L1407). Readability comes from shade + input backgrounds.
- **Auth tabs**: flex gap 4, bg `rgba(9,9,12,.58)` blur 8, border line, radius 12, padding 4, mb 20 (L904, L948, L1004). Button flex 1, padding 10, radius 9, 14.5px/900, mut; `.on`: bg `var(--grad)`, white, shadow `0 8px 22px rgba(255,45,85,.35)`. Labels Sign In / Sign Up, role tablist/tab + aria-selected (L2449–L2452).
- **Sign-in form** (L2380–L2390): H1 "Welcome back" Archivo 800 **26px** ls -.5 mb 5 (L1002; ≤900 22px); sub 14px mut→`#dcdce2` lh 1.55 mb 20: "Profiles, My List, downloads and coins — on every device." Fields: label 12.5px/700 `#ececf0` mb 6; input width 100%, bg **`rgba(8,8,11,.88)`**, border `#33333c`, radius **10px**, padding **13px 15px**, 15px, focus border white (L1007; ≤900 padding 11/13, 14.5px). Email + Password (autocomplete email/current-password). Submit `.auth-submit`: full width, brand gradient, padding 13px 26px, 15.5px, mt 4 (L1008). Row: Remember me checkbox 17px accent brand (checked) + Forgot password? link-button 13px (`.forgot-link` L1362). Submit handler (L3514–L3516): any email (or default sample) signs in — **password not checked in preview**; production must validate.
- **Sign-up form** (L2392–L2401): H1 "Create your account", sub "One account for web and app.", Name/Email/Password (≥8 chars placeholder), submit "Sign Up with Email", note "Email verification is not mandatory to start watching." Validation (L3518–L3523): email regex `.+@.+\..+`, password ≥8, else toast + focus. Success toast "+50 sign-in coins".
- **Social**: divider `.or` "OR CONTINUE WITH" 11px ls .12em dim with hairlines, margin 18px 0 12px (L1010). Grid 2 cols gap 10; button padding 11, radius 10, 14px/700, bg `rgba(8,8,11,.72)` blur 8, border line, hover bg `rgba(255,255,255,.14)`; Google G 19px 4-colour SVG, Apple 18px white SVG (L2375–L2376, L2455–L2458).
- **Guest button** `.guest-btn`: full width, mt 12, padding 12, radius 10, dashed border `rgba(255,255,255,.3)`, 14.5px/800, bg `rgba(8,8,11,.72)` blur; hover border white + bg `rgba(255,255,255,.06)`. Label exact: **"Continue without account →"** (L2460).
- Guest note (L2461): 12.5px lh 1.6 centred `#d2d2da`: "Guests watch everything — **first 3 days ad-free**. Downloads need an account."
- **Legal running text** `.login-legal-text` final (L1014, L1407): max-width **720px**, centred, 12.5px lh 1.75, color `#d6d6de`, padding `2px 24px calc(26px + var(--bottombar))`; ≤900 11.5px lh 1.7 padding-bottom `76px+bottombar` (L1447). Copy (L2465): "By continuing, you agree to our **Terms & Conditions** and **Privacy Policy**. See also **DMCA** and **Help Center** — no sign-in needed." Inline links `.inline-legal`: color `#ff8299`, 800, underline 1.5px offset 3, padding 2px, radius 4, hover white on `rgba(255,45,85,.30)` (L956–L957). No Cookie/Refund links on login (footer/legal switch has them).

### 5.3 Sign-in / sign-up / social destination
`signIn(email,name)` L3527–L3535: entered=true, user set, **adultGrant=true, adultOn=false** (sample: Door 1 granted, Door 2 off), +50 coins once (`signinBonusGiven`), announce/popup state reset, `seedPersonal()`, view → **profiles**. Social = same signIn + toast "Signed in with Google/Apple" (L4454).

### 5.4 Profiles gate ("Who's watching?")
Markup `profilesHTML()` L2468–L2486. CSS L106–L127 + L1253–L1257.
- `#profileView`: min-height 100dvh, grid centre, padding `40px 18px calc(50px + var(--bottombar))`, bg radial pink `rgba(255,45,85,.14)` top + `--bg` (L106).
- Wrap max 860 centred; logo mb 34; H1 Archivo 800 `clamp(30px,5vw,46px)` ls -.5 mb 8; sub mut mb 38: "Each profile keeps its own My List, Watch History, Continue Watching and recommendations."
- Tiles flex wrap gap `clamp(14px,3vw,30px)` centred; tile width `clamp(96px,15vw,138px)`; avatar aspect 1, radius 14, Archivo 900 44px white initial (Kids = "K", photo if set), border 3px transparent; hover border white + translateY(-3px); name 15.5px/600 mut → white on hover, mt 11.
- PIN badge: absolute bottom/right 8, bg `rgba(0,0,0,.6)`, radius 6, 10px/800, lock icon 12px + "PIN" (Hasan only in sample, L1669).
- Lock badge (over plan limit): bg `rgba(0,0,0,.68)`, border gold .65, color `#ffc95c`, 10px/900 ls .06em, "PREMIUM" (L1255).
- Add Profile tile: dashed border `rgba(255,255,255,.32)`, "+" 52px weight 300 mut (L1253–L1254).
- Limit line `.profile-limit` 14px mut mt 26: Free "Free plan · N of 3 profiles + Kids · Premium gives 5 profiles" (gold); Premium "Premium · N of 5 profiles + Kids" (L2480–L2482). Limit logic: `profileLimit()` 5 if subscription active else 3, Kids excluded from count (L1676–L1682); coin ad-free days do NOT unlock profiles.
- MANAGE PROFILES button: border `rgba(255,255,255,.35)`, mut, padding 11px 26px, radius 8, 13.5px/700 ls .08em, mt 44 → account view.
- Sample profiles (L1668–L1673): Hasan (pink/orange grad, PIN), Family (blue), Rafi (green), Kids (cyan/green, kids:true). Colour pool for added: purple/pink, orange/yellow, blue/teal, orange/red (L1674–L1675).
- PIN screen `pinHTML()` L2522–L2529: H1 "Enter PIN", dots 16px border .5 fill white, pad grid 3×72px gap 12, buttons 72px circle panel bg 24px/700; layout 1-9, blank, 0, ⌫; BACK button → profiles. Preview accepts **any 4 digits** (L4473, condition is tautological) — production must verify real PIN. Shake animation exists (L125–L126) but is never triggered in final JS.
- Add Profile modal / limit modal: `.modal-card` width `min(460px,calc(100vw - 32px))`, margin 12dvh auto (8dvh ≤900, 6dvh ≤820), bg `#16161b`, radius 18, padding 28 (22 ≤900) (L380, L1422). Over-limit Free → Subscribe upsell → premium view; Premium max → "Got It" (L2487–L2520).

## 6. Guest flow (exact)

### 6.1 Entry
Guest button → `guest` action L4450–L4453: entered=true, user=null, profile=null,
adultGrant/adultOn=false, popup/announce reset, view=**home** (no profiles screen),
toast if day ≤3: "Welcome to StreamX — watching as guest, ad-free."
Guest nav shows Sign In pill instead of avatar; everything else (search, My Requests,
Telegram, bell) still rendered.

### 6.2 What guests CAN do
Browse home/movies/series/animation/OTT, hero Play/More Info, card tap → detail,
hover Play, search, notifications panel, My Requests page, legal/help, footer
Subscribe/Earn Coins pages (viewable), Request Title popup, play titles (player part).
`personalRowsHTML()` returns "" for guests (L1912) — no For You / Continue Watching /
Because You Watched. Hero personalisation off: why-line is generic (L2019).

### 6.3 Guest ads + reminder logic
- `S.guestDay` default **1** (L1620). Nothing auto-increments it in preview; only the demo `guestday` action sets it (L4575, triggered from account demo controls — other part). Production: day count from first guest entry, server/device persisted.
- `adsActive()` L2531–L2536: Kids never; Premium never; guest: `guestDay > 3`; signed-in free: always true.
- Announce plan slide guest (L2550–L2557): day ≤3 "GUEST / Day N of 3 ad-free / Watch everything with no ads. After day 3, ads turn on and a small sign-in reminder appears on every entry. Guests cannot download." + Sign In button. Day >3: "Ad-free days finished / Ads are now on…" + Sign In.
- Popup card guest (L2611–L2620): only if `guestDay>3 && !guestPopupDismissed`, **home page only** (popupHTML appended only in homeHTML L2657; catalog/OTT/mylist do not render it). "Enjoying StreamX?" + Sign In / Keep Watching. Closing (either X or Keep Watching) sets guestPopupDismissed, moves the reminder into the announcement rotator as first slide (`popupInAnnounce`, L4578–L4582), toast "Kept in the announcement area above the rows." Next guest entry resets dismissed=false (L4451) → reminder shows on every entry, per spec.
- Leaderboard ad slides appear in announce rotator only when `adsActive()` (L2571–L2579).

### 6.4 Guest gates (click → forced login)
These actions toast + jump to login view (losing current place — no return-to):
- My List add/remove (card hover, hero, detail): "Sign in to save titles to My List." (L4533)
- Like: "Sign in to like titles." (L4540)
- Remind Me (upcoming): "Sign in and we will notify you the moment it lands." (L4545)
- Download confirm: "Downloads need a signed-in account." (L4551; download popup itself opens first — detail part)
- Comment post: toast only "Comments need an account." (L4568, no redirect)
- Subscribe / pay tile / redeem / rewarded / daily / copy referral: → login (L4628, L4704, L4632, L4649, L4697, L4605)
- Profiles / Add Profile / profile pick: → login (L4455, L4460, L4479)
- My List page itself is viewable as guest (empty state + "Sign in to keep your list on every device.", no lib tabs, L2712–L2721). Watch History page guest = sign-in empty state (L2723–L2732).
- Adult: never visible to guests (`adultVisible()` requires user + grant + toggle + not Kids, L1705; `visible()` filters adult out, L1706–L1711; `pool()` excludes adult always, L1712).

### 6.5 Guest-visible quirks to decide in rebuild (preview behaviour, flagging not fixing)
1. Bell + My Requests render for guests with sample data; notif panel opens with seeded notifications, My Requests opens acct-requests with sample requests. Production presumably: guests get new-arrival notifications only / requests need account — preview does not enforce it in shell.
2. Footer guest column offers Subscribe/Earn Coins/Refer a Friend; Refer → coins view (entered guest allowed, L4598–L4602), coin actions then gate to login.
3. Guest My List heart/+ state: `S.myList` is a live Set even for guests, but every add path gates to login first, so it stays empty.

## 7. Hero (home / movies / series / animation; NOT on OTT)

Markup `heroHTML(view)` L2027–L2059. CSS final §0 + L154–L183 base + L436–L450 +
L591–L603 + L828–L838 + L1393–L1394 + L1408–L1411.

### 7.1 Frame / zone
- `.hero-zone`: padding **`84px clamp(12px,3vw,44px) 8px`** (L829; ≤820 `74px 12px 4px` L834). Background: radial tone2 at 84% -6% (85%×70%), radial tone at 6% 0% (60%×55%), linear tone → transparent 62% → `--bg`; transition background .8s (L592, L829). Tone vars set inline per slide from `toneOf()` (L2021–L2026, L2053): known titles mapped (Neon Dhaka 348/18, Nodir Manush 174/42, Orbital 222/262, Lumi 142/196), else title hue / hue+55; alphas .34/.26/.20 — "light tone only: soft wash outside the frame, never a highlighted border" (L2024).
- `.hero-frame`: padding **1px** (gradient hairline), radius **26px**, bg `linear-gradient(135deg,rgba(255,255,255,.20),rgba(255,45,85,.14) 34%,rgba(255,255,255,.05) 58%,rgba(255,92,61,.12))`, shadow `0 30px 80px rgba(0,0,0,.55), 0 10px 38px var(--toneGlow)` (L830). ≤820 radius 22px (L599).
- `.hero`: height **`min(82dvh,780px)`, min-height 560px**, radius **25px** (L1393, L831), overflow hidden, bg black, position relative. ≤900: **62dvh / min 460px** (L1408); ≤820 radius 21px (L600).
- Slides `.hero-slide`: absolute inset 0, opacity 0→1 transition **.9s ease**, pointer-events none unless `.on` (L155–L156). Bg img/art absolute cover (L157). Shade final (L595): `linear-gradient(90deg,rgba(6,6,7,.9) 0,rgba(6,6,7,.42) 44%,transparent 70%), linear-gradient(0deg,rgba(6,6,7,.96) 0,transparent 34%), linear-gradient(180deg,rgba(6,6,7,.5),transparent 26%)`.

### 7.2 Slide content
- `.hero-content`: left `clamp(20px,4vw,52px)` (L439), bottom **10%** (L832; ≤900 11% L1411 — overrides ≤820 62px), max-width `min(620px,86vw)`, z 3. ≤820: left/right 20px, max-width none (L446).
- Kicker row: flex gap 9, 12.5px/800, ls **.32em**, mb 14, wrap on mobile (L1378). Contents: S-mark 22×22 drop-shadow (L801), type label `SERIES` / `ANIMATION` / `FILM` (L2037), why-pill `.hero-why`: ls .02em, normal case, 12.5px/800, color `#ffd9e1`, bg `rgba(8,8,11,.55)`, border .22, padding 5px 11px, radius 99px, blur 6 (L833; 11.5px ≤820).
  - Why text `heroWhy()` L2011–L2020: signed-in+profile: "Picked for {profile} · trending in {genre}" / "· because you watch this" / "· new & trending" / "· trending now". Guest: "New & trending in Bangladesh" / "Trending in Bangladesh".
- Title `.hero-title`: Archivo 900 **`clamp(40px,5.6vw,72px)`** lh .98 ls -1.5px mb 16, shadow `0 6px 34px rgba(0,0,0,.65)` (L1394, L162). ≤900 `clamp(32px,10vw,44px)` (L1409). Rendered as `<h1>` per slide (5 h1s in DOM — SEO rebuild should keep one h1 / demote inactive slides).
- Meta row: flex wrap gap 8, 14.5px/700, mb 14 (L163): green Match % (`93+(views%6)`), year, age chip, duration, quality HD chip, OTT chip (if any), genres joined " · " in `#d7d7dc` (L2040–L2046).
- Synopsis `.hero-syn`: `clamp(15px,1.5vw,18px)` lh 1.55 `#e9e9ec`, mb 24, 3-line clamp, shadow (L164); ≤900 14px (L1410).
- Actions: flex gap 12 wrap (L165): **Play** (btn-play, play icon 22px) → player; **More Info** (btn-glass, info icon 22px) → detail; **My List icon-btn** 42px (+/check, `.on` state) (L2048–L2050).
- Age tab `.hero-age`: absolute right 0, bottom 24%, bg `rgba(20,20,24,.55)`, border-left 3px white, padding **7px 30px 7px 13px**, 14.5px/700, blur 4 (L166, L440). Hidden ≤820 (L178).

### 7.3 Hero selection / rotation logic
- `heroSet(view)` L2003–L2010: pool (visible, non-adult) + ready only; type filter: movies→`type==="movie"` only (animation-movie excluded), series→`type==="series"` only, animation→isAnim, home→all. Sorted by `heroScore` desc, **top 5**.
- `heroScore` L1996–L2002: `views/900 + (isNew?7:0) + (newEp?5:0) + (heroImg?6:0) + rating`, plus per-profile taste: +11 per matching watched genre, +8 matching industry. Guests: no taste bonus. Kids: pool already kids-only, so hero is animation; empty set → no hero rendered (L2030).
- Rotation: auto-advance every **6500ms** (`heroStart` L2073, restarted by `heroGo` L2060–L2072 and on every render L3510). Dots: right 28px bottom 26px (L441, L598), button **26×4px** radius 99 bg `rgba(255,255,255,.32)`, gap 7; active dot fill animates `--grad` scaleX 0→1 over **6.5s linear** (L167–L171) matching timer. ≤820 dots left 20px bottom 26px (L447).
- Arrows: 48×84, top 50% translateY, radius 10, z 4, prev left 8 / next right 8 (L172–L174); **invisible until that side itself is hovered/focused** (opacity 0; `.hero:hover .hero-arrow` stays 0; `.hero-arrow:hover` opacity 1 bg `rgba(0,0,0,.45)`, L845–L846). `hover:none` → display none (swipe only; note: no JS swipe handler for hero — touch users use dots). Chevron icons 34px.
- Slide change also swaps zone tone vars (L2064–L2066) and restarts dot fill (reflow trick L2068).
- Upcoming/processing/adult titles can never be hero (ready + pool filters).

## 8. Announcement rotator + popup card (below hero)

Markup L2539–L2646. CSS L486–L502, L848–L872, L1168–L1177, L1242–L1245.
- Placement: home + catalog pages, between hero and rows/title bar (L2657, L2673). **Not on OTT, My List, account.** Kids: never (L2581).
- `.announce`: margin `14px var(--pad) 22px` (≤820 `12px 12px 18px`). Stack grid 1/1 overlap; slide flex wrap gap 14, padding `15px 54px 15px 18px`, min-height **86px** (104 ≤820, padding 14/46/14/15), radius **17px**, blur 14, opacity/translate .45s, only `.on` visible.
- Slide kinds + exact copy (L2539–L2579):
  1. `popup` (only after popup dismissed): guest sign-in reminder / free-plan ad explainer + Sign In or Subscribe.
  2. `plan` (always): Guest day / Premium ad-free + coin pill + Premium btn / Free plan ads-on + coin pill + Subscribe. Coin pill: gold bg `rgba(255,201,92,.15)`, border .45, color forced `#ffc95c` inline on dark, 14px/900, radius 99 (L527).
  3. `news`: "ANNOUNCEMENT / New episodes land here first / Ready episodes publish now, the rest are added as they arrive…" + Browse Series (ghost).
  4. `ad0/ad1` (only adsActive): leaderboard ads inside bordered frame — border `1.5px solid rgba(255,178,36,.65)` + inset ring (L1243), amber tag; sample creatives "Weekend offer / Up to 40% off…" and "New season, new phone / Trade in…", button "Remove Ads — Subscribe". Comment L2572: as many slides as admin places. (`.leaderboard-ad` standalone 728px style L1171–L1177 is not used by final markup — ads live inside announce.)
  5. `banner`: Telegram slide, blue-tinted bg/border, tag `#8fd8f7`, Join Telegram external link.
- Tag `.ann-tag`: block, 10px/900 ls .16em, gold `#ffc95c` (banner `#8fd8f7`, ad `#ffb224`), mb 3. Title b 15px, body span mut 13.5px lh 1.5. Buttons `.ann-btn` padding 10/18 14px.
- Dismiss X per slide: 34px circle top/right 10, mut → white hover bg .1. Dismissed keys persist in state for session (`annDismissed`); dismissing `popup` also clears popupInAnnounce (L4701–L4704). All dismissed → rotator disappears.
- Dots: centred, gap 6, mt 9, 22×4 radius 99 bg .25, active bg `--grad`. Click dot → go + restart timer (L4699).
- Rotation **5200ms**, pause on hover/focus-in, resume on leave/focus-out (L2598–L2608). Timer cleared on every render (L3483).
- Popup card (§6.3 guest; free-user rewarded variant L2621–L2632): fixed left `clamp(12px,3vw,44px)`, bottom `calc(24px + var(--bottombar))` (98px+bottombar ≤820), width `min(360px,calc(100vw - 24px))`, bg `rgba(18,18,23,.94)`, border .18, radius 18, padding 19 (16 ≤820), blur 16, shadow, `rise .35s`, z 260. H3 17px/800 mr 28, p mut 13.5 lh 1.55 mb 14, X 34px top/right 10. Free variant: ad-label amber 10px/900 ls .16em, "Watch one ad, earn 20 coins", Watch Ad +20 / Subscribe, **close disabled for 5s** with countdown "Close in N" → "You can close this ad now" (L2635–L2646; disabled X opacity .35). Shows only if signed-in, not premium, not dismissed, `nextRewardedAt` passed (~hourly). Hidden under overlay/search/player (L1389) and preview-tag hidden while popup up on mobile (L1370).

## 9. Rows system

Markup `rowHTML/personalRowsHTML/adultRowHTML` L1889–L1963. CSS final L185–L201 base +
L451–L485 + L604–L618 + L839–L847 + L1178–L1181 + L1395–L1396 + L1412–L1418.

### 9.1 Row geometry (final, borderless)
- `.rows`: relative z 5, margin-top **6px** desktop, **-52px ≤900** (overlap hero base), padding-bottom 36px (L452, L605, L1412). `.rows.flat` (padding-top 104) exists but unused by final home/catalog markup.
- `.row`: margin `0 0 30px` (22px ≤820), padding 0, no bg/border/radius/shadow/blur (L606, L613), position relative, scroll-margin-top 84px.
- `.row-head`: flex baseline wrap gap 12 (8 ≤820), padding `0 var(--pad)` (0 14px ≤900), mb 11. H2 `clamp(17px,1.6vw,20px)`/800 ls -.2 (16.5px ≤900). Optional chip (For You profile/why, Adult 18+) aligns centre (L188).
- See-all `.see`: 12.5px/800 `#54b9c5`, padding 6px 2px, opacity 0 + translateX(-6px), revealed on row hover / focus-visible / hover:none (L191–L193). Only two rows render it: OTT row → "Explore All OTT ›" (nav ott), Continue Watching → "Watch History ›". All other rows have **no** See All (L1904–L1907).
- `.row-track`: flex gap **9px** (8 ≤820), overflow-x auto / y hidden, padding `6px var(--pad) 10px` (≤900 `4px 14px 8px`), scroll-snap x proximity, scrollbar hidden, `-webkit-overflow-scrolling:touch`.
- Arrows `.row-arrow`: **58×78px** (L1179), top 50% translateY(-50%), prev left 6 / next right 6, radius 13, z 7, opacity 0, transparent; visible **only when the arrow itself is hovered/focused**: opacity 1, bg `rgba(8,8,11,.74)`, blur 8 (L840–L844, L1180–L1181). Row hover alone does NOT show them. `hover:none` → display none. Click scrolls track by **82% of track width** smooth (L4523–L4525). Chevron 34px, hover scale 1.35 rule (L200) still applies.
- Row entrance animation cancelled (L814); nth-child delays L691–L692 are dead.

### 9.2 Row data rules
- `rowItems(pred,limit)` L1884–L1888: pool-filtered, sorted **views desc**, sliced. Normal rows limit **18**, personal rows **14**, Top 10 limit 10.
- **Empty/thin rows hidden**: fewer than 3 items → row omitted entirely (L1893, L1899; personal ≥3 checks L1920/L1944). Adult row omitted if not visible/empty.
- Duplicates across rows are allowed in preview (same title in New + Trending + genre + industry). One-card-one-home-row is NOT implemented in preview predicates.
- Sort is always views desc — "New on StreamX" is not upload-order in preview (isNew flag + views). Production rules differ; preview is visual sample.

### 9.3 Home row order (normal, signed-in or guest)
`homeHTML()` L2647–L2658: nav + hero(home) + announce + rows + footer + popup.
Rows container order:
1. Personal (signed-in+profile only, §9.4): For You → Continue Watching → Because You Watched.
2. Adult (only both doors open, §9.5).
3. `HOME_ROWS` (L1834–L1862) in exact order — 27 rows:
   1 New on StreamX (`isNew && !anim`) · 2 Trending Now (ready, !anim, views>4200) · 3 **Top 10 in Bangladesh** (rank cards) · 4 **OTT Platform** (ready, has ott, !anim; Explore All OTT ›) · 5 Upcoming (upcoming, !anim) · 6 Bangla Cinema (bangla+movie) · 7 Kolkata Bangla · 8 Bangla Natok · 9 Hollywood (no dub) · 10 Bollywood · 11 Korean (no dub) · 12 Turkish (no dub) · 13 Pakistani Drama · 14 Pakistani Movies · 15 Korean Bangla Dub · 16 Hollywood Bangla Dub · 17 Turkish Bangla Dub · 18 Hindi Dub (!anim) · 19 Action · 20 Drama · 21 Comedy · 22 Crime · 23 Romance · 24 Family · 25 Horror · 26 Science Fiction · 27 Adventure (genre rows: ready + !anim + genre).
   Animation never appears in home rows (all predicates exclude isAnim except Upcoming which also excludes it; New excludes it). Upcoming/processing titles appear only where predicate allows status (New/industry/genre rows without ready check can include upcoming/processing sample titles — e.g. Bangla Cinema predicate has no status filter).
4. Kids home instead (L2648–L2656): nav(kids) + hero(home, kids pool) + kids-strip + rows(kids-rows: personal + KIDS_ROWS) + footer(kids). **No announce, no popup.** Kids strip: margin `14px var(--pad) 8px` (12/12/4 ≤820), padding 16/20, radius 18, border `rgba(146,254,157,.35)`, gradient cyan/green/pink wash; badge + "Safe watching for kids / Animation and family titles only — no ads, no Premium prompts." + Exit Kids (L1311–L1313).

### 9.4 Personal rows (per profile)
`personalRowsHTML()` L1911–L1951. Guest/no-profile → "".
- **For You**: needs watched genres/industries for profile; ready titles matching genre OR industry (kids: anim only, else !anim), limit 14, ≥3. Head chip: `{profile} · {genre1 & genre2}`.
- **Continue Watching for {profile}**: from `S.continueWatching` (per-profile), wide cards, See-all Watch History ›. Card click = play at saved ep/pct, no Resume popup (L1823–L1830 comment); X removes from history+CW (historyremove).
- **Because You Watched {anchor}**: anchor = most recent history title visible; same anim-ness, shared genre or industry, excludes anchor, limit 14, ≥3.
- Sample taste seeds L1624–L1631 + history seeds L3536–L3568 (preview only).

### 9.5 Adult row
`adultRowHTML()` L1952–L1962: section#adultRow, head "Adult" + chip.new "18+", cards from `adultItems()` (adult + ready, views desc, no limit). Visible only `adultGrant && adultOn && user && !kids` (L1705). Adult titles are excluded from pool/hero/search/catalog everywhere else; badge on card is "18+" (L1789).

### 9.6 Animation / Kids row sets
- `ANIM_ROWS` L1863–L1873 (9): New Animation · Animation Movies (no dub) · Animation Series (no dub) · Hindi Dub Animation · Bangla Dub Animation · Family Animation · Adventure Animation · Comedy Animation · Upcoming Animation.
- `KIDS_ROWS` L1874–L1883 (8): New for Kids · Animation Movies · Animation Series · Bangla Dub · Hindi Dub · Family Favourites · Adventure · Funny Animation. (No Upcoming row for kids.)

## 10. Cards

Markup `posterHTML/cardHTML/wideCardHTML` L1796–L1831, badge L1788–L1795, art L1777–L1786.
CSS L202–L230 + L463–L485 + L803–L808 + L1395 + L1413–L1415.

### 10.1 Poster card (standard)
- `.card`: flex none, width **`clamp(140px,13vw,188px)`**, **112px ≤900**, snap-align start, cursor pointer, text-left, padding 0. Role button tabindex 0, aria-label title. In `.grid` width auto.
- `.poster`: relative, **aspect 2/3**, radius **10px**, overflow hidden, bg `#1a1a20`, transition transform .28s `cubic-bezier(.2,.8,.3,1.2)` + shadow .28s. Card hover: `translateY(-5px) scale(1.035)`, shadow `0 18px 40px rgba(0,0,0,.65)`, z 2 (L203–L204).
- Art layer `.art`: absolute inset 0, generated gradient by hue/pattern (4 patterns, L1779–L1784) in preview; `::after` shade `linear-gradient(180deg,transparent 42%,rgba(0,0,0,.82))` (L206). Production: poster image cover in same box.
- Genre label `.p-genre`: top 10 left 11 (9/9 ≤820), 9.5px/800 (8.5 ≤820), ls .22em, uppercase, `rgba(255,255,255,.85)`, shadow, max-width `calc(100% - 40px)`, ellipsis (L208, L804). Text: first genre + " · {dub} Dub" if dubbed (L1799).
- Watermark B `.p-sx`: top 8 right 8, **S-mark only, no pill** (L803–L807): svg 20×20 (wide card 24×24), opacity .92, drop-shadow. Never over title/genre/badge (genre max-width reserves space).
- Badge `.p-badge`: left 0, **top 38px** (34 ≤820 — moved from bottom, L466), bg brand, white, 10px/800 (9 ≤820), ls .06em, padding 3px 8px, radius `0 4px 4px 0`, ellipsis max `calc(100% - 16px)`. Variants: soon amber/dark text, ep white/black. Priority (L1789–L1794): adult "18+" > upcoming "COMING {RELEASE}" > processing "COMING SOON" > newEp "NEW EPISODE" > isNew "NEW" > none.
- Title on poster `.p-title`: left/right 11 (9 ≤820), bottom 11 (9), Archivo 800 `clamp(15px,1.35vw,19px)` (14px ≤820), lh 1.12, ls -.3, shadow, max-height 3.4em overflow hidden (L207, L467).
- Hover overlay `.p-hover`: inset 0 z 4, gradient transparent 30% → `rgba(0,0,0,.88)`, opacity 0→1 .22s, flex column end, padding 12 (L213–L214). **`hover:none` → display none** (L468): touch users get no hover actions; tap opens detail.
  - Actions row gap 7 mb 9: Play (white dot), My List (+/check, .on), Like (thumb, .on), Details chevron-down pushed right (`margin-left:auto`). Icon-btns 34×34 border 1.6 bg `rgba(20,20,24,.7)`; play-dot white/black (L215–L217). Icons: playSm 15, plus/check 18, thumb 17, chevD 17.
  - Meta line `.m`: 11.5px/700 `#ddd` flex wrap gap 7: upcoming → soon chip with release date; else Match % (`92+(views%7)`), age chip, duration, quality HD chip (L1808). Note match formula differs from hero (`93+(views%6)`).
- Below poster `.card-meta`: flex gap 7 centre, mt 8, 12px/600 mut, padding 0 2px (≤820 wrap, 11.5px). Title span `#e8e8ea`/700 ellipsis flex 1; right: star rating `★ {rating}` gold, or release text if rating 0 (upcoming) (L1817).
- Progress (when opts.progress): h 4, bg `rgba(255,255,255,.25)`, radius 99, mt 8, fill brand width % (L221–L222).

### 10.2 Wide card (Continue Watching)
- `.wide-card`: width `clamp(240px,27vw,380px)`, **210px ≤900**, relative, snap start. Poster aspect **16/9**, title `clamp(17px,1.6vw,22px)`, watermark 24px.
- Whole card `data-act="play"` with ep (L1825) — but inner hover buttons (play/mylist/like/detail) and remove X stopPropagation via action handler `stop()` for play/mylist/like/detail/historyremove, so they win over card click. Card body click resumes.
- Remove `.cw-remove`: absolute top/right 8 z 3, 30×30 circle, bg `rgba(8,8,11,.72)`, border .35, opacity 0 → hover/focus/hover:none 1 (L1279–L1283). X icon 19px.
- Meta: title + `E{ep}` if ep>1 + `{pct}% watched` (`.cw-left` mut/700) + progress bar.

### 10.3 Rank card (Top 10)
- `.rank-card`: flex align-end, snap start, cursor pointer. Number Archivo 900 `clamp(120px,13vw,196px)` lh .78, fill `#0d0d10`, **-webkit-text-stroke 4px #59595f**, ls -.08em, margin-right **-14px** (poster overlaps number), z 0; hover stroke brand (L224–L225). ≤820: 96px, mr -10, stroke 3px (L478).
- Inner `.card` z 1 (span, not div), poster + meta title only (no rating, L1894). Whole rank card click → detail; hover inner buttons still work (stopPropagation).

### 10.4 Kids card scale
`.kids-rows .card` width `clamp(170px,19vw,250px)` (≤820 `min(46vw,205px)`, ≤900 `min(42vw,180px)` — 900 rule later wins), poster radius 16, title `clamp(17px,1.6vw,22px)`, row h2 24px (20 ≤900), grid minmax 190 (132 ≤900) (L1315–L1319, L1415–L1416).

## 11. Catalog pages: Movies / Series / Animation

Markup `catalogHTML(view)` L2659–L2680. One function, three configs:
movies = `type==="movie"`, series = `type==="series"`, animation = isAnim (movie+series).
Note: Movies excludes animation-movie; Series excludes animation-series; Animation includes both. Kids whitelist blocks movies/series/OTT (render L3486 forces home) — kids only reach animation + home + mylist.

Structure: nav + **hero(view)** + announce + title/toggle bar + body + footer. **No popup card.**
- Title bar (inline styles L2674–L2679): padding `10px var(--pad) 0`, flex space-between wrap gap 16, z 5. H1 Archivo 800 `clamp(26px,3.4vw,38px)` margin 0: "Movies"/"Series"/"Animation". Toggle wrap: "Serial" label + switch + "Rows" label; active label white, inactive dim; switch 52×29 (`.switch` L241–L244: bg `#2c2c34`, knob 23 white top/left 3, `.on` bg brand knob left 26, transition .25s spring). `role=switch` aria-checked. ≤820 toggle font 13.5 gap 9 (L484).
- **Serial mode (default, `rowsMode:false`)**: `<main class="page" style="padding-top:34px">` — overrides page top padding 104→34 because hero+announce already offset. Grid `.grid`: `repeat(auto-fill,minmax(158px,1fr))` gap **20px 12px** (L1397; ≤900 minmax 104 gap 16/9). Items = all matching pool titles sorted views desc (`rowItems(conf,0)` no limit), shown `slice(0,gridCount)`, initial **gridCount 24**. Load More (ghost btn, centred mt 38): label `Load More ({remaining} more)`, click **+50** (`loadmore` L4526, renderKeepScroll). Hidden when all shown.
- **Rows mode**: `<main class="rows" style="margin-top:14px">`. Animation → ANIM_ROWS as-is. Movies/Series → HOME_ROWS filtered to those with predicate, each predicate ANDed with type config (L2664–L2665) — so Top10/OTT special kinds drop out (Top10 pred null filtered; OTT row becomes plain row named "OTT Platform" without Explore link because kind not passed). Thin rows (<3) hidden. Toggling preserves scroll (renderKeepScroll L4527).
- Nav click resets `gridCount=24, rowsMode=false` every time (L4440) — returning to a catalog always starts Serial/24.
- `.page` base (OTT/MyList/account use full): padding `104px var(--pad) 70px`, min-height 100dvh; ≤820 top 84; ≤900 `78px 14px 56px`. H1 `clamp(28px,3.4vw,40px)` Archivo 800 ls -.8 mb 6; `.sub` mut 15.5 mb 26 (L232–L237, L1396).

## 12. OTT page

Markup `ottHTML()` L2681–L2705. **No hero, no announce, no popup** — nav + page + footer.
- H1 "OTT Platforms", sub: "Every platform in one place. Pick a logo, or browse everything mixed together."
- Pool: `pool().filter(ott && ready && !isAnim)` (L2682) — animation OTT titles excluded; adult excluded via pool. Tiles only for platforms with ≥1 title (L2683), in OTTS definition order.
- Tile row `.ott-row` (L873–L879): relative, mb 34; track flex gap 14, overflow-x auto, padding `6px 2px 14px`, snap proximity, scrollbar hidden; arrows same hover-side pattern (prev left 2/next right 2, scroll 82%).
- Tile `.ott-tile`: flex-basis **238px** (196 ≤620), min-height **132px** (118 ≤620), radius **16px**, padding `30px 20px 20px`, border line, flex column end, text-left, overflow hidden, transition transform/border .2s; hover translateY(-4px) border .4 + shine sweep `::after` gradient translateX -120%→120% .65s + logo translateY(-3px) scale(1.03) (L706–L709). Selected `.sel`: border white + inset 1px white ring (L252).
- Logo text `.ott-logo`: Archivo 900 **27px** ls -.5 lh 1.05 shadow; count `.ott-count` 13px/700 `rgba(255,255,255,.82)` mt 7: "{n} titles".
- First tile always **All OTT**: bg `linear-gradient(135deg,#2b0a14,#57102a 55%,#12040a)`, logo white "All OTT", count "{total} titles · everything mixed" (L2690–L2692). Default filter All (mixed).
- Platform definitions `OTTS` L1510–L1523 (name / logo text / fg / bg gradient): Netflix NETFLIX #e50914; Prime Video "prime video" #7fd4ff; Chorki #ffd23f; Hoichoi #ff4d6d; Bongo BONGO #3ddc97; Disney+ #cfe6ff; HBO Max "max" #9a7bff; ZEE5 #ff8a3d; SonyLIV "Sony LIV" #4cc9f0; Apple TV+ " Apple TV+" (leading space in source) #f5f5f3; Binge #ff5c8a; Toffee #ffb224. Backgrounds are dark 135deg 3-stop gradients per platform (exact values L1511–L1522).
- Below: H2 21px/800 mb 18: "All OTT Titles" or platform name. Grid same as catalog, sorted views desc, slice gridCount (24, +50 Load More ghost, label plain "Load More" L2702).
- Tile click `ott` action: set filter, reset gridCount 24, renderKeepScroll (L4528). Clicking selected tile again does not toggle off; All OTT is the reset.
- Old `.ott-grid` CSS (L247–L248) is dead — final is slide track, never stacked (L873 comment).

## 13. Breakpoints (complete inventory)

All max-width, plus hover/motion. Primary shell tiers: **900** (audit tidy — hero/card/grid/page/login sizes), **820** (nav links off, bottom nav on, hero/row/footer mobile), **430** (small phone nav/logo).
| Query | Lines | Shell-relevant effects |
|---|---|---|
| max-1000 | L753 | footer 2-col |
| max-900 | L633, L908, L959, L1018, L1407, L1461 | footer 2-col (633, superseded by 1000/560); auth split 1-col, wall cols smaller/hidden 5+, login type scale; **hero 62dvh/460, title clamp32/10vw/44, syn 14, content bottom 11%, rows margin -52, card 112, wide 210, grid minmax104, page 78/14/56, row-head/track 14px padding, footer padding 12** |
| max-820 | L49, L142, L175, L237, L378, L422, L442, L469, L501, L582, L597, L612, L729, L798, L822, L833, L866, L1047, L1324, L1366 | topNav 54px/12px pad, nav-links hidden, logo 20, bottomNav floating pills, body pb 88, hero zone 74/12/4 frame r22 hero r21 age/arrows hidden dots left, rows margin 22, card-meta wrap, announce margin 12, panel top72, toast bottom 92, preview-tag rules, kids strip/cards |
| max-760 | L1240 | My Requests icon-only |
| max-700 | L259, L269, L338, L540, L1057, L1226, L1251 | detail/player/plan (other parts) |
| max-640 | L1285 | history rows (other part) |
| max-620 | L248, L675, L879, L885, L1177, L1306 | OTT tile basis 196/min118, legal padding, leaderboard, search filters |
| max-560 | L293, L295, L634, L714, L720, L754, L1085, L1107, L1112, L1493 | footer 2-col brand-full, theme toggle icon-only, request card |
| max-520 | L103, L641, L1359 | login-card dead rules, share card |
| max-480 | L1134 | referral row |
| max-430 | L433, L799, L1241, L1380 | logo 18, nav-icon 36, tg/req 34, signin 8/12/13, popup full-width inset 12 |
| hover:none | L193, L201, L468, L847, L1282 | see-all always visible; row/hero arrows removed; poster hover overlay removed; cw-remove visible |
| prefers-reduced-motion | L404, L966, L1030 | all animation/transition .01ms; wall animations off |

Interaction of 900 vs 820: between 821–900px, desktop nav links show but hero/cards/grid already use mobile sizes and rows overlap hero -52px. At ≤820 both tiers apply; where they conflict the 900 block (later in file) wins for hero height/title/content-bottom, card/wide width, grid, page padding, row padding.

## 14. Every button / click destination (shell + home/catalog/OTT scope)

Dispatch: single delegated handler L4423–L4782; `closest("[data-act]")`; inner buttons
inside cards call `stop()` (stopPropagation) — note delegation is on document, so
stopPropagation does not stop the same handler; precedence works because `closest`
returns the innermost `[data-act]` element. Click with no data-act outside panel/topNav
closes panels. Enter on `[role=button][data-act=detail]` opens detail (L4798);
Escape closes menu/overlay/search/panels/player (L4799–L4802).

### 14.1 Nav / footer / global
| Control | data-act / href | Destination / effect |
|---|---|---|
| Logo (top, entered legal, kids) | nav home | Home view; resets gridCount/rowsMode; scroll top |
| Home/Movies/Series/Animation/OTT/My List (top + bottom) | nav {view} | That view (guard: not entered → login+toast; kids whitelist → home) |
| Search icon | search | Search overlay (other part); closes panels |
| My Requests pill | nav acct-requests | My Requests account page (guests too in preview) |
| Telegram icon / footer Join / announce Join | href t.me/MyStreamX02 _blank | External |
| Bell | notif | Toggle notifications panel |
| Avatar | menu | Toggle profile menu panel |
| Sign In pill (guest) | nav login | Login view (authMode unchanged) |
| Exit Kids (top/bottom/footer/menu) | profiles | Profiles gate (guest → login) |
| Footer My List / Watch History / Account | nav … | Respective views |
| Footer Switch Profile | profiles | Profiles gate |
| Footer Sign In / Create Account | nav login / signup | Login sign-in / login sign-up mode (L4700) |
| Footer Subscribe / Earn Coins | nav premium / coins | Premium / Coins pages |
| Footer Refer a Friend | referral | Coins view + smooth-scroll to #referralCard (entered only, L4598) |
| Footer Request Title | request | Request popup directly (never via search, L4588) |
| Footer Help/Legal links | legal {page} | help/terms/privacy/dmca/cookies/refund standalone; remembers legalFrom |
| Footer Connection Problems | errorpage offline | Error view (offline kind) |
| Legal switch pills | legal {page} | Switch legal page |
| Legal Back / Back to Sign In | legalback | Previous view or login |
| Menu: profile rows | profile {i} | PIN screen or set profile → home + toast |
| Menu: Subscribe (+coins) / Account / My List / Watch History | nav … | Respective views |
| Menu: Sign Out | signout | Clear session → login |
| Kids menu: My List / Exit Kids | nav mylist / profiles | — |
| Notif item | notifopen {id} | Mark read, close panels/search, open detail |
| Notif Mark read / Mark all read | notifread / notifreadall | Mark + toast "auto-removes in 3 days", list re-render keep scroll |
| Toast | — | Non-interactive |

### 14.2 Login / profiles
| Control | Effect |
|---|---|
| Sign In / Sign Up tabs (authmode) | Switch form, re-render (wall restarts) |
| Sign In submit | signIn → profiles (preview: password unchecked) |
| Sign Up submit | Validate email/password → signIn → profiles + toast |
| Forgot password? (forgot) | Forgot-password modal (other part) |
| Google / Apple (social) | signIn → profiles + toast |
| Continue without account → (guest) | Guest home (§6.1) |
| Inline Terms/Privacy/DMCA/Help (legal) | Legal/help standalone, no entry |
| Profile tile (profile) | Locked → limit modal; PIN → PIN screen; else set profile → home |
| Add Profile tile (addprofile) | Add modal or limit modal |
| Add Profile confirm | Create profile (dedup name), close, stay on profiles, toast |
| MANAGE PROFILES | nav account |
| PIN pad digits/⌫ (pin) | Fill dots; 4 digits → home (preview any PIN) |
| PIN BACK (profiles) | Profiles gate |
| Limit modal Subscribe / Got It / Not Now / X | premium / close / close / close |

### 14.3 Hero / announce / popup
| Control | Effect |
|---|---|
| Hero Play (play) | Player for title ep 1 (resumes saved pct via player logic) |
| Hero More Info (detail) | Detail overlay |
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
| Popup Watch Ad +20 (rewarded) | Rewarded ad modal (other part); X locked 5s first |

### 14.4 Rows / cards / catalog / OTT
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

### 14.5 Render side effects (every navigation)
`render()` L3482–L3526: clears hero/announce/popup timers, closes panels, applies
entry + kids guards, swaps `#app` innerHTML, **scrolls to top** (except
renderKeepScroll paths), starts hero rotation if hero present, starts announce +
popup-ad timers, rebinds login/signup/help-search forms. Unknown view → error page
(friendly 404), never crash (L3509).

## 15. Sample data shape (preview only — production data contract hints)

- Title object `mk()` L1541–L1558: `id:"SX"+n` (from 1001), title, type
  movie/series/animation-movie/animation-series, industry
  bangla/kolkata/natok/hollywood/bollywood/korean/turkish/pak-drama/pak-movie/animation,
  genres[1-2], year, rating, dur ("2 Seasons"/"2h 21m"), ott name|null, hue, pattern 0-3,
  quality 720p/1080p/4K, age 7+/13+/16+/18+, audio[], dub null/Bangla/Hindi, status
  ready/upcoming/processing, release, isNew, newEp, adult, heroImg, syn, views, kids,
  episodes {season,ready,total}, timer, downloadable.
- Catalog built by 17 `group()` calls + 4 hero titles + 7 upcoming + 2 processing + 8 adult (L1562–L1605). Duplicate titles across dub groups are separate records (e.g. Seoul Winter ×3).
- Genres (10): Action, Drama, Comedy, Crime, Romance, Family, Horror, Science Fiction, Adventure, Thriller (L1524).
- State `S` L1608–L1664: view/entered/user/profile, per-profile myList/likes/CW/history/prefs maps, ottFilter/gridCount/rowsMode, adult doors, plan/premium/coins, guestDay/popup flags, authMode, annIdx/dismissed, pay state, watched taste, photos, notif prefs, devices, histories, requests, comments. All in-memory; refresh resets to login.

## 16. Dead / superseded code in scope (do not rebuild)
- Login v1 card/bg/top/main (L76–L103), `.login-legal` pill row (L637–L641) — replaced by split + running text.
- Nav v1 gradient bar + solid blur (L129–L130), floating container (L408–L409), logo pill (L570) — replaced by separate pills + borderless logo.
- Hero v1 full-bleed sizes, glass row panels + nth tints (L454–L456), `.rows.flat`, `.plan-banner` (L487–L492, replaced by announce), `.ott-grid`, `.footer-note`, `.premium-link`, `.logo b/.x` (except caption), page-in animations, `.shake` (unused), `.leaderboard-ad` standalone (ads inside announce), auth brand bg/watermark (hidden L940), wall title/genre/sx (hidden L1455).
- `S.bannerDismissed` / `closebanner` action exist but no banner markup uses them in final home (announce replaced it).

## 17. Open questions / risks for rebuild
1. Guest bell/My Requests with sample data (§6.5) — intended production behaviour?
2. Hero `<h1>` ×5 + catalog H1 below hero — SEO heading structure to fix in production without visual change.
3. No hero touch-swipe; dots only on mobile. Keep or add swipe (design change)?
4. Match % formulas differ hero vs card and are fake (views-derived) — production needs real personalisation or removal decision.
5. Row predicates allow duplicates + upcoming/processing leaking into industry/genre rows; production row rules (one-card-one-row, status handling) must be applied server-side while keeping visual order/names.
6. `.solid` nav scroll class is visual no-op — confirm pills-over-content on long pages (OTT/account) is intended with no backdrop bar.
7. 821–900px tier mixes desktop nav with mobile hero/cards — verify on tablet widths in rebuild audit.
