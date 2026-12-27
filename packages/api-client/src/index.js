// @streamx/api-client — shared, framework-free API helpers for
// apps/web and apps/admin. No secrets: the API base URL is the
// public NEXT_PUBLIC_API_URL each app passes in.

/* One canonical API origin: trailing slashes stripped so
   `${base}/v1/...` never becomes `//v1/...`. */
function normalizeApiBase(url, fallback = 'http://localhost:4000') {
  const raw = typeof url === 'string' && url.trim() ? url.trim() : fallback;
  return raw.replace(/\/+$/, '');
}

/* Normalise a resource payload to an items array
   (null = not loaded / unreachable, [] = loaded but empty). */
function itemsOf(data, keys = ['items', 'titles', 'results', 'rows', 'data']) {
  if (!data) return null;
  if (Array.isArray(data)) return data;
  for (const k of keys) if (Array.isArray(data[k])) return data[k];
  return [];
}

module.exports = { normalizeApiBase, itemsOf };
