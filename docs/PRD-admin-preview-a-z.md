# StreamX Admin Panel — Preview PRD A–Z (Production Build Reference)

**Status:** Locked preview is the visual source of truth. Build production to match it
exactly — layout, order, sizes, colours, labels — with real data and real actions.
**Date:** 2026-12-23 (Asia/Dhaka)
**Sources used (in priority order):**

1. Locked preview: `~/workspace/ts-spaces/streamx-admin-panel-preview/index.html`
   (11,915 lines; 20 `<style>` blocks — **later blocks override earlier ones**;
   every measurement below is the *effective final cascade value*, not the first
   definition).
2. Rendered final DOM: `/tmp/sxprev/final-dom.html` (18 sections; login, proposals
   and connections sections already removed there).
3. Spec: `~/workspace/streamx-admin-panel-preview-spec-a-z.md` (behaviour/rules).

**How to read this PRD:** §1 = production exclusions (things in the preview that must
NOT ship). §2 = exact design tokens/measurements. §3 = shell (sidebar/topbar/mobile).
§4 = shared components. §5 = the 18 sections, each with layout, blocks in order,
fields, buttons, popups, click destinations, empty states. §6 = global behaviour.
§7 = acceptance checklist. Sample numbers/titles from the preview are shown only as
*shape examples* — production always shows real values.

---

## 1. Production exclusions (later owner locks — override the preview)

These exist in the preview file but must **not** appear in production:

1. **No `PREVIEW · SAMPLE DATA` pill** in the topbar. No sample/demo data anywhere,
   no sample titles, no auto-filled demo values presented as real.
2. **No Proposals page** and no proposal/decision UI (no `pbadge`, `ownbadge`,
   dashed proposal cards, Keep/Later/Reject buttons).
3. **No login explainer / login phase inside the admin.** Admin login is its own
   separate page (Cloudflare Access + StreamX admin login). The dashboard never
   contains login steps, browser mock-ups, or "how login works" content.
4. **No rough Bangla helper/explainer text.** Professional English UI only:
   label / value / button / status. No explanatory paragraphs, no warning essays,
   no "helper" small text under cards. (Bangla remains allowed only as *content*:
   title names, Bangla aliases, story text, announcement message, template text.)
   The one exception: the required-field warning on Submit (§5.2).
5. **No duplicate search, no duplicate logo.** One search entry in the topbar
   (icon + `Ctrl K` hint, §3.2) and one logo in the sidebar brand (§3.1). The
   topbar must not repeat the logo; the page body must not add a second global
   search box (section-local filter inputs, e.g. Library "Title or SX ID…", are
   part of their section and stay).
6. **Bell icon only** in the topbar — icon button with count badge, **no
   "Admin alert" text label**. Clicking it opens the alerts popup (§3.2).
7. **LIVE pill with live clock** in the topbar: green dot + `LIVE` + `HH:MM:SS`
   (Bangladesh time, ticking every second).
8. No standing checklists, no background-only labels/UI (PWA, 18+ rules demo,
   backup internals), no template-chip look, no dead buttons, no toast-only
   clicks. Every visible control does its real action.
9. No provider names ever shown to viewers; API keys masked, never in chat or
   Backup JSON.

---

## 2. Design tokens & exact measurements (from preview CSS, final cascade)

### 2.1 Root tokens

```css
:root{
  --bg:#0b0b0d;          /* page background, true-black cinematic */
  --side:#0e0e11;        /* sidebar background */
  --panel:#16161a;       /* card background */
  --panel2:#1b1b20;      /* card hover */
  --raise:#222228;       /* raised surface */
  --line:rgba(255,255,255,.075);   /* hairline border (final override) */
  --line2:rgba(255,255,255,.14);   /* stronger border (final override) */
  --text:#f5f5f3; --muted:#a9a9b2; --faint:#83838e;
  --red:#ff2d55; --orange:#ff9500;
  --grad:linear-gradient(92deg,#ff2d55,#ff3b30 52%,#ff9500); /* brand/action only */
  --green:#2fd08c; --blue:#4c8dff; --cyan:#2fc4d8;
  --violet:#9a7bff; --amber:#ffb224; --pink:#ff5c8a;
  --r:16px;              /* card radius (final override; was 14px) */
  --shadow:0 24px 64px rgba(0,0,0,.55);
  --ease:cubic-bezier(.22,.61,.21,1);
  color-scheme:dark;
}
```

Colour meaning rule: red-orange gradient only for brand/primary action; green = OK/
ready, amber = attention/processing, red = broken/failed, blue = processing/info,
violet/cyan = category accents. Posters carry the colour; chrome stays neutral black.

### 2.2 Typography

- Fonts: `Archivo` 500/600/700/800 (headings, stat numbers, attention numbers,
  brand), `Manrope` 400/500/600/700/800 (body/UI), `Hind Siliguri` 400/500/600/700
  (Bangla content only), `JetBrains Mono` 400/600 (IDs, URLs, clock, templates).
- Body: 14px, line-height 1.55, letter-spacing −.002em, antialiased.
  ≤560px: 13.5px.
- Page title `h1`: 29px Archivo 700, letter-spacing −.035em, line-height 1.12.
  ≤900px: 24px (22px in the last mobile pass for `.phead h1` at ≤900px in one
  block — use 24px ≤900px, 21–22px ≤560px; never the old big-card look).
- Card title `h3`: 15.5px, weight 650, letter-spacing −.02em.
  Section sub-head (`.dhead h3`): 16px. Modal title: 17px.
- Stat number: 36px Archivo 700, letter-spacing −.04em, line-height 1,
  tabular-nums. ≤900px: 29px. ≤560px: 26px.
- Stat label: 10.5px, weight 800, uppercase, letter-spacing .14em, `--faint`.
- Attention number: 23px Archivo 700; attention label 12.5px muted, weight 600.
- Nav item: 13.5px weight 600 (700 when active). Nav group label: 10px weight 700
  uppercase, letter-spacing .18em, colour `#6a6a74`.
- Field label: 12px weight 700 muted, margin-bottom 7px.
- Small/muted text: 12.5px; faint meta: 11.5–12px; badge: 11px weight 700;
  table head: 10.5px weight 800 uppercase, letter-spacing .13em, `--faint`.
- Mono: 12px (SX ID pill 11px).

### 2.3 Shell measurements

| Element | Exact value |
|---|---|
| Shell grid | `grid-template-columns:254px minmax(0,1fr)`, min-height 100dvh |
| Sidebar | bg `--side`, right hairline border, sticky top 0, height 100dvh, overflow-y auto, padding `16px 12px 18px` (final compact pass), z-index 40 |
| Brand row | flex, gap 11px, padding `2px 10px 12px` |
| Brand mark | 36×36px, radius 10px, `--grad`, Archivo 800 italic 20px white "S", shadow `0 6px 16px rgba(255,45,85,.25)` |
| Brand name / sub | 17.5px Archivo 700 / 10px uppercase letter-spacing .16em `--faint` ("ADMIN PANEL") |
| Sidebar realtime pill | full-width, padding `8px 12px`, radius 10px, bg `rgba(255,255,255,.035)`, hairline border, 12px muted, green pulsing dot |
| Nav group | margin-top 14px; label padding `0 12px 5px` |
| Nav item | flex gap 11px, padding `6px 10px`, min-height 35px, radius 10px, icon 17px stroke 1.7 colour `#7d7d88` |
| Nav hover | bg `rgba(255,255,255,.05)`, text white |
| Nav active | bg `rgba(255,255,255,.085)`, white 700, icon `#ff6a4d`, plus 3px gradient bar at left edge (`left:-14px;top:9px;bottom:9px;border-radius:0 3px 3px 0`) |
| Nav count badge | margin-left auto, min-width 19px, height 19px, radius 99px, 10.5px weight 800; colours: red default, `.amber` amber/dark text, `.blue`, `.violet`, `.cyan` (dark text), `.green` (dark text) |
| Sidebar footer (owner card) | margin-top 16px, padding `11px 12px`, radius 14px, bg `rgba(255,255,255,.03)`, hairline border; avatar 36×36 radius 10–11px, name 13px, domain 11.5px faint |
| Topbar | sticky top 0, z-index 30, min-height 64px, padding `10px 28px`, gap 9px, bg `rgba(11,11,13,.78)`, backdrop blur 18px saturate 1.2, bottom hairline |
| Topbar search button | icon button (38×38, radius 10px) + `Ctrl K` kbd hint (10.5px, border `--line2`, radius 5px, padding `2px 6px`) — the ONLY search entry |
| LIVE pill | flex gap 8px, padding `6px 11px`, radius 99px, 11.5–12px weight 700, colour `#8fe6c2`, bg `rgba(47,208,140,.08)`, border `rgba(47,208,140,.2)`; dot 8px green, pulse ring animation 1.8s; clock mono |
| Bell button | 38×38 icon button, radius 10px, bg `rgba(255,255,255,.045)`, hairline border; count badge absolute `top:-5px;right:-5px`, min-width 17px, height 17px, red, 10px weight 800. **Icon only, no text.** |
| Avatar (topbar) | 36×36, radius 10px, gradient `linear-gradient(140deg,#4a1622,#8a2438)`, border `rgba(255,255,255,.14)`, 13px weight 800. Hidden ≤900px |
| Content | max-width **1320px**, width 100%, margin auto, padding **`36px 40px 84px`** |
| Page head | flex, align center, gap 18px, flex-wrap, margin-bottom 26px; actions right (`.sp` margin-left auto, gap 9px) |
| Page enter animation | fade + translateY(4px), .32s `--ease`; disabled under `prefers-reduced-motion` |

