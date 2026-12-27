import { normalizeApiBase } from '@streamx/api-client';
const API = normalizeApiBase(process.env.NEXT_PUBLIC_API_URL);
export const API_BASE = API;

// API lives under /v1/public/* (catalog/home/title/search/...);
// callers pass the path after /v1, e.g. apiGet('/public/home').
// There are no user accounts (v1.0.26) — public endpoints only.
// Returns parsed JSON, or null when unreachable / errored.
// Callers render honest empty states on null — never sample data.

/* Module-level GET cache for public catalog data. Page changes remount
   the views (each route wraps its own Shell), so without this every
   navigation refetched and flashed a loading screen with the titles
   gone. Public GETs are cached for 60s and in-flight requests are
   de-duplicated; failures are never cached. Any successful
   mutation clears the cache. */
const GET_TTL_MS = 60000;
const getCache = new Map(); // path -> { at, data }
const inflight = new Map(); // path -> Promise

/* Persisted mirror (sessionStorage) for public GETs: after a hard
   refresh the last known catalog/home/ads data paints instantly and
   refreshes silently behind it — no repeated loading screens.
   Title details are excluded here (they have their own prefetch
   cache); search results ARE mirrored so a refresh on /search
   paints instantly. */
const API_PREFIX = 'sx_api_';
const persistable = (path) => typeof path === 'string'
  && path.startsWith('/public/')
  && !path.startsWith('/public/title/');
function readPersisted(path) {
  try {
    const raw = window.sessionStorage.getItem(API_PREFIX + path);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.at === 'number' ? parsed : null;
  } catch { return null; }
}
function writePersisted(path, entry) {
  if (!persistable(path) || typeof window === 'undefined') return;
  try {
    const raw = JSON.stringify(entry);
    /* A response carrying a manual Adult title is never
       persisted, so a refresh can never repaint an adult card
       from storage (Adult titles are hidden everywhere). */
    if (raw.includes('"adult":true')) return;
    if (raw.length < 1200000) window.sessionStorage.setItem(API_PREFIX + path, raw);
  } catch { /* quota: module cache still works */ }
}
function cacheSet(path, data) {
  const entry = { at: Date.now(), data };
  getCache.delete(path);
  getCache.set(path, entry);
  /* Cap the module cache (search-as-you-type mints a key per
     query): oldest entries evict first, memory stays bounded. */
  while (getCache.size > 80) {
    getCache.delete(getCache.keys().next().value);
  }
  writePersisted(path, entry);
}
function cacheHit(path) {
  let hit = getCache.get(path);
  if (!hit && persistable(path) && typeof window !== 'undefined') {
    hit = readPersisted(path);
    if (hit) getCache.set(path, hit);
  }
  return hit || null;
}

export function peekApiCache(path) {
  const hit = cacheHit(path);
  return hit && Date.now() - hit.at < GET_TTL_MS ? hit.data : undefined;
}
/* Stale copy for instant paint while a refresh runs behind it. */
export function peekApiCacheStale(path) {
  const hit = cacheHit(path);
  return hit ? hit.data : undefined;
}
export function clearApiCache() {
  getCache.clear();
  inflight.clear();
  try {
    const keys = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && (k.startsWith(API_PREFIX) || k.startsWith('sx_view_'))) keys.push(k);
    }
    keys.forEach((k) => window.sessionStorage.removeItem(k));
  } catch { /* ignore */ }
}
const cacheable = (path) => typeof path === 'string' && path.startsWith('/public/');

/* A hung API must never hang the page: every request times out
   and callers render their honest empty/error state. */
const timeoutSignal = (ms) => (typeof AbortSignal !== 'undefined'
  && typeof AbortSignal.timeout === 'function'
  ? AbortSignal.timeout(ms) : undefined);

async function fetchJson(path) {
  const r = await fetch(`${API}/v1${path}`, {
    credentials: 'include', cache: 'no-store',
    signal: timeoutSignal(15000),
  });
  let data = null;
  try { data = await r.json(); } catch { /* non-JSON */ }
  return { ok: r.ok, status: r.status, data };
}

/* One in-flight request per public path, shared by apiGet and
   apiGetStatus (perf v1.0.20: apiGetStatus used to bypass the
   dedupe map, so a status caller + a plain caller for the same
   path fired two identical fetches). The shared promise resolves
   to the full {ok,status,data,error} result; failures resolve
   (never reject) and are never cached. */
function fetchPublic(path) {
  if (inflight.has(path)) return inflight.get(path);
  const p = (async () => {
    try {
      const { ok, status, data } = await fetchJson(path);
      if (ok) cacheSet(path, data);
      return {
        ok, status, data: ok ? data : null,
        error: (data && data.error) || null,
      };
    } catch {
      return { ok: false, status: 0, data: null, error: 'API unreachable' };
    } finally { inflight.delete(path); }
  })();
  inflight.set(path, p);
  return p;
}

/* opts.force bypasses the fresh-TTL hit (background revalidate
   after a cached paint, v1.0.40): the network answer replaces
   the cache, so an admin delete/publish shows up on the next
   navigation/reload instead of waiting out the 60s TTL.
   Failures are still never cached. */
export async function apiGet(path, opts = {}) {
  if (cacheable(path)) {
    if (!opts.force) {
      const hit = peekApiCache(path);
      if (hit !== undefined) return hit;
    }
    const r = await fetchPublic(path);
    return r.ok ? r.data : null;
  }
  try {
    const { ok, data } = await fetchJson(path);
    return ok ? data : null;
  } catch { return null; }
}

// Like apiGet but keeps the HTTP status so pages can tell
// "not found" (404) apart from "API down" (0).
export async function apiGetStatus(path, opts = {}) {
  if (cacheable(path)) {
    if (!opts.force) {
      const hit = peekApiCache(path);
      if (hit !== undefined) return { ok: true, status: 200, data: hit, error: null };
    }
    return fetchPublic(path);
  }
  try {
    const { ok, status, data } = await fetchJson(path);
    return { ok, status, data: ok ? data : null, error: (data && data.error) || null };
  } catch { return { ok: false, status: 0, data: null, error: 'API unreachable' }; }
}

// Returns {ok, data} or {ok:false, status, error} — errors are shown, never swallowed.
export async function apiSend(path, method = 'POST', body) {
  try {
    const r = await fetch(`${API}/v1${path}`, {
      method, credentials: 'include',
      signal: timeoutSignal(20000),
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try { data = await r.json(); } catch { /* non-JSON */ }
    if (!r.ok) return { ok: false, status: r.status, error: (data && (data.error || data.message)) || `API ${r.status}` };
    // A mutation may change what public GETs return. Playback does not
    // change the catalog, so it must not force a home reload afterwards.
    if (!path.startsWith('/public/play/')) clearApiCache();
    return { ok: true, status: r.status, data };
  } catch { return { ok: false, status: 0, error: 'API unreachable' }; }
}
