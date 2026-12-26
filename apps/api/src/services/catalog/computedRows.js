'use strict';
// ONE visible-row truth for public Home / section pages and the
// admin Rows page: same titles, same order, same count.
//
// Row eligibility is computed from the title's real metadata
// (country / language / genre / dub / OTT / views), merged with
// the owner's manual placements — a published title fills its
// Hollywood / Bollywood / Korean / Turkish / Bangla / Pakistani,
// genre and dub rows at once, with no manual placement needed.
// Animation titles only ever fill animation-page rows (type
// isolation in every query); the Animation page's own rows and
// hero fill from the same truth.
//
// - New on StreamX / New Animation rows were REMOVED (owner
//   v1.0.25): a leftover DB row with one of those slugs (or any
//   *-new-on-streamx) is filtered out of every page build and
//   row read below, even before the delete migration runs.
// - Top 10 Bangladesh: BD views only, ranked, claims its titles
//   first (the rank is the point).
// - Trending Now: views in the last 7 days; no views yet =
//   manual placements are the honest fallback (basis says so).
// - OTT Platform: one mixed row of titles with an OTT platform.
// - Upcoming: future/no-source + processing, Upcoming row only.
// - Country rows exclude Bangla-dubbed titles (they have their
//   own dub rows); dub rows only take titles whose CHOSEN dub
//   language matches (dub_languages), never the original audio.
// - Main-focus ranking (v1.0.19): every title has ONE primary
//   category row (dub row > industry/country row > Hindi Dub
//   > first genre; animation: dub > Animation Movies/Series).
//   It ranks first in its primary row and behind primary
//   titles in every other row — never first everywhere.
// - Catalog < 120: one-card RELAXED (mirrors the web rule) —
//   the same card may appear in multiple rows, each row shows
//   its full eligible set in affinity order. Catalog >= 120:
//   one card, one row (Top 10 + Upcoming exempt),
//   allocated most-specific rows first to their
//   minimum, then balanced least-filled. Manual placements
//   BIAS picks; they never claim ahead of the primary phase
//   (legacy Trending/OTT placements once starved every
//   country/genre/dub row at 0). count = preview = public;
//   assigned_count keeps the pre-allocation eligible number.
// - Legacy metadata shapes must never poison a row query:
//   scalar jsonb ("English"), jsonb null, object elements
//   ([{name:"Action"}]) and comma-joined elements all read
//   as their real values below. One such title used to make
//   jsonb_array_elements_text throw, the catch turned the
//   whole country/dub row into a silent 0, and only the
//   rows without a jsonb predicate (Trending/OTT) showed.
// - Empty rows are hidden on public (showing=false); a row with
//   any visible title is showing, minimum reported separately.
const { q } = require('../../repositories/db');
const { cardCols } = require('./publicTitles');
const { playableSql, effSql, brokenTitleSql, releasedSql, decorate } =
  require('./titleStatus');
const { GENRE_ROW_ALIASES } = require('./metadata');
const { typeConditionSql } = require('./animationSql');

const PAGE_TYPES = { home: ['movie', 'series'], movies: ['movie'],
  series: ['series'],
  animation: ['animation_movie', 'animation_series'] };
const COMPUTED_ONLY = new Set([
  'top-10-bangladesh', 'upcoming', 'upcoming-animation',
  'animation-upcoming']);
// Removed rows: never built, listed or filled again, whatever
// a stale DB / placement still holds. New on StreamX / New
// Animation went in v1.0.25; the personal rows (For You /
// Continue Watching / Because You Watched) went with user
// accounts in v1.0.26.
const REMOVED_ROW_SLUGS = new Set(['new-on-streamx',
  'new-animation', 'animation-new-on-streamx',
  'for-you', 'continue-watching', 'because-you-watched']);
const isRemovedRowSlug = (slug) => {
  const s = String(slug || '').toLowerCase();
  return REMOVED_ROW_SLUGS.has(s) || s.endsWith('-new-on-streamx');
};
const readySql = (adultCond = 't.adult=false') => `t.status='published' AND ${adultCond}
  AND ${releasedSql('t')}
  AND ${playableSql('t')} AND NOT ${brokenTitleSql('t')}`;
const upcomingSql = (adultCond = 't.adult=false') => `(${effSql('t')}='upcoming'
  OR t.status='processing') AND ${adultCond}
  AND NOT ${brokenTitleSql('t')}`;

