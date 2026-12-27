'use strict';
// Server row assignment truth:
// - Animation isolation: animation titles only in animation-page
//   rows; movie/series never in animation rows; movies page only
//   movies, series page only series, home only movie+series.
// - Placements are the owner's picks and are ALL kept (v1.0.19):
//   whether a card shows in one row or several is the display
//   allocation's call (catalog <120 relaxed, >=120 one-card,
//   primary category first — computedRows). Dropping placements
//   here made placed_count lie about what the owner picked.
// - Add Content sends row NAMES, and Animation rows there carry
//   the same names as Home rows ('Action', 'Drama', ...).
//   Resolving by name alone found the HOME row and isolation then
//   dropped it — animation titles ended up in NO row. Name refs
//   now resolve inside the title's own page first, and a missing
//   animation-page twin row is created on the spot (same name,
//   slug animation-<slug>) so the title is assigned + counted in
//   Animation rows, never in home/movies/series rows.
// Assignment replaces the title's rows (Add Content submit / edit).
const { q } = require('../../repositories/db');
const { industryOf, normalizeGenres, normalizeLanguages,
  normalizeLanguage, normalizeOtt, ROW_GENRES } =
  require('./metadata');

const PAGE_TYPES = { home: ['movie', 'series'], movies: ['movie'],
  series: ['series'], animation: ['animation_movie', 'animation_series'] };
// Pages a title type may be placed on, most preferred first.
const TYPE_PAGES = { movie: ['home', 'movies'],
  series: ['home', 'series'],
  animation_movie: ['animation'], animation_series: ['animation'] };
// Removed rows (owner v1.0.25): New on StreamX / New Animation
// (and any *-new-on-streamx twin) are never assigned again,
// even if a stale client still sends the name or a stale DB
// row still exists before the delete migration runs.
const REMOVED_ROW_SLUGS = new Set(['new-on-streamx',
  'new-animation', 'animation-new-on-streamx']);
const isRemovedRowSlug = (slug) => {
  const v = String(slug || '').toLowerCase();
  return REMOVED_ROW_SLUGS.has(v) || v.endsWith('-new-on-streamx');
};
// Seeded genre rows: home carries every ROW_GENRES genre; the
// animation page seeds only these eight "<Genre> Animation"
// rows (fresh-database.sql) — auto refs use exactly those
// names, never an invented Crime/Horror Animation row.
const ANIMATION_GENRE_ROWS = ['Action', 'Comedy', 'Family',
  'Adventure', 'Thriller', 'Fantasy', 'Drama', 'Romance'];
const SEEDED_ANIMATION_ROWS = new Set([
  'Animation Movies', 'Animation Series',
  'Bangla Dub Animation', 'Hindi Dub Animation',
  'Upcoming Animation',
  ...ANIMATION_GENRE_ROWS.map((g) => `${g} Animation`)]);

// rows: [{id, slug, page, sort_order}] already resolved.
// -> { kept: [row...], skipped: [{slug, reason}] }
// The ONE placement a title keeps per page is its most
// specific row (dub > country > genre > OTT > Trending), not
// whichever row sorts first on the page — sort order put OTT
// (row 4) ahead of every country/genre row, so placements
// piled into OTT while country rows read placed-but-empty.
// Eligibility for display is computed from metadata either
// way (computedRows); this placement is the owner's pick.
function placementSpecificity(row) {
  if (row.slug === 'ott-platform') return 3;
  if (row.slug === 'trending-now') return 4;
  if (row.row_group === 'dub' || String(row.slug).includes('dub'))
    return 0;
  if (row.row_group === 'country') return 1;
  if (row.row_group === 'genre') return 2;
  return 2;
}
function filterRowsForTitle(titleType, rows) {
  const type = String(titleType || '').toLowerCase();
  const kept = [], skipped = [];
  const sorted = [...rows].sort((a, b) =>
    placementSpecificity(a) - placementSpecificity(b)
    || (a.sort_order ?? 0) - (b.sort_order ?? 0));
  for (const row of sorted) {
    if (isRemovedRowSlug(row.slug)) {
      skipped.push({ slug: row.slug, page: row.page,
        reason: `row "${row.slug}" was removed (v1.0.25)` });
      continue;
    }
    const allowed = PAGE_TYPES[row.page] || PAGE_TYPES.home;
    if (!allowed.includes(type)) {
      skipped.push({ slug: row.slug, page: row.page,
        reason: `animation isolation: ${type} title cannot go in ${row.page} row "${row.slug}"` });
      continue;
    }
    kept.push(row);
  }
  return { kept, skipped };
}

