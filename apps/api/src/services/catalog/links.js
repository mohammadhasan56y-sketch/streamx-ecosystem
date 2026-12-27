'use strict';
// SX ID links. Canonical: /movie/<slug>-<sxid-lower> or
// /series/<slug>-<sxid-lower> by type (Google/share; web detail route).
// Short: /s/<SXID> (ID only). SX ID is assigned once on save (DB
// sequence) and never reused — Trash restore keeps it.
//
// Slug rule is ONE rule everywhere (admin StreamxIdCard live
// preview, API save, canonical builder): lowercase, NFKD, every
// run of non [a-z0-9] becomes one '-', edges trimmed, empty
// becomes 'title'. The canonical builder re-applies it to a stored
// slug so a legacy slug (uppercase/underscores/spaces) still
// produces the exact canonical the admin preview shows, and a
// stored slug that already ends in this title's own SX ID never
// gets the ID appended twice.
const { slugify } = require('../../utils/validation');

function canonicalSlug(t) {
  if (!t) return null;
  let slug = slugify(t.slug || t.title || 'title');
  const sx = t.sx_id ? String(t.sx_id).toLowerCase() : null;
  if (sx && slug.endsWith(`-${sx}`)) slug = slug.slice(0, -(sx.length + 1));
  return slug || 'title';
}
function canonicalPath(t) {
  if (!t || !t.sx_id) return null;
  const prefix = String(t.type || 'movie').toLowerCase().includes('series')
    ? '/series' : '/movie';
  return `${prefix}/${canonicalSlug(t)}-${String(t.sx_id).toLowerCase()}`;
}
function shortPath(t) {
  if (!t || !t.sx_id) return null;
  return `/s/${String(t.sx_id).toUpperCase()}`;
}
function titleLinks(t, siteUrl) {
  const base = String(siteUrl || process.env.WEB_ORIGIN || 'https://mystreamx.site')
    .replace(/\/$/, '');
  const canonical = canonicalPath(t);
  const short = shortPath(t);
  const slugPart = canonical ? canonical.split('/').pop() : null;
  return {
    slug: t?.slug || null,
    canonicalSlug: slugPart,
    canonical_slug: slugPart,
    canonicalPath: canonical,
    canonical_path: canonical,
    shortPath: short,
    short_path: short,
    canonicalUrl: canonical ? base + canonical : null,
    canonical_url: canonical ? base + canonical : null,
    shortUrl: short ? base + short : null,
    short_url: short ? base + short : null,
  };
}
// Extract an SX ID from any public key form: SX1001, sx1001,
// slug-sx1001, /movie/sx1001 style segment.
function sxFromKey(key) {
  const m = String(key || '').match(/(?:^|[-/])(sx\d+)$/i)
    || String(key || '').match(/^(sx\d+)$/i);
  return m ? m[1].toUpperCase() : null;
}
module.exports = { canonicalSlug, canonicalPath, shortPath, titleLinks,
  sxFromKey, slugify };