function effectiveMin(row) {
  if (row.slug === 'upcoming' || row.slug === 'upcoming-animation'
      || row.slug === 'animation-upcoming') return 1;
  const m = Number(row.min_titles);
  return Number.isFinite(m) && m > 0 ? m : 6;
}
function rowState(row, count) {
  if (row.enabled === false) return 'off';
  return count > 0 ? 'showing' : 'waiting';
}
const EXEMPT_SLUGS = new Set(['top-10-bangladesh',
  'upcoming', 'upcoming-animation', 'animation-upcoming']);
// Exempt rows neither claim nor lose titles. Animation rows
// are NOT blanket-exempt any more: the catalog<120 rule
// relaxes one-card there exactly like Home, and a large
// animation catalog allocates primary-first like Home.
const isExemptSlug = (slug) => EXEMPT_SLUGS.has(slug);

// --- metadata predicate SQL (params appended via `add`) --------
const LANG_ALIASES = {
  Bangla: ['bangla', 'bengali', 'bn'],
  English: ['english', 'en'], Hindi: ['hindi', 'hi'],
  Korean: ['korean', 'ko'], Turkish: ['turkish', 'tr'],
  Urdu: ['urdu', 'ur'],
};
function predicateBuilder(add) {
  // Element texts of a jsonb list column, tolerant of every
  // shape older saves left behind: proper array of strings,
  // scalar string ("English"), jsonb null, array of objects
  // ([{name:"Action"}]), comma-joined element ("Romance,
  // Drama"). jsonb_array_elements_text throws on scalar/null
  // — one legacy title silently zeroed the whole row.
  const jsonTexts = (col) => `(SELECT trim(part) AS v FROM
    jsonb_array_elements(CASE
      jsonb_typeof(COALESCE(t.${col},'[]'::jsonb))
      WHEN 'array' THEN t.${col}
      WHEN 'string' THEN jsonb_build_array(t.${col})
      WHEN 'object' THEN jsonb_build_array(t.${col})
      ELSE '[]'::jsonb END) AS x(elem),
    LATERAL regexp_split_to_table(CASE
      WHEN jsonb_typeof(x.elem) = 'string' THEN x.elem #>> '{}'
      WHEN jsonb_typeof(x.elem) = 'object'
        THEN COALESCE(x.elem ->> 'name', x.elem ->> 'label', '')
      ELSE '' END, ',') AS s(part))`;
  const jsonIn = (col, values) => `EXISTS (SELECT 1 FROM
    ${jsonTexts(col)} AS x(v)
    WHERE lower(x.v) = ANY(${add(values.map((v) =>
      String(v).toLowerCase()))}::text[]))`;
  const jsonNonEmpty = (col) => `EXISTS (SELECT 1 FROM
    ${jsonTexts(col)} AS x(v) WHERE x.v <> '')`;
  return {
    lang: (name) => jsonIn('languages', LANG_ALIASES[name]
      || [name]),
    dub: (name) => jsonIn('dub_languages', LANG_ALIASES[name]
      || [name]),
    genre: (labels) => jsonIn('genres', labels),
    nonEmpty: jsonNonEmpty,
    country: (names) => {
      const ph = add(names.map((v) => v.toLowerCase()));
      // Exact value, or one part of a legacy list value
      // ("United States, Canada" / '["US"]').
      return `(lower(trim(COALESCE(t.country,'')))
          = ANY(${ph}::text[])
        OR EXISTS (SELECT 1 FROM
          regexp_split_to_table(
            lower(COALESCE(t.country,'')), '[,/]') AS s(part)
          WHERE trim(both ' []"' from trim(s.part))
            = ANY(${ph}::text[])))`;
    },
    countryEmpty: `trim(COALESCE(t.country,'')) = ''`,
    noLanguages: `NOT ${jsonNonEmpty('languages')}`,
    // Animation truth is type OR Animation genre (client isAnim
    // uses both): a series saved with genre Animation (Attack
    // on Titan) is animation everywhere, never home-only.
    type: (type) => {
      if (type === 'animation_movie')
        return `(lower(t.type)='animation_movie' OR (lower(t.type)='movie' AND ${jsonIn('genres', ['Animation'])}))`;
      if (type === 'animation_series')
        return `(lower(t.type)='animation_series' OR (lower(t.type)='series' AND ${jsonIn('genres', ['Animation'])}))`;
      if (type === 'movie' || type === 'series')
        return `(lower(t.type)=${add(type)} AND NOT ${jsonIn('genres', ['Animation'])})`;
      return `lower(t.type) = ${add(type)}`;
    },
  };
}
const BD = ['Bangladesh', 'BD'];
const IN = ['India', 'IN'];
const KR = ['South Korea', 'Korea', 'Republic of Korea', 'KR'];
const TR = ['Turkey', 'Türkiye', 'Turkiye', 'TR'];
const PK = ['Pakistan', 'PK'];
const HW = ['United States', 'USA', 'US', 'United Kingdom', 'UK',
  'Great Britain', 'England', 'Canada', 'CA', 'Australia', 'AU',
  'New Zealand', 'NZ', 'Ireland', 'IE'];

