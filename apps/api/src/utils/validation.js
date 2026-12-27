'use strict';
// Shared validation / formatting helpers.
const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || '');
// Slug length is capped: an unbounded title made unbounded URLs
// (and index bloat). 160 chars is far beyond any real title slug;
// the SX ID suffix keeps the canonical URL unique either way.
const slugify = (s) => (String(s || 'title').toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .slice(0, 160).replace(/-+$/g, '')) || 'title';
const maskEmail = (e) => {
  if (!e || !e.includes('@')) return e || null;
  const [name, domain] = e.split('@');
  return `${name.slice(0, 2)}•••@${domain}`;
};

// --- URL safety -------------------------------------------------
// Only http(s) URLs may be stored as playable/embed/download/track
// links: a javascript:/data: embed URL in an iframe inherits the
// web origin (stored XSS), so scheme validation happens at save.
function parseHttpUrl(v) {
  try {
    const u = new URL(String(v || '').trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u : null;
  } catch { return null; }
}
const isHttpUrl = (v) => !!parseHttpUrl(v);
// Display URLs (poster/banner/logo) may also be site-relative paths.
const isSafeDisplayUrl = (v) => {
  const s = String(v || '').trim();
  if (!s) return false;
  if (/^\/(?!\/)/.test(s)) return true; // /path, never //host
  return isHttpUrl(s);
};
// SSRF guard for server-side fetches of admin-supplied URLs
// (provider base URLs, probe links, broken-source checks): refuse
// loopback/private/link-local/reserved hosts so the API can never
// be aimed at cloud metadata or internal services. DNS rebinding
// is out of scope here (no resolver pinning); literal hosts and
// well-known internal names are blocked. Local development can
// opt out with ALLOW_PRIVATE_PROVIDER_URLS=1.
function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')
      || h.endsWith('.local') || h.endsWith('.internal')
      || h === 'metadata.google.internal') return true;
  if (h.includes(':')) { // IPv6 literal
    if (h === '::1' || h === '::') return true;
    if (/^fe[89ab]/.test(h)) return true; // link-local fe80::/10
    if (/^f[cd]/.test(h)) return true; // unique-local fc00::/7
    const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateHost(mapped[1]);
    return false;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  return false;
}
// Returns the parsed URL when public, else null (truthy/falsy
// compatible with boolean checks).
function isPublicHttpUrl(v) {
  const u = parseHttpUrl(v);
  if (!u) return null;
  if (process.env.ALLOW_PRIVATE_PROVIDER_URLS === '1') return u;
  return isPrivateHost(u.hostname) ? null : u;
}

// Escape LIKE/ILIKE wildcards in user search text (a bare "%"
// otherwise matches every row and "_" matches any character).
const escapeLike = (v) => String(v ?? '')
  .replace(/[\\%_]/g, (c) => `\\${c}`);

// Integer clamp for pagination/amounts: NaN/garbage -> fallback,
// never a negative LIMIT/OFFSET reaching Postgres.
function clampInt(v, { min = 0, max = Number.MAX_SAFE_INTEGER,
  fallback = min } = {}) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const isPlainObject = (v) => !!v && typeof v === 'object'
  && !Array.isArray(v);
// Copy of an object without prototype-polluting keys, so merged
// settings/preferences can never carry __proto__ & friends.
function cleanObject(v) {
  if (!isPlainObject(v)) return {};
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === '__proto__' || k === 'constructor'
        || k === 'prototype') continue;
    out[k] = val;
  }
  return out;
}
const capStr = (v, max) => (v == null ? v
  : String(v).slice(0, max));

module.exports = { isUuid, slugify, maskEmail, parseHttpUrl,
  isHttpUrl, isSafeDisplayUrl, isPrivateHost, isPublicHttpUrl,
  escapeLike, clampInt, isPlainObject, cleanObject, capStr };
