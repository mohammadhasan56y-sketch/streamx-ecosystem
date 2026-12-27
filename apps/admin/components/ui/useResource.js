'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { apiGetResult, itemsOf } from '@/lib/api';

// Admin data cache (stale-while-revalidate).
//
// - A resource is fetched ONCE, then kept in this module cache for the
//   whole page-load. Clicking between admin pages renders the cached
//   table instantly — no reload, no skeleton flash, no refetch — for
//   FRESH_MS. After that a mount revalidates in the BACKGROUND while
//   the cached data stays on screen (never blanked, never an error
//   banner for a background refresh).
// - Concurrent mounts of the same resource share one request.
// - reload() (after a save) forces a fresh fetch and pushes the new
//   data to every mounted hook of that resource.
// - A failed FIRST load sets `error` (data stays undefined) so pages
//   show an honest error + Retry. A failed background revalidate
//   keeps the cached data and stays silent.
// - Live tracking (dashboard presence) is the only poll, and it lives
//   on the dashboard page itself — not here.
const cache = new Map();     // key -> {at, data}
const inflight = new Map();  // key -> Promise<result>
const listeners = new Map(); // key -> Set<fn(data)>
const FRESH_MS = 5 * 60 * 1000;

// Drop cached entries whose key starts with `prefix` (e.g. 'titles'
// drops 'titles?per_page=100' too) and tell every mounted hook of a
// matching resource to refetch NOW — so after Publish the Library /
// Discover / sidebar show the new title without a page reload.
export function invalidateResource(prefix) {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sx-resource-invalidated',
      { detail: { prefix } }));
  }
}
export function invalidateResources(prefixes) {
  (prefixes || []).forEach(p => invalidateResource(p));
}

function notify(key, data) {
  const set = listeners.get(key);
  if (set) set.forEach(fn => fn(data));
}

// Tab/page payloads survive a refresh in sessionStorage: the
// page renders instantly from the last answer (stale, so it
// revalidates in the background) instead of a stuck skeleton.
// 'security' is deliberately NOT persisted (sessions/IPs/audit
// stay memory-only); it still gets the watchdog + error state.
const PERSIST_PREFIXES = ['titles', 'system', 'rows'];
function persist(key, data) {
  if (typeof window === 'undefined') return;
  if (!PERSIST_PREFIXES.some(p => key.startsWith(p))) return;
  try { sessionStorage.setItem(`sx-res:${key}`,
    JSON.stringify({ at: Date.now(), data })); } catch { /* full/blocked */ }
}
function persisted(key) {
  if (typeof window === 'undefined') return null;
  if (!PERSIST_PREFIXES.some(p => key.startsWith(p))) return null;
  try {
    const hit = JSON.parse(sessionStorage.getItem(`sx-res:${key}`) || 'null');
    if (hit && hit.data != null && Date.now() - hit.at < 30 * 60 * 1000) return hit;
  } catch { /* ignore */ }
  return null;
}
// Warm a resource into the cache without mounting it (Library
// tab prefetch) — a later tab click then renders instantly.
export function prefetchResource(resource, query = '') {
  const key = resource + query;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.data);
  return fetchResource(key, resource, query, false);
}

function fetchResource(key, resource, query, force) {
  if (!force && inflight.has(key)) return inflight.get(key);
  const p = apiGetResult(`/admin/${resource}${query}`)
    // apiGetResult already catches, but a rejection here must
    // still end the skeleton as an honest error — never hang.
    .catch(() => ({ ok: false, status: 0, data: null,
      error: 'API unreachable — check the API deployment / connection' }))
    .then(r => {
      if (inflight.get(key) === p) inflight.delete(key);
      if (r.ok && r.data !== null && r.data !== undefined) {
        cache.set(key, { at: Date.now(), data: r.data });
        persist(key, r.data);
        notify(key, r.data);
        return r;
      }
      // ok-but-empty body used to leave every hook on its skeleton
      // forever (notify never fired). It is an error, honestly.
      if (r.ok) return { ...r, ok: false,
        error: 'The API answered with no data — press Retry.' };
      return r;
    });
  inflight.set(key, p);
  return p;
}

function initialState(key) {
  let data = cache.get(key)?.data;
  if (data === undefined) {
    const hit = persisted(key);
    // at:0 = stale: shown instantly, revalidated in background.
    if (hit) { cache.set(key, { at: 0, data: hit.data }); data = hit.data; }
  }
  return { key, data, error: null, revalidating: false };
}