### 2.4 Grid system

```css
.grid{display:grid;gap:18px}            /* ≤900px gap 14px; ≤560px gap 12px */
.g2{grid-template-columns:repeat(2,minmax(0,1fr))}
.g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.g21{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
.g12{grid-template-columns:minmax(0,1fr) minmax(0,2fr)}
.mt{margin-top:18px}.mb{margin-bottom:18px}   /* ≤900px: 14px */
```

Breakpoints (exact, from preview):

| Breakpoint | Effect |
|---|---|
| ≤1100px | watch-source cards `.srcs` 4→2 columns |
| ≤1080px | `.g4` 4→2, `.g3` 3→2, Discover posters 6→4, broken-schedule grid reflows |
| ≤900px | shell 1 column; sidebar becomes drawer (below); `.g2/.g21/.g12` → 1 column; `.srcs` → 1 column; content padding `20px 14px 72px`; topbar padding `8–9px 12–14px`, min-height 58px; card padding 16–18px; buttons min-height 40px; table head hidden, rows reflow; health service chips hidden; `Ctrl K` hint + wide-button labels hidden |
| ≤760px | loop rows → 1 column |
| ≤700px | screenshots/cast grids → 2 columns; required list → 1 column; Add search year box 104px, Search button flex 1 min-height 50px; Adult status left-aligned |
| ≤640px | hero slide aspect 16/10, arrows 36px; home-preview poster basis 106px; broken grid 2-col areas; episode source label hidden |
| ≤560px | body 13.5px; `.g3/.g4` → 1 column **except `.g4.stats` stays 2 columns**; posters → 2; content padding `16px 12px calc(56px + safe-area)`; card padding `15px 14px`, radius 12px; inputs/selects/textarea/search 16px font (no iOS zoom); tabs full width; page-head actions full width, buttons flex 1; LIVE text hidden (dot + clock remain); overlay padding 10px |
| ≥1500px | page max-width 1280px guard in one late block — content 1320px cap still governs; do not widen/enlarge beyond it |

**No bottom bar exists in the preview** (verified: no bottom-nav/tabbar markup or
CSS). Mobile navigation = burger → drawer (§3.3). Do not invent a bottom bar;
if one is ever added it needs a separate owner decision. Content bottom padding
(72px ≤900px, 56px+safe-area ≤560px) already leaves room so nothing is clipped.

### 2.5 Cards & dashboard blocks

| Element | Exact value |
|---|---|
| Card | bg `--panel`, hairline border, radius `--r` (16px), padding **22px**, inset highlight `inset 0 1px 0 rgba(255,255,255,.028)`; ≤900px padding 16–18px; ≤560px `15px 14px`, radius 12px |
| Card head | flex, gap 12px, align center, margin-bottom 16px; right slot margin-left auto |
| Stat card | radius 16px, padding `20px 22px`, hairline border, bg `--panel`, inset highlight; **no top colour bar** (removed in polish pass); label row gap 8px with 15px icon in accent colour; number margin-top 9px; delta 12px margin-top 8px, positive green `#6fe3b2`. ≤900px padding `17px 18px`; ≤560px `13px 14px` |
| Stat grid | `.grid.g4.stats` — **4 in ONE row** desktop, gap 18px; ≤1080px 2×2; ≤560px stays 2 columns (never 1) |
| Health / Website-running bar | full-width button, flex gap 12px, padding `13px 18px`, radius 14px, hairline border, bg `--panel`, margin-bottom 18px; hover border `--line2` + bg `--panel2`; warn state amber border/gradient, bad state red border/gradient; service chips right (hidden ≤900px) |
| Needs-attention card | full-width button, flex gap 15px, align center, padding 18px, radius 16px, hairline border, bg `--panel`, inset highlight; icon tile 44×44 radius 12px, bg accent at 15% (`color-mix`), icon accent; number 23px; label 12.5px; chevron right, `--faint`. ≤560px padding `15px 16px` |
| Needs-attention grid | `.grid.g4` — **4 in ONE row** desktop; ≤1080px 2×2; ≤560px 1 column |
| Recent/Catalog/Storage row | `.grid.g21.mt` — left column 2fr = Recent activity card; right column 1fr = vertical flex stack gap 14px: Catalog card, then Storage & worker card. ≤900px single column in that order |
| Feed item | flex gap 13px, padding `13px 2px`, top hairline (first none), 13px; icon tile 32×32 radius 9–10px accent 14% bg; time margin-left auto, 11.5px faint, nowrap |
| Catalog row | flex gap 12px, padding `13px 2px`, top hairline; colour swatch 10×10 radius 3px; label 13.5px flex 1; bar width 110px; count width 30px right-aligned |
| Progress bar | height 6px, radius 99px, bg `rgba(255,255,255,.09)`; fill radius 99px, gradient default, `.g` green, `.b` blue, `.a` amber; width transition .8s |
| Today's tasks | full-width card `.card.mt` **below** the Recent/Catalog/Storage row; rows are `.yesrow` (flex gap 12px, padding `11px 2px`, top hairline) with small primary action button right |
| Row line (settings rows) | flex gap 16px, padding `15px 2px`, top hairline, wrap allowed; grow block flex 1 min-width 0; title 13.5px |
| Provider/channel card | flex gap 16px, padding `18px 20px`, radius 16px, hairline, bg `--panel`, wrap; logo tile 46×46 radius 13px |
| API key card | block button, padding 20px, radius 16px; logo 44×44 radius 12px margin-bottom 11px; name 15px; status foot row |
| Poster (Discover) | grid 6 columns gap 16px (≤1080px 4, ≤560px 2); art aspect 2/3, radius 11px, padding 12px, bottom gradient; rating badge top-left 9px; In-Library badge below it (top 41px) — stacked, never overlapping title; hover scale 1.025 |
| Phone preview | max-width 330px, radius 26px, padding `14px 12px 18px`, bg `#0e1621`, border `#1f2c3a` |
| Thumb (library/requests) | 40×57px, radius 8px, border `rgba(255,255,255,.12)`, shadow |
| Avatar (lists) | 36×36 radius 11px (user rows), cast avatar 38px circle |

### 2.6 Controls

| Control | Exact value |
|---|---|
| Button `.btn` | inline-flex center, gap 8px, padding `9px 17px`, radius 10px, 13.5px weight 700, bg `rgba(255,255,255,.07)`, border `--line2`, min-height 40px, nowrap; hover bg .12 / border .22; active scale .98 |
| Primary | `--grad`, no border, white, shadow `0 6px 18px rgba(255,45,85,.22)`; hover brightness 1.08 |
| Danger | bg `rgba(255,45,85,.1)`, border `rgba(255,45,85,.45)`, text `#ff8296` |
| Ghost | transparent bg/border, muted text; hover bg .07 white text |
| Small `.btn.sm` | padding `6px 13px`, min-height 36px, radius 9px, 12.5px |
| Disabled | opacity .38, saturate .4, no shadow, not-allowed |
| Icon button | 38×38, radius 10px, grid center, bg `rgba(255,255,255,.045)`, hairline border, muted icon 18px |
| Dots (⋯) button | 36×36, radius 9px, faint; hover bg .09 white |
| Input/select/textarea `.inp` | width 100%, bg `#101013`, border `--line2`, radius 10px, padding `10px 13px`, min-height 42px, 13.5px; focus border `rgba(255,255,255,.55)` + ring `0 0 0 3px rgba(255,255,255,.08)`; placeholder `#62626c`; textarea min-height 76px resize vertical; select custom chevron, padding-right 36px; ≤560px font 16px |
| Search field (section-local) | flex gap 9px, bg `#101013`, border `--line2`, radius 11px, padding `0 12px`, min-height 42px; input height 38px 13.5px borderless; Library search flex 1, min-width 210px, max-width 300px |
| Tabs `.tabs` | inline-flex gap 2px, bg `#101013`, hairline border, padding 4px, radius 12px, wrap, horizontal scroll no scrollbar; button padding `8px 14px`, radius 9px, 13px weight 700 muted, min-height 36px; **active: bg `#f5f5f3`, text `#111114`** (final polish overrides gradient) |
| Page tabs `.pagetabs` | flex gap 7px wrap, margin-bottom 18px; button pill radius 99px, padding `9px 19px`, transparent, border `--line2`, 13.5px weight 800, min-height 42px; active bg `#f5f5f3` text `#111114` |
| Segmented `.sx3-seg` | inline-flex, border `--line2`, radius 99px, padding 3px, bg `#101013`; button padding `7px 16px`, radius 99px, 12.5px weight 800, min-height 36px; active gradient `linear-gradient(92deg,#ff2d55,#ff7a3d)` white |
| Chip `.chip` | padding `7px 15px`, radius 99px, border `--line2`, transparent, 12.5px weight 700 muted, min-height 36px; active bg `#f5f5f3` text `#111114` |
| Multi-select chip `.mchip` | inline-flex gap 7px, padding `7px 13px`, radius 99px, border `--line2`, bg `#141417`, 12.5px weight 700 muted, min-height 38px; tick circle 16px; active gradient-tint bg + border `#ff5c3d` + white text, tick filled `--grad`; AUTO tag 8.5px |
| Row chip `.sx4-rchip` | padding `6px 12px`, radius 99px, border `--line2`, bg `#141417`, 12.5px weight 700, min-height 36px; active bg `rgba(255,59,48,.16)`, border `rgba(255,92,61,.7)`, text `#ffb09a`; AUTO tag green, manual tag amber |
| Expand pill `.sx-expand` | min-height 34px, padding `6px 12px`, radius 99px, border `--line2`, bg `#17171c`, 12px weight 800; chevron rotates on expand |
| Toggle `.tgl` | inline-flex gap 9px, 12px weight 800, min-height 36px; track **46×26px** radius 99px bg `#2e2e36`; knob 20px at top 3px left 3px bg `#a9a9b2`; ON track `#1fae74`, knob left 23px white; state text min-width 24px, faint → green `#6fe3b2` |
| Badge `.badge` | inline-flex gap 5px, 11px weight 700, padding `3.5px 10px`, radius 99px, nowrap; variants green/red/amber/blue/violet/cyan/grey/orange (tint bg 13–15% + light text) |
| Tab count `.tabn` | min-width 18px, height 18px, radius 99px, 10.5px weight 800, bg `rgba(255,255,255,.12)`; `.blue`/`.red` tints |
| SX ID pill | mono 11px, colour `#ffb877`, bg `rgba(255,149,0,.1)`, border `rgba(255,149,0,.3)`, padding `1px 7px`, radius 99px |
| Job pill / bar | pill 11px weight 800 padding `4px 10px` min-height 28px; bar height 5px width 148px (120px mobile) |
| Table head/row | grid gap 12px; head padding `2px 6px 11px`; row padding `13px 6px`, radius 10px, top hairline, hover bg `rgba(255,255,255,.028)`; ≤900px head hidden, row 2-col reflow |
| Note box | flex gap 10px, padding `14px 16px`, radius 14px, 13px (info/warn/good tints) — use sparingly; helper-note variants are excluded in production (§1.4) |

