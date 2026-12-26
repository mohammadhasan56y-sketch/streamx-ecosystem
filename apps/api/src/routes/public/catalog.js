'use strict';
// Public catalog/home/search/detail/requests/legal/site-config.
// No user accounts: everything here is anonymous, and manual-
// Adult titles are never listed or served.
const express = require('express');
const crypto = require('crypto');
const { hasDb, q } = require('../../repositories/db');
const { wrap, bad, sendJsonEtag } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { getSetting } = require('../../repositories/settings');
const { cardCols, pubPage, pubEmpty, resolveTitle } =
  require('../../services/catalog/publicTitles');
const { playableSql, decorate, effSql, sourceStatusSql,
  brokenTitleSql, releasedSql } =
  require('../../services/catalog/titleStatus');
const RELEASED = releasedSql('t');
// Broken title (published, nothing playable, newest source
// broken) never appears in public lists and never reads as
// Coming Soon; detail reports effective_status 'broken' honestly.
const NOT_BROKEN = `NOT ${brokenTitleSql('t')}`;
const { heroForPage } = require('../../services/catalog/hero');
const { nonAnimationSql, typeConditionSql } =
  require('../../services/catalog/animationSql');
const { normalizeCast } = require('../../services/catalog/titleStatus');
// Manual-Adult titles are hidden from the public site entirely
// (there is no account/grant/profile toggle any more): every
// public query carries t.adult=false, detail/play 404 them and
// hero/rows exclude them. Responses revalidate (max-age=0) so a
// publish/unpublish/adult-toggle shows at once; the ETag answers
// 304 with no body when nothing changed (egress).
const ADULT_COND = 't.adult=false';
function publicCache(res) {
  res.setHeader('Cache-Control',
    'public, max-age=0, must-revalidate');
}
const pubTitle = (t) => decorate(t);

const router = express.Router();

/* ---------------------------------------------------------- public catalog */
router.get('/v1/public/home', wrap(async (req, res) => {
  if (!hasDb()) return pubEmpty(res, { hero: [], rows: [],
    titles: [], coming_soon: [] });
  publicCache(res);
  const computed = require('../../services/catalog/computedRows');
  const [heroResult, rowDefs, titles, comingSoon] =
    await Promise.all([
    heroForPage('home'),
    q(`SELECT id,slug,name,page,row_group,sort_order,min_titles,
              enabled FROM rows
       WHERE page='home' AND enabled=true ORDER BY sort_order`),
    q(`SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source,
         ${sourceStatusSql('t')}
       FROM titles t
       WHERE t.status='published' AND ${ADULT_COND}
         AND ${nonAnimationSql('t')} AND ${NOT_BROKEN}
         AND ${RELEASED}
       ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC
       LIMIT 50`),
    q(`SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source,
         ${sourceStatusSql('t')}
       FROM titles t
       WHERE (${effSql('t')}='upcoming' OR t.status='processing')
         AND ${ADULT_COND} AND ${nonAnimationSql('t')}
         AND ${NOT_BROKEN}
       ORDER BY t.release_date NULLS LAST, t.created_at DESC
       LIMIT 50`),
  ]);
  // Computed rows (Trending/Top 10 BD/OTT/Upcoming) read the
  // same visible set the admin count uses — a publish lands in
  // Trending at once, Top 10 ranks by Bangladesh views only.
  // All rows in parallel + balanced one-card-one-row
  // allocation (computedRows.buildPageRows): country/genre/dub
  // rows fill from real metadata instead of starving behind
  // Trending/OTT claims. Removed/personal row slugs are
  // filtered inside buildPageRows.
  const visible = await computed.buildPageRows(rowDefs.rows,
    { limit: 50 });
  for (const row of visible) row.titles = row.titles.slice(0, 50).map(pubTitle);
  const rows = visible
    .map((r) => ({ ...r, items: r.titles }))
    .filter((r) => r.showing);

  return sendJsonEtag(req, res, { connected: true,
    hero: heroResult.slides.map(pubTitle),
    hero_auto: heroResult.auto, hero_source: heroResult.source,
    rows, titles: titles.rows.map(pubTitle),
    coming_soon: comingSoon.rows.map(pubTitle) });
}));

