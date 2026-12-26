# StreamX v1.0.5 — A-to-Z code audit (2026-12-23)

Code-level যাচাই: প্রতিটা admin section-এর GET/save route, button action,
popup, আর public মূল flow। Live browser audit আলাদা — এটা code প্রমাণ।
Test: `apps/api/tests/v105-fix.test.js` 55 pass, `auth-save.test.js` 38 pass,
web+admin build PASS।

## এই round-এ fix হলো
1. Checking sign-in flash — nav `<a>` full reload ছিল; এখন Next Link +
   auth cache (module+sessionStorage), dashboard fetch একবার।
2. API key Ready দেখাত না — save-এ আসল auto-check (TMDB/OMDb/Bunny):
   ready/failed/unchecked সৎ status; popup success-এ নিজে close, card
   সঙ্গে সঙ্গে update, failed-এ popup খোলা থেকে কারণ।
3. Discover লুকিয়ে থাকত — saved key থাকলেই phase; phase/source param মিল।
4. Add Content no-result — discover contract camelCase (tmdbId/poster/
   inLibrary), নাম/TMDB ID/TMDB link/IMDb ID/link সব detect, detail
   prefill (cast/banner/genre/runtime/OTT/age), Discover Add সরাসরি
   TMDB ID দিয়ে prefill।
5. Movie save fail-এর লুকানো কারণ — TMDB age 'PG-13' DB constraint
   ভাঙত; এখন 13+ scale-এ map + API sanitize।
6. Library poster/SX ID দেখাত না — titles API-তে camelCase alias।
7. Bunny connect — auto-check, Media Server-এ Bunny Stream + Oracle+R2
   আলাদা type, storage card-এ আসল status।
8. Sidebar scroll — preview CSS-এর overflow-x:hidden sticky ভাঙত;
   globals supplement-এ overflow-x:clip, preview মাপ অপরিবর্তিত।
9. Bell alerts — API object দিত, shell array চাইত; এখন alert list +
   counts, dashboard camelCase stats/attention/activity/tasks/services।
10. Library broken-check card + System next-backup data যোগ।

## Admin section অনুযায়ী অবস্থা (code-level)
- Dashboard: stats/attention/activity/catalog/storage/tasks/alerts — কাজ করে।
- Add Content: search/detail/submit/source/tracks/downloads/skip — কাজ করে
  (TMDB key valid থাকলে; owner-এর key valid প্রমাণিত)।
- Library: tabs/search/actions (trash/restore/hide/check-now) — কাজ করে।
  R2 source delete 501 honest (wired নয়)।
- Discover: TMDB rows/search, OMDb search — কাজ করে।
- Rows: row toggle/min/structure/hero/collections — route আছে, save হয়।
- Requests: list/dismiss + search-misses — কাজ করে।
- Comments: approve/rules — কাজ করে।
- Media Server: provider CRUD (embed/hls/api/upload/oracle_r2/bunny),
  download settings — কাজ করে। R2 orphan delete 501 honest।
- API Keys: save+auto-check TMDB/OMDb/Bunny; বাকি provider
  'Saved — not checked' honest badge।
- Auto Post: settings/template/triggers save হয়; আসল send wired নয়
  (501 honest, মিথ্যা sent নয়)।
- Users: list/stats/ban/unban/message/reset-password action আছে;
  reset email sender wired নয় (501 honest)।
- Premium & Coin: plan/methods/coin/referral/guest/payment activate —
  route আছে; payment gateway connected নয় (gatewayConnected=false honest)।
- Announcements: publish/turn-off/rotation — কাজ করে।
- Ads/Income: placement/rules save; ad network connected নয় honest।
- App: maintenance/force-update/download settings — save হয়।
- Site/SEO: site/seo/docs save, sitemap regenerate — route আছে।
- Security: sessions/logout/recovery codes/passkey list — কাজ করে;
  passkey register ceremony এই round-এ যাচাই হয়নি।
- System/Backup: backup now/interval/restore-test — কাজ করে;
  আসল restore wired নয় (501 honest)।
- Login/Setup/Logout: কাজ করে, cache সহ।

## Public flow (code-level)
- Login/register/guest, home/catalog/search/title detail/comments/play
  request, my-list, notifications, premium/coins/plans, legal pages —
  route + frontend call মিলেছে। Title publish → public catalog/search-এ
  আসা test-এ প্রমাণিত। Payment gateway ছাড়া premium কেনা সম্পূর্ণ নয়
  (honest), download gate setting অনুযায়ী।

## এখনো বাকি (পরের round, owner একটা একটা বললে)
- Auto-post আসল send, R2 orphan/source delete, backup restore,
  reset-password email, payment gateway, passkey ceremony,
  বাকি provider auto-check (R2/Resend/Telegram/etc),
  web icon size + footer spacing (আগের তালিকা, design round)।