// Industry origin predicates mirror metadata.industryOf:
// country first, language only when country is empty/unknown,
// so an English-language Indian film is Bollywood/Other, never
// Hollywood, and an Italian film is Other (genre rows only).
function industryPredicate(slug, p) {
  switch (slug) {
    // Bangla (BD) vs Kolkata (IN) are separate eligibilities:
    // a legacy multi-country value ("India, Bangladesh") must
    // not put the same title in both rows with identical
    // content — BD wins Bangla Cinema/Natok (multi-country
    // included there), Kolkata requires India WITHOUT
    // Bangladesh.
    case 'bangla-cinema':
      return `${p.type('movie')} AND (${p.country(BD)}
        OR (${p.countryEmpty} AND ${p.lang('Bangla')}))`;
    case 'kolkata-bangla':
      return `${p.country(IN)} AND NOT ${p.country(BD)}
        AND ${p.lang('Bangla')}`;
    case 'bangla-natok':
      return `${p.type('series')} AND (${p.country(BD)}
        OR (${p.countryEmpty} AND ${p.lang('Bangla')}))`;
    case 'hollywood':
      return `(${p.country(HW)}
        OR (${p.countryEmpty} AND ${p.lang('English')}))
        AND NOT ${p.dub('Bangla')}`;
    case 'bollywood':
      return `((${p.country(IN)}
          AND (${p.lang('Hindi')} OR ${p.noLanguages}))
        OR (${p.countryEmpty} AND ${p.lang('Hindi')}))`;
    case 'korean':
      return `(${p.country(KR)}
        OR (${p.countryEmpty} AND ${p.lang('Korean')}))
        AND NOT ${p.dub('Bangla')}`;
    case 'turkish':
      return `(${p.country(TR)}
        OR (${p.countryEmpty} AND ${p.lang('Turkish')}))
        AND NOT ${p.dub('Bangla')}`;
    case 'pakistani-drama':
      return `${p.type('series')} AND (${p.country(PK)}
        OR (${p.countryEmpty} AND ${p.lang('Urdu')}))`;
    case 'pakistani-movies':
      return `${p.type('movie')} AND (${p.country(PK)}
        OR (${p.countryEmpty} AND ${p.lang('Urdu')}))`;
    case 'korean-bangla-dub':
      return `(${p.country(KR)}
        OR (${p.countryEmpty} AND ${p.lang('Korean')}))
        AND ${p.dub('Bangla')}`;
    case 'hollywood-bangla-dub':
      return `(${p.country(HW)}
        OR (${p.countryEmpty} AND ${p.lang('English')}))
        AND ${p.dub('Bangla')}`;
    case 'turkish-bangla-dub':
      return `(${p.country(TR)}
        OR (${p.countryEmpty} AND ${p.lang('Turkish')}))
        AND ${p.dub('Bangla')}`;
    case 'hindi-dub':
      // Chosen Hindi dub only — an original-Hindi title is
      // Bollywood, never Hindi Dub.
      return `${p.dub('Hindi')} AND NOT ${p.lang('Hindi')}`;
    default:
      return null;
  }
}

