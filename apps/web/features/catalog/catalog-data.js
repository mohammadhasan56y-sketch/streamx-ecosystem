import { apiGet } from '@/lib/api/client';
import {
  normList, normTitle, prettyLabel, stripAdult,
} from '@/lib/utils/title';


/* API catalog: GET /v1/public/catalog?type=movie|series|animation|ott
   (limit is capped at 50 server-side, so page with offset up to `max`).
   Returns {titles, platforms} normalised, or null when unreachable. */
const CATALOG_TYPE = {
  movie: 'movie', movies: 'movie', series: 'series',
  animation: 'animation', ott: 'ott', upcoming: 'upcoming',
};
export async function fetchCatalog(kind, max = 200, onPage = null, opts = {}) {
  const type = CATALOG_TYPE[kind];
  const qs = type ? `type=${type}&` : '';
  let titles = [];
  let platforms = [];
  const fetchPage = (offset) => apiGet(
    `/public/catalog?${qs}limit=50&offset=${offset}`,
    { force: !!opts.force });
  const first = await fetchPage(0);
  if (!first) return null;
  if (Array.isArray(first.platforms) && first.platforms.length) {
    platforms = first.platforms;
  }
  /* Manual Adult titles are hidden everywhere (no user gate):
     dropped here even if a stale/foreign payload carried them.
     normList already strips them; stripAdult is belt and braces. */
  const absorb = (data) => {
    const page = normList(data, ['titles', 'items']) || [];
    titles = titles.concat(stripAdult(page));
    return page.length;
  };
  const firstCount = absorb(first);
  /* Paint page 1 immediately; later pages fill in behind it
     instead of holding the whole section on a skeleton. */
  if (onPage && titles.length) {
    try { onPage({ titles: [...titles], platforms }); } catch { /* paint only */ }
  }
  const total = Number(first.total);
  if (firstCount >= 50 && max > 50) {
    if (Number.isFinite(total) && total > 50) {
      const offsets = [];
      for (let o = 50; o < Math.min(max, total); o += 50) offsets.push(o);
      const pages = await Promise.all(offsets.map(fetchPage));
      for (const data of pages) {
        if (!data) break;
        if (absorb(data) < 50) break;
      }
    } else if (!Number.isFinite(total)) {
      for (let o = 50; o < max; o += 50) {
        const data = await fetchPage(o);
        if (!data || absorb(data) < 50) break;
      }
    }
  }
  return { titles, platforms };
}

/* One card, one home row (preview rule): a title claimed by a row is
   removed from every later row. There is no New on STREAMX / New
   Animation row anymore (owner v1.0.25) — a stale payload row with
   that name is filtered out in rowsFromPayload. Owner v1.0.15:
   dedupe never deletes a row (see below); a Top 10 row is honest
   only with a full 10, otherwise it renders as a plain row without
   rank numbers. */
const keyOf = (t) => String(t.sxId || t.id || t.slug || t.title);
const isRemovedNewRow = (r) => /new on streamx|new animation/i
    .test(r.title || r.name || '')
  || /^(new|new-on-streamx|new-animation)$/i.test(r.slug || '');

/* See All / Explore All (Netflix logic): every catalog row opens
   its own genre/category page (/rows/<slug>) listing the row's
   full eligible set — the API row endpoint, with a client-filter
   fallback on the page itself when a row has no server def.
   Personal rows no longer exist (v1.0.26, no history); a stale
   payload row with a personal name is dropped in rowsFromPayload.
   OTT keeps /ott. */
export const slugifyRow = (v) => String(v || '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');
const PERSONAL_ROW_SLUG = /^(for-you|continue-watching|because-you-watched)$/;
export function rowSeeAll(slug, title, page = 'home') {
  const s = slug || slugifyRow(title);
  if (!s || PERSONAL_ROW_SLUG.test(s)) return null;
  if (s === 'ott-platform' || s === 'ott') {
    return { href: '/ott', label: 'Explore All OTT' };
  }
  const qs = page && page !== 'home' ? `?page=${page}` : '';
  return {
    href: `/rows/${encodeURIComponent(s)}${qs}`,
    label: `Explore All ${title || 'Titles'}`,
  };
}

