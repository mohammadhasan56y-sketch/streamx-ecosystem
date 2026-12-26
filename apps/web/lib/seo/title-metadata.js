import { cache } from 'react';
import { API_BASE } from '@/lib/api/client';
import { canonicalPathFor, truncateWords } from '@/lib/utils/title';

/* One server fetch per title per request, shared by
   generateMetadata, the canonical redirect check and the JSON-LD
   builder (React cache), and revalidated every 5 minutes instead
   of no-store on every crawler hit (egress-friendly; a slug/type
   change still lands within minutes). */
const fetchTitlePayload = cache(async (id) => {
  try {
    const r = await fetch(
      `${API_BASE}/v1/public/title/${encodeURIComponent(id)}`,
      { next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) return null;
    const data = await r.json();
    // Manual Adult titles are hidden everywhere, metadata included.
    return data && data.title && data.title.title && data.title.adult !== true ? data : null;
  } catch { return null; /* API unreachable at build/request time */ }
});

async function fetchTitle(id) {
  const data = await fetchTitlePayload(id);
  return data ? data.title : null;
}

/* Canonical /movie/<slug>-<sxid> (or /series/…) for any legacy key
   (slug, SX ID, slug-sxid), or null when the API cannot resolve it.
   Derived from slug/type/SX ID — the API canonicalPath still says
   /title/…, which is only a redirect source now. */
export async function fetchTitleCanonical(id) {
  const t = await fetchTitle(id);
  return t ? canonicalPathFor(t) : null;
}

const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL
  || 'https://mystreamx.site').replace(/\/$/, '');
const absImg = (url) => {
  if (!url || typeof url !== 'string') return null;
  if (/^https:\/\//i.test(url)) return url;
  if (/^http:\/\//i.test(url)) return `https://${url.slice(7)}`;
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('/')) return `https://image.tmdb.org/t/p/w780${url}`;
  return null;
};

// Best-effort real metadata from the API; honest generic fallback when down.
export async function getTitleMetadata(id) {
  const t = await fetchTitle(id);
  if (t) {
    const year = t.release_date ? String(t.release_date).slice(0, 4) : null;
    const desc = truncateWords(t.story || `Watch ${t.title} in HD on STREAMX.`, 160);
    const img = absImg(t.banner_url || t.poster_url);
    const canonical = canonicalPathFor(t);
    const isSeries = String(t.type || '').toLowerCase().includes('series');
    return {
      title: year ? `${t.title} (${year})` : t.title,
      description: desc,
      alternates: { canonical },
      openGraph: {
        type: isSeries ? 'video.tv_show' : 'video.movie',
        siteName: 'STREAMX',
        locale: 'en_US',
        url: canonical,
        title: `${t.title}${year ? ` (${year})` : ''} · STREAMX`,
        description: desc,
        ...(img ? { images: [{ url: img, alt: `${t.title} on STREAMX` }] } : {}),
      },
      twitter: {
        card: img ? 'summary_large_image' : 'summary',
        title: `${t.title} · STREAMX`,
        description: desc,
        ...(img ? { images: [img] } : {}),
      },
    };
  }
  return {
    title: 'Watch on STREAMX',
    description: 'Watch movies, series, Bangla natok and animation in HD on STREAMX.',
    // No canonical claim when the title could not be resolved.
  };
}

/* Structured data for one title: Movie / TVSeries + breadcrumb,
   built only from real API fields (no invented rating counts —
   aggregateRating is included only when the API sends both a
   rating and a vote count). Null when the title cannot resolve,
   so a crawler never gets structured data for a missing page. */
export async function getTitleJsonLd(id) {
  const data = await fetchTitlePayload(id);
  if (!data) return null;
  const t = data.title;
  const base = siteBase();
  const canonical = canonicalPathFor(t);
  const url = canonical ? `${base}${canonical}` : null;
  const isSeries = String(t.type || '').toLowerCase().includes('series');
  const isAnim = String(t.type || '').toLowerCase().includes('animation');
  const img = absImg(t.banner_url || t.poster_url);
  const poster = absImg(t.poster_url);
  const cast = (Array.isArray(data.cast) && data.cast.length
    ? data.cast : t.cast_members) || [];
  const actors = cast
    .map((c) => (typeof c === 'string' ? c : c && c.name))
    .filter(Boolean).slice(0, 10)
    .map((name) => ({ '@type': 'Person', name }));
  const rating = Number(t.tmdb_rating ?? t.imdb_rating ?? t.rating);
  const votes = Number(t.tmdb_vote_count ?? t.vote_count ?? t.rating_count);
  const episodes = Array.isArray(data.episodes) ? data.episodes : [];
  const seasons = new Set(episodes.map((e) => e.season ?? 1)).size;

  const entity = {
    '@type': isSeries ? 'TVSeries' : 'Movie',
    name: t.title,
    ...(t.original_title && t.original_title !== t.title
      ? { alternateName: t.original_title } : {}),
    ...(url ? { url, '@id': `${url}#title` } : {}),
    ...(t.story ? { description: truncateWords(t.story, 300) } : {}),
    ...(img || poster ? { image: [img, poster].filter(Boolean) } : {}),
    ...(t.release_date
      ? { datePublished: String(t.release_date).slice(0, 10) } : {}),
    ...(Array.isArray(t.genres) && t.genres.length
      ? { genre: t.genres } : {}),
    ...(t.age_rating ? { contentRating: t.age_rating } : {}),
    ...(Array.isArray(t.languages) && t.languages.length
      ? { inLanguage: t.languages } : {}),
    ...(t.country
      ? { countryOfOrigin: { '@type': 'Country', name: t.country } } : {}),
    ...(actors.length ? { actor: actors } : {}),
    ...(t.runtime_min && !isSeries
      ? { duration: `PT${Math.round(t.runtime_min)}M` } : {}),
    ...(isSeries && seasons ? { numberOfSeasons: seasons } : {}),
    ...(isSeries && episodes.length
      ? { numberOfEpisodes: episodes.length } : {}),
    ...(Number.isFinite(rating) && rating > 0
      && Number.isFinite(votes) && votes > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: rating, ratingCount: votes,
            bestRating: 10, worstRating: 1,
          },
        }
      : {}),
    isPartOf: { '@id': `${base}/#website` },
  };
  const section = isAnim
    ? { name: 'Animation', path: '/animation' }
    : isSeries
      ? { name: 'Series', path: '/series' }
      : { name: 'Movies', path: '/movies' };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      entity,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${base}/` },
          {
            '@type': 'ListItem', position: 2,
            name: section.name, item: `${base}${section.path}`,
          },
          {
            '@type': 'ListItem', position: 3, name: t.title,
            ...(url ? { item: url } : {}),
          },
        ],
      },
    ],
  };
}