async function computedTitles(row, { adultCond = 't.adult=false',
  limit = 18, types: typesOverride = null,
  diagnostic = false } = {}) {
  if (isRemovedRowSlug(row.slug)) {
    const titles = []; titles.eligible_total = 0;
    return { basis: 'removed', titles };
  }
  const types = typesOverride || PAGE_TYPES[row.page]
    || PAGE_TYPES.home;
  const params = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  const isAnimPage = types.some((t) => t.startsWith('animation'));
  // Exact section truth (owner v1.0.34): Animation genre/special
  // category folds into Animation; Home/Movies/Series/OTT drop
  // every Animation-marked title, not only animation types.
  const typeSql = typeConditionSql(types);
  const select = (extraCols = '') => `SELECT ${cardCols('t')},
      ${playableSql('t')} AS has_source,
      count(*) OVER()::int AS eligible_total ${extraCols}
    FROM titles t`;
  const order = `ORDER BY t.published_at DESC NULLS LAST,
    t.created_at DESC`;
  // A failing row query must be loud in the API log, never a
  // silent 0 (that hid the legacy-jsonb row outage).
  const run = async (sql, ps) => {
    const rows = (await q(sql, ps)
      .catch((err) => {
        console.error(`[computedRows] ${row.slug}: ${err.message}`);
        return { rows: [] };
      })).rows;
    // Eligible total BEFORE the LIMIT: public fetches 50 cards
    // but the row count must equal the admin count truth.
    const total = rows[0]?.eligible_total ?? rows.length;
    const titles = rows.map((t) => {
      const { eligible_total, ...rest } = t;
      return decorate(rest);
    });
    titles.eligible_total = total;
    return titles;
  };
  const readyList = async (extraSql, basis) => {
    const lim = add(limit);
    return { basis, titles: await run(
      `${select()} WHERE ${readySql(adultCond)} AND ${typeSql}
         AND (${extraSql}) ${order} LIMIT ${lim}`, params) };
  };
  // Animation twin rows (animation-action, ...) compute like
  // their seeded counterparts, inside animation types only.
  const slug = row.page === 'animation'
    && row.slug.startsWith('animation-')
    && !['animation-movies', 'animation-series'].includes(row.slug)
    ? row.slug.slice('animation-'.length) : row.slug;
  switch (slug) {
    case 'top-10-bangladesh': {
      const titles = await run(
        `SELECT ${cardCols('t')}, true AS has_source,
           count(*) OVER()::int AS eligible_total,
           count(v.id)::int AS bd_views,
           (SELECT count(*) FROM views v2 WHERE v2.title_id=t.id)::int
             AS views
         FROM titles t JOIN views v
           ON v.title_id=t.id AND upper(trim(v.country_code))='BD'
         WHERE ${readySql(adultCond)} AND ${typeSql}
         GROUP BY t.id
         ORDER BY bd_views DESC, views DESC,
           t.published_at DESC NULLS LAST LIMIT 10`, params);
      titles.forEach((t, i) => { t.rank = i + 1; });
      // Full-views diagnostic aggregate is admin-only; public
      // home must not scan all views for a guide note.
      if (!diagnostic) return { basis: 'bd_views', titles };
      const meta = (await q(
        `SELECT count(*) FILTER
                  (WHERE upper(trim(country_code))='BD')::int
                  AS bd_views_total,
                count(DISTINCT title_id) FILTER
                  (WHERE upper(trim(country_code))='BD')::int
                  AS titles_with_bd_views,
                count(*) FILTER (WHERE country_code IS NULL
                  OR trim(country_code)='')::int
                  AS views_without_country,
                count(*)::int AS views_total,
                count(*) FILTER (WHERE country_code IS NOT NULL
                  AND trim(country_code) <> '')::int
                  AS views_with_country
         FROM views`).catch(() => ({ rows: [{}] }))).rows[0];
      return { basis: 'bd_views', titles,
        meta: { ...meta,
          geo_header_seen: (meta.views_with_country || 0) > 0,
          has_bd_views: (meta.bd_views_total || 0) > 0,
          guide: 'Top 10 counts only plays recorded with '
            + 'country_code=BD (cf-ipcountry / '
            + 'x-vercel-ip-country geo header at play time). '
            + 'If BD views stay 0, the API is not receiving geo '
            + 'headers — the row waits honestly instead of '
            + 'falling back to all-country views.' } };
    }
    case 'trending-now': {
      const titles = await run(
        `SELECT ${cardCols('t')}, true AS has_source,
           count(*) OVER()::int AS eligible_total,
           count(v.id)::int AS views_7d
         FROM titles t JOIN views v ON v.title_id=t.id
           AND v.created_at >= now() - interval '7 days'
         WHERE ${readySql(adultCond)} AND ${typeSql}
         GROUP BY t.id
         ORDER BY views_7d DESC, t.published_at DESC NULLS LAST
         LIMIT ${add(limit)}`, params);
      return { basis: titles.length ? 'views_7d' : 'no_views_yet',
        titles };
    }
    case 'ott-platform': {
      // OTT never enters Animation (owner v1.0.34), even if a
      // stale/manual OTT row def exists on the animation page.
      if (isAnimPage) {
        const titles = []; titles.eligible_total = 0;
        return { basis: 'ott_not_in_animation', titles };
      }
      const p = predicateBuilder(add);
      return readyList(p.nonEmpty('ott_platforms'),
        'ott_platforms');
    }
    case 'upcoming':
    case 'upcoming-animation':
      return { basis: 'upcoming', titles: await run(
        `${select()} WHERE ${upcomingSql(adultCond)} AND ${typeSql}
         ORDER BY t.release_date NULLS LAST, t.created_at DESC
         LIMIT ${add(limit)}`, params) };
    case 'animation-movies':
    case 'animation-series': {
      const p = predicateBuilder(add);
      return readyList(p.type(row.slug === 'animation-movies'
        ? 'animation_movie' : 'animation_series'), 'type');
    }
    case 'bangla-dub-animation': {
      const p = predicateBuilder(add);
      return readyList(p.dub('Bangla'), 'dub_language');
    }
    case 'hindi-dub-animation': {
      const p = predicateBuilder(add);
      return readyList(`${p.dub('Hindi')}
        AND NOT ${p.lang('Hindi')}`, 'dub_language');
    }
    default: {
      const p = predicateBuilder(add);
      // Genre rows (home + animation twins): stored spellings
      // incl. legacy TMDB TV genres count.
      const genreSlug = slug.endsWith('-animation')
        ? slug.slice(0, -'-animation'.length) : slug;
      if (GENRE_ROW_ALIASES[genreSlug]
          || row.row_group === 'genre') {
        const labels = GENRE_ROW_ALIASES[genreSlug]
          || [genreSlug.replace(/-/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase())];
        return readyList(p.genre(labels), 'genre');
      }
      const industry = industryPredicate(slug, p);
      if (industry) return readyList(industry,
        slug.includes('dub') ? 'dub_language' : 'country');
      return { basis: 'placement', titles: [] };
    }
  }
}

