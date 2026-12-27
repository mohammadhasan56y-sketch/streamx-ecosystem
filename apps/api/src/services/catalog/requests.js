'use strict';
// Title-request flow truth, shared by public submit, admin list
// and publish:
// - metadata (poster/banner/year/tmdb) is saved with the request:
//   client-sent values first, missing pieces filled from a real
//   TMDB search when a Ready TMDB key exists (never invented);
// - requests are anonymous (no account): a duplicate request
//   bumps request_count instead of creating a second row;
// - publish (or admin fulfill) flips matching pending requests
//   to fulfilled ("Added") with the title linked, so the admin
//   badge count (pending only) drops at once.
const { hasDb, q } = require('../../repositories/db');
const { titleLinks } = require('./links');

const statusLabel = (status) => ({
  pending: 'Pending', dismissed: 'Dismissed',
  fulfilled: 'Added', in_library: 'Added',
}[status] || status);

// pg returns date columns as Date objects — year extraction
// must handle both Date and ISO string.
const yearOf = (d) => {
  if (!d) return null;
  if (d instanceof Date) return d.getUTCFullYear();
  const y = Number(String(d).slice(0, 4));
  return Number.isFinite(y) && y > 0 ? y : null;
};

const cleanUrl = (v) => {
  const s = String(v || '').trim().slice(0, 1000);
  return /^https?:\/\//i.test(s) ? s : null;
};