/* One card, one row at any catalog size (owner v1.0.42/43):
   scrolling shows a title in its priority row only; Explore
   All lists the full eligible set. Top 10/Upcoming exempt. */
export const SMALL_CATALOG_LIMIT = 120;
const EXEMPT_ROW_SLUG = /^(top-10-bangladesh|upcoming|upcoming-animation)$/;
export function dedupeRows(rows, { allowRepeats = false } = {}) {
  const claimed = new Set();
  const out = [];
  for (const row of rows) {
    /* Top 10 / Upcoming neither claim nor lose titles. */
    const exempt = EXEMPT_ROW_SLUG.test(row.slug || '');
    const seenHere = new Set();
    let items = row.items.filter((t) => {
      const k = keyOf(t);
      if (seenHere.has(k)) return false;
      seenHere.add(k);
      return exempt || allowRepeats || !claimed.has(k);
    });
    /* Owner v1.0.15: one-card-one-row dedupe must never make a
       row disappear. A row thinned by claiming keeps its remaining
       cards (even 1-2); a row emptied entirely keeps its first
       cards rather than vanishing — the row existing at all is
       the owner's rule, exact-one-row yields to it. A short rank
       row renders as a plain row (no fake Top 10 ranks). */
    if (!items.length && row.items.length && exempt)
      items = row.items.slice(0, 3);
    if (!items.length) continue;
    const rank = row.rank && items.length >= 10;
    if (rank) items = items.slice(0, 10);
    if (!exempt) items.forEach((t) => claimed.add(keyOf(t)));
    out.push({ ...row, rank, items });
  }
  return out;
}

/* Rows built by the API still pass the client's section rule:
   animation never appears in Home/Movies/Series rows, and the
   Animation page shows animation only — even if a row definition
   or a title's type was set inconsistently in admin.

   The API already applied one-card-one-row with its own exempt
   set (computed Trending/Top 10/OTT/Upcoming neither claim nor
   lose titles). Re-running the client's stricter dedupeRows here
   thinned exactly those rows: Trending claimed the Top 10 titles
   so the rank row fell under 10 and vanished.
   So server rows are trusted as sent — only intra-row duplicates,
   the animation section rule and truly empty rows are filtered
   client-side; every sent row renders (owner v1.0.15). dedupeRows stays
   for client-built groupRows below, where no server dedupe ran. */
export function rowsFromPayload(data, { animationOnly = false, page = null } = {}) {
  if (!data || typeof data !== 'object') return null;
  const rawRows = data.rows || data.sections;
  if (!Array.isArray(rawRows)) return null;
  const out = [];
  for (const r of rawRows) {
    /* Removed New row: never render it, even from a stale API. */
    if (isRemovedNewRow(r)) continue;
    /* OTT never enters Animation (owner v1.0.34): an OTT row
       sent for the Animation page is dropped client-side too. */
    if (animationOnly
      && /^(ott|ott-platform)$/i.test(r.slug || '')) continue;
    /* Personal rows (For You / Continue Watching / Because You
       Watched) are gone with accounts/history — never render one
       from a stale payload. Rows are system catalog rows only. */
    if (PERSONAL_ROW_SLUG.test(r.slug || '')
      || /for[- ]you|continue[- ]watching|because[- ]you/i
        .test(r.title || r.name || '')) continue;
    const rank = r.kind === 'top10' || r.rank === true
      || /top.?10/i.test(r.slug || '')
      || /top 10/i.test(r.title || r.name || '');
    const seenHere = new Set();
    const items = stripAdult((r.items || r.titles || [])
      .map(normTitle).filter(Boolean))
      .filter((t) => t.status !== 'broken')
      .filter((t) => (animationOnly ? t.isAnim : !t.isAnim))
      .filter((t) => {
        const k = keyOf(t);
        if (seenHere.has(k)) return false;
        seenHere.add(k);
        return true;
      });
    if (!items.length) continue;
    /* Owner v1.0.15: every row the API sends renders — Hollywood /
       Bollywood / Korean / Turkish / Bangla / Pakistani / genre /
       dub rows included, even with 1-2 cards. The client never
       thins or drops a server row; a rank row under 10 renders
       plain instead of faking Top 10 ranks or vanishing. */
    out.push({
      title: prettyLabel(r.title || r.name || r.slug || 'More to watch'),
      slug: r.slug || null,
      seeAll: rowSeeAll(r.slug, r.title || r.name,
        page || (animationOnly ? 'animation' : 'home')),
      chip: r.chip || null,
      rank: rank && items.length >= 10,
      items: rank && items.length >= 10 ? items.slice(0, 10) : items,
    });
  }
  return out;
}

