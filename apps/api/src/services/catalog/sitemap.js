'use strict';
// ONE sitemap truth for the public data endpoint, the admin
// Site/SEO card (counts + parts + XML) and robots data.
// Titles: published + playable + non-adult, canonical
// slug+SX-ID path by type (series under /series/, never
// /movie/). Pages: the static public pages. Excluded: every
// other title (draft/upcoming/processing/hidden/trash/adult/
// no-source/broken) — counted, never listed.
const { q, hasDb } = require('../../repositories/db');
const { playableSql, brokenTitleSql, releasedSql } = require('./titleStatus');
const { titleLinks } = require('./links');

const STATIC_PAGES = ['', '/home', '/movies', '/series',
  '/animation', '/ott', '/search',
  '/terms', '/privacy', '/dmca', '/help'];
const siteBase = () => String(
  process.env.WEB_ORIGIN || 'https://mystreamx.site')
  .replace(/\/$/, '');

async function sitemapData(limit = 5000) {
  const base = siteBase();
  const pages = STATIC_PAGES.map((path) => ({
    path: path || '/', url: base + path, type: 'page',
    changeFrequency: 'daily', priority: path ? 0.7 : 1,
    lastModified: null }));
  if (!hasDb())
    return { connected: false, urls: pages, titles: [],
      pages, counts: null, parts: null };
  const [rowsResult, countResult] = await Promise.all([
    q(`SELECT t.id,t.slug,t.sx_id,t.type,t.title,t.updated_at,
              t.published_at
       FROM titles t
       WHERE t.status='published' AND t.adult=false
         AND ${releasedSql('t')}
         AND ${playableSql('t')} AND NOT ${brokenTitleSql('t')}
       ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC
       LIMIT $1`, [Math.min(50000, Math.max(1, limit))]),
    q(`SELECT count(*)::int AS total,
         count(*) FILTER (WHERE status='published' AND adult=false
           AND ${releasedSql('titles')}
           AND ${playableSql('titles')}
           AND NOT ${brokenTitleSql('titles')})::int AS included
       FROM titles`).catch(() => null),
  ]);
  const { rows } = rowsResult;
  const titles = rows.map((t) => {
    const links = titleLinks(t, base);
    return { path: links.canonical_path, url: links.canonical_url,
      canonical_path: links.canonical_path,
      canonical_slug: links.canonical_slug,
      short_path: links.short_path,
      type: t.type, sx_id: t.sx_id, slug: t.slug, title: t.title,
      lastModified: t.updated_at || t.published_at || null,
      changeFrequency: 'weekly', priority: 0.8 };
  });
  const countRow = countResult?.rows[0]
    || { total: titles.length, included: titles.length };
  const byType = (types) => titles
    .filter((t) => types.includes(t.type)).length;
  // ONE sitemap.xml (owner): every page + title in the single
  // file, regenerated live so a new publish is in it at once.
  // Per-type numbers stay as counts, never as separate files.
  const parts = { 'sitemap.xml': countRow.included + pages.length };
  const by_type = {
    movies: byType(['movie']),
    series: byType(['series']),
    animation: byType(['animation_movie', 'animation_series']),
    pages: pages.length,
  };
  const counts = {
    urls: countRow.included + pages.length,
    titles: countRow.included,
    listed_titles: titles.length,
    truncated: countRow.included > titles.length,
    pages: pages.length,
    pages_rows: pages.length,
    excluded: Math.max(0, countRow.total - countRow.included),
    total_titles: countRow.total,
  };
  return { connected: true, base, urls: [...pages, ...titles],
    titles, pages, counts, parts, by_type,
    sitemap_url: `${base}/sitemap.xml`,
    generated_at: new Date().toISOString() };
}

