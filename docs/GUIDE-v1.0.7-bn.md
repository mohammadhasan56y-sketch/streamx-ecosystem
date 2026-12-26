# StreamX v1.0.7 — Guide (বাংলা)

Live v1.0.5 human audit-এর নতুন problem গুলোর fix। v1.0.6-এ already
fix ছিল এমন জিনিস (embed placeholder, Add API group, Bunny পূর্ণ form,
provider remove, Library Movies tab) আবার বদলানো হয়নি, test-এ confirm।

## কী fix হলো
1. **Watch source হারাবে না** — Embed+provider বাছলেই source form-এ
   থাকে, Publish-এ source সহ save হয়। আলাদা "Save source" চাপা
   বাধ্যতামূলক নয়। Source ছাড়া publish চাপলে warning আসবে —
   Draft/Upcoming হিসেবে save হবে, চুপচাপ Ready হবে না।
2. **Status একটাই সত্য** — source নেই = No source/Draft (future date
   হলে Upcoming/Coming Soon), Ready নয়। Library tab, badge, Dashboard
   count, public site — সব একই নিয়ম।
3. **Detail canonical** — movie page এখন `/movie/<slug>-<sxid>`,
   series `/series/<slug>-<sxid>`; পুরনো `/title/…` link নিজে
   canonical-এ redirect হবে। Admin-এ দেখানো canonical link-ও একই।
4. **Play চাপলে সৎ message** — source না থাকলে "Coming soon — no
   playable source yet" বলবে, নীরব থাকবে না।
5. **Detail-এ cast/trailer/screenshots** দেখা যাবে (data থাকলে)।
6. **Site/SEO মিথ্যা Live নয়** — domain connect না থাকলে আসল অবস্থা
   (Domain not connected — testing) দেখাবে। Domain attach এই round-এ নয়,
   তাই mystreamx.site এখনো আগের মতোই থাকবে।
7. **Dashboard duplicate activity** বাদ; Oracle status Dashboard আর
   System-এ একই।
8. **Cast-এ Director mislabel** fix; IMDb rating খালি হলে সৎভাবে খালি।
9. **Rows preview-তে আসল title** দেখাবে; hero খালি থাকলে সাম্প্রতিক
   playable title দিয়ে auto-fill (সর্বোচ্চ 5)।
10. **Not-connected control disabled** — Auto Post Send test/trigger,
    Users password-reset (user না বাছলে), Premium payment method
    (price blank হলে) — কারণসহ বন্ধ থাকবে।
11. **Backup লেখা সৎ** — R2 connect না থাকলে "private R2" বলবে না;
    copy সংখ্যা আসলটা দেখাবে।
12. **Web card ঠিক** — raw timestamp-এর বদলে rating/বছর, overview
    মাঝ-শব্দে কাটবে না, একই movie অনেক row-তে repeat হবে না
    (New on StreamX বাদে), Top 10-এ ১০টা না থাকলে row লুকানো।
13. **Egress কম** — Dashboard poll শুধু Dashboard page-এ, 2 মিনিট
    পরপর, tab লুকানো থাকলে নয়।
14. **Loading ঝলক বাদ** — Library/Media Server-এ skeleton, data আসার
    আগে "খালি" বলবে না।

## Owner verify (push-এর পর)
1. Discover থেকে movie Add → Embed provider বেছে সরাসরি Publish —
   Library-তে Source দেখা যায় কিনা, status Ready কিনা।
2. Source ছাড়া একটা publish করে দেখুন — warning আসে কিনা, status
   No source/Draft কিনা, public-এ Play চাপলে message আসে কিনা।
3. Movie detail link `/movie/…` কিনা, cast/trailer/screenshots আছে কিনা।
4. Rows page-এ preview title আর hero দেখা যায় কিনা।
5. Site/SEO-তে Live-এর বদলে আসল অবস্থা লেখা কিনা।
6. Auto Post/Users/Premium-এ অসম্পূর্ণ অবস্থায় button বন্ধ কিনা।

## Deploy steps
1. ZIP নতুন খালি folder-এ খুলুন (পুরনো folder-এ paste/Replace নয়)।
2. ওই folder থেকে GitHub-এ push করুন আগের নিয়মে।
3. **নতুন SQL লাগবে না, env বদল লাগবে না।**
4. Vercel-এ ৩টা project Ready হলে উপরের verify list check করুন।
