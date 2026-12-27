import { apiGetStatus } from '@/lib/api/client';

/* ---------- Detail popup prefetch/cache ----------
   Owner rule: clicking a card must open the popup complete in one
   go — no loading → title → popup steps. Cards prefetch their
   detail payload when they enter the viewport (idle time, max 3 at
   once) and on hover/focus; the payload is kept in a module cache
   mirrored to sessionStorage, so the popup paints fully formed
   even after a hard refresh. Anything still missing fills in
   silently inside the already-open popup. */

const PREFIX = 'sx_detail_';
const FRESH_MS = 60000;
const fullCache = new Map(); // key -> { at, data }
const seedCache = new Map(); // key -> normalised card title
const inflight = new Map(); // key -> queue entry {priority, run}
let active = 0;
const queue = [];

const sxOf = (t) => (t && (t.sxId || t.sx_id)) || null;
/* Keys a detail can be reached by: route id (slug-sx1001), sx id,
   slug. Normalised to lowercase. */
export function detailKeys(t) {
  if (!t) return [];
  const keys = new Set();
  const sx = sxOf(t);
  if (sx) keys.add(String(sx).toLowerCase());
  if (t.slug) {
    keys.add(String(t.slug).toLowerCase());
    if (sx) keys.add(`${String(t.slug).toLowerCase()}-${String(sx).toLowerCase()}`);
  }
  if (t.id != null) keys.add(String(t.id).toLowerCase());
  return [...keys];
}
const keyForRouteId = (id) => String(id || '').toLowerCase();

function readPersisted(key) {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.at === 'number' && parsed.data ? parsed : null;
  } catch { return null; }
}
function storeFull(keys, data) {
  const entry = { at: Date.now(), data };
  /* A manual Adult detail payload is never cached at all —
     Adult titles are hidden everywhere (no user gate). */
  if (data && data.title && data.title.adult === true) return;
  keys.forEach((k) => {
    fullCache.set(k, entry);
    try {
      const raw = JSON.stringify(entry);
      if (raw.length < 600000) window.sessionStorage.setItem(PREFIX + k, raw);
    } catch { /* quota: module cache still works */ }
  });
}

/* A payload TitleView fetched itself joins the same cache, so
   reopening the title (or a refresh) paints instantly instead
   of refetching — and a later failed refresh keeps this copy
   on screen (owner v1.0.15 detail first-load fix). */
export function storeDetailPayload(routeId, data) {
  if (!data || !data.title) return;
  const sx = data.title.sx_id
    ? String(data.title.sx_id).toLowerCase() : null;
  storeFull([...new Set(
    [keyForRouteId(routeId), sx].filter(Boolean))], data);
}

/* Card data as an instant seed: the popup can paint title, poster,
   backdrop, meta and synopsis immediately while the full payload
   is still on its way. */
export function seedDetail(t) {
  if (!t || t.adult === true) return;
  detailKeys(t).forEach((k) => seedCache.set(k, t));
}
export function peekSeed(id) {
  return seedCache.get(keyForRouteId(id)) || null;
}
/* Full payload for a route id, module cache first, then the
   sessionStorage mirror. Also tries the sx-id suffix of a
   slug-sx1001 route id. */
export function peekDetail(id) {
  const key = keyForRouteId(id);
  const candidates = [key];
  const m = key.match(/(sx\d+)$/);
  if (m && m[1] !== key) candidates.push(m[1]);
  for (const k of candidates) {
    let hit = fullCache.get(k);
    if (!hit && typeof window !== 'undefined') {
      hit = readPersisted(k);
      if (hit) fullCache.set(k, hit);
    }
    if (hit) {
      /* Fail closed: a cached Adult detail never paints. */
      if (hit.data && hit.data.title && hit.data.title.adult === true) {
        return null;
      }
      return { data: hit.data, fresh: Date.now() - hit.at < FRESH_MS };
    }
  }
  return null;
}

function runQueue() {
  while (active < 3 && queue.length) {
    // Highest priority first (hover/focus/pointerdown = 1,
    // viewport idle = 0), FIFO inside a priority. A clicked
    // or hovered title never waits behind a scroll backlog of
    // idle prefetches for cards the viewer may never open.
    let best = 0;
    for (let i = 1; i < queue.length; i++)
      if (queue[i].priority > queue[best].priority) best = i;
    const job = queue.splice(best, 1)[0];
    active += 1;
    job.run().finally(() => { active -= 1; runQueue(); });
  }
}

/* Prefetch one title's detail payload. De-duplicated, concurrency
   capped, skipped while the tab is hidden or the copy is fresh.
   priority 1 = hover/focus/pointerdown (promotes a queued idle
   job for the same title); idle queue is capped so scrolling a
   100+ card home cannot enqueue 100 detail fetches competing
   with the one title actually clicked. */
const IDLE_QUEUE_CAP = 18;
export function prefetchDetail(t, priority = 0) {
  if (!t || t.adult === true || typeof window === 'undefined'
    || document.hidden) return;
  const keys = detailKeys(t);
  if (!keys.length) return;
  const routeKey = keys.find((k) => k.includes('-sx')) || keys[0];
  seedDetail(t);
  const queued = inflight.get(routeKey);
  if (queued) {
    if (priority > queued.priority) queued.priority = priority;
    return;
  }
  const existing = peekDetail(routeKey);
  if (existing && existing.fresh) return;
  if (priority === 0) {
    const idle = queue.filter((j) => j.priority === 0);
    if (idle.length >= IDLE_QUEUE_CAP) {
      const dropped = idle[0];
      queue.splice(queue.indexOf(dropped), 1);
      inflight.delete(dropped.key);
      dropped.resolve();
    }
  }
  const entry = { key: routeKey, priority,
    resolve: () => {},
    run: async () => {
      try {
        const r = await apiGetStatus(
          `/public/title/${encodeURIComponent(routeKey)}`);
        if (r.ok && r.data && r.data.title) {
          // Store under route key + sx id only (peekDetail resolves
          // slug-sx1001 via its sx suffix) — not every alias, so
          // sessionStorage does not bloat with duplicate payloads.
          const sx = r.data.title.sx_id
            ? String(r.data.title.sx_id).toLowerCase() : null;
          storeFull([...new Set([routeKey, sx].filter(Boolean))], r.data);
        }
      } catch { /* prefetch is best-effort */ }
      inflight.delete(routeKey);
      entry.resolve();
    } };
  inflight.set(routeKey, entry);
  queue.push(entry);
  runQueue();
}

/* Viewport prefetch runs in idle time so it never competes with
   the page's own loading. */
export function prefetchDetailIdle(t) {
  if (typeof window === 'undefined') return;
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(() => prefetchDetail(t), { timeout: 2500 });
  } else {
    window.setTimeout(() => prefetchDetail(t), 350);
  }
}
