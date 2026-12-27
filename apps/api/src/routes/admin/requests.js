'use strict';
// Admin title requests (anonymous) + search misses. One badge
// truth: pending_count = badge_count = requests still pending
// (the sidebar/dashboard/alerts count the same rows).
// Fulfilled requests read "Added" with the linked title;
// publish flips them automatically (services/catalog/publish).
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { wrap, notConnected, bad, noStore } =
  require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { shapeRequest, healRequestStatuses, enrichFromTmdb } =
  require('../../services/catalog/requests');
const { recordDecision, searchRecords } =
  require('../../services/moderationRecords');

const router = express.Router();

const SELECT_REQUESTS = `
  SELECT r.*,
    lib.id AS library_title_id, lib.sx_id AS library_sx_id,
    lib.slug AS library_slug, lib.type AS library_type,
    lib.status AS library_status,
    lib.poster_url AS library_poster_url,
    lib.banner_url AS library_banner_url,
    extract(year FROM lib.release_date)::int AS library_year,
    ft.sx_id AS fulfilled_sx_id, ft.slug AS fulfilled_slug,
    ft.type AS fulfilled_type, ft.title AS fulfilled_title,
    ft.poster_url AS fulfilled_poster_url
  FROM requests r
  LEFT JOIN LATERAL (
    SELECT t.* FROM titles t
    WHERE t.status <> 'trash'
      AND ((r.tmdb_id IS NOT NULL AND t.tmdb_id=r.tmdb_id)
        OR lower(t.title)=lower(r.title))
    ORDER BY (t.status='published') DESC, t.created_at DESC
    LIMIT 1) lib ON true
  LEFT JOIN titles ft ON ft.id=r.fulfilled_title_id
  WHERE r.status <> 'dismissed'
  ORDER BY (r.status='pending') DESC, r.request_count DESC,
    r.created_at DESC LIMIT 100`;

router.get('/v1/admin/requests', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res,
    { search_misses: [], pending_count: null, badge_count: null });
  // Old pending rows whose title published heal to Added here,
  // so list and badge read one status.
  await healRequestStatuses().catch(() => 0);
  const [reqs, misses, counts] = await Promise.all([
    q(SELECT_REQUESTS),
    // Complete searches only: a miss that is a strict prefix
    // of a longer miss from the same typing burst (partial
    // keystrokes logged by older builds) is hidden — the
    // finished query is the one that counts.
    // Priority truth (owner v1.0.45): a missed search shows
    // ONLY when 3+ DIFFERENT people (distinct hashed IPs)
    // searched it in 7 days — one person's search never
    // shows. Sorted by people first, then total searches.
    q(`SELECT m.*, count(DISTINCT i.ip_hash)::int AS ip_count
       FROM search_misses m
       JOIN search_miss_ips i
         ON i.normalized_query = m.normalized_query
        AND i.last_searched_at > now() - interval '7 days'
       WHERE m.last_searched_at > now() - interval '7 days'
         AND length(trim(m.normalized_query)) >= 3
         AND NOT EXISTS (SELECT 1 FROM search_misses x
           WHERE x.id <> m.id
             AND x.normalized_query LIKE m.normalized_query || '%'
             AND length(x.normalized_query)
                   > length(m.normalized_query)
             AND x.last_searched_at
                   >= m.last_searched_at - interval '1 day')
       GROUP BY m.id
       HAVING count(DISTINCT i.ip_hash) >= 3
       ORDER BY ip_count DESC, m.search_count DESC LIMIT 50`)
      .catch(() => ({ rows: [] })),
    q(`SELECT count(*) FILTER (WHERE status='pending')::int
         AS pending,
       count(*) FILTER (WHERE status IN ('fulfilled','in_library'))::int
         AS added,
       count(*) FILTER (WHERE status='dismissed')::int AS dismissed
       FROM requests`),
  ]);
  // Poster/year truth: a request saved without metadata gets
  // one bounded TMDB enrich on read (persisted), so the card
  // never sits poster-less when TMDB knows the title.
  // Bounded enrich in parallel (was up to 10 sequential TMDB
  // calls hanging the page).
  const toEnrich = reqs.rows.filter((r) =>
    !(r.poster_url && (r.year || r.library_year))
    && !(r.library_poster_url && r.library_year)).slice(0, 10);
  await Promise.all(toEnrich.map(async (r) => {
    const meta = await enrichFromTmdb({ title: r.title,
      year: r.year || r.library_year || null, type: r.type,
      poster_url: r.poster_url || r.library_poster_url || null,
      banner_url: r.banner_url || r.library_banner_url || null,
      tmdb_id: r.tmdb_id || null }).catch(() => null);
    if (!meta) return;
    const poster = r.poster_url || meta.poster_url || null;
    const banner = r.banner_url || meta.banner_url || null;
    const year = r.year || meta.year || null;
    if (poster !== r.poster_url || banner !== r.banner_url
        || year !== r.year) {
      r.poster_url = poster; r.banner_url = banner; r.year = year;
      r.tmdb_id = r.tmdb_id || meta.tmdb_id || null;
      await q(`UPDATE requests SET poster_url=$1, banner_url=$2,
                 year=$3, tmdb_id=COALESCE(tmdb_id,$4) WHERE id=$5`,
        [poster, banner, year, meta.tmdb_id || null, r.id])
        .catch(() => {});
    }
  }));
  const items = reqs.rows.map((r) => shapeRequest({
    ...r,
    poster_url: r.poster_url || r.library_poster_url || null,
    banner_url: r.banner_url || r.library_banner_url || null,
    in_library: !!(r.library_title_id || r.in_library
      || r.fulfilled_title_id),
    library_status: r.library_status || null,
    upcoming: r.library_status === 'upcoming'
      || r.library_status === 'processing',
    fulfilled_title_id: r.fulfilled_title_id
      || (r.status !== 'pending' ? r.library_title_id : null),
    fulfilled_sx_id: r.fulfilled_sx_id || r.library_sx_id,
    fulfilled_slug: r.fulfilled_slug || r.library_slug,
    fulfilled_type: r.fulfilled_type || r.library_type,
    fulfilled_poster_url: r.fulfilled_poster_url
      || r.library_poster_url,
  }));
  const pending = counts.rows[0].pending;
  // Record history: dismiss DELETES the request row; the
  // record search (date/q) reads moderation_records.
  const records = await searchRecords('request', req.query);
  res.json({ connected: true, items,
    records, record: records, history: records,
    pending_count: pending, badge_count: pending,
    counts: { pending, badge: pending,
      added: counts.rows[0].added,
      // Dismiss deletes the request row; the Record is the
      // surviving truth for how many were dismissed.
      dismissed: Math.max(counts.rows[0].dismissed,
        records.filter((r) => r.action === 'dismissed'
          || r.status === 'dismissed').length),
      total: items.length },
    search_misses: misses.rows,
    searchMisses: misses.rows.map((m) => ({ ...m, count: m.search_count })) });
}));