router.get('/v1/public/catalog', wrap(async (req, res) => {
  if (!hasDb()) return pubEmpty(res, { titles: [], platforms: [] });
  publicCache(res);
  const type = String(req.query.type || '').toLowerCase();
  const typeMap = { movie: ['movie'], movies: ['movie'],
    series: ['series'], tv: ['series'], show: ['series'],
    shows: ['series'],
    animation: ['animation_movie', 'animation_series'],
    animations: ['animation_movie', 'animation_series'],
    animation_movie: ['animation_movie'],
    animation_series: ['animation_series'] };
  const { limit, offset } = pubPage(req);
  const params = [limit, offset];
  const filterParams = [];
  // Animation isolation (server-enforced, owner v1.0.34): every
  // non-animation catalog (all/movie/series/ott/upcoming)
  // excludes Animation by type AND by Animation genre/special
  // category; type=animation returns ONLY Animation titles,
  // genre-marked movie/series included. OTT never carries an
  // Animation title, and Animation never enters OTT.
  let where = `t.status='published' AND ${ADULT_COND}
    AND ${nonAnimationSql('t')} AND ${NOT_BROKEN}
    AND ${RELEASED}`;
  let countWhere = where;
  if (type === 'upcoming') {
    where = `(${effSql('t')}='upcoming' OR t.status='processing')
      AND ${ADULT_COND} AND ${nonAnimationSql('t')}
      AND ${NOT_BROKEN}`;
    countWhere = where;
  } else if (type === 'ott') {
    where += ` AND t.ott_platforms <> '[]'::jsonb`;
    countWhere = where;
  } else if (typeMap[type]) {
    // Exact section condition replaces the base filter, so
    // type=animation returns Animation only (not empty) and
    // type=movie/series drops Animation-marked titles.
    const sectionSql = typeConditionSql(typeMap[type]);
    where = `t.status='published' AND ${ADULT_COND} AND ${sectionSql} AND ${NOT_BROKEN} AND ${RELEASED}`;
    countWhere = where;
  } else if (type) return bad(res, 'type must be movie, series, animation, ott or upcoming');
  const [titles, count, platforms] = await Promise.all([
    q(`SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source, ${sourceStatusSql('t')}
       FROM titles t WHERE ${where}
       ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC
       LIMIT $1 OFFSET $2`, params),
    q(`SELECT count(*)::int AS n FROM titles t WHERE ${countWhere}`,
      filterParams),
    type === 'ott'
      ? q(`SELECT t.ott_platforms FROM titles t
           WHERE t.status='published' AND ${ADULT_COND}
             AND ${nonAnimationSql('t')} AND ${NOT_BROKEN}
             AND ${RELEASED} AND ${playableSql('t')}`)
      : Promise.resolve({ rows: [] }),
  ]);
  const shaped = titles.rows.map(pubTitle);
  // OTT platform list + counts from the SAME eligible set the
  // OTT catalog serves (broken/future/no-source titles never
  // inflate a platform count), names normalized (Amazon Prime
  // Video -> Prime Video).
  const { normalizeOtt } = require('../../services/catalog/metadata');
  const platformCounts = new Map();
  for (const r of platforms.rows)
    for (const name of normalizeOtt(r.ott_platforms))
      platformCounts.set(name, (platformCounts.get(name) || 0) + 1);
  const platformList = [...platformCounts.entries()]
    .map(([name, count]) => ({ name, platform: name, count,
      title_count: count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  // Coming Soon + section rows in parallel (Movies skeleton
  // 15-20s was these waves running serially).
  const comingSoonPromise = typeMap[type]
    ? q(`SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source, ${sourceStatusSql('t')}
       FROM titles t
       WHERE (${effSql('t')}='upcoming' OR t.status='processing'
              OR t.status='upcoming')
         AND ${ADULT_COND} AND ${typeConditionSql(typeMap[type])}
         AND ${NOT_BROKEN}
       ORDER BY t.release_date NULLS LAST, t.created_at DESC LIMIT 50`)
      .then((cs) => cs.rows.map(pubTitle))
        .catch(() => [])
    : Promise.resolve([]);
  // Section pages get their own hero + rows from the same row
  // truth as Home: Animation rows/hero fill with animation
  // titles only; Movies/Series rows are the home row set
  // restricted to that type (one-card-one-row per section).
  let sectionRows = [], sectionHero = [], sectionHeroMeta = {};
  if (typeMap[type]) {
    const computed = require('../../services/catalog/computedRows');
    const page = type.startsWith('animation') ? 'animation'
      : typeMap[type][0] === 'series' ? 'series' : 'movies';
    const defPage = page === 'animation' ? 'animation' : 'home';
    const [defs, heroResult] = await Promise.all([
      q(`SELECT id,slug,name,page,row_group,sort_order,min_titles,
                enabled FROM rows
         WHERE page=$1 AND enabled=true
         ORDER BY sort_order`, [defPage]),
      heroForPage(page),
    ]);
    const built = await computed.buildPageRows(defs.rows,
      { limit: 50, types: typeMap[type] });
    sectionRows = built.filter((r) => r.showing)
      .map((r) => ({ ...r, titles: r.titles.slice(0, 50).map(pubTitle),
        items: r.titles.slice(0, 50).map(pubTitle) }));
    sectionHero = heroResult.slides.map(pubTitle);
    sectionHeroMeta = { hero_auto: heroResult.auto,
      hero_source: heroResult.source };
  }
  const comingSoon = await comingSoonPromise;
  return sendJsonEtag(req, res, { connected: true,
    type: type || 'all', titles: shaped,
    rows: sectionRows, hero: sectionHero, ...sectionHeroMeta,
    items: shaped, total: count.rows[0].n, limit, offset,
    coming_soon: comingSoon,
    platforms: platformList.map((p) => p.name),
    platform_counts: platformList });
}));

// Section rows on their own: page=home|movies|series|animation.
// Same allocation/count truth as Home and the admin Rows page;
// empty rows are omitted (hidden), never sent as blank rows.
router.get('/v1/public/rows', wrap(async (req, res) => {
  if (!hasDb()) return pubEmpty(res, { rows: [], hero: [] });
  const page = String(req.query.page || 'home').toLowerCase();
  if (!['home', 'movies', 'series', 'animation'].includes(page))
    return bad(res, 'page must be home, movies, series or animation');
  publicCache(res);
  const computed = require('../../services/catalog/computedRows');
  const defPage = page === 'animation' ? 'animation' : 'home';
  const [defs, heroResult] = await Promise.all([
    q(`SELECT id,slug,name,page,row_group,sort_order,min_titles,
              enabled FROM rows
       WHERE page=$1 AND enabled=true
       ORDER BY sort_order`, [defPage]),
    heroForPage(page),
  ]);
  const built = await computed.buildPageRows(defs.rows,
    { limit: 50, types: computed.PAGE_TYPES[page] });
  const rows = built.filter((r) => r.showing)
    .map((r) => ({ ...r, titles: r.titles.slice(0, 50).map(pubTitle),
      items: r.titles.slice(0, 50).map(pubTitle) }));
  return sendJsonEtag(req, res, { connected: true, page, rows,
    hero: heroResult.slides.map(pubTitle),
    hero_auto: heroResult.auto, hero_source: heroResult.source,
    });
}));

// One row's full title list for its See All / Explore All page
// (Netflix-style genre/category page): the row's ELIGIBLE titles
// (metadata-computed + owner placements, rowVisibleTitles), not
// the one-card-one-row allocated slice Home shows — a genre page
// must list every title in that genre. Same Adult-hidden rule
// and animation isolation as Home; removed/personal rows are
// never public here. Explore All has NO hero (owner v1.0.34 —
// hero belongs to Home/Movies/Series/Animation only); the page
// opens on its heading + All/Trending/genre filters + grid.
router.get('/v1/public/rows/:slug', wrap(async (req, res) => {
  if (!hasDb()) return pubEmpty(res, { row: null, titles: [] });
  const slug = String(req.params.slug || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug))
    return bad(res, 'row slug is not valid');
  const page = String(req.query.page || 'home').toLowerCase();
  if (!['home', 'movies', 'series', 'animation'].includes(page))
    return bad(res, 'page must be home, movies, series or animation');
  const computed = require('../../services/catalog/computedRows');
  if (computed.isRemovedRowSlug(slug))
    return res.status(404).json({ error: 'Row not found' });
  publicCache(res);
  const defPage = page === 'animation' ? 'animation' : 'home';
  const { rows: defs } = await q(
    `SELECT id,slug,name,page,row_group,sort_order,min_titles,
            enabled FROM rows
     WHERE page=$1 AND slug=$2 AND enabled=true LIMIT 1`,
    [defPage, slug]);
  const def = defs[0];
  if (!def) return res.status(404).json({ error: 'Row not found' });
  const { limit, offset } = pubPage(req);
  // Eligible set is capped at 200 (4 public pages); the page
  // slices from it so total stays honest for Load More.
  const { titles, basis } = await computed.rowVisibleTitles(def, {
    limit: 200,
    types: computed.PAGE_TYPES[page],
  });
  // Real view counts for the Explore All Trending filter: one
  // aggregate over the eligible set (<=200 ids), never a fake
  // popularity order. Top 10 already carries bd_views/views
  // from its own query; those values win.
  const viewIds = titles.map((t) => t.id)
    .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(String(id)));
  if (viewIds.length) {
    const { rows: viewRows } = await q(
      `SELECT title_id, count(*)::int AS views,
              count(*) FILTER
                (WHERE upper(trim(country_code))='BD')::int AS bd_views
       FROM views WHERE title_id = ANY($1::uuid[])
       GROUP BY title_id`, [viewIds]).catch(() => ({ rows: [] }));
    const byId = new Map(viewRows.map((r) => [String(r.title_id), r]));
    for (const t of titles) {
      const hit = byId.get(String(t.id));
      if (hit) {
        if (t.views == null) t.views = hit.views;
        if (t.bd_views == null) t.bd_views = hit.bd_views;
      } else if (t.views == null) t.views = 0;
    }
  }
  const shaped = titles.map(pubTitle);
  res.json({ connected: true, page,
    row: { slug: def.slug, name: def.name, title: def.name,
      page: def.page, row_group: def.row_group, basis },
    titles: shaped.slice(offset, offset + limit),
    items: shaped.slice(offset, offset + limit),
    total: shaped.length, limit, offset,
    });
}));

router.get('/v1/public/title/:sxOrSlug', wrap(async (req, res) => {
  if (!hasDb()) return pubEmpty(res, { title: null, episodes: [] });
  publicCache(res);
  const title = await resolveTitle(req.params.sxOrSlug);
  if (!title || !['published', 'upcoming', 'processing'].includes(title.status))
    return res.status(404).json({ error: 'Title not found' });
  if (title.adult)
    return res.status(404).json({ error: 'Title not found' });
  const [episodes, related, meta] =
    await Promise.all([
    q(`SELECT e.id,e.season,e.episode,e.name,e.air_date,
              e.runtime_min,e.status,
              -- A playable SOURCE ROW is the truth, never the
              -- episode status alone: status='ready' with its
              -- source deleted/broken showed a Play episode that
              -- answered no_source, and a title-level source of
              -- any kind (not only embed) covers every episode.
              (EXISTS (SELECT 1 FROM sources s
                 WHERE s.episode_id=e.id AND s.url IS NOT NULL
                   AND btrim(s.url) <> ''
                   AND s.status IN ('ready','unchecked'))
               OR EXISTS (SELECT 1 FROM sources s
                 WHERE s.title_id=e.title_id
                   AND s.episode_id IS NULL
                   AND s.url IS NOT NULL AND btrim(s.url) <> ''
                   AND s.status IN ('ready','unchecked')))
                AS has_source
       FROM episodes e WHERE e.title_id=$1
       ORDER BY e.season,e.episode`, [title.id]),
    q(`SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source, ${sourceStatusSql('t')}
       FROM titles t
       WHERE t.id <> $1 AND t.status='published' AND ${ADULT_COND}
         AND t.type=$2 AND ${NOT_BROKEN} AND ${RELEASED}
       ORDER BY t.published_at DESC NULLS LAST LIMIT 12`, [title.id, title.type]),
    q(`SELECT EXISTS (SELECT 1 FROM sources
           WHERE title_id=$1 AND url IS NOT NULL AND btrim(url) <> ''
             AND status IN ('ready','unchecked')) AS has_source,
         own_or_licensed, download_enabled
       FROM titles WHERE id=$1`, [title.id]),
  ]);
  // No source URLs here — play endpoint only. Download URLs
  // are the one exception, and only for a flagged
  // own/licensed title with downloads enabled (globally and
  // per-title), released, with a real MP4 link row.
  const isProcessing = title.status === 'processing';
  // Unreleased: the saved source is not public yet — detail
  // reports Coming Soon/Upcoming, never a playable source.
  const unreleased = !!title.unreleased
    || title.effective_status === 'upcoming';
  const hasSource = !isProcessing && !unreleased
    && !!meta.rows[0].has_source;
  const shaped = decorate({ ...title, has_source: hasSource });
  // Download backend OFF for now (owner v1.0.30): no download
  // link is served publicly whatever old rows/settings say,
  // and the detail query no longer pays for download rows.
  const downloads = [];
  const cast = normalizeCast(title.cast_members || []);
  // Structured data from real fields (schema.org Movie/TVSeries)
  // for the web detail page to embed; no invented rating count.
  const structuredData = require('../../services/catalog/sitemap')
    .structuredData(title, { episodes: episodes.rows, cast,
      playable: hasSource });
  res.json({ connected: true,
    title: shaped,
    episodes: episodes.rows.map((e) => {
      const unaired = !!e.air_date
        && String(e.air_date instanceof Date
            ? e.air_date.toISOString() : e.air_date).slice(0, 10)
          > new Date().toISOString().slice(0, 10);
      const ready = !unaired && !unreleased && !!e.has_source;
      return { ...e, airDate: e.air_date,
        has_source: ready, ready,
        status: unaired || unreleased ? 'upcoming'
          : ready ? 'ready'
          : e.status === 'ready' ? 'no_source' : e.status,
        // A ready episode is never Coming Soon, whatever stale
        // status the row still carries from before its source
        // was added.
        coming_soon: !ready && (unaired || unreleased
          || e.status === 'upcoming') };
    }),
    episodes_ready: unreleased ? 0
      : episodes.rows.filter((e) => e.has_source
      && !(e.air_date && String(e.air_date instanceof Date
          ? e.air_date.toISOString() : e.air_date).slice(0, 10)
        > new Date().toISOString().slice(0, 10))).length,
    episodes_total: episodes.rows.length,
    cast,
    trailer: title.trailer_url || null,
    screenshots: title.screenshots || [],
    slug: title.slug,
    canonical_slug: shaped.canonical_slug || null,
    canonical_path: shaped.canonical_path || null,
    canonical_url: shaped.canonical_url || null,
    short_path: shaped.short_path || null,
    structured_data: structuredData,
    structuredData,
    related: related.rows.map(pubTitle),
    has_source: hasSource, playable: shaped.playable,
    upcoming: unreleased, unreleased,
    processing_status: title.processing_status || null,
    coming_soon: shaped.coming_soon,
    broken: shaped.effective_status === 'broken',
    effective_status: shaped.effective_status,
    download_enabled: false, download_disabled: true,
    downloads, download_links: downloads });
}));

router.get('/v1/public/search', wrap(async (req, res) => {
  if (!hasDb()) return pubEmpty(res, { titles: [], query: req.query.q || '' });
  const query = String(req.query.q || '').trim().slice(0, 200);
  if (!query) return res.json({ connected: true, query, titles: [], items: [] });
  const { limit, offset } = pubPage(req);
  const like = `%${query.replace(/[%_\\]/g, '\\$&')}%`;
  publicCache(res);
  const { rows } = await q(
    `SELECT ${cardCols('t')}, ${playableSql('t')} AS has_source, ${sourceStatusSql('t')} FROM titles t
     WHERE t.status IN ('published','upcoming','processing') AND ${ADULT_COND}
       AND ${NOT_BROKEN}
       AND (t.title ILIKE $1 OR t.original_title ILIKE $1
            OR t.bangla_aliases ILIKE $1 OR t.sx_id ILIKE $1 OR t.slug ILIKE $1)
     ORDER BY (lower(t.sx_id)=lower($2)) DESC,
              t.published_at DESC NULLS LAST, t.created_at DESC
     LIMIT $3 OFFSET $4`, [like, query, limit, offset]);
  // Search-miss log = complete searches only, never partial
  // keystrokes: live typing is held per client and only the
  // finished query is written (services/catalog/searchMisses).
  // Request-form searches never log; record_miss=1/complete=1
  // (submit/Enter) writes at once.
  const recordMiss = !['request', 'request-title']
    .includes(String(req.query.source || '').toLowerCase())
    && req.query.record_miss !== '0';
  if (!rows.length && recordMiss) {
    const { clientIp } = require('../../utils/clientInfo');
    const clientKey = clientIp(req) || 'anon';
    require('../../services/catalog/searchMisses')
      .recordSearchMiss({ clientKey, query,
        complete: req.query.record_miss === '1'
          || req.query.complete === '1'
          || req.query.submitted === '1' });
  }
  const seenSearch = new Set();
  const shaped = rows.map(pubTitle).filter((t) => {
    const key = `${String(t.title || '').toLowerCase().trim()}|`
      + `${String(t.release_date || '').slice(0, 4)}|${t.type}`;
    if (seenSearch.has(key)) return false;
    seenSearch.add(key);
    return true;
  });
  res.json({ connected: true, query, titles: shaped,
    items: shaped });
}));

// Request Title is anonymous (no account): poster/banner/
// year/TMDB metadata saves with the request (client-sent
// first, missing pieces filled from a real TMDB search); a
// duplicate request bumps the request count instead of
// creating a second row; a title already in the library
// answers Added at once and never enters the pending count.
// Per-IP rate limit is the abuse guard.
router.get('/v1/public/request-search', wrap(async (req, res) => {
  const { rateLimited } = require('../../services/auth/adminSession');
  const { clientIp } = require('../../utils/clientInfo');
  if (rateLimited(`request-search:${clientIp(req)}`, 60))
    return res.status(429).json(
      { error: 'Too many searches — try again in a few minutes',
        code: 'throttled' });
  const svc = require('../../services/catalog/requests');
  const items = await svc.searchSuggestions(
    req.query.q, req.query.type);
  res.json({ items });
}));

router.post('/v1/public/requests', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  const { title, type, year } = b;
  const quality = b.quality ? String(b.quality).slice(0, 40) : null;
  const opinion = b.opinion ? String(b.opinion).slice(0, 1000) : null;
  const contact = b.contact ? String(b.contact).trim().slice(0, 200) : null;
  if (!title || !String(title).trim()) return bad(res, 'Title is required');
  const { rateLimited } = require('../../services/auth/adminSession');
  const { clientIp } = require('../../utils/clientInfo');
  if (rateLimited(`request:${clientIp(req)}`, 20))
    return res.status(429).json(
      { error: 'Too many requests — try again in a few minutes',
        code: 'throttled' });
  const yearInt = year === undefined || year === null || year === ''
    ? null : parseInt(year, 10);
  if (yearInt !== null && (Number.isNaN(yearInt) || yearInt < 1900 || yearInt > 2100))
    return bad(res, 'Year is not valid');
  const svc = require('../../services/catalog/requests');
  let meta = {
    title: String(title).trim().slice(0, 300),
    type: type ? String(type).slice(0, 40) : null,
    year: yearInt,
    poster_url: svc.cleanUrl(b.poster_url || b.poster),
    banner_url: svc.cleanUrl(b.banner_url || b.banner
      || b.backdrop_url || b.backdrop),
    tmdb_id: (() => { const n = Number(b.tmdb_id || b.tmdbId);
      return Number.isInteger(n) && n > 0 && n < 2147483647
        ? n : null; })(),
    metadata_source: (b.poster_url || b.poster || b.banner_url
      || b.banner) ? 'client' : null,
  };
  meta = await svc.enrichFromTmdb(meta);
  const inLibrary = await svc.libraryMatch(meta);
  const alreadyLive = inLibrary
    && ['published', 'upcoming', 'processing'].includes(inLibrary.status);

  await svc.healRequestStatuses().catch(() => 0);
  const existing = await q(
    `SELECT * FROM requests
     WHERE status IN ('pending','in_library')
       AND (($1::bigint IS NOT NULL AND tmdb_id=$1)
         OR (lower(title)=lower($2)
             AND (year IS NULL OR $3::int IS NULL OR year=$3)))
     ORDER BY created_at LIMIT 1`,
    [meta.tmdb_id, meta.title, meta.year]);
  if (existing.rows[0]) {
    // Anonymous duplicate = one more request for the same
    // title: bump the count, fill missing metadata.
    const { rows } = await q(
      `UPDATE requests SET
         request_count = request_count + 1,
         poster_url=COALESCE(poster_url,$1),
         banner_url=COALESCE(banner_url,$2),
         year=COALESCE(year,$3), tmdb_id=COALESCE(tmdb_id,$4),
         type=COALESCE(type,$5), contact=COALESCE(contact,$6)
       WHERE id=$7 RETURNING *`,
      [meta.poster_url, meta.banner_url, meta.year, meta.tmdb_id,
       meta.type, contact, existing.rows[0].id]);
    const item = svc.shapeRequest({ ...rows[0],
      in_library: alreadyLive, upcoming: inLibrary?.status === 'upcoming',
      fulfilled_title_id: rows[0].fulfilled_title_id
        || (alreadyLive ? inLibrary.id : null),
      fulfilled_sx_id: inLibrary?.sx_id,
      fulfilled_slug: inLibrary?.slug,
      fulfilled_type: inLibrary?.type,
      fulfilled_poster_url: inLibrary?.poster_url });
    return res.json({ connected: true, ok: true, item,
      already_requested: true,
      in_library: !!alreadyLive,
      note: alreadyLive
        ? 'Already on StreamX — enjoy!'
        : 'Already requested — your request was counted' });
  }

  const status = alreadyLive
    ? (inLibrary.status === 'published' ? 'fulfilled' : 'in_library')
    : 'pending';
  const { rows } = await q(
    `INSERT INTO requests (title,year,type,quality,opinion,contact,
       tmdb_id,poster_url,banner_url,status,fulfilled_title_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [meta.title, meta.year, meta.type,
     quality, opinion, contact, meta.tmdb_id,
     meta.poster_url, meta.banner_url, status,
     alreadyLive ? inLibrary.id : null]);
  if (status === 'pending')
    await require('../../services/autopost/autoPost')
      .sendAdminAlert('new_request',
        `📩 New title request: ${rows[0].title}${rows[0].year ? ` (${rows[0].year})` : ''}`)
      .catch(() => null);
  res.status(201).json({ connected: true, ok: true,
    item: svc.shapeRequest({ ...rows[0],
      in_library: alreadyLive,
      upcoming: inLibrary?.status === 'upcoming',
      fulfilled_sx_id: inLibrary?.sx_id,
      fulfilled_slug: inLibrary?.slug,
      fulfilled_type: inLibrary?.type,
      fulfilled_poster_url: inLibrary?.poster_url }),
    in_library: !!alreadyLive,
    metadata_source: meta.metadata_source || null });
}));

router.get('/v1/public/legal/:page', wrap(async (req, res) => {
  const page = String(req.params.page).toLowerCase();
  if (!['terms', 'privacy', 'dmca', 'help', 'cookie'].includes(page))
    return res.status(404).json({ error: 'Page not found' });
  const { pageWithDefault } =
    require('../../services/catalog/legalPages');
  if (!hasDb()) {
    const d = pageWithDefault({}, page);
    return res.json({ connected: false, page,
      content: d.content, source: d.source });
  }
  res.setHeader('Cache-Control',
    'public, max-age=60, s-maxage=60, stale-while-revalidate=600');
  const pages = (await getSetting('pages', {})).value;
  const filled = pageWithDefault(pages, page);
  res.json({ connected: true, page, content: filled.content,
    source: filled.source });
}));

// Public site config: branding + GA measurement ID + site name.
// The web app reads this once (60s cache) for favicon/logo/
// watermark and to load Google Analytics when an ID is saved.
router.get('/v1/public/site-config', wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=300');
  if (!hasDb()) return pubEmpty(res, { site: null, brand: null,
    google_analytics_id: null, ga_measurement_id: null });
  const site = (await getSetting('site', {})).value || {};
  // Telegram one value, two doors: Site/SEO field, else the
  // public Telegram bot's channel from API Keys.
  let telegram = String(site.telegram || site.telegram_url
    || site.telegramUrl || '').trim();
  if (!telegram) {
    const { providerInstance } =
      require('../../services/media/providerInstances');
    const inst = await providerInstance('telegram')
      .catch(() => null);
    if (inst?.status === 'ready')
      telegram = String(inst.fields.channel || '').trim();
  }
  let gaId = site.googleAnalyticsId ?? site.google_analytics_id
    ?? site.ga_measurement_id ?? null;
  if (!gaId) {
    const { providerInstance } =
      require('../../services/media/providerInstances');
    const inst = await providerInstance('google-analytics')
      .catch(() => null);
    if (inst?.status === 'ready')
      gaId = inst.fields.measurementId || inst.fields.measurement_id
        || null;
  }
  const brand = {
    faviconUrl: site.faviconUrl ?? site.favicon_url ?? null,
    logoUrl: site.logoUrl ?? site.logo_url ?? null,
    wordmarkUrl: site.wordmarkUrl ?? site.wordmark_url ?? null,
    watermarkUrl: site.watermarkUrl ?? site.watermark_url ?? null,
  };
  brand.favicon_url = brand.faviconUrl;
  brand.logo_url = brand.logoUrl;
  brand.wordmark_url = brand.wordmarkUrl;
  brand.watermark_url = brand.watermarkUrl;
  res.json({ connected: true,
    site: { name: site.name ?? site.site_name ?? 'StreamX',
      tagline: site.tagline || '', telegram },
    telegram,
    brand, ...brand,
    googleAnalyticsId: gaId, google_analytics_id: gaId,
    ga_measurement_id: gaId, measurement_id: gaId });
}));

// Sitemap data: canonical slug+SX URLs for every published title.
// Generated live; 60s cache + ETag so a new publish shows within a
// minute (was 1h stale) without hammering the DB.
router.get('/v1/public/sitemap', wrap(async (req, res) => {
  // Same truth as the admin Site/SEO card: published + playable
  // + non-adult titles on canonical slug+SX-ID paths by type
  // (series under /series/), plus the static public pages.
  const svc = require('../../services/catalog/sitemap');
  const data = await svc.sitemapData();
  if (!data.connected) return pubEmpty(res, { urls: data.urls });
  const body = { connected: true, urls: data.urls,
    titles: data.titles, pages: data.pages,
    counts: data.counts, parts: data.parts,
    by_type: data.by_type, sitemap_url: data.sitemap_url,
    generated_at: data.generated_at };
  const etag = `"${crypto.createHash('sha1')
    .update(JSON.stringify(body.urls)).digest('hex')}"`;
  res.set('ETag', etag);
  res.set('Cache-Control',
    'public, max-age=60, s-maxage=60, stale-while-revalidate=300');
  if (req.headers['if-none-match'] === etag)
    return res.status(304).end();
  res.json(body);
}));