/* Module-level view cache: navigating Home → Movies → Home remounts
   the views, and the page must come back instantly with its titles
   instead of a loading screen every time. The cached paint is
   ALWAYS followed by a background revalidate (v1.0.40) — a fresh
   entry no longer skips the fetch, because that hid admin
   deletes/publishes for up to a minute and across reloads
   (sessionStorage mirror). Revalidates are throttled per key
   (claimRevalidate) so rapid back-and-forth navigation does not
   hammer the API, and a persisted entry is never "fresh": after
   a reload the network answer always replaces the paint. */
const viewCache = new Map(); // key -> { at, value }
/* Persisted mirror in sessionStorage: a hard refresh in the same tab
   must paint the last known page instantly (no loading screen), then
   refresh quietly behind it. Only public catalog view data is stored
   — never user/auth data. */
const VIEW_PREFIX = 'sx_view_';
function readPersistedView(key) {
  try {
    const raw = window.sessionStorage.getItem(VIEW_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.at !== 'number' || !parsed.value) return null;
    return parsed;
  } catch { return null; }
}
export function peekView(key) {
  const hit = viewCache.get(key);
  if (hit) {
    return { value: hit.value, fresh: Date.now() - hit.at < 60000 };
  }
  if (typeof window !== 'undefined') {
    const persisted = readPersistedView(key);
    if (persisted) {
      /* Paint-only: not put in the module cache and never fresh,
         so a reload always revalidates against the network. */
      return { value: persisted.value, fresh: false };
    }
  }
  return null;
}
/* One background revalidate per key per window; the first claim
   after a reload always passes (module state starts empty). */
const revalidateAt = new Map();
export function claimRevalidate(key, minMs = 8000) {
  const now = Date.now();
  if (now - (revalidateAt.get(key) || 0) < minMs) return false;
  revalidateAt.set(key, now);
  return true;
}
/* A view with no titles anywhere is either a truly empty
   catalog or — the v1.0.40 bug — one failed/empty API answer.
   Either way it must never enter the cache: caching it made
   "no catalogue" stick across reloads while the API had data,
   and it would overwrite a previous good paint. */
export function viewHasContent(value) {
  if (!value || value.error) return false;
  return ['hero', 'rows', 'titles', 'platforms']
    .some((k) => Array.isArray(value[k]) && value[k].length > 0);
}
/* v1.0.41 scroll-cache: a background revalidate that returns
   the same catalog must not replace state with brand-new
   objects — that defeated Card memo, re-rendered every row
   and repainted posters while scrolling (owner: scroll up
   and everything loads again). Views compare this cheap
   signature and keep the existing paint when nothing the
   user can see changed; a real delete/publish/edit changes
   the signature and still shows immediately (v1.0.40). */
const titleSig = (t) => [t?.sxId || t?.id || t?.slug || t?.title,
  t?.poster, t?.backdrop, t?.status, t?.title, t?.rating,
  t?.year, t?.isNew ? 1 : 0, t?.newEp ? 1 : 0].join('|');