const xmlEscape = (s) => String(s || '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function sitemapXml(data) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const u of data.urls) {
    lines.push('  <url>');
    lines.push(`    <loc>${xmlEscape(u.url)}</loc>`);
    if (u.lastModified)
      lines.push(`    <lastmod>${
        new Date(u.lastModified).toISOString().slice(0, 10)}</lastmod>`);
    lines.push(`    <changefreq>${u.changeFrequency}</changefreq>`);
    lines.push(`    <priority>${u.priority}</priority>`);
    lines.push('  </url>');
  }
  lines.push('</urlset>');
  return lines.join('\n');
}

function robotsData() {
  const base = siteBase();
  const disallow = ['/admin', '/api', '/search?'];
  const txt = [
    'User-agent: *',
    'Allow: /',
    ...disallow.map((p) => `Disallow: ${p}`),
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
  return { robots_txt: txt, sitemap_url: `${base}/sitemap.xml`,
    allow: ['/'], disallow };
}

// Structured data (schema.org) from real title fields only:
// no aggregateRating without a real rating count, no invented
// director/cast, trailer only when one is saved.
const isoDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null
    : d.toISOString().slice(0, 10);
};
function structuredData(title, { episodes = [], cast = [],
  playable = false } = {}) {
  if (!title) return null;
  const links = titleLinks(title);
  const isSeries = String(title.type || '').includes('series');
  const directors = cast.filter((c) => /director/i
    .test(String(c.job || c.role || c.character || '')));
  const actors = cast.filter((c) => !directors.includes(c))
    .slice(0, 12);
  const seasons = isSeries
    ? new Set(episodes.map((e) => e.season)).size : null;
  const data = {
    '@context': 'https://schema.org',
    '@type': isSeries ? 'TVSeries' : 'Movie',
    name: title.title,
    ...(title.original_title
      && title.original_title !== title.title
      ? { alternateName: title.original_title } : {}),
    ...(title.story ? { description: title.story } : {}),
    url: links.canonical_url,
    ...(title.poster_url || title.banner_url
      ? { image: [title.poster_url, title.banner_url]
          .filter(Boolean) } : {}),
    ...(isoDate(title.release_date)
      ? { datePublished: isoDate(title.release_date) } : {}),
    ...(Number(title.runtime_min) > 0
      ? { duration: `PT${Math.round(title.runtime_min)}M` } : {}),
    ...(Array.isArray(title.genres) && title.genres.length
      ? { genre: title.genres } : {}),
    ...(Array.isArray(title.languages) && title.languages.length
      ? { inLanguage: title.languages } : {}),
    ...(title.country
      ? { countryOfOrigin: { '@type': 'Country',
          name: title.country } } : {}),
    ...(title.age_rating
      ? { contentRating: title.age_rating } : {}),
    ...(directors.length ? { director: directors.map((c) => ({
        '@type': 'Person', name: c.name })) } : {}),
    ...(actors.length ? { actor: actors.map((c) => ({
        '@type': 'Person', name: c.name,
        ...(c.character ? { characterName: c.character } : {}),
      })) } : {}),
    ...(isSeries && seasons
      ? { numberOfSeasons: seasons,
          numberOfEpisodes: episodes.length } : {}),
    ...(title.imdb_id
      ? { sameAs: [`https://www.imdb.com/title/${title.imdb_id}/`] }
      : {}),
    ...(title.trailer_url ? { trailer: {
        '@type': 'VideoObject',
        name: `${title.title} — Trailer`,
        ...(title.story ? { description: title.story } : {}),
        ...(title.banner_url || title.poster_url
          ? { thumbnailUrl: title.banner_url || title.poster_url }
          : {}),
        ...(isoDate(title.release_date)
          ? { uploadDate: isoDate(title.release_date) } : {}),
        contentUrl: title.trailer_url,
      } } : {}),
    ...(playable ? { potentialAction: {
        '@type': 'WatchAction', target: links.canonical_url } }
      : {}),
    // Rating value is real (TMDB/IMDb) but there is no stored
    // vote count, so no aggregateRating claim is made.
  };
  return data;
}

module.exports = { STATIC_PAGES, sitemapData, sitemapXml,
  robotsData, structuredData, siteBase };