// Placement titles that are actually visible on the row's page.
async function placementTitles(row, { adultCond = 't.adult=false',
  limit = 50, types: typesOverride = null } = {}) {
  if (isRemovedRowSlug(row.slug)) return [];
  const types = typesOverride || PAGE_TYPES[row.page]
    || PAGE_TYPES.home;
  const isUpcomingRow = row.slug === 'upcoming'
    || row.slug === 'upcoming-animation'
    || row.slug === 'animation-upcoming';
  const visible = isUpcomingRow ? upcomingSql(adultCond)
    : readySql(adultCond);
  const isAnimPage = types.some((t) => String(t).startsWith('animation'));
  if (isAnimPage && row.slug === 'ott-platform') return [];
  const typeCond = typeConditionSql(types);
  const { rows } = await q(
    `SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source
     FROM title_rows tr JOIN titles t ON t.id=tr.title_id
     WHERE tr.row_id=$1 AND ${visible} AND ${typeCond}
     ORDER BY tr.sort_order, t.published_at DESC NULLS LAST,
       t.created_at DESC LIMIT $2`,
    [row.id, limit]).catch((err) => {
      console.error(
        `[computedRows] placements ${row.slug}: ${err.message}`);
      return { rows: [] };
    });
  return rows.map((t) => decorate(t));
}