export function useResource(resource, query = '') {
  const key = resource + query;
  const [state, setState] = useState(() => initialState(key));
  const stateRef = useRef(state);
  stateRef.current = state;

  // Key changed (Library tab click: titles?tab=all -> ?tab=broken):
  // the state MUST move to the new key during render. It used to
  // stay on the old key while `current` read the new key's cache,
  // so every later setState guard (s.key === key) silently
  // dropped the arriving data, the watchdog error and reload() —
  // the tab sat on the previous list / skeleton until a refresh
  // (fresh mount) or the 30s poll happened to re-render it.
  // Adjusting state during render is the React-blessed pattern
  // for "state derived from a changed prop/key".
  let current = state;
  if (state.key !== key) {
    current = initialState(key);
    setState(current);
  }

  const reload = useCallback(async () => {
    setState(s => (s.key === key ? { ...s, revalidating: true } : s));
    const r = await fetchResource(key, resource, query, true);
    setState(s => {
      if (s.key !== key) return s;
      if (r.ok) return { key, data: r.data, error: null, revalidating: false };
      // Keep showing cached data on a failed reload; error only when
      // there is nothing to show.
      return { key, data: s.data, revalidating: false,
        error: s.data === undefined ? r.error : null };
    });
    return r.ok ? r.data : null;
  }, [key, resource, query]);

  const setData = useCallback((updater) => {
    setState(s => {
      if (s.key !== key) return s;
      const next = typeof updater === 'function' ? updater(s.data) : updater;
      if (next !== undefined && next !== null) {
        cache.set(key, { at: Date.now(), data: next });
        persist(key, next);
      }
      return { ...s, data: next, error: null };
    });
  }, [key]);

  useEffect(() => {
    // Declared in EFFECT scope: assigned in the cache-miss branch
    // below and cleared in cleanup. (It was once declared inside
    // onFocus — strict-mode ReferenceError on every cache-miss
    // mount crashed every admin page except Dashboard.)
    let watchdogTimer = null;
    // Other mounts / reload() push fresh data into this hook.
    let set = listeners.get(key);
    if (!set) { set = new Set(); listeners.set(key, set); }
    const onData = data => setState(s => (s.key === key
      ? { key, data, error: null, revalidating: false } : s));
    set.add(onData);

    // Mutation elsewhere invalidated this resource: refetch now
    // (cached data stays on screen meanwhile — never blanked).
    const onInvalidated = e => {
      const prefix = e.detail?.prefix || '';
      if (prefix && key.startsWith(prefix)) reload();
    };
    // Returning to the tab: background-refresh anything older than
    // 30s so counts/badges never sit stale, without polling.
    const onFocus = () => {
      if (document.hidden) return;
      const hit = cache.get(key);
      if (!hit || Date.now() - hit.at > 30000) reload();
    };
    window.addEventListener('sx-resource-invalidated', onInvalidated);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const cleanupEvents = () => {
      window.removeEventListener('sx-resource-invalidated', onInvalidated);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };

    const hit = cache.get(key);
    if (hit) {
      setState(s => (s.key === key && s.data !== hit.data
        ? { key, data: hit.data, error: null, revalidating: false } : s));
      if (Date.now() - hit.at < FRESH_MS) {
        return () => { set.delete(onData); cleanupEvents(); };
      }
      // Stale: background revalidate, cached table stays visible.
      // Hidden tab: skip until visible again (egress).
      if (typeof document !== 'undefined' && document.hidden) {
        return () => { set.delete(onData); cleanupEvents(); };
      }
      setState(s => (s.key === key ? { ...s, revalidating: true } : s));
      fetchResource(key, resource, query, false).then(r => {
        if (!r.ok) setState(s => (s.key === key
          ? { ...s, revalidating: false } : s)); // silent: cache stays
      });
    } else {
      // First load for this resource: skeleton until the answer.
      // Watchdog: if no answer in 12s (slow tab query, hung
      // connection), Loading ends in an honest error + Retry —
      // a tab must never sit on "Loading…" forever.
      watchdogTimer = setTimeout(() => {
        setState(s => (s.key === key && s.data === undefined && !s.error
          ? { key, data: undefined, revalidating: false,
              error: 'This took too long to load — the API may be slow. Press Retry.' }
          : s));
      }, 12000);
      fetchResource(key, resource, query, false).then(r => {
        clearTimeout(watchdogTimer);
        if (r.ok) return; // notify() already delivered the data
        setState(s => (s.key === key && s.data === undefined
          ? { key, data: undefined, error: r.error, revalidating: false }
          : s));
      });
    }
    return () => { set.delete(onData); cleanupEvents(); clearTimeout(watchdogTimer); };
  }, [key, resource, query, reload]);

  const { data, error, revalidating } = current;
  return {
    data,
    items: data === undefined ? undefined : itemsOf(data),
    error,                       // string only when first load failed
    loading: data === undefined && !error,
    revalidating,
    reload, setData,
  };
}
