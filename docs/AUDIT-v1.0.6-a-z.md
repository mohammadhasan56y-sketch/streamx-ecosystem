# StreamX v1.0.6 — A-to-Z audit (2026-12-23, movie-add round)

Owner movie add করে পাওয়া problem-এর code audit + fix। Live browser
audit আলাদা চলছে — এটা code/test প্রমাণ, live দাবি নয়।
Test: `v106-fix.test.js` 34 pass, `v105-fix.test.js` 55 pass,
`auth-save.test.js` 38 pass, web+admin build PASS।
নতুন SQL লাগবে না, env বদল লাগবে না।

## এই round-এ fix হলো
1. Discover ধীর / Add form দেরি — 7 feed-এর জন্য 7টা library query
   ছিল; এখন 1টা। Rows server cache 5 min, detail 10 min, provider key
   1 min; Discover page session cache + skeleton; Add click-এ form
   সঙ্গে সঙ্গে ভরে, detail পরে merge। Admin data 30s cache — page
   click-এ একই data বারবার fetch নয় (egress সচেতন)।
2. Age rating বসত না — US cert না থাকলে BD/IN/GB/CA/AU/KR/DE/FR
   fallback, UA/12A/15 ইত্যাদি map, form-এ 7+/13+/16+/18+ বসে ও save থাকে।
3. SX ID/canonical/short — submit-এ SX ID (DB sequence, never reuse),
   canonical `/title/<slug>-sx1001`, short `/s/SX1001`, `/movie/...`
   form-ও resolve; form/Library/detail/share-এ link + copy; sitemap.xml
   canonical URL সহ auto (API `/v1/public/sitemap`, 1h cache)।
4. Library Movies tab খালি — frontend 'Movie' খুঁজত, DB type 'movie';
   এখন lowercase contract। Type/Source/Status column preview অনুযায়ী
   (Movie/Series/Animation, Embed/Direct + provider, Ready); Direct =
   Play popup, Embed = Public view (আসল public page); 3-dot menu:
   Edit / View website / Recheck source / Post again / Replace source /
   Copy short link / Trash (+Restore/Delete forever)।
5. Edit কাজ করত না — edit load এখন পুরো data (source/provider/rows/
   age/poster/banner/trailer/downloads/tracks/skip/qualities/dub),
   submit library id দিয়ে update, children replace, SX ID অপরিবর্তিত,
   test-এ persist প্রমাণিত।
6. Embed template auto-fill (সবচেয়ে বড়) — provider click-এই link
   তৈরি: {tmdb} {tmdb_id} {id} {imdb} {imdb_id} {season} {episode}
   সব form, সব occurrence; series-এ episode template + season/episode
   ঘর; TMDB ID/provider বদলালে link আবার তৈরি; link ঘর editable।
   কোনো provider নাম/link hard-code নয়।
7. Media Server provider remove — confirm সহ, title-এ ব্যবহৃত হলে
   সতর্কতা + source link রেখে provider unlink; edit config merge
   (আগের field মুছে না)। Add Provider প্রতি type-এর আসল field:
   Embed / Direct-HLS / API / Upload / Oracle+R2 (R2 + worker) / Bunny।
   সব secret encrypted, plain config-এ নয়।
8. Bunny পূর্ণ field সব জায়গায় একই: Library ID, Library API key,
   Read-only API key, CDN hostname, Webhook secret — API Keys, Media
   Server, Add API। Auto-check library key দিয়ে।
9. Add API popup preview group অনুযায়ী: Metadata & Images, Video
   Storage, Subtitles, Email & Alerts, Error & Analytics, Social Auto
   Post, Other — প্রতি provider-এর নিজের field, status সহ। API Keys
   page-ও grouped; OMDb/Oracle/Other card যোগ। Status stored check
   থেকে সঙ্গে সঙ্গে (cache সহ), page load-এ নতুন check-এর অপেক্ষা নয়।
10. Backup R2 — R2 key থাকলে আসল SigV4 signed PUT upload, status
    uploaded_r2; না থাকলে honest not_connected + JSON download।
    System page-এ destination badge + note।
11. Poster/banner/trailer verify — preview sample + size উল্লেখ থাকে,
    trailer ঘর editable YouTube link, public detail-এ Trailer button।
12. Post again / Recheck — Library menu থেকে; channel connected না
    থাকলে honest 501, থাকলে queue log।

## বাকি তালিকা (honest, পরের round)
- Premium/Coin/Comments গভীর audit — owner বলেছেন পরে।
- Auto-post আসল send (Telegram/FB/Discord) — queue পর্যন্ত, send wired নয়।
- R2 orphan/source delete, backup restore, reset-password email — 501 honest।
- Payment gateway, rewarded ads, Oracle worker আসল processing,
  direct upload byte transfer, passkey ceremony — not connected honest।
- বাকি provider auto-check (R2/Oracle/Resend/Telegram/Sentry/FB/Discord/
  OpenSubtitles) — Saved — not checked badge, মিথ্যা Ready নয়।
- Design ছোট problem (web icon size, footer spacing) — owner একটা
  একটা করে বললে fix, এই round-এ ছোঁয়া হয়নি।
- IndexNow publish ping — sitemap আছে, ping wired নয়।