// The single sitemap.xml itself (web serves/proxies this at
// /sitemap.xml): live-generated, new publishes included.
router.get('/v1/public/manifest.webmanifest', wrap(async (req, res) => {
  const site = (await getSetting('site', {}).value) || {};
  const branding = (await getSetting('branding', {}).value) || {};
  const base = (process.env.WEB_ORIGIN
    || 'https://mystreamx.site').replace(/\/$/, '');
  const icon = (path, sizes, purpose) => ({
    src: `${base}${path}`, sizes, type: 'image/png',
    ...(purpose ? { purpose } : {}) });
  const custom = branding.app_icon_url || branding.icon_url
    || site.icon_url || null;
  res.setHeader('Content-Type', 'application/manifest+json');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.json({
    name: site.name ?? site.site_name ?? 'StreamX',
    short_name: 'StreamX',
    description: site.tagline
      || 'Watch movies, series and animation on StreamX',
    start_url: `${base}/home`, scope: `${base}/`,
    display: 'standalone', orientation: 'portrait',
    background_color: '#0a0a12', theme_color: '#0a0a12',
    icons: [
      icon('/icons/icon-192.png', '192x192', 'any'),
      icon('/icons/icon-512.png', '512x512', 'any'),
      icon('/icons/icon-maskable-512.png', '512x512', 'maskable'),
      ...(custom ? [{ src: custom, sizes: '512x512',
        type: 'image/png', purpose: 'any' }] : []),
    ],
  });
}));
router.get('/v1/public/sitemap.xml', wrap(async (req, res) => {
  const svc = require('../../services/catalog/sitemap');
  const data = await svc.sitemapData();
  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control',
    'public, max-age=60, s-maxage=60, stale-while-revalidate=300');
  res.send(svc.sitemapXml(data));
}));

router.get('/v1/public/robots', wrap(async (req, res) => {
  const svc = require('../../services/catalog/sitemap');
  res.set('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=3600');
  res.json({ connected: true, ...svc.robotsData() });
}));

router.get('/v1/public/robots.txt', wrap(async (req, res) => {
  const svc = require('../../services/catalog/sitemap');
  res.set('Content-Type', 'text/plain; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=3600');
  res.send(svc.robotsData().robots_txt);
}));


module.exports = router;