// Record search API: ?date=YYYY-MM-DD (Asia/Dhaka) &q=
router.get('/v1/admin/requests/records', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res, { records: [] });
  const records = await searchRecords('request', req.query);
  res.json({ connected: true, ok: true, records,
    record: records, history: records, items: records,
    count: records.length });
}));

async function setRequestStatus(req, res, id, status, titleId) {
  const { isUuid } = require('../../utils/validation');
  if (!isUuid(id)) return bad(res, 'Request id is not valid');
  if (titleId && !isUuid(titleId)) titleId = null;
  if (status === 'dismissed') {
    // Dismiss = delete (owner): record first, then the row
    // is gone for good.
    const row = (await q(
      'SELECT * FROM requests WHERE id=$1', [id])
      .catch(() => ({ rows: [] }))).rows[0];
    if (!row)
      return res.status(404).json({ error: 'Request not found' });
    const record = await recordDecision('request', 'dismissed',
      row, { request_count: row.request_count || null });
    await q('DELETE FROM requests WHERE id=$1', [id]);
    await audit(req, 'content', 'Request dismissed (deleted)',
      row.title);
    return res.json({ ok: true, connected: true, deleted: true,
      item: shapeRequest({ ...row, status: 'dismissed' }),
      record });
  }
  const before = (await q(
    'SELECT status FROM requests WHERE id=$1', [id])
    .catch(() => ({ rows: [] }))).rows[0];
  const { rows } = await q(
    `UPDATE requests SET status=$1,
       fulfilled_title_id=COALESCE($2,fulfilled_title_id),
       fulfilled_at = CASE WHEN $1='fulfilled'
         THEN COALESCE(fulfilled_at, now()) ELSE fulfilled_at END
     WHERE id=$3 RETURNING *`,
    [status, titleId || null, id]).catch(async () => q(
    `UPDATE requests SET status=$1 WHERE id=$2 RETURNING *`,
    [status, id]));
  if (!rows[0])
    return res.status(404).json({ error: 'Request not found' });
  // Record only a real transition, not a same-status re-save.
  const record = (!before || before.status !== status)
    ? await recordDecision('request', status, rows[0])
    : null;
  await audit(req, 'content', `Request ${status}`, rows[0].title);
  return res.json({ ok: true, connected: true,
    item: shapeRequest(rows[0]), record });
}

router.put('/v1/admin/requests/:id', requireDb, wrap(async (req, res) => {
  const { status, fulfilled_title_id } = req.body || {};
  if (!['pending', 'dismissed', 'fulfilled', 'in_library']
      .includes(status))
    return bad(res, 'Invalid request status');
  return setRequestStatus(req, res, req.params.id, status,
    fulfilled_title_id);
}));

// Frontend save dispatch: POST /v1/admin/requests { action, id }
router.post('/v1/admin/requests', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (['clear', 'clear-dismissed', 'clear_dismissed']
      .includes(b.action)) {
    const { rows: legacy } = await q(
      "SELECT * FROM requests WHERE status='dismissed'")
      .catch(() => ({ rows: [] }));
    for (const row of legacy)
      await recordDecision('request', 'dismissed', row)
        .catch(() => null);
    const { rowCount } = await q(
      "DELETE FROM requests WHERE status='dismissed'");
    await audit(req, 'content', 'Dismissed requests cleared',
      `${rowCount || 0} removed, records kept`);
    return res.json({ ok: true, connected: true,
      cleared: rowCount || 0, records_kept: true });
  }
  const map = { dismiss: 'dismissed', dismissed: 'dismissed',
    delete: 'dismissed', remove: 'dismissed',
    fulfill: 'fulfilled', fulfilled: 'fulfilled', added: 'fulfilled',
    pending: 'pending', in_library: 'in_library' };
  if (!map[b.action])
    return bad(res, `Unknown requests action: ${b.action || '(none)'}`);
  if (!b.id) return bad(res, 'id is required');
  return setRequestStatus(req, res, b.id, map[b.action],
    b.fulfilled_title_id || b.title_id || b.titleId);
}));

module.exports = router;