### 2.7 Modal, popup, toast

| Element | Exact value |
|---|---|
| Overlay | fixed inset 0, bg `rgba(5,5,7,.74)`, backdrop blur 8px, z-index 200, grid center, padding 16px (10px ≤560px), overflow-y auto |
| Modal | bg `#18181d`, border `--line2`, radius **20px**, width 100%, **max-width 560px**, max-height 90dvh, overflow-y auto, shadow `--shadow`, enter animation .2s |
| Modal wide / extra-wide | `.wide` max-width 640px; player/public-view `.ppwide` max-width 780px; hard cap `min(680px, calc(100vw - 24px))` for generic `#modal .mbox` in final pass — wide/player modals keep their larger caps |
| Modal head | flex gap 13px, align center, padding `22px 24px 0` (≤900px `20px 20px 0`); icon tile + title 17px + sub |
| Modal body | padding `18px 24px` (≤900px `16px 20px`) |
| Modal foot | flex gap 10px, justify flex-end, wrap, padding `4px 24px 22px` (≤900px `4px 20px 20px`) |
| Search popup result | flex gap 12px, padding `10px 12px`, radius 12px; hover/selected bg `rgba(255,255,255,.07)` |
| Toast | fixed left 50%, bottom `22px + safe-area`, translateX(-50%), bg `#222228`, border `--line2`, radius 12px, padding `13px 19px`, 13.5px weight 700, z-index 100, max-width `min(92vw,560px)`, shadow; hidden state opacity 0 + translateY(20px), .25s transition |
| Spinner | 15px, 2px border, top white, .7s linear |
| Focus visible | 2px outline `rgba(255,255,255,.85)`, offset 2px (inputs use their ring instead) |
| Scrollbar | thin, thumb `#2c2c34` radius 99px, 9px |

### 2.8 Add-Content-specific sizes

- One search box row `.one5`: flex gap 10px wrap; box flex 1 min-width 230px,
  bg `#101013`, border 1.5px `--line2`, radius 15px, padding `0 8px 0 16px`;
  input height **56px**, 15.5px weight 600; year box width 124px (104px ≤700px),
  radius 15px, label 9.5px uppercase; Search button padding `0 24px`, radius 15px,
  min-height 56px, 14.5px.
- Picker block `.pick5`: bg `#121215`, hairline border, radius 16px,
  padding `15px 16px`, stacked margin-top 10px; head flex gap 9px, title 13.5px,
  count right 11px faint; picker search input radius 10px padding `9px 13px`
  min-height 40px.
- Source cards `.srcs`: grid **4 columns** gap 11px (≤1100px 2, ≤900px 1);
  card padding 18px, radius 14px, border 1.5px; icon tile 38×38 radius 11px;
  title 14px; selected border `rgba(255,92,61,.85)` + gradient tint.
- Provider buttons: flex gap 9px wrap; button padding `9px 14px`, radius 11px,
  border 1.5px, min-height 42px, 13px weight 700; selected border `#ff5c3d`.
- Drop zone: dashed 1.5px border, radius 14px, padding `34px 18px`, centered.
- Cast rail: horizontal scroll, card basis 82px (76px ≤560px), avatar 38px,
  name 11px, role 10px. Screenshot rail: basis 218px (176px ≤560px), 16/9,
  radius 14px; add tile basis 130px dashed.
- Episode row: border hairline, radius 12px, padding `9px 12px`, margin-bottom 7px,
  bg `#101013`; episode number pill padding `4px 10px` radius 8px 13px weight 800;
  Auto Add badge green 10.5px; status pill 11px (Ready green / Processing blue /
  No source amber).
- Adult/Hero bar `.sx3-bar`: flex gap 14px wrap, border `--line2`, bg `#121215`,
  radius 14px, padding `13px 15px`, margin `12px 0`; group label 14.5px;
  divider 1px stretch `--line2` (hidden ≤560px); Adult-on state red border/tint.
- Required-field flag: amber border + ring `0 0 0 3px rgba(255,178,36,.16)`,
  warning pill amber bg dark text 10.5px, shake animation .45s.

### 2.9 Rows/Hero-preview sizes

- Hero stage: radius 16px, hairline-light border, bg `#08080a`; slide flex-basis
  100%, aspect **16/6.2** (16/10 ≤640px), padding 22px (16px mobile), bottom-left
  content, dual gradient scrim; kicker 11px weight 900 uppercase `#ffb35c`;
  title clamp(22px,4vw,38px); meta 13px; Play pill white bg, padding `10px 18px`,
  radius 10px, min-height 42px; arrows 42px circle (36px mobile) at sides;
  dots bottom-right, each 22×5px radius 99px, active `#ff5c3d`.
- Hero slot row: flex gap 10px, border hairline, bg `#101013`, radius 12px,
  padding `8px 10px`; number tile 26px radius 8px; select flex 1 height 42px;
  move/remove buttons 38×38 radius 9px.
- Home-preview rail: flex gap 10px, overflow-x auto, snap mandatory, scrollbar
  hidden; poster basis **132px** (106px ≤640px); art 2/3 radius 11px padding 10px;
  title 12.5px, meta 10.5px; rank badge top-left min-width 24px height 24px
  radius 8px dark bg; side arrows 44px wide, opacity 0 → .9 on hover/focus,
  hidden on touch.
- OTT rail card: basis 128px, radius 14px, padding `14px 12px`, min-height 92px;
  mark tile 38px radius 10px.

---

## 3. Shell — sidebar, topbar, mobile drawer

### 3.1 Sidebar (desktop, 254px, sticky)

Order top → bottom, exactly:

1. **Brand:** gradient "S" mark + `StreamX` / `ADMIN PANEL`. (Only logo in the app.)
2. **Realtime pill:** green dot + `Realtime` (full width).
3. **Nav groups** (label + items, attention count badges right-aligned):

   | Group | Items (route id) |
   |---|---|
   | Main | Dashboard (`dashboard`) |
   | Content | Add Content (`add`), Library (`library`, amber badge), Discover (`discover`), Rows (`rows`), Requests (`requests`, cyan badge) |
   | Media | Media Server (`media`), API Keys (`apikeys`, red badge), Auto Post (`telegram`) |
   | People & Site | Users (`users`), Premium & Coin (`premium`, amber badge), Comments (`comments`, violet badge), Announcements (`announcements`), Ads / Income (`ads`), App (`app`), Site / SEO (`seo`) |
   | System | Security (`security`), System / Backup (`system`) |

   Badges show live counts (Library = broken+missing+failed attention total,
   Requests = pending requests, API Keys = failed/not-connected count,
   Premium & Coin = payments to verify, Comments = in-review count).
   Zero count = badge hidden. Active item per §2.3. Click = go to that section;
   refresh stays on the same section; browser Back never exits to the public site.
4. **Owner footer card:** avatar initial + `Owner` + `admin.mystreamx.site`.

### 3.2 Topbar (sticky, 64px)

Left → right, exactly:

1. **Burger** (mobile only, ≤900px) — icon button, opens drawer.
2. **Search button** — search icon + `Ctrl K` hint. Click or Ctrl+K opens the
   global search popup (§4.3). This is the only search entry; no second search
   box, no logo in the topbar.
3. Spacer.
4. **LIVE pill** — green pulsing dot + `LIVE` + ticking clock `HH:MM:SS`
   (Bangladesh time). ≤560px the word LIVE hides; dot + clock remain.
5. **Bell icon button only** (no text) + red count badge. Click opens the
   **Admin alerts popup**: list of current alerts — failed/pending token or API
   key, broken source, processing failed, new user requests, comments in review,
   payment to verify — each row click goes directly to the fixing section/list.
   Empty state: "No alerts" with green check; badge hidden when count is 0.
6. **Owner avatar** (hidden ≤900px).

Excluded from topbar in production: PREVIEW pill, "Admin alert" text, logo,
duplicate search (§1).

### 3.3 Mobile (≤900px) — drawer, no bottom bar