// Fill missing poster/banner/year/tmdb from TMDB search/multi.
// Exact title match wins, then year/type agreement; a weak match
// fills nothing (uncertain stays uncertain for Review & add).
async function enrichFromTmdb(meta, fetchImpl = fetch) {
  if (meta.poster_url && meta.banner_url && meta.year
      && meta.tmdb_id)
    return { ...meta, metadata_source: meta.metadata_source || 'client' };
  try {
    const { providerInstance } =
      require('../media/providerInstances');
    const inst = await providerInstance('tmdb').catch(() => null);
    if (!inst?.apiKey || inst.status !== 'ready')
      return meta;
    const { baseUrl, TMDB_DEFAULT_BASE } =
      require('../media/providerCheck');
    const base = baseUrl({ base_url: inst.baseUrl },
      TMDB_DEFAULT_BASE);
    const key = inst.apiKey;
    const isBearer = key.split('.').length === 3 && key.length > 60;
    const url = `${base}/search/multi?query=${
      encodeURIComponent(meta.title)}`
      + (isBearer ? '' : `&api_key=${encodeURIComponent(key)}`);
    const r = await fetchImpl(url, {
      headers: isBearer ? { Authorization: `Bearer ${key}` }
        : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const data = await r.json().catch(() => null);
    const results = (data?.results || [])
      .filter((x) => ['movie', 'tv'].includes(x.media_type));
    const norm = (s) => String(s || '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim();
    const scored = results.map((x) => {
      const name = x.title || x.name || '';
      const year = Number(String(
        x.release_date || x.first_air_date || '').slice(0, 4)) || null;
      let score = 0;
      if (norm(name) === norm(meta.title)) score += 4;
      else if (norm(name).includes(norm(meta.title))
          || norm(meta.title).includes(norm(name))) score += 1;
      if (meta.year && year === meta.year) score += 2;
      if (meta.type && ((/series|tv/i.test(meta.type)
          && x.media_type === 'tv')
        || (/movie/i.test(meta.type) && x.media_type === 'movie')))
        score += 1;
      if (meta.tmdb_id && Number(x.id) === Number(meta.tmdb_id))
        score += 10;
      return { x, year, score };
    }).sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score < 4) return meta;
    const img = (p, size) => p
      ? `https://image.tmdb.org/t/p/${size}${p}` : null;
    return { ...meta,
      poster_url: meta.poster_url || img(best.x.poster_path, 'w500'),
      banner_url: meta.banner_url
        || img(best.x.backdrop_path, 'w1280'),
      year: meta.year || best.year,
      tmdb_id: meta.tmdb_id || best.x.id,
      type: meta.type
        || (best.x.media_type === 'tv' ? 'series' : 'movie'),
      metadata_source: 'tmdb' };
  } catch {
    return meta;
  }
}

// Library match for a request: by TMDB id, else exact title
// (+year when both known). Returns the title row or null.
async function libraryMatch({ title, year, tmdb_id }) {
  if (tmdb_id) {
    const { rows } = await q(
      `SELECT id,title,sx_id,slug,type,status,poster_url,banner_url
       FROM titles WHERE tmdb_id=$1 AND status <> 'trash' LIMIT 1`,
      [Number(tmdb_id)]).catch(() => ({ rows: [] }));
    if (rows[0]) return rows[0];
  }
  const { rows } = await q(
    `SELECT id,title,sx_id,slug,type,status,poster_url,banner_url,
            release_date
     FROM titles WHERE lower(title)=lower($1) AND status <> 'trash'
     ORDER BY (status='published') DESC, created_at DESC LIMIT 5`,
    [title]).catch(() => ({ rows: [] }));
  return rows.find((t) => !year || !t.release_date
    || yearOf(t.release_date) === Number(year))
    || null;
}

// Publish hook: matching pending/in-library requests become
// Added. Returns how many flipped.
async function fulfillRequestsForTitle(title) {
  if (!hasDb() || !title) return 0;
  const year = yearOf(title.release_date);
  const { rows } = await q(
    `SELECT * FROM requests
     WHERE status IN ('pending','in_library')
       AND (($1::bigint IS NOT NULL AND tmdb_id=$1)
         OR (lower(title)=lower($2)
             AND (year IS NULL OR $3::int IS NULL OR year=$3)))`,
    [title.tmdb_id || null, title.title, year])
    .catch(() => ({ rows: [] }));
  let flipped = 0;
  for (const req of rows) {
    const upd = await q(
      `UPDATE requests SET status='fulfilled',
         fulfilled_title_id=$1, fulfilled_at=now()
       WHERE id=$2 AND status IN ('pending','in_library')
       RETURNING *`, [title.id, req.id])
      .catch(async () => q(
        `UPDATE requests SET status='fulfilled',
           fulfilled_title_id=$1 WHERE id=$2 RETURNING *`,
        [title.id, req.id]).catch(() => ({ rows: [] })));
    if (upd.rows[0]) flipped += 1;
  }
  return flipped;
}

// Heal old pending requests whose title has since published
// (or entered Upcoming/Processing): flip them to the same
// Added truth the admin library-match already showed and link
// the title. Idempotent — only rows still pending/in_library
// flip.
// This is the runtime twin of db/migrations/v1.0.12-api-db.sql.
let lastHealAt = 0;
async function healRequestStatuses(force = false) {
  if (!hasDb()) return 0;
  // Lateral scan over pending requests: at most once a minute
  // per instance (publish already fulfills matching requests
  // immediately; this is only the backstop).
  if (!force && Date.now() - lastHealAt < 60000) return 0;
  lastHealAt = Date.now();
  const { rows } = await q(
    `SELECT r.id, r.title, r.status,
            lib.id AS title_id, lib.title AS lib_title,
            lib.sx_id, lib.slug, lib.type, lib.status AS lib_status
     FROM requests r
     JOIN LATERAL (
       SELECT t.id, t.title, t.sx_id, t.slug, t.type, t.status,
              t.created_at FROM titles t
       WHERE t.status IN ('published','upcoming','processing')
         AND ((r.tmdb_id IS NOT NULL AND t.tmdb_id = r.tmdb_id)
           OR (lower(t.title) = lower(r.title)
             AND (r.year IS NULL OR t.release_date IS NULL
               OR extract(year FROM t.release_date)::int = r.year)))
       ORDER BY (t.status='published') DESC, t.created_at DESC
       LIMIT 1) lib ON true
     WHERE r.status = 'pending'
        OR (r.status = 'in_library' AND lib.status = 'published')`)
    .catch(() => ({ rows: [] }));
  let healed = 0;
  for (const r of rows) {
    const next = r.lib_status === 'published'
      ? 'fulfilled' : 'in_library';
    const upd = await q(
      `UPDATE requests SET status=$1, fulfilled_title_id=$2,
         fulfilled_at = CASE WHEN $1='fulfilled'
           THEN COALESCE(fulfilled_at, now()) ELSE fulfilled_at END
       WHERE id=$3 AND status IN ('pending','in_library')
       RETURNING *`, [next, r.title_id, r.id])
      .catch(async () => q(
        `UPDATE requests SET status=$1, fulfilled_title_id=$2
         WHERE id=$3 AND status IN ('pending','in_library')
         RETURNING *`, [next, r.title_id, r.id])
        .catch(() => ({ rows: [] })));
    if (upd.rows[0]) healed += 1;
  }
  return healed;
}

function shapeRequest(r) {
  if (!r) return r;
  const fulfilled = r.fulfilled_title_id ? {
    id: r.fulfilled_title_id,
    sx_id: r.fulfilled_sx_id || null,
    slug: r.fulfilled_slug || null,
    title: r.fulfilled_title || null,
    poster_url: r.fulfilled_poster_url || null,
    ...titleLinks({ sx_id: r.fulfilled_sx_id,
      slug: r.fulfilled_slug, type: r.fulfilled_type }),
  } : null;
  // ONE effective status for admin and public: a pending row
  // whose title is already live reads Added everywhere (the
  // heal above persists it; this is the read-time backstop so
  // the two sides can never disagree again).
  const libStatus = r.library_status || null;
  const liveMatch = libStatus
    ? ['published', 'upcoming', 'processing'].includes(libStatus)
    : !!(r.in_library && r.fulfilled_title_id);
  const effective = r.status === 'pending' && liveMatch
    ? (libStatus === 'published' || !libStatus
        ? 'fulfilled' : 'in_library')
    : r.status;
  const added = effective === 'fulfilled'
    || effective === 'in_library';
  const { user_id: _dropUserId, user_name: _dropName,
    user_email: _dropEmail, ...rest } = r;
  return { ...rest,
    stored_status: r.status,
    status: effective,
    poster: r.poster_url || fulfilled?.poster_url || null,
    poster_url: r.poster_url || fulfilled?.poster_url || null,
    banner: r.banner_url || r.library_banner_url || null,
    banner_url: r.banner_url || r.library_banner_url || null,
    count: r.request_count,
    requesters: r.request_count ?? 1,
    year: r.year ?? r.library_year ?? null,
    at: r.created_at,
    status_label: statusLabel(effective),
    added,
    inLibrary: !!(r.in_library || fulfilled),
    in_library: !!(r.in_library || fulfilled),
    upcoming: !!r.upcoming
      || libStatus === 'upcoming' || libStatus === 'processing',
    uncertain: !r.tmdb_id && !fulfilled,
    fulfilled_title: fulfilled,
    canonical_path: fulfilled?.canonical_path || null,
    canonical_url: fulfilled?.canonical_url || null };
}

// Request-form suggestions: real TMDB search/multi results with
// poster/banner/year so the visitor picks the exact title. No Ready
// TMDB key -> empty items (frontend falls back to catalog search).
async function searchSuggestions(query, type, fetchImpl = fetch) {
  const qText = String(query || '').trim().slice(0, 200);
  if (qText.length < 2) return [];
  try {
    const { providerInstance } =
      require('../media/providerInstances');
    const inst = await providerInstance('tmdb').catch(() => null);
    if (!inst?.apiKey || inst.status !== 'ready') return [];
    const { baseUrl, TMDB_DEFAULT_BASE } =
      require('../media/providerCheck');
    const base = baseUrl({ base_url: inst.baseUrl },
      TMDB_DEFAULT_BASE);
    const key = inst.apiKey;
    const isBearer = key.split('.').length === 3 && key.length > 60;
    const url = `${base}/search/multi?query=${
      encodeURIComponent(qText)}`
      + (isBearer ? '' : `&api_key=${encodeURIComponent(key)}`);
    const r = await fetchImpl(url, {
      headers: isBearer ? { Authorization: `Bearer ${key}` }
        : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const data = await r.json().catch(() => null);
    const img = (p, size) => p
      ? `https://image.tmdb.org/t/p/${size}${p}` : null;
    const items = (data?.results || [])
      .filter((x) => ['movie', 'tv'].includes(x.media_type)
        && !x.adult)
      .filter((x) => !type
        || (/series|tv/i.test(type) && x.media_type === 'tv')
        || (/movie/i.test(type) && x.media_type === 'movie')
        || /animation/i.test(type))
      .slice(0, 8)
      .map((x) => ({
        tmdb_id: x.id,
        title: x.title || x.name || '',
        year: Number(String(x.release_date
          || x.first_air_date || '').slice(0, 4)) || null,
        media_type: x.media_type,
        type: x.media_type === 'tv' ? 'Series' : 'Movie',
        poster_url: img(x.poster_path, 'w500'),
        banner_url: img(x.backdrop_path, 'w1280'),
      }));
    // Annotate titles already in the library so the request
    // form shows Added instead of inviting a duplicate request
    // (request search must not pollute the pending list).
    if (hasDb() && items.length) {
      const { rows } = await q(
        `SELECT tmdb_id,type,status,sx_id,slug FROM titles
         WHERE tmdb_id = ANY($1::bigint[]) AND status <> 'trash'`,
        [items.map((i) => i.tmdb_id)]).catch(() => ({ rows: [] }));
      for (const item of items) {
        const hit = rows.find((r) =>
          Number(r.tmdb_id) === Number(item.tmdb_id)
          && (/series/.test(r.type) === (item.media_type === 'tv')));
        item.in_library = !!hit;
        item.inLibrary = !!hit;
        if (hit) {
          item.library_status = hit.status;
          item.sx_id = hit.sx_id;
          item.canonical_path =
            titleLinks(hit).canonical_path;
        }
      }
    }
    return items;
  } catch {
    return [];
  }
}

module.exports = { statusLabel, cleanUrl, enrichFromTmdb,
  searchSuggestions, libraryMatch,
  fulfillRequestsForTitle, healRequestStatuses, shapeRequest };
