// Pure helpers for dedicated tab URLs (Library pattern, every
// admin page): the URL is the tab's single source of truth, so a
// tab click, a refresh, a shared link and browser back/forward
// all land on the SAME tab — never back on the first tab.
// Kept dependency-free so tests can import it directly.

// raw param -> a valid tab id (unknown/missing -> fallback).
export function tabFromParam(raw, ids, fallback) {
  const fb = fallback ?? ids[0];
  return ids.includes(raw) ? raw : fb;
}

// pathname + current search + patch {param: value|null} -> URL.
// A null/'' value removes the param; every other param already
// in the URL is preserved (tab + filter + hero travel together).
export function urlWithParams(pathname, search, patch) {
  const next = new URLSearchParams(search || '');
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === null || v === undefined || v === '') next.delete(k);
    else next.set(k, String(v));
  }
  const qs = next.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