- Shell becomes one column. Sidebar hidden off-canvas; burger opens it as a
  **fixed left drawer, width 272px**, full height, shadow `--shadow`, z-index 40,
  over a scrim (`rgba(0,0,0,.6)`, z-index 35). Scrim click / nav click / Esc
  closes it. Drawer content = identical sidebar (brand, realtime, nav, owner).
- Topbar wraps, min-height 58px, padding `8–9px 12–14px`; avatar hidden;
  `Ctrl K` hint hidden (search icon remains); LIVE pill stays.
- Content padding `20px 14px 72px` (≤560px `16px 12px` + safe-area bottom).
- **There is no bottom navigation bar** in the locked preview — do not add one
  without an owner decision (§2.4).
- Every popup/button must work on PC and mobile identically (delegated clicks;
  the old PC-popup bug must never regress). Tap targets: buttons ≥40px tall
  ≤900px, small buttons ≥36px.

---

## 4. Shared components & global behaviour

### 4.1 Page head pattern
Every section: `h1` title left; right slot (`.sp`) holds that section's primary
action(s) or status pill, exactly as listed per section in §5. No subtitle/
helper paragraph under the title in production (§1.4).

### 4.2 Save pattern
- Settings cards have their own Save button (primary, bottom of card).
  Save is **disabled until something changes**, enables on first edit, and on
  save shows a toast confirmation and disables again. No global save bar.
- Save/Publish button state must always make sense (never enabled with nothing
  to save, never silently failing — errors appear in a red box directly above
  the Save button, professional English).

### 4.3 Global search (Ctrl+K)
- Invisible shortcut: Ctrl+K only (no other keyboard shortcuts). Search icon
  button opens the same popup.
- Popup: search input autofocus, results list (`.sres` rows: thumb, title,
  SX ID, type/year/status), keyboard up/down + Enter, Esc closes.
- Context-scoped: searching from a Movies context returns only movies, etc.
- Click result → directly to that title's Edit (Add Content form pre-filled).
  Also matches SX ID. Empty state: "No results" (+ Request shortcut where
  relevant). Adult titles are findable in admin search (admin sees everything).

### 4.4 Modals & toasts
- One modal system (§2.7): head (icon tile, title, sub), body, foot
  (Cancel/ghost left of primary; danger for destructive). Overlay click / Esc /
  ✕ closes, except destructive confirmations still close on Cancel only by
  explicit choice. Focus trapped; return focus on close.
- Toast for confirmations only (saved, copied, sent) — never as a substitute
  for a real action or error display.
- Destructive actions (delete title/track/source, restore backup, logout
  everywhere, remove passkey, orphan delete) always confirm in a modal naming
  the exact item and consequence.

### 4.5 Real-time & data rules
- Real-time where it matters: online now, plays, processing status/%/step,
  queue, alerts badge, sidebar badges, recent activity — update without refresh.
- Dates/times in Bangladesh timezone; never US mm/dd/yyyy. Emails/IPs masked
  where avoidable (`rahim@…`, `103.••.••.42`).
- Lists paginate/load 50 at a time where specified; skeletons match final layout.
- Empty states: one quiet line + the relevant action button (never sample data,
  never a blank card). Per-section empty states are listed in §5.

### 4.6 Routes
Section route ids are the preview `data-nav` ids (§3.1). Map them 1:1 to admin
routes (e.g. `/dashboard`, `/add`, `/library`, `/discover`, `/rows`, `/requests`,
`/media`, `/apikeys`, `/telegram` = Auto Post, `/users`, `/premium`, `/comments`,
`/announcements`, `/ads`, `/app`, `/seo`, `/security`, `/system`). Deep links and
refresh must land on the same section/tab; attention-card clicks deep-link to the
filtered list (§5.1) and Save returns to that same list (no Library flash).

---

## 5. The 18 sections

### 5.1 Dashboard (`dashboard`)

**Layout (top → bottom, exact):** page head → Website-running bar → 4 stat cards
(one row) → "Needs attention" heading → 4 attention cards (one row) →
Recent/Catalog/Storage row (`g21`) → Today's tasks card (full width).

1. **Page head:** `Dashboard` + primary button **Add Content** (plus icon) →
   Add Content section.
2. **Website running bar** (full-width button, §2.5): green dot + bold
   `Website running` + amber badge `N pending` (only when pending items exist)
   + chevron right. States: all-OK = quiet green; warning = amber border/tint;
   problem = red border/tint + reason text. **Click → health popup** listing
   Website / API / Database / Processing worker / Storage status rows
   (Live/Ready/Failed + short reason), each problem row linking to its fixing
   section. Service chips may sit right on desktop (hidden ≤900px).
3. **Stat cards — 4 in ONE row desktop** (`.grid.g4.stats`, §2.5; 2×2 ≤1080px;
   2 columns ≤560px), in order:
   - **Online now** (eye icon, green accent, live dot in label) — live count.
   - **Plays today** (play icon, red-orange accent) — count + delta `▲ N%`
     (green; red ▼ when down) vs yesterday.
   - **Total titles** (film icon, blue accent) — published title count.
   - **Users** (users icon, violet accent) — total + `+N today`.
   Compact small text/cards exactly as preview — never enlarged "big cards".
   Numbers tick live (flash on change).
4. **Needs attention** heading (15px, margin `22px 0 4px`) + **4 cards in ONE
   row** (`.grid.g4`, margin-top 10px; 2×2 ≤1080px; 1 column ≤560px), in order:
   - **Broken source** (alert icon, red) — count → Library filtered Broken.
   - **Draft / Processing** (activity icon, blue) — count + sub `N failed` →
     Library Draft/Processing tab.
   - **User requests** (inbox icon, blue) — count → Requests.
   - **No source** (link icon, violet) — count → Library Draft/Processing
     (no-source titles; future-dated Upcoming titles do NOT count here until
     after release date).
   Whole card is the button (icon tile, number, label, chevron). Zero-count
   cards stay visible with `0` (layout never jumps).
5. **Recent / Catalog / Storage row** (`.grid.g21.mt`):
   - **Left (2fr): Recent activity** card — head `Recent activity` + LIVE pill
     right; feed of **~12 rows** (production target; preview sample shows 6 —
     do not shrink the card), newest first, live-prepended. Row: accent icon
     tile, text (title bold where applicable), relative time right
     (`2 min`, `1 hr`). Event types: published, new user, source broken,
     new request, processing started/finished/failed, auto-post sent,
     backup done, comment held, payment verified.
   - **Right (1fr), stacked gap 14px:**
     - **Catalog** card — head `Catalog` + ghost small button `Library →`
       (→ Library). Rows: Movies / Series / Animation / Upcoming, each swatch +
       label + 110px bar + count (§2.5).
     - **Storage & worker** card — `Cloudflare R2` + `used / quota` + amber bar;
       `Bunny Stream` + used + blue bar; divider row: green dot + `Oracle
       worker` + `N running · N queued` + `Ready` badge (badge turns
       Processing/Failed/Offline by real state).
6. **Today's tasks** card (full width, `.card.mt`, below the row above — this
   position/design exactly): head `Today's tasks`; task rows (`.yesrow`):
   e.g. "New season on TMDB — {title} Season N" + **Add season** (small
   primary); "Episode due tomorrow — {title} S1 E13" + `Tomorrow` badge;
   "Best title to add today: {title}" + **Add** (small primary → Add Content
   pre-filled with that title). Tasks are machine-found, real, and disappear
   when done.
- **Empty states:** feed empty → "No activity yet"; tasks empty → card shows
  "Nothing due today" (or hides — pick one, keep layout stable); storage
  unconnected → `Not connected` + Settings button → API Keys/Media Server.

### 5.2 Add Content (`add`) — Movie / Series / Animation

**Layout:** page head with type tabs → 1·Search card → `g21` row (2·Details left
2fr, Poster & banner + episodes right 1fr) → 3·Watch source → Track Manager →
Skip Intro/Recap → 4·Download links → StreamX ID → Adult/Hero bar + Save draft /
Submit-Publish. Edit mode = same form pre-filled (from Library/search/Discover).

1. **Type tabs** (`.tabs.brand`, right of title): **Movie / Series / Animation**.
   Animation is a proper type: Animation Movie (single) + Animation Series
   (season/episode) chosen inside; animation never mixes into other sections.
2. **1 · Search** card: ONE search box + Year field + **Search** button (§2.8).
   Box accepts name (+Enter; year narrows), TMDB ID, TMDB link, IMDb ID/link,
   OMDb code/link — type auto-detected, best data auto-fills (poster/cast/
   story/collection from TMDB, rating from IMDb). Detect/result line under the
   box; multiple matches → pick list; duplicate TMDB ID → blocked, goes to the
   existing title's Edit (modal naming the title). No-result → quiet empty
   state, manual entry still possible.