// Eligible titles for one row: metadata-computed merged with
// manual placements (placements first — the owner's explicit
// pick surfaces first), deduped inside the row. Allocation
// across rows happens in dedupePageRows.
async function rowVisibleTitles(row, opts = {}) {
  if (isRemovedRowSlug(row.slug))
    return { titles: [], count: 0, basis: 'removed',
      eligible_total: 0, placed_ids: [], meta: null,
      removed: true };
  const limit = opts.limit || 18;
  // Adult titles are never in a public/admin-preview row.
  opts = { ...opts, adultCond: 't.adult=false' };
  const [computed, placed] = await Promise.all([
    computedTitles(row, { ...opts, limit }),
    COMPUTED_ONLY.has(row.slug)
      ? Promise.resolve([]) : placementTitles(row, opts),
  ]);
  let titles = computed.titles;
  let basis = computed.basis;
  if (!COMPUTED_ONLY.has(row.slug) && placed.length) {
    const seen = new Set(placed.map((t) => t.id));
    titles = [...placed,
      ...titles.filter((t) => !seen.has(t.id))].slice(0, limit);
    basis = basis === 'placement' || basis === 'no_views_yet'
      ? (basis === 'no_views_yet'
        ? 'manual_placement_no_views_yet' : 'placement')
      : `${basis}+placement`;
  }
  // Within-row dedupe by id AND by visible identity: duplicate
  // catalog rows of the same title/year/type (test re-adds)
  // must not render as two identical cards in one row.
  const seen = new Set(), seenCard = new Set();
  titles = titles.filter((t) => {
    if (seen.has(t.id)) return false;
    const card = `${String(t.title || '').toLowerCase().trim()}|`
      + `${String(t.release_date || '').slice(0, 4)}|${t.type}`;
    if (seenCard.has(card)) return false;
    seen.add(t.id); seenCard.add(card);
    return true;
  });
  return { titles, count: titles.length, basis,
    eligible_total: Math.max(titles.length,
      computed.titles.eligible_total || 0),
    placed_ids: placed.map((t) => t.id),
    meta: computed.meta || null };
}

// Specificity for allocation ties: a dub row is the most
// specific home for its titles, then country, then genre;
// showcase rows (OTT/Trending) take their share last.
function specificity(row) {
  if (row.slug === 'ott-platform') return 3;
  if (row.slug === 'trending-now') return 4;
  if (row.slug.startsWith('upcoming')
      || row.slug === 'animation-upcoming') return 5;
  if (row.row_group === 'dub' || row.slug.includes('dub'))
    return 0;
  if (row.row_group === 'country') return 1;
  if (row.row_group === 'genre') return 2;
  if (row.slug === 'animation-movies'
      || row.slug === 'animation-series') return 1;
  return 2;
}

// --- Main-focus ranking (owner v1.0.19) ---------------------
// Every title has ONE primary category row: its dub row when a
// chosen Bangla dub moves it there (Korean Bangla Dub etc.),
// else its industry/country row (Hollywood, Bangla Natok...),
// else Hindi Dub, else its first genre row. Animation: dub
// row, else Animation Movies/Series. Inside its primary row a
// title ranks FIRST (affinity 0, newest first); in every other
// row it ranks AFTER that row's own primary titles — the same
// card is never first everywhere.
const { industryOf, normalizeGenres, normalizeLanguages,
  normalizeLanguage, ROW_GENRES } = require('./metadata');
