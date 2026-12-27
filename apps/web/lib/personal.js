/* Browser personal rows (owner v1.0.43): no account, so taste
   lives in THIS browser only (localStorage) — nothing is sent
   to the server. For You appears after a few days of use
   (>=3 days since first visit AND >=5 distinct titles played),
   Continue Watching lists played titles (embed playback cannot
   report progress, so it is honestly "what you played", newest
   first), Because You Watched matches the latest play's
   genre/industry. Animation plays never enter Home personal
   rows (Animation isolation). Items always resolve against the
   live catalog pool, so a deleted/broken title disappears
   instead of resurrecting from a stored snapshot. */
const KEY = 'sx_personal_v1';
const DAY = 86400000;
export const FOR_YOU_MIN_DAYS = 3;
export const FOR_YOU_MIN_WATCHES = 5;

const keyOf = (t) => String(t?.sxId || t?.sx_id || t?.id
  || t?.slug || t?.title || '').toLowerCase();

function read() {
  try {
    const raw = window.localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') {
      return { firstSeen: data.firstSeen || Date.now(),
        watches: Array.isArray(data.watches) ? data.watches : [] };
    }
  } catch { /* private mode */ }
  return { firstSeen: Date.now(), watches: [] };
}
function write(data) {
  try { window.localStorage.setItem(KEY, JSON.stringify(data)); }
  catch { /* private mode: personal rows just stay off */ }
}
/* First visit stamp starts the For You clock. */
export function touchPersonal() {
  if (typeof window === 'undefined') return null;
  const data = read();
  write(data);
  return data;
}
export function recordWatch(title) {
  if (typeof window === 'undefined' || !title) return;
  const data = read();
  const k = keyOf(title);
  if (!k) return;
  const prev = data.watches.find((w) => w.key === k);
  const entry = {
    key: k,
    title: title.title || '',
    type: title.type || '',
    isAnim: !!title.isAnim,
    genres: title.genres || [],
    industry: title.industry || null,
    languages: title.languages || [],
    at: Date.now(),
    plays: (prev?.plays || 0) + 1,
  };
  data.watches = [entry,
    ...data.watches.filter((w) => w.key !== k)].slice(0, 60);
  write(data);
}

const tasteScore = (t, profile) => {
  let s = 0;
  for (const g of t.genres || []) s += (profile.genres[g] || 0) * 3;
  if (t.industry) s += (profile.industries[t.industry] || 0) * 4;
  for (const l of t.languages || []) s += profile.languages[l] || 0;
  if (t.rating) s += t.rating / 10;
  return s;
};

/* Pure builder (pool = live ready non-animation titles).
   Returns { forYou, continueWatching, because } row objects
   or nulls. For You/Because claim their titles (caller strips
   them from system rows: one card, one row while scrolling);
   Continue Watching is exempt (resume row). */
export function buildPersonalRows(pool, data, now = Date.now()) {
  const none = { forYou: null, continueWatching: null, because: null };
  if (!data || !Array.isArray(pool) || !pool.length) return none;
  const watches = (data.watches || []).filter((w) => !w.isAnim);
  if (!watches.length) return none;
  const byKey = new Map(pool.map((t) => [keyOf(t), t]));
  const watchedKeys = new Set(watches.map((w) => w.key));

  const continueItems = watches
    .map((w) => byKey.get(w.key)).filter(Boolean).slice(0, 18);
  const continueWatching = continueItems.length
    ? { title: 'Continue Watching', slug: 'continue-watching',
        items: continueItems, personal: true, exempt: true }
    : null;

  const profile = { genres: {}, industries: {}, languages: {} };
  for (const w of watches) {
    const weight = Math.min(w.plays || 1, 3);
    for (const g of w.genres || [])
      profile.genres[g] = (profile.genres[g] || 0) + weight;
    if (w.industry)
      profile.industries[w.industry] =
        (profile.industries[w.industry] || 0) + weight;
    for (const l of w.languages || [])
      profile.languages[l] = (profile.languages[l] || 0) + weight;
  }
  const candidates = pool.filter((t) => !watchedKeys.has(keyOf(t)));
  const scored = candidates
    .map((t) => ({ t, s: tasteScore(t, profile) }))
    .filter((x) => x.s > 1)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t);

  const daysUsed = (now - (data.firstSeen || now)) / DAY;
  const forYouItems = (daysUsed >= FOR_YOU_MIN_DAYS
      && watches.length >= FOR_YOU_MIN_WATCHES)
    ? scored.slice(0, 18) : [];
  const forYou = forYouItems.length >= 6
    ? { title: 'For You', slug: 'for-you', items: forYouItems,
        personal: true }
    : null;

  /* Because: latest play that still exists in the catalog,
     matched on its genre/industry, excluding watched and
     whatever For You already claimed. */
  let because = null;
  const latest = watches.find((w) => byKey.has(w.key));
  if (latest) {
    const claimed = new Set((forYou?.items || []).map(keyOf));
    const items = candidates
      .filter((t) => !claimed.has(keyOf(t)))
      .filter((t) => (latest.industry && t.industry === latest.industry)
        || (t.genres || []).some((g) => (latest.genres || []).includes(g)))
      .sort((a, b) => tasteScore(b, profile) - tasteScore(a, profile))
      .slice(0, 18);
    if (items.length >= 4) {
      because = { title: `Because You Watched ${latest.title}`,
        slug: 'because-you-watched', items, personal: true };
    }
  }
  return { forYou, continueWatching, because };
}