3. **2 · Details** card (left, 2fr):
   - Grid 2-col: **Title \***, Original title, **Release date \*** (date input).
   - Grid 2-col: **Runtime (min) \***, **Age rating \*** (select 7+/13+/16+/18+),
     **Country \*** (select). **Story / Overview \*** textarea (full width).
   - **IDs & ratings** grid 4-col: TMDB ID (mono), IMDb ID (mono), TMDB ★
     (read-only), IMDb ★ (read-only). Auto-filled.
   - **Picker blocks** (`.pick5`, §2.8) in order, multi-select chips,
     auto-selected from TMDB/IMDb (AUTO tag), owner may add/remove 1–2:
     **Language \*** (collapsed, `+N more` expand), **Genre \* · 49 total**
     (collapsed + search input), **Dub language** (owner tap — no auto data),
     **Special category** (All Marvel auto, DC, Eid Special, Dubbed, Kids,
     Award Winner, Director's Cut, 4K, StreamX Pick…), **Collection**
     (MCU/Spider-Man/Baahubali/Dune/Ramayana… + **New collection** chip +
     Part number optional input; one title may be in multiple collections),
     **OTT platform · 75 total** (collapsed + search; names + ticks only —
     logos are public-site), **Quality** (1080p/720p/480p/360p, auto-ticked).
     Long lists collapsed with expand pill; auto-fill ticks everything eligible
     while collapsed; selected count in block head; selected chips sort first.
   - Bangla aliases (optional) input.
   - **Cast & director:** auto only, no owner control; small cards sliding
     horizontally (§2.8), director first. Subtitle availability line
     (OpenSubtitles languages) where present.
   - **Screenshots:** count in head; horizontal slide rail (§2.8), each with ✕
     delete + source label; **Add image** tile (upload to R2) + screenshot-link
     input + **Add link** button.
   - **Rows · {Type}:** only that type's rows, grouped (Top / Country &
     Industry / Dub / Genre), row chips (§2.6) auto-selected from
     language/genre/OTT/dub/country (AUTO tag), each manually On/Off.
     Top 10 Bangladesh is rank-computed, not a manual chip.
4. **Poster \* & banner** card (right, 1fr): poster art with ✕, banner art,
   **Upload image** button; Trailer row (`Found`/`Not found`); Image quality
   rows (Poster `1000 × 1500 · TMDB` + `Good ✓`; Banner `1920 × 1080 · TMDB`
   + `Good ✓`); **Clear cached images & details** small button. TV/Windows
   poster auto-derived larger — no extra upload.