const genreSlugOf = (g) => String(g || '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function primaryRowSlug(title) {
  const type = String(title?.type || '').toLowerCase();
  const dubs = normalizeLanguages(title?.dub_languages);
  // Original audio counts for detection: a title whose only
  // language record is original_language still detects its
  // industry / Hindi-original correctly (country stays first
  // inside industryOf).
  const original = normalizeLanguage(title?.original_language);
  const langs = [...new Set([
    ...normalizeLanguages(title?.languages),
    ...(original ? [original] : [])])];
  const genres = normalizeGenres(title?.genres)
    .filter((g) => g !== 'Animation');
  if (type.startsWith('animation')
      || normalizeGenres(title?.genres).includes('Animation')) {
    if (dubs.includes('Bangla')) return 'bangla-dub-animation';
    if (dubs.includes('Hindi') && !langs.includes('Hindi'))
      return 'hindi-dub-animation';
    return type.includes('series')
      ? 'animation-series' : 'animation-movies';
  }
  const industry = industryOf({ ...title, languages: langs });
  if (dubs.includes('Bangla')
      && ['korean', 'hollywood', 'turkish'].includes(industry))
    return `${industry}-bangla-dub`;
  if (industry !== 'other') return industry;
  if (dubs.includes('Hindi') && !langs.includes('Hindi'))
    return 'hindi-dub';
  // Genre primary only for a SEEDED genre row; an unseeded
  // genre (History, Mystery…) has no row to be primary in.
  const seeded = genres.find((g) => ROW_GENRES.includes(g));
  if (seeded) return genreSlugOf(seeded);
  return null;
}
// Lower = earlier in the row. Primary row 0; other specific
// (dub/country/type) rows 1; genre rows by genre position
// (first genre before second...); showcase OTT/Trending last.
function rowAffinity(row, title) {
  const slug = row.slug;
  if (slug === primaryRowSlug(title)) return 0;
  if (slug === 'trending-now') return 6;
  if (slug === 'ott-platform') return 5;
  const base = slug.startsWith('animation-')
    ? slug.slice('animation-'.length)
    : slug.endsWith('-animation')
      ? slug.slice(0, -'-animation'.length) : slug;
  const genres = normalizeGenres(title?.genres)
    .filter((g) => g !== 'Animation');
  const gi = genres.findIndex((g) => genreSlugOf(g) === base);
  if (gi >= 0) return 2 + Math.min(gi, 2);
  if (row.row_group === 'dub' || row.row_group === 'country'
      || slug.includes('dub')
      || slug === 'animation-movies'
      || slug === 'animation-series') return 1;
  return 4;
}
// Rows whose own order is the point (rank/views/newest) keep
// eligible order; category rows sort by affinity first.
const ORDER_KEPT = new Set(['top-10-bangladesh',
  'trending-now', 'upcoming', 'upcoming-animation',
  'animation-upcoming']);

// Catalog-size rule (owner, mirrors the web row rule):
// catalog < 120 titles -> one-card is RELAXED, the same card
// may appear in multiple rows (each row shows its full
// eligible set, primary titles first). Catalog >= 120 ->
// one card, one row (Top 10 + Upcoming exempt),
// allocated primary-category first so no row with
// eligible titles starves at 0.
const SMALL_CATALOG_LIMIT = 120;
function dedupePageRows(entries) {
  entries = (entries || []).filter(
    (e) => !isRemovedRowSlug((e.row || e).slug));
  const claimed = new Set();
  const prepared = entries.map((e, i) => {
    const row = e.row || e;
    e.assigned_count =
      Math.max((e.titles || []).length, e.eligible_total || 0);
    return { e, row, i, eligible: e.titles || [], picked: [],
      placedIds: new Set(e.placed_ids || []) };
  });
  for (const p of prepared) {
    if (p.row.enabled === false) { p.e.titles = []; continue; }
    if (isExemptSlug(p.row.slug))
      p.picked = [...p.eligible]; // neither claim nor lose
  }
  const contenders = prepared.filter((p) => p.row.enabled !== false
    && !isExemptSlug(p.row.slug));
  const catalogIds = new Set();
  for (const p of contenders)
    for (const t of p.eligible) catalogIds.add(t.id);
  const catalogSize = catalogIds.size;
  const smallCatalog = catalogSize < SMALL_CATALOG_LIMIT;
  const eligibility = new Map();
  for (const p of contenders)
    for (const t of p.eligible)
      eligibility.set(t.id, (eligibility.get(t.id) || 0) + 1);
  // Pick order inside a row: primary affinity first, owner
  // placement bias next, most-constrained title next, then
  // the row's own order (newest/views). Placements bias the
  // pick; they never claim ahead of the primary phase (legacy
  // Trending/OTT placements once starved every other row).
  const pickFor = (p) => {
    const remaining = p.eligible.filter((t) => !claimed.has(t.id));
    if (!remaining.length) return false;
    const title = remaining
      .map((t, idx) => ({ t, idx,
        aff: rowAffinity(p.row, t),
        placed: p.placedIds.has(t.id) ? 0 : 1,
        n: eligibility.get(t.id) || 1 }))
      .sort((a, b) => a.aff - b.aff || a.placed - b.placed
        || a.n - b.n || a.idx - b.idx)[0].t;
    p.picked.push(title);
    claimed.add(title.id);
    return true;
  };
  if (smallCatalog) {
    // Relaxed: every row keeps its full eligible set. Order
    // (affinity) is applied below, so a title leads its
    // primary row and sits behind primary titles elsewhere.
    for (const p of contenders) p.picked = [...p.eligible];
  } else {
    // Primary phase, most specific rows first: dub/country
    // rows fill to their minimum with their primary titles
    // before genre rows pick, genre before OTT/Trending — a
    // Hollywood Action title lands in Hollywood first, and
    // only reaches Action with what is left.
    for (const tier of [0, 1, 2, 3, 4]) {
      for (;;) {
        const open = contenders
          .filter((p) => specificity(p.row) === tier
            && p.picked.length < effectiveMin(p.row)
            && p.eligible.some((t) => !claimed.has(t.id)))
          .sort((a, b) => a.picked.length - b.picked.length
            || a.i - b.i);
        if (!open.length) break;
        if (!pickFor(open[0])) break;
      }
    }
    // Remaining catalog: balanced least-filled first so every
    // row with eligible titles keeps filling, specific rows
    // winning ties.
    for (;;) {
      let best = null;
      for (const p of contenders) {
        if (!p.eligible.some((t) => !claimed.has(t.id))) continue;
        const key = [p.picked.length, specificity(p.row), p.i];
        if (!best || key[0] < best.key[0]
            || (key[0] === best.key[0] && (key[1] < best.key[1]
              || (key[1] === best.key[1] && key[2] < best.key[2]))))
          best = { p, key };
      }
      if (!best) break;
      pickFor(best.p);
    }
  }
  for (const p of prepared) {
    const { e, row } = p;
    e.eligible_count = Math.max((p.eligible || []).length,
      e.eligible_total || 0);
    e.catalog_size = catalogSize;
    e.small_catalog = smallCatalog;
    // placed_count = placements actually VISIBLE on this
    // row's page (ready/upcoming + type match). The raw
    // title_rows count stays as placed_total.
    e.placed_total = Number(row.placed_count ?? p.placedIds.size);
    e.placed_count = p.placedIds.size;
    e.placedCount = e.placed_count;
    {
      const order = new Map(p.eligible.map((t, idx) => [t.id, idx]));
      e.titles = [...p.picked].sort((a, b) => {
        if (!ORDER_KEPT.has(row.slug)) {
          const d = rowAffinity(row, a) - rowAffinity(row, b);
          if (d) return d;
        }
        return order.get(a.id) - order.get(b.id);
      });
      e.count = e.titles.length;
    }
    e.effective_min = effectiveMin(row);
    e.min_titles_effective = e.effective_min;
    e.meets_minimum = e.count >= e.effective_min;
    e.below_minimum = e.count > 0 && !e.meets_minimum;
    e.preview_count = (e.titles || []).length;
    delete e.placed_ids;
    e.state = rowState(row, e.count);
    e.showing = e.state === 'showing';
    e.waiting = e.state === 'waiting';
  }
  return entries;
}