const slugifyRow = (name) => String(name || '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'row';

// Create (or fetch) the animation-page twin of a row name.
async function animationTwinRow(name, baseRow) {
  const baseSlug = baseRow?.slug || slugifyRow(name);
  const slug = baseSlug.startsWith('animation-')
    ? baseSlug : `animation-${baseSlug}`;
  const { rows } = await q(
    `INSERT INTO rows (slug,name,page,row_group,sort_order,min_titles)
     VALUES ($1,$2,'animation',$3,$4,$5)
     ON CONFLICT (slug) DO UPDATE SET page='animation'
     RETURNING id,slug,name,page,sort_order`,
    [slug, baseRow?.name || name, baseRow?.row_group || 'genre',
     baseRow?.sort_order ?? 0, baseRow?.min_titles ?? 6]);
  return rows[0];
}

// Replace a title's row placement from row names and/or ids.
async function assignTitleRows(title, refs) {
  const names = [], ids = [];
  for (const r of refs || []) {
    if (!r) continue;
    if (typeof r === 'object') {
      if (r.id) ids.push(r.id);
      else if (r.name) names.push(String(r.name));
      else if (r.slug) names.push(String(r.slug));
    } else if (/^[0-9a-f-]{36}$/i.test(String(r))) ids.push(String(r));
    else names.push(String(r));
  }
  const type = String(title.type || '').toLowerCase();
  const preferredPages = TYPE_PAGES[type] || ['home'];
  const resolved = [];
  // One query for every ref (was one query per row name plus
  // one insert per kept row — a visible slice of publish time
  // on a remote DB).
  const [byId, byName] = await Promise.all([
    ids.length ? q(
      `SELECT id,slug,name,page,sort_order,row_group FROM rows
       WHERE id = ANY($1::uuid[])`, [ids])
      : Promise.resolve({ rows: [] }),
    names.length ? q(
      `SELECT id,slug,name,page,sort_order,row_group,min_titles
       FROM rows WHERE name = ANY($1::text[])
          OR slug = ANY($1::text[])
       ORDER BY sort_order`, [names])
      : Promise.resolve({ rows: [] }),
  ]);
  resolved.push(...byId.rows);
  const removedRefs = [];
  for (const name of names) {
    if (isRemovedRowSlug(slugifyRow(name))) {
      removedRefs.push({ slug: slugifyRow(name),
        reason: `row "${name}" was removed (v1.0.25)` });
      continue;
    }
    const found = byName.rows.filter((r) =>
      r.name === name || r.slug === name);
    // Same name can exist on several pages: the title's own page
    // wins (animation title + 'Action' -> animation Action row).
    const own = found.find((r) => preferredPages.includes(r.page));
    if (own) { resolved.push(own); continue; }
    if (type.startsWith('animation')) {
      // No animation row with this name yet: create the twin so
      // the title lands in Animation rows instead of nowhere —
      // but ONLY for a seeded animation row / seeded genre
      // name. A special category (Marvel, Eid Special…) or an
      // unseeded genre must never invent an animation row; it
      // is skipped honestly (it still assigns wherever a real
      // row with that name exists, via `own` above).
      if (SEEDED_ANIMATION_ROWS.has(name)
          || ANIMATION_GENRE_ROWS.includes(name)) {
        resolved.push(await animationTwinRow(name, found[0]));
      } else {
        removedRefs.push({ slug: slugifyRow(name),
          reason: `no seeded animation row "${name}" — not invented` });
      }
      continue;
    }
    if (found[0]) resolved.push(found[0]); // filter reports isolation
  }
  // Dedupe (same row named twice / id + name).
  const unique = [...new Map(resolved.map((r) => [r.id, r])).values()];
  const { kept, skipped } = filterRowsForTitle(title.type, unique);
  await q('DELETE FROM title_rows WHERE title_id=$1', [title.id]);
  if (kept.length) {
    const values = kept.map((_, i) =>
      `($1,$${i * 2 + 2},false,$${i * 2 + 3})`).join(',');
    await q(`INSERT INTO title_rows
               (title_id,row_id,auto_selected,sort_order)
             VALUES ${values} ON CONFLICT DO NOTHING`,
      [title.id, ...kept.flatMap((row, i) => [row.id, i])]);
  }
  return { assigned: kept.map((r) => r.slug),
    skipped: [...removedRefs, ...skipped] };
}

// Auto row refs from title metadata (used when Add Content sends
// no row picks): a published title must land in its rows at once
// instead of nowhere. Detection is accurate, never invented:
// - industry/country: metadata.industryOf, country FIRST
//   (language only when country is empty/unknown; Italy & co.
//   = Other = no country row, genre/OTT rows only). The
//   original audio language joins languages for detection, so
//   a title recorded only by original_language still detects.
// - Bangla dub rows exist ONLY for Korean / Hollywood /
//   Turkish industry (their seeded dub rows); a Bangla-dubbed
//   Bollywood/other title keeps its industry/genre rows, no
//   generic Bangla-dub row is invented. Dub = the CHOSEN dub
//   language (dub_languages), never the original audio.
// - Hindi Dub only when Hindi is a chosen dub AND NOT an
//   original language (original-Hindi = Bollywood, not dub).
// - genre rows only for SEEDED genres (ROW_GENRES on home;
//   the eight seeded "<Genre> Animation" names on animation).
// - OTT Platform only with a real (normalized) OTT platform.
// - special_categories: referenced by their exact name; they
//   assign only where a real row with that name exists
//   (assignTitleRows never invents one).
// - rating: there is NO seeded rating row (no "Top Rated" /
//   "8+ Rating" row in the locked row set), so a rating >= 8
//   deliberately creates NO placement — inventing a rating row
//   here would surface a row the owner never locked. Rating
//   stays a card/detail number until a rating row is seeded.
// Display allocation (computedRows) ranks the primary category
// first and relaxes one-card under a 120-title catalog.
function autoRowRefs(title) {
  const refs = [];
  const type = String(title.type || '').toLowerCase();
  const anim = type.startsWith('animation')
    || normalizeGenres(title.genres).includes('Animation');
  const dubs = normalizeLanguages(title.dub_languages);
  const original = normalizeLanguage(title.original_language);
  const langs = [...new Set([
    ...normalizeLanguages(title.languages),
    ...(original ? [original] : [])])];
  const genres = normalizeGenres(title.genres);
  const hindiDub = dubs.includes('Hindi') && !langs.includes('Hindi');
  const specials = [...new Set(
    (Array.isArray(title.special_categories)
      ? title.special_categories : [])
      .map((c) => String(c?.name || c || '').trim())
      .filter((c) => c && !isRemovedRowSlug(slugifyRow(c))))];
  if (anim) {
    refs.push(type === 'animation_series'
        || (type === 'series' && anim)
      ? 'Animation Series' : 'Animation Movies');
    if (dubs.includes('Bangla')) refs.push('Bangla Dub Animation');
    if (hindiDub) refs.push('Hindi Dub Animation');
    for (const g of genres)
      if (ANIMATION_GENRE_ROWS.includes(g))
        refs.push(`${g} Animation`);
    refs.push(...specials);
    return [...new Set(refs)];
  }
  if (normalizeOtt(title.ott_platforms).length)
    refs.push('OTT Platform');
  const industry = industryOf({ ...title, languages: langs });
  const banglaDub = dubs.includes('Bangla');
  const industryRow = {
    'bangla-cinema': 'Bangla Cinema',
    'kolkata-bangla': 'Kolkata Bangla',
    'bangla-natok': 'Bangla Natok',
    hollywood: banglaDub ? 'Hollywood Bangla Dub' : 'Hollywood',
    bollywood: 'Bollywood',
    korean: banglaDub ? 'Korean Bangla Dub' : 'Korean',
    turkish: banglaDub ? 'Turkish Bangla Dub' : 'Turkish',
    'pakistani-drama': 'Pakistani Drama',
    'pakistani-movies': 'Pakistani Movies',
  }[industry];
  if (industryRow) refs.push(industryRow);
  if (hindiDub) refs.push('Hindi Dub');
  for (const g of genres)
    if (ROW_GENRES.includes(g)) refs.push(g);
  refs.push(...specials);
  return [...new Set(refs)];
}

module.exports = { PAGE_TYPES, TYPE_PAGES, filterRowsForTitle,
  assignTitleRows, autoRowRefs, placementSpecificity,
  isRemovedRowSlug, ANIMATION_GENRE_ROWS };