export function viewSignature(value) {
  if (!value) return '';
  const list = (a) => (Array.isArray(a) ? a.map(titleSig).join(',') : '');
  const rows = Array.isArray(value.rows)
    ? value.rows.map((r) => `${r.title}:${list(r.items)}`).join(';') : '';
  const platforms = Array.isArray(value.platforms)
    ? value.platforms.map((p) => p?.name || p).join(',') : '';
  return [list(value.hero), rows, list(value.titles), platforms].join('#');
}
export function sameView(a, b) {
  return !!a?.loaded && !!b?.loaded
    && viewSignature(a) === viewSignature(b);
}
export function putView(key, value) {
  if (value?.loaded && !viewHasContent(value)) return false;
  const entry = { at: Date.now(), value };
  viewCache.set(key, entry);
  try {
    const raw = JSON.stringify(entry);
    /* Never persist a view carrying adult titles. */
    if (raw.includes('"adult":true')) return;
    if (raw.length < 1500000) window.sessionStorage.setItem(VIEW_PREFIX + key, raw);
  } catch { /* quota/private mode: module cache still works */ }
}

/* Section titles with a resilient fallback. The typed catalog query
   is primary; if it comes back empty (type value variant in admin,
   API type-map regression, or every series still upcoming), fall
   back to the untyped + upcoming catalogs and filter locally, so a
   section page is never empty while matching titles exist. */
