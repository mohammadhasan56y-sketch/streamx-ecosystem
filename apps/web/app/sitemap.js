import { API_BASE } from '@/lib/api/client';
import { canonicalPathFor } from '@/lib/utils/title';

// Sitemap auto-generates: static pages + every published title's
// canonical /movie/<slug>-<sxid> (or /series/…) URL. The catalog
// endpoint carries slug/type/SX ID, so canonicals are derived here;
// the API sitemap endpoint still returns legacy /title/… paths and is
// only a fallback (rewritten to the movie route, which resolves and
// canonicalises series titles in place). Cached 1h, egress-friendly.
const validDate = (v) => {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

export default async function sitemap() {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://mystreamx.site')
    .replace(/\/$/, '');
  // Root '/' IS the home/catalog (v1.0.26, no login gate), so it
  // is the indexable front door at priority 1.
  const staticPages = ['/', '/movies', '/series', '/animation',
    '/ott', '/terms', '/privacy', '/dmca', '/help', '/cookie']
    .map((path) => ({
      url: base + path, changeFrequency: 'daily',
      priority: path === '/' ? 1 : 0.7,
    }));
  const titles = [];
  try {
    for (let offset = 0; offset < 5000; offset += 50) {
      const r = await fetch(
        `${API_BASE}/v1/public/catalog?limit=50&offset=${offset}`,
        { next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) break;
      const data = await r.json();
      const page = Array.isArray(data.titles) ? data.titles : [];
      for (const t of page) {
        if (t.adult === true) continue; // manual Adult titles are hidden everywhere
        const path = canonicalPathFor(t);
        if (path) {
          titles.push({
            url: base + path,
            lastModified: validDate(t.updated_at || t.published_at),
            changeFrequency: 'weekly', priority: 0.8,
          });
        }
      }
      if (page.length < 50 || (data.total != null && titles.length >= data.total)) break;
    }
  } catch { /* fall through to the API sitemap fallback */ }
  if (!titles.length) {
    try {
      const r = await fetch(`${API_BASE}/v1/public/sitemap`,
        { next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const data = await r.json();
        for (const u of data.urls || []) {
          if (!u.path) continue;
          titles.push({
            url: base + String(u.path).replace(/^\/title\//, '/movie/'),
            lastModified: validDate(u.lastModified),
            changeFrequency: 'weekly', priority: 0.8,
          });
        }
      }
    } catch { /* API down: static pages only, never a broken sitemap */ }
  }
  return [...staticPages, ...titles];
}