5. **Episodes card** (Series/Animation Series; right column under poster in
   preview, full episode system in edit): compact rows `S1 · E1`, green
   **Auto Add** badge, status `✓ Ready` / `Processing…` / `No source`,
   **Add source** button on no-source rows (opens that episode's source form),
   **Add season** button. Season numbers manual. Load More 50. Episode
   metadata auto-stored, not shown in admin. Partial publish allowed: ready
   episodes publish, future/no-source episodes show as Upcoming episode and
   never block publish; new episodes added any time after publish.
6. **3 · Watch source** card: source-type cards (§2.8) — **Embed / Direct
   upload / Remote link / No source yet** (no Label field, no Cloudflare
   Stream). Per type:
   - *Embed:* Provider buttons from Media Server templates + **New provider**
     (→ Media Server); auto-filled link preview (TMDB ID + season/episode)
     mono + live HTTP status badge; **Save source** primary + saved state.
     Save errors in red box directly above the save button.
   - *Direct upload:* destination buttons **Cloudflare R2 + Oracle / Bunny
     Stream**; drop zone + **Choose file**; audio-tracks-in-file auto panel;
     **Save source**.
   - *Remote link:* File link input (MP4/MKV/direct/Drive/Dropbox) +
     Destination select (R2+Oracle / Bunny) in `g21`; Automatic subtitles
     toggle; Qualities `Auto`; audio auto panel; **Submit source**. Link probe
     on paste: container (MKV vs MP4 even if named MP4), real quality; MKV
     warns iPhone can't play; unknown link never gets a guessed result.
   - *No source yet:* title saves as Draft/Upcoming per date rules (§5.3).
   - Per-episode source for series: same picker inside the episode row, save
     button directly under the source.
7. **Track Manager** card: head `Track Manager` + title · SX ID · storage ·
   runtime + status badge. **Audio tracks N** + **Add Audio** (small primary,
   right): rows (language, Default badge, codec/channels/origin/storage) with
   **Replace** + delete (danger icon). **Subtitles N** + **Add Subtitle**:
   rows (language, WebVTT · source · storage) + delete. **Delete watch source
   from R2** danger button (confirm modal). Add Audio = audio-import: link/
   upload another file, only audio extracted, no video re-encode, existing
   language skipped, unknown language owner picks, duration mismatch = Failed.
   OpenSubtitles auto-fetch on TMDB add; manual add allowed.
8. **Skip Intro / Recap marker** card: Intro start / Intro end / Recap end
   mono time inputs + **Save marker**.
9. **4 · Download links** card: **Add quality** small button right; rows per
   quality (1080p/720p/480p…): link input flex 1 + size/format meta + `MP4 ✓`
   badge + remove (⋯/✕). Manual links; R2 source auto-fills. Download-link
   check row: mono input `Paste the download link…` + **Check link** primary
   (probe result MKV/MP4 + quality).
10. **StreamX ID** card: head `StreamX ID` + `SX#### · In Library` badge;
    Canonical link row + **Copy**; Short link row + **Copy** (mono URLs).
    SX ID auto on save, never changed/reused (Trash restore keeps it).
11. **Adult / Hero bar + actions** (§2.8), directly above/with Save:
    **Adult** toggle (label just "Adult", On/Off, no small text) | divider |
    **Hero · {page}** toggle; right: **Save draft** (default button) +
    **Submit / Publish** (primary).
    - Submit blocked until required complete (title, date/year, runtime,
      story, poster, language, genre, country, age, watch source; Coming Soon
      needs no runtime/source; optional fields exempt; Draft always allowed).
      No standing checklist: Submit with missing fields → amber warning +
      shake/highlight + warning pill beside each empty field (§2.8).
    - Save → Draft/Processing until metadata+source complete → auto-publish.
    - Adult On hides the title everywhere incl. public search until both
      doors open (admin grant in Users + user's own 18+ toggle).
- **Empty states:** no search yet → form shows last/auto state only in preview;
  production new-add starts blank with Search focused; no cast/screenshots →
  quiet "Auto-filled after search" line is *helper text* — instead show empty
  rail with Add image tile only.

### 5.3 Library (`library`)

**Layout:** page head → tabs + search row → Broken-source auto-check card →
title table card → pagination.

1. **Page head:** `Library` + **Add Content** primary → Add.
2. **Tabs** (`.tabs`, counts as `.tabn`): **All / Movies / Series / Animation /
   Draft / Processing N / ⚠ Broken N / ⚠ Missing episodes N / Upcoming /
   Trash N**. Right: search input `Title or SX ID…` (max-width 300px).
3. **Broken source auto-check** card: icon + title; right meta pills
   `Last check …` / `Next check …`; grid (repeat select Daily/Weekly,
   date, time, Auto-check toggle box, **Check now** button — aligned equal
   heights, §2.4 reflow). `Open Draft / Processing` small button (right,
   above table) → Draft/Processing tab.
4. **Table card:** head row `Title | Type | Source | Status | Plays` (+ ⋯).
   Row: thumb 40×57, title (bold, ellipsis) + SX ID pill + warning badge
   (`⚠ Missing episode`, `18+ Adult · Hidden`) + meta line (year · language ·
   seasons/episodes or failure reason); Type; Source (provider/storage +
   quality); Status cell (Ready green / Broken red / Upcoming violet /
   Processing job pill + progress bar + step text `Encoding 720p on Oracle ·
   attempt 1/3`); **Player** small button (→ player popup, §5.3.1) or
   **Public view** button (→ public-view popup); Plays count; ⋯ menu.
   Footer: `Showing N titles` + Prev / page numbers / Next (50/page).
   Mobile: head hidden, row reflows (title + ⋯ first line, status second line
   indented 50px).
5. **⋯ title menu** (popup/modal): Edit, Replace source (new link), Player,
   Public view, QR & link, Hide/Unhide where applicable, Move to Trash,
   Delete forever (Trash tab only), Restore (Trash tab).
6. **States:** Draft/Processing tab shows processing queue (position, step,
   %, ETA, reorder / process-first / pause / cancel / Retry after 3 failed
   attempts); Broken tab = dead sources with reason + fix action; Missing
   episodes tab (yellow) → click episode → add source there; Upcoming =
   future-dated no-source; Trash = 30-day restore (files + SX ID kept), then
   permanent delete. Quality & Safety tab does not exist.
7. **5.3.1 Player popup** (wide modal): custom player preview (16/9, stage,
   caption, seek bar, controls: play, ±10s, Audio/Subtitles/Quality menus,
   fullscreen) + public-state line (`Public: Play` / `Coming Soon · ≈ N min` /
   `Hidden · 18+ Adult`). **Public view popup:** how the title appears publicly
   (Upcoming/Coming Soon/Ready/Hidden) with disabled CTA where applicable.
- **Empty states:** per tab — e.g. Broken: "No broken sources"; Trash: "Trash
  is empty"; search no match: "No titles match" + Clear.

### 5.4 Discover (`discover`)

**Layout:** page head with phase tabs → search card → trending rows (poster grids).

1. **Page head:** `Discover` + page tabs **Discover TMDB / Discover OMDb**
   (phase hidden if its API key is unset; OMDb = search + IMDb rating only,
   no trending).
2. **Search card:** input `Search TMDB…` (name/year) + **Search TMDB** primary.
3. **Rows** (`.dhead` heading + `.posters` grid 6/4/2, §2.5), in order:
   Trending Movies, Trending Series, Animation, Bangla, Hindi, Pakistani
   Drama, Korean. Poster card: art 2/3, rating badge top-left (`★ 7.8`),
   **In Library ✓** badge stacked below rating, title + year · type · language
   on art; button below: **Add** (primary) → Add Content pre-filled, or
   **In Library · Edit** (disabled-add state) → Edit that title. Cross-source
   In-Library detection (TMDB and OMDb agree). No Animation mixing rule is
   about public rows; Discover keeps its own Animation row as in preview.
- **Empty states:** search no results → "No results" + Clear; key missing →
  phase tab hidden, other phase shown.

### 5.5 Rows (`rows`)

**Layout:** page head → Hero card → page tabs → 3 stat cards → Home preview
card → row-control groups → Page structure card.

1. **Hero card:** head `Hero` + `{Page} · N / 5 slides` + Hero On/Off toggle +
   segmented page switch **Home / Movies / Series / Animation** (right).
   Stage (§2.9): slides with arrows + dots; below, 5 slot rows (number,
   title select, ↑ ↓ ✕; first ↑ and last ↓ disabled). 4–5 banners, pick/
   reorder/remove here; per-title Hero On/Off also in Add Content. Hero Off
   dims stage. Each page has its own hero + On/Off (Home = Movie+Series mixed).
2. **Page tabs:** **Home 🔒 / Movies / Series / Animation** (Home locked).
3. **Stat cards** (`.grid.g3`): Showing / Waiting / Off counts.
4. **Home preview card** (dark `#08080a`): head `Home preview` + `N rows` +
   LIVE pill; hero preview block with dots; then every row in order as a
   horizontal poster rail (§2.9) with row name + `N titles`, hover side
   arrows, Top-10 rank badges, progress bar on Continue Watching cards.
   Cards not clickable (mirror of live public site; updates when public
   design/data changes). Personal rows first: For You, Continue Watching,
   Because You Watched; then the 27 home rows (§5.5.1).
5. **Row controls:** grouped cards — **Personal 3/3 showing** (For You,
   Continue Watching, Because You Watched), **Top 5/5** (New on StreamX,
   Trending Now, Top 10 Bangladesh, OTT Platform, Upcoming),
   **Country & Industry 9/9** (Bangla Cinema, Kolkata Bangla, Bangla Natok,
   Hollywood, Bollywood, Korean, Turkish, Pakistani Drama, Pakistani Movies),
   **Dub 4/4** (Korean/Hollywood/Turkish Bangla Dub, Hindi Dub),
   **Genre 9/9** (Action, Drama, Comedy, Crime, Romance, Family, Horror,
   Science Fiction, Adventure). Each row line: name + title count + On/Off
   toggle; click row → row popup (minimum titles setting, default 6;
   personalized rows show from 1–2; current titles). Off → titles flow to
   other rows; On → they return. Empty rows auto-hide publicly; new
   category/language/platform auto-creates a row. One title one home row
   (New on StreamX exempt). One mixed OTT row on Home only.
6. **Page structure card:** Movies/Series serial list 50 + Load More default,
   rows-view toggle; Animation separate; **Search filters** toggle On.
- **5.5.1 Home rows (27, exact order):** New on StreamX, Trending Now,
  Top 10 Bangladesh, OTT Platform, Upcoming, Bangla Cinema, Kolkata Bangla,
  Bangla Natok, Hollywood, Bollywood, Korean, Turkish, Pakistani Drama,
  Pakistani Movies, Korean Bangla Dub, Hollywood Bangla Dub, Turkish Bangla
  Dub, Hindi Dub, Action, Drama, Comedy, Crime, Romance, Family, Horror,
  Science Fiction, Adventure. (+ 3 personal rows above them.)
- **Empty states:** row with 0 titles shows `0 titles` + Waiting state; hero
  with no slides → empty stage + slot selects still usable.

### 5.6 Requests (`requests`)

**Layout:** page head → request cards (single-column grid) → Comment
moderation link card → Searches-with-no-results card.

1. **Page head:** `Requests` + Realtime pill right.
2. **Request cards** (`.pcard`): thumb, title + year, meta `N requests · Type`
   / `Today` / `Yesterday`; actions right: **Dismiss** (small) + **Add**
   (small primary → Add Content pre-filled, TMDB match + poster) or
   **Review & add** when match is uncertain. Already-in-library requests show
   `In Library ✓` badge (+ Upcoming badge where applicable) and no Add.
   Publish notifies the requester only.
3. **Comment moderation** card: row `Comment moderation` + **Comments →**
   button → Comments section.
4. **Searches with no results** card: rows — quoted query, meta
   (type/language · Last 7 days), bar + `N searches`, **Add** small primary →
   Add Content pre-filled with that query.
- **Empty states:** no requests → "No pending requests"; no zero-result
  searches → "No missed searches this week".

---

### 5.7 Media Server (`media`)

**Layout:** page head → Providers heading + provider cards → Your storage
heading + storage cards → Provider performance card → Orphaned R2 files card →
Download settings card.

1. **Page head:** `Media Server` + **Add provider** primary → provider popup.
2. **Providers:** one `.pcard` per provider: logo tile, name + type badge
   (Embed / Direct-HLS / API provider) + `Ready ✓`/`Failed` badge (+ `Plays
   first` where applicable), meta `N titles live` (+ `· N broken`), mono
   template/base URL, **Edit** small primary right → provider popup.
3. **Provider popup (Add/Edit):** type picker first (Embed movie/episode
   template; Direct/HLS base URL+path+format; API provider base URL +
   Bearer/API-key header/Basic, masked key, endpoint; Upload/Storage
   S3-R2/Bunny endpoint/key/secret/bucket/CDN) — only that type's fields
   show; Save auto-checks; failure reason inside popup; success = Ready ✓
   card. Edit opens popup, never a form far below the fold.
4. **Your storage:** Cloudflare R2 + Oracle worker card (usage bar,
   `used / quota`, **Processing in Library** + **Settings** buttons →
   Library Draft/Processing and API Keys R2 popup) and Bunny Stream card
   (`used · N videos`, **Settings** → API Keys Bunny popup).
5. **Provider performance** card: row per provider — name, type, health label
   (Healthy/Slow/Weak) + score bar + score number.
6. **Orphaned R2 files** card: head + total size; rows (path + reason, size,
   **Delete** small danger → confirm modal). Manual delete only, never auto.
7. **Download settings** card: Website download toggle, App download toggle,
   Who can download select (All signed-in users / Premium only), Link expiry
   value. (Gate default OFF + premium until owner decides otherwise.)
- **Empty states:** no providers → "No providers yet" + Add provider; no
  orphans → "No orphaned files".

### 5.8 API Keys (`apikeys`)

**Layout:** page head → `.grid.g3` key cards (3 per row; 2 ≤1080px; 1 ≤560px).

1. **Page head:** `API Keys` + **Add API** primary → Add-API popup (pick
   provider first, only its fields open).
2. **Key cards** (whole card is button, §2.5): logo tile, name, status badge
   (**Ready ✓** green / **Failed** red / **Not connected** grey), `Configure →`
   right. Order: TMDB, Bunny Stream, Cloudflare R2, Resend Email,
   OpenSubtitles, Telegram Bot, Sentry, Facebook Page, Discord.
3. **Configure popup** per provider: all its fields (TMDB 1 / Bunny 3 / R2 4 /
   Resend 2 / OpenSubtitles 2 …), masked secret inputs, Save auto-checks,
   result = tiny Ready ✓ / Failed only (no Test button, no tested-ago text).
   Keys never shown in full, never in Backup/chat.
- **Empty state:** a provider with no key shows Not connected; card still
  opens its configure popup.

### 5.9 Auto Post (`telegram`)

**Layout:** page head → channel cards `g3` → `g21` (One post card + Templates
card) → `g21` (Recent posts + phone preview) → `g21` (Private alerts + phone
preview).

1. **Page head:** `Auto Post` + **Send test post** button (confirm modal:
   test goes to the real channel).
2. **Channel cards** (`.chan`): Telegram / Facebook / Discord — logo, name,
   handle/channel, `Connected ✓` / `Not connected`, Auto post toggle
   (disabled when not connected), **Configure**/**Connect** small button →
   API Keys popup for that channel. Off channels dimmed.
3. **One post, every channel** card: toggles — New title published, New
   episode, Coming Soon; Image `Auto` (banner/backdrop first, poster fallback).
4. **Templates** card: brand tabs Telegram/Facebook/Discord; template textarea
   (min-height 150px, mono variables); variable chips `{title} {year} {type}
   {rating} {quality} {language} {story} {link}` (click inserts); **Save
   template** primary (disabled until edited) + **Send test post**.
5. **Recent posts** card + **phone preview** (Telegram post mock: banner,
   caption, Watch button): rows title, time, per-channel Sent ✓ / Not
   connected. Preview switches with template tab (Telegram/Facebook/Discord
   post styles).
6. **Private alerts** card + phone preview (admin-only alert): toggles —
   Processing failed, Source broken, Site or API down, Admin login from a new
   device, Too many attempts, New request; **Send test alert** button.
- **Empty states:** no posts yet → "No posts yet"; channel not connected →
  toggle disabled + Connect button (honest state, never fake-connected).

### 5.10 Users (`users`)

**Layout:** page head → 4 stat cards → Sign-in methods `g4` → tabs + search →
user table card → `g2` (Account lifecycle + Per-user controls) → 2FA card →
`g2` Devices & 2FA.

1. **Page head:** `Users` + Realtime pill.
2. **Stats** (`.grid.g4.stats`): Total users, Online now, Premium, Banned.
3. **Sign-in methods** (`.grid.g4` method cards): Email + Password `On`,
   Google `Setup pending`, Sign in with Apple `Setup pending`, Guest `On`
   (icon tile + name + status badge; honest pending states).
4. **Tabs + search:** All / Active / Premium / Banned; search `Name or email…`.
5. **User table:** head `User | Login | Profiles | Last active | Status` (+ ⋯).
   Row: avatar initial, name + masked email, login method, `N profiles`,
   last active (`Active`/`1 hour ago`/…), status badge (Active/Premium/
   Banned/Guest), ⋯ → **user popup**: account details, activity, devices/
   sessions, force logout, IP ban (shared-network caution), 2FA status/reset,
   Premium grant/revoke, **Adult grant/revoke** (Door 1), direct message to
   this one user, edit/delete/reset. No all-user broadcast anywhere.
   Profiles: Free 3 / Premium 5 + Kids + PIN (main profile controls all).
6. **Account lifecycle** card rows: Email verification `Optional`, Forgot
   password status, Account deletion `Password + OTP`, Guest → account
   `Data kept`.
7. **Per-user controls** card rows: Ban/unban, Force logout everywhere,
   Premium status. (Actions live in the user popup; these rows are status.)
8. **Two-factor authentication (2FA)** card: Never forced `Opt-in`, Lost
   phone `Recovery available`.
9. **Devices & 2FA** card: Device list / 2FA status / Log out all devices
   (`In user menu`), 2FA reset + **Reset** small button.
- **Empty states:** filter/search no match → "No users match"; banned tab
  empty → "No banned users".

### 5.11 Premium & Coin (`premium`)

**Layout:** page head → 4 stat cards → `g2` (Premium plan & price + Payment
verification) → "Coin & Referral" heading → Coin card + Referral card →
Guest card. (Coin/Referral/Guest cards stack full-width in preview order
after the heading; keep that order.)

1. **Page head:** `Premium & Coin` + status pill (e.g. `Gateway later` while
   no gateway keys — honest state).
2. **Stats:** Premium user, Payments to verify, Coins issued, Referral.
3. **Premium plan & price** card: `Price not set yet` badge while unset;
   Free row (Ads · 3 profiles, `With ads`), Premium row (Zero ads · 5
   profiles · download, `Ad-free`); Monthly price (BDT) + Yearly price (BDT)
   inputs in `g2`; Premium starts instantly `Auto`; Auto-expire to Free
   toggle; Grant/revoke Premium → **Users →** button; **Save plan** primary
   (disabled until edited). Price 0 + on-sale must never enable Subscribe.
4. **Payment verification** card: `N waiting` badge; queue rows (user ·
   method bKash/Nagad/card · plan, masked txn, paid-ago, state
   `Needs re-check`) with **Re-check** / **Activate Premium** (primary) /
   **Dismiss** (danger) small buttons; method toggles bKash/Nagad, Debit/
   credit card; Subscription history `Auto`. Rule: never ask the user to pay
   again; pending re-check queue; activation period starts at verification.
5. **Coin — earn & spend** card: `g2` fields Coin per rewarded ad, Max
   rewarded ads/day, Daily sign-in coin, Rewarded ad length select
   (Skippable after 5 sec / Watch full ad); spend rows 1 day = 100 coin,
   2 days = 180, 3 days = editable coin input, 7 days = 500 (maximum —
   coin never buys more than 7 days); Adjust a user's coin → **Adjust**
   popup; **Save coin rules** primary.
6. **Referral** card: Coin per referral, New user gets (coin) in `g2`;
   Referral trial length tabs **3 days / 14 days** (owner undecided — keep
   both, default 3); Same device/fake account guard toggle; Referral history
   rows (inviter, joined/pending, coin credited / Held); **Save referral
   rules** primary.
7. **Guest — first 3 days ad-free** card: Ad-free days number input (default
   3), After-that sign-in popup select (Small on every entry / Once a day /
   Off) in `g2`; Day 1–3 / Day 4 onward / Guest signs up status rows;
   **Save guest rules** primary.
- **Empty states:** verification queue empty → "No payments waiting";
  referral history empty → "No referrals yet".

### 5.12 Comments (`comments`)

**Layout:** page head → Comment rules card → tabs → comment cards.

1. **Page head:** `Comments`.
2. **Comment rules** card: Normal comments auto-publish toggle; Suspicious
   comments held toggle; Approve/Reject `Auto notify` row. (Account required
   to comment; auto-approve; suspicious → review; user notified either way.)
3. **Tabs:** **Review N / Published N**.
4. **Comment cards** (`.pcard`): avatar initial, name · title · time ago,
   state badge (`In review · External link` / `Abuse detected` / `Spam
   pattern`), comment text; Review tab actions **Reject** (danger) +
   **Approve** (primary) small buttons; Published tab: owner **Delete**.
- **Empty states:** Review empty → "Nothing to review"; Published empty →
  "No published comments".

### 5.13 Announcements (`announcements`)

**Layout:** `g21` — left (2fr): New announcement card + App preview;
right (1fr): Live now + Previous; then Announcement rotation card full width.

1. **New announcement** card: Title input, Message textarea, Website toggle,
   App toggle, Duration select (3 days / 7 days / Until I turn it off),
   **Publish announcement** primary (disabled until edited/valid).
2. **App preview:** phone mock (Notice, title, message, **OK** primary full
   width) + poster tiles row under it.
3. **Live now:** current announcement title, Website/App On-Off badges,
   **Turn off** small danger. **Previous:** ended rows (title, date · duration,
   `Ended` badge).
4. **Announcement rotation** card: ordered slides (1 · Announcement,
   2 · Premium/ad-free, 3 · Telegram) each with On/Off toggle; Rotate every
   N seconds number input (3–30, width 84px); **Save rotation** primary.
   Announcements must be admin-editable end-to-end (no built-in slides that
   admin cannot see/edit).
- **Empty states:** nothing live → "No announcement live"; no previous →
  section hides or "No previous announcements".

### 5.14 Ads / Income (`ads`)

**Layout:** page head → placement cards `g3` (6 cards) → Player ad rules card
→ Income card.

1. **Page head:** `Ads / Income` + status pill `Ad network not connected`
   (honest; ads fail-closed — no empty ad-code boxes loading publicly).
2. **Placement cards** (`.grid.g3`, art tile + name + toggle): Strip under
   hero; Detail, above screenshots; Detail, below screenshots; Own player —
   start/mid/end; Embed player — start only; Rewarded ad (coin). Each with
   On/Off toggle (default Off until network connected).
3. **Player ad rules** card (`g2` rows): Own player pre-roll toggle, mid-roll
   toggle, post-roll toggle, Mid-roll at minutes input (`e.g. 30, 60, 90`),
   Embed pre-roll only toggle, Popup ads in player toggle (default Off),
   Rewarded ad prompt after select (Every 1 hour / About every 1.5 hours /
   Off); **Save ad rules** primary. Premium/coin ad-free overrides all;
   guest 3-day rule lives in Premium & Coin (not duplicated here).
4. **Income** card: **Connect ad network** small button right; `g3` figures
   Today / This month / Total (`—` until connected, never fake numbers).
- **Empty state:** not connected → figures `—` + Connect button; placements
  remain toggleable but serve nothing until connected.

### 5.15 App (`app`)

**Layout:** page head → `g3` (Maintenance, Download, …) → App version &
force update card → `g2` (App health + App Activity). App work is paused;
this section is control-only, exactly as preview (simplified 3 groups;
removed clutter never returns).

1. **Page head:** `App` + `App paused` pill.
2. **1 · Maintenance & warning** card: Maintenance mode toggle, Warning popup
   toggle, Popup message textarea, Minimum supported version input.
3. **2 · Download** card: App download toggle, MKV file check status,
   Player errors (7 days) count.
4. **App version & force update** card: mode picker cards (breaking change =
   mandatory at once, popup every entry; bug-fix = 3/5/7-day grace then
   mandatory); New version + Older versions stop working inputs; **Apply
   rule** primary + **Emergency: lift the rule**; phone preview (Update
   required + **Update now**). Confirm modal before applying (affects every
   phone).
5. **App health** card: Titles failing to play / Crash / Broken downloads
   (`No data` until real data — never invented). **App Activity** card:
   `Last 30 days` + **View activity** primary → grouped activity popup
   (30-day auto-delete).
- **Empty states:** health `No data`; activity empty → "No app activity".

### 5.16 Site / SEO (`seo`)

**Layout:** `g2` (Site + SEO) → Addresses card → Help/Terms/DMCA editor card
→ Sitemap card.

1. **Site** card: Site name, Tagline, Telegram inputs; **Save** primary
   (disabled until edited).
2. **SEO** card rows: Structured data `Ready`, IndexNow status, Cloudflare
   Analytics `Running` (real states only).
3. **Addresses** card rows: mystreamx.site / admin.mystreamx.site /
   api.mystreamx.site / media.mystreamx.site, each `Live` badge.
4. **Help / Terms / DMCA editor** card: Terms & Conditions, Privacy Policy,
   DMCA, Help Center rows, each **Edit** small primary → editor popup
   (textarea + Save). Public pages open without sign-in, no home-bypass.
5. **Sitemap** card: head `Sitemap` + address + `Automatic ✓`; stats `g4`
   (URLs / Titles / Pages & rows / Excluded); sub-sitemap rows
   (sitemap-movies/series/animation/pages.xml + counts + `Ready`);
   Last regenerated; Search engines `Connected`; buttons **View sitemap**
   (primary → sitemap popup with XML), **Regenerate now**, **Copy sitemap
   address**. Sitemap auto-generates (slug+SX ID canonical); IndexNow on
   publish; structured data from real TMDB data only.
- **Empty states:** counts show real 0/`—`, never sample numbers.

### 5.17 Security (`security`)

**Layout:** page head → Log retention card → sub-tabs → tab panels.

1. **Log retention** card: head `Log retention` + `30 days` badge; row
   `Login Activity · Audit Log · App Activity` + `Automatic`. All logs
   incl. Audit auto-delete after 30 days.
2. **Sub-tabs:** **Account Security / Active Sessions / Login Activity /
   Sign-in methods / Audit Log**.
3. **Account Security** (`g2`): Access card (Cloudflare Access On, StreamX
   login On, PC QR + phone Face ID status, 24-hour session On); Key security
   card (Strengthen encryption key `Your action`, No public admin link On).
4. **Active Sessions:** **Log out everywhere** danger (confirm modal — this
   device also logs out); session rows (device · browser, `This device` /
   `New device` highlight, place · ago · method · masked IP) with
   **Recognise** + **Log out** small buttons per other session.
5. **Login Activity:** filter tabs All / Successful / Failed / Blocked +
   search `Device, place, IP…`; rows (result badge, device, method/reason,
   masked IP, time; new-device highlight); pagination (10–20/page).
6. **Sign-in methods** (`g2` + `g2`): Step 1 · Cloudflare Access card
   (iPhone Face ID, Android fingerprint, Email code alone Off); Step 2 ·
   StreamX Admin card (Face ID/fingerprint, PC QR → phone Face ID status,
   Email code Fallback, Password Removed); Passkeys card (rows + **Remove
   passkey** danger; current passkey cannot be removed); Recovery codes card
   (`N remaining`, **View codes** primary → one-time-view modal, **Generate
   new**). Passwordless variant is NOT owner-approved — do not build it
   without his decision + recovery.
7. **Audit Log:** filter tabs All / Content / Users / Settings / Security +
   search `Title, user or setting…`; rows (category badge, action, change
   detail, device, time); pagination.
- **Empty states:** no sessions beyond this device; log filters no match →
  "No entries match".

### 5.18 System / Backup (`system`)

**Layout:** page head → `g21` (Full database backup left 2fr; Services +
Activity right 1fr stacked).

1. **Page head:** `System / Backup` + version pill + **Back up now** button.
2. **Full database backup** card (catalog + users + profiles + My List +
   history + requests — full DB, not catalog-only): **Backup interval**
   chips 1/5/7/30-day + custom days input (width 88px) + **Save** primary;
   Current schedule row (`Every N days · next {date}`); Monthly restore test
   row (`Last test: {date} ✓` + **Test now** small); **Copies** rows
   (date, `Latest` badge, titles · users · size · private R2) with
   **Download** + **Restore** (danger → confirm modal naming the copy).
   Keep latest 4 copies in private R2 bucket.
3. **Services** card rows: Website, Admin, API, Database, Storage, Oracle
   worker, Error monitoring — each host/provider meta + status badge
   (Live/Ready/Running/Later + honest warnings, e.g. egress reset date).
4. **Activity** card: grouped Today / Yesterday / This week rows (event +
   time/count).
- **Empty states:** no copies yet → "No backups yet" + Back up now; activity
  empty → "No activity".

---

## 6. Cross-section rules (from spec, binding on the build)

1. **Publish states:** Save → Draft/Processing (not in main Library, not
   public) until metadata+source complete → auto-publish. Upcoming =
   future-dated + NO source (Coming Soon + Remind Me publicly, no Play/rating,
   not counted missing until release passes). Coming Soon = source added,
   processing (approx timer only). Future-dated WITH source is playable.
2. **Processing:** Oracle worker serial queue, reorder/emergency-first,
   pause/cancel, 3 auto-retries → Failed + Telegram private alert + Retry.
   Steps Downloading → Encoding → Uploading R2 with live %; H.264+AAC packaged
   without re-encode where possible; audio-import without video re-encode.
   Admin delete syncs to R2 except Trash keeps files 30 days.
3. **Rows/Hero:** §5.5 order/logic; hero per page On/Off, 4–5 slides;
   Top 10 Bangladesh by BD views with small rank badge; one mixed OTT row;
   Movies/Series serial+Load More default with rows toggle; Animation fully
   separate (own hero/rows, no Bangla row there, never in other sections).
4. **Adult two doors:** manual Adult toggle hides everywhere incl. search;
   visible only with BOTH admin per-user grant (Users popup) AND user's own
   profile 18+ toggle; Adult row exists publicly only when both open.
   TMDB 18+ (violence) stays public.
5. **Accounts:** guests watch everything except Adult; first 3 days ad-free,
   then ads + small sign-in popup; root `/` login-first; profiles Free 3 /
   Premium 5 + Kids + PIN; cloud My List/Continue/History per profile;
   Continue Watching click resumes exact spot (no Resume/From Start popup);
   notifications automatic (ban/premium/security/new title/request/comment),
   manual message to ONE user only, no broadcast, no notification admin UI.
6. **Premium/Coin:** Free = ads, Premium = ad-free auto-expire; coin buys
   1/2/3/7-day ad-free max 7; referral coin most; payment pending re-check,
   never pay again; price 0 never enables Subscribe.
7. **Download:** website + app; manual link (R2 auto-fill); default OFF +
   premium; own/licensed flagged only; embed never; guests never.
8. **Security:** Cloudflare Access (passkey) + StreamX admin login, no
   loophole; keys masked; viewers never see provider names; all logs 30-day
   auto-delete; CSP never weakened; zero console/network errors.
9. **Performance/SEO:** speed > SEO > performance > glass; compact precise
   design (widening ≠ enlarging); skeletons match layout; 50/page; SX ID
   canonical + short link; auto sitemap + IndexNow.
10. **Never re-propose (rejected):** bulk, saved filter, extra shortcuts,
    undo, Google-index page, row pin, poster A/B, one-click hide,
    report-broken-link, Bangla-subtitle priority, EarnVids, CloudStream,
    free embed resolvers, feedback/data-download, notification/playback/
    login-poster admin UI, duplicate Ads controls, Public Site admin section.

## 7. Acceptance checklist (verify visually, PC + mobile, every control)

- [ ] Shell: 254px sidebar, brand once, realtime pill, nav order/groups/badges
      (§3.1), owner footer; topbar search-icon+CtrlK once, LIVE+clock, bell
      icon only with popup, avatar; **no PREVIEW pill, no logo/search duplicate,
      no "Admin alert" text**.
- [ ] Content max-width 1320px, padding 36/40/84; card radius 16px padding
      22px; tokens/typography per §2 (compact — compare side-by-side with
      preview at same viewport; nothing enlarged).
- [ ] Dashboard exact: Website-running bar + popup; 4 stats one row
      (Online Now, Plays Today +%, Total Titles, Users +today); Needs
      attention 4 one row with correct destinations; Recent ~12 left +
      Catalog right + Storage & worker right (`g21`); Today's tasks full-width
      below with working Add/Add-season.
- [ ] Add Content exact: Movie/Series/Animation tabs; one search box + year;
      Details fields/pickers (Genre 49, OTT 75, collapsed+search, AUTO tags);
      poster/banner; episodes + partial publish; 4 source types with per-type
      forms; Track Manager; Skip marker; download links + probe; SX ID;
      Adult+Hero bar above Save draft / Submit-Publish; required-field
      amber+shake, no standing checklist.
- [ ] All 18 sections present in sidebar order, each matching §5 block order,
      fields, buttons, popups, destinations, empty states; no proposals page,
      no login explainer, no Bangla helper text, professional English only.
- [ ] Breakpoints: 1080 (g4/g3/posters), 900 (drawer, 1-col, table reflow),
      560 (stats stay 2-col, 16px inputs, LIVE text hides); no bottom bar;
      no horizontal overflow/clipping on PC or mobile.
- [ ] Every button/popup works on PC and mobile; no dead/toast-only clicks;
      Save disabled-until-edited pattern; destructive confirms; Ctrl+K search
      scoped + Edit destination; refresh stays on section; Back never exits
      to public site.
- [ ] Real data only (no sample titles/numbers), real-time counters/processing,
      honest Not-connected/Failed/No-data states, masked keys/emails/IPs,
      Bangladesh dates/times.
- [ ] Screenshot audit vs locked preview (desktop + mobile, each section)
      attached to the delivery report; differences listed, not hidden.

## 8. Known preview-vs-production deltas (explicit, do not "fix" silently)

1. Recent activity: preview sample renders 6 rows; production target ~12 (§5.1).
2. Preview topbar still contains PREVIEW pill + "Admin alert" text; production
   removes both (§1) — this is an owner lock, not a design change.
3. Preview sample values (counts, titles, prices, dates) are shape examples
   only; production binds real data with identical layout.
4. Referral trial 3 vs 14 days, premium price, download gate, Skip Intro
   marker, passwordless login: undecided — keep preview controls/defaults
   stated in §5, do not decide in code.
5. App section reflects paused app state; controls ship as preview, app work
   resumes only after website launch.

## v4.5.0 function matrix (2026-12-23)
Every preview control must act: nav 18 sections, Ctrl+K search (1), bell popup, LIVE Dhaka clock, Website-running popup, dashboard 4 stats/4 attention/Recent 12/Catalog/Storage/Today tasks, Add Content Movie/Series/Animation+TMDB/IMDb+chips(49 genre/75 OTT collapsed)+cast slide+episode Auto Add+watch source+track/skip/download/SX ID/Adult/Hero, Library tabs/search/Edit popup/3-dot, Discover TMDB/OMDb phases+In Library, Rows page tabs+hero slides+toggle, Requests, Media provider popup CRUD, API Keys configure popup auto-check, Auto Post FB/Discord/Telegram templates+test, Users popup premium/adult/ban, Premium/Coin/referral/guest save, Comments approve/reject, Announcements publish/rotation, Ads save, App force-update, Site/SEO save, Security sessions/pager/passkey/recovery, System backup interval/test/restore/download. No sample data, no duplicate search/logo, no PREVIEW pill. Animation hero/rows separate from Home/Movie/Series.