export async function fetchSectionTitles(kind, filterTitles, onPartial = null, opts = {}) {
  const primary = await fetchCatalog(kind, 200, onPartial
    ? (part) => {
        const keptPart = stripAdult(part.titles || []).filter(filterTitles);
        if (keptPart.length) onPartial({ titles: keptPart });
      }
    : null, opts);
  /* Adult titles never enter Movies/Series/Animation — manual
     Adult titles are hidden everywhere. */
  const kept = stripAdult(primary?.titles || []).filter(filterTitles);
  if (kept.length) return { titles: kept, ok: true };
  const [all, upcoming] = await Promise.all([
    fetchCatalog('all', 200, null, opts),
    fetchCatalog('upcoming', 200, null, opts),
  ]);
  const seen = new Set();
  const titles = stripAdult(
    [...(all?.titles || []), ...(upcoming?.titles || [])])
    .filter(filterTitles)
    .filter((t) => {
      const k = String(t.sxId || t.id || t.slug || t.title);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  /* ok=false means every source failed — callers keep the
     previous good paint and never cache the empty result.
     ok=true with no titles is a truly empty section. */
  return { titles, ok: !!(primary || all || upcoming) };
}

/* Client-side grouping only from real fetched titles (used when the API
   returns a flat title list instead of pre-built rows). Rows claim
   titles in priority order (Top 10 before Trending so both survive on
   a small catalog) but display in preview order. */
export function groupRows(titles, { animationOnly = false, page = null } = {}) {
  const rowPage = page || (animationOnly ? 'animation' : 'home');
  const pool = stripAdult(titles).filter((t) => (animationOnly ? t.isAnim : !t.isAnim));
  const ready = pool.filter((t) => t.status === 'ready');
  // Top 10 only from real BD view counts the API sent: fewer than
  // 10 counted titles hides the row (dedupeRows drops a short rank
  // row) instead of ranking by catalog order and calling it Top 10.
  const ranked = ready.filter((t) => t.views != null && t.views > 0)
    .sort((a, b) => b.views - a.views);
  /* Trending claims first (owner v1.0.43): a trending title
     shows in Trending only while it trends (15-day window
     server-side), then falls back to its priority row. Top 10
     / Upcoming are exempt in dedupeRows. */
  const defs = [
    { title: 'Trending Now', claim: 0, slug: 'trending-now', items: ready.slice(0, 18) },
    { title: 'Top 10 in Bangladesh', claim: 1, rank: true,
      slug: 'top-10-bangladesh', items: ranked },
  ];
  if (!animationOnly) {
    defs.push({ title: 'OTT Platform', claim: 2, slug: 'ott-platform',
      items: ready.filter((t) => t.ottPlatforms.length),
      });
  }
  defs.push({ title: animationOnly ? 'Upcoming Animation' : 'Upcoming', claim: 3,
    slug: animationOnly ? 'upcoming-animation' : 'upcoming',
    items: pool.filter((t) => t.status !== 'broken'
        && (t.status === 'upcoming' || t.comingSoon || t.unreleased)) });
  let claim = 4;
  /* Industry rows in preview order/names (Hollywood, Bollywood,
     Korean, Turkish, Bangla Cinema, Kolkata Bangla, Bangla Natok,
     Pakistani Drama/Movies — whatever industries the catalog
     actually carries), then dub rows (Korean Bangla Dub,
     Hollywood Bangla Dub, Turkish Bangla Dub, Hindi Dub, …)
     built from each title's real dub languages, then genres.
     Client-built fallback only: when the API sends rows they
     render exactly as sent (rowsFromPayload). */
  /* Priority: Bangla first, then Bollywood (owner v1.0.43). */
  const INDUSTRY_ORDER = ['bangla cinema', 'bangla', 'kolkata bangla',
    'bangla natok', 'bollywood', 'hollywood', 'korean', 'turkish',
    'pakistani drama', 'pakistani movies', 'pakistani'];
  const industries = [...new Set(pool.map((t) => t.industry).filter(Boolean))]
    .sort((a, b) => {
      const ia = INDUSTRY_ORDER.indexOf(String(a).toLowerCase());
      const ib = INDUSTRY_ORDER.indexOf(String(b).toLowerCase());
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
        || String(a).localeCompare(String(b));
    });
  industries.forEach((ind) => {
    defs.push({ title: String(ind), claim: claim += 1, slug: slugifyRow(ind),
      items: ready.filter((t) => t.industry === ind) });
  });
  const dubPairs = new Map(); // "Korean|Bangla" -> titles
  ready.forEach((t) => {
    (t.dubLanguages || []).forEach((dub) => {
      const d = String(dub).trim();
      if (!d) return;
      const base = t.industry ? String(t.industry).trim() : '';
      const label = base && !base.toLowerCase().includes(d.toLowerCase())
        ? `${base} ${d} Dub` : `${d} Dub`;
      if (!dubPairs.has(label)) dubPairs.set(label, []);
      dubPairs.get(label).push(t);
    });
  });
  [...dubPairs.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([label, items]) => {
      defs.push({ title: label, claim: claim += 1, slug: slugifyRow(label), items });
    });
  [...new Set(pool.flatMap((t) => t.genres))].forEach((g) => {
    defs.push({ title: g, claim: claim += 1,
      /* Animation genre defs are seeded as <genre>-animation. */
      slug: animationOnly ? `${slugifyRow(g)}-animation` : slugifyRow(g),
      items: ready.filter((t) => t.genres.includes(g)) });
  });
  const claimed = dedupeRows(
    [...defs].sort((a, b) => a.claim - b.claim)
      .map((d) => ({ ...d, items: d.items.slice(0, d.rank ? 10 : 60) })),
    { allowRepeats: false }, // one card, one row, any size
  );
  const byTitle = new Map(claimed.map((r) => [r.title, r]));
  return defs.map((d) => byTitle.get(d.title)).filter(Boolean)
    .map(({ claim: _claim, ...row }) => ({
      ...row,
      seeAll: rowSeeAll(row.slug, row.title, rowPage),
      items: row.items.slice(0, row.rank ? 10 : 18),
    }));
}

/* Candidate pool from everything the home payload already sent
   (hero + rows + titles), adult/animation stripped. */
export function poolFromHome({ hero = [], rows = [], titles = [] } = {}) {
  const seen = new Set();
  const pool = [];
  for (const t of [...titles, ...hero,
    ...rows.flatMap((r) => r.items || [])]) {
    if (!t || t.adult || t.isAnim || t.status !== 'ready') continue;
    const k = keyOf(t);
    if (seen.has(k)) continue;
    seen.add(k);
    pool.push(t);
  }
  return stripAdult(pool);
}

/* Top 10 in Bangladesh from real BD view counts only. Returns
   null (row hidden) until the API sends bd_views/views for at
   least 10 titles — ranks are never invented. */
export function buildTop10(pool) {
  const counted = pool.filter((t) => t.views != null && t.views > 0);
  if (counted.length < 10) return null;
  return {
    title: 'Top 10 in Bangladesh',
    rank: true,
    items: [...counted].sort((a, b) => b.views - a.views).slice(0, 10),
  };
}
