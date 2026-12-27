# StreamX v1.0.8 — Visual audit + fix (local render, live proof owed)

Admin: data cache SWR (page change reload নয়), skeleton not red banner, Library
Type/Source/Status/Plays, Direct/R2/Oracle/Bunny custom player popup, Embed
Public view (security: embed iframe admin origin-এ চালালে provider referrer/CSP
ঝুঁকি; public view-তে owner test করতে পারেন, admin session নিরাপদ থাকে),
API Keys flat page + grouped Add API popup (Metadata 3 incl Fanart, Video
Storage 5 incl Cloudflare Stream/Mux/Oracle, unlimited One/Two instance),
backup আসল download/restore-test/restore, Modal typing focus bug fix,
episode provider click-এ সব auto source + Coming Soon, Bunny Start upload +
Processing/Ready/Failed signal, Processing tab/progress, dashboard counts
একই rule, autocomplete off, OMDb rating 1 decimal, Rows animation বাদ+dedupe.

Public: presence heartbeat, hero More Info/icon preview মাপ, hover Play/Plus/
Like/Arrow + match/age/runtime/quality আসল data-তে, animation isolation,
skeleton+cache (refresh-এ তাৎক্ষণিক, পেছনে update), footer preview, detail
cross/trailer/cast/screenshots/leaderboard ad উপরে+নিচে, popup prefetch একবারে
পুরো, My Request sign-in gate, search preview box.

API/DB: presence 60s TTL, OMDb base URL/params/default term/error সৎ,
api_keys instance (SQL v1.0.8), backup download/R2/restore, episode
auto-source, request 401 guest, animation/row dedupe, Bunny create+fetch+
status poll+webhook HMAC, সব upload-এ processing truth, counts এক সংখ্যা,
likes endpoint.

Honest বাকি: live audit owner push-এর পর; Auto Post/Site-SEO domain/App পরে;
Oracle আসল processing worker, payment gateway, passkey পরে; HLS admin player
Chrome-এ hls.js runtime load।