// Build one page's rows in parallel (was 27 sequential row
// queries x2 — a visible chunk of Home/Rows slowness), then
// allocate. Entries keep the row def fields + titles/count/
// basis/state: count = preview = public, one truth.
async function buildPageRows(defs, opts = {}) {
  // Page rows never need more than 50 cards per row; callers
  // passing limit:200 made every one of ~27 row queries haul
  // 200 full cards (home payload/skeleton slowness). Admin
  // uses the same 50 so count = preview = public exactly;
  // eligible_total/assigned_count carry the full eligible set.
  const cap = 50;
  const { rowDisplayName } = require('./metadata');
  const liveDefs = (defs || []).filter(
    (d) => !isRemovedRowSlug(d.slug));
  const entries = await Promise.all(liveDefs.map(async (def) => {
    const { titles, meta, basis, count, placed_ids,
      eligible_total } = await rowVisibleTitles(def,
        { ...opts, limit: Math.min(opts.limit || 50, cap) });
    return { ...def, name: rowDisplayName(def.slug, def.name),
      titles, count, eligible_total,
      placed_ids: placed_ids || [],
      basis: basis || 'placement',
      ...(meta ? { top10: meta } : {}),
      ...(meta?.guide ? { note: meta.guide } : {}) };
  }));
  return dedupePageRows(entries);
}

module.exports = { PAGE_TYPES, effectiveMin,
  rowState, isExemptSlug, isRemovedRowSlug, REMOVED_ROW_SLUGS,
  computedTitles, placementTitles,
  rowVisibleTitles, dedupePageRows, buildPageRows, specificity,
  primaryRowSlug, rowAffinity, SMALL_CATALOG_LIMIT };
