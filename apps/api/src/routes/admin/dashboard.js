'use strict';
// Admin dashboard, bell alerts, Ctrl+K search.
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { wrap, notConnected, noStore } = require('../../utils/http');
const { catalogCounts, BROKEN_WHERE } =
  require('../../services/catalog/catalogCounts');
const { oracleStatus } = require('../../services/media/oracleStatus');
const { domainStatus } = require('../../config/domainStatus');
const presence = require('../../services/presence');
// ONE count truth (catalogCounts) for dashboard + catalog + library.
const BROKEN = BROKEN_WHERE;

const router = express.Router();

// Bell alerts as a list the AdminShell popup renders directly
// (the counts object is kept alongside for compatibility).
function alertList(c) {
  const defs = [
    ['token', 'API token needs attention', '/api-keys'],
    ['broken_source', 'Broken watch source', '/library/broken'],
    ['processing_failed', 'Processing failed', '/library/failed'],
    ['requests', 'Pending title requests', '/requests'],
  ];
  return defs.filter(([k]) => (c[k] || 0) > 0).map(([k, title, href]) => ({
    kind: k, title, detail: `${c[k]} item${c[k] === 1 ? '' : 's'}`, count: c[k], href,
  }));
}
const ALERT_SQL = `SELECT
    (SELECT count(*) FROM api_keys WHERE status IN ('failed','unchecked'))::int AS token,
    (SELECT count(*) FROM titles WHERE ${BROKEN})::int AS broken_source,
    (SELECT count(*) FROM titles WHERE processing_status='failed'
       AND status <> 'trash')::int AS processing_failed,
    (SELECT count(*) FROM requests WHERE status='pending')::int AS requests`;

// One event, one row: the feed unions domain events with the audit
// log, so the same action (title added/published, backup created,
// backup created) arrived twice. Drop exact repeats and audit
// shadows of a domain event within 10 seconds.
function dedupeActivity(rows) {
  const seen = new Set(), out = [];
  const domain = rows.filter((r) => r.kind !== 'audit');
  for (const r of rows) {
    const key = `${r.kind}|${String(r.text || '').toLowerCase()}|${new Date(r.at).getTime()}`;
    if (seen.has(key)) continue;
    if (r.kind === 'audit') {
      const shadow = domain.some((d) =>
        Math.abs(new Date(d.at) - new Date(r.at)) <= 10000 && (
          (r.detail && d.text && String(r.detail).includes(d.text))
          || (d.kind === 'backup_done' && /backup/i.test(r.text || ''))));
      if (shadow) continue;
    }
    seen.add(key);
    const { detail, ...row } = r;
    out.push(row);
    if (out.length >= 7) break;
  }
  return out;
}

/* --------------------------------------------------------------- dashboard */
router.get('/v1/admin/dashboard', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) {
    const onlineMem = await presence.onlineCounts();
    return res.json({ connected: false,
    note: 'Database not connected yet — Online now is counted in memory only (resets on restart)',
    presence: { ...onlineMem, ttl_seconds: presence.TTL_SECONDS },
    stats: { online_now: onlineMem.total, onlineNow: onlineMem.total,
      plays_today: null, total_plays: null, plays_delta_pct: null,
      total_titles: null,
      running: null, queued: null, pending: null,
      pending_total: null, processing: null },
    needs_attention: { broken_source: null, draft_processing: null,
      processing_failed: null, requests: null, no_source: null },
    recent_activity: [], activity: [], attention: {}, alerts: [],
    alert_counts: {}, counts: {}, tasks: [], services: [], catalog: null,
    storage_worker: { status: 'not_connected' }, today_tasks: [],
    health: { website: 'unknown', api: 'live', database: 'not_connected',
      worker: 'not_connected', storage: 'not_connected' } });
  }

  // Pending-request badge reads the healed status (published
  // titles flip their old requests to Added first). Only the
  // alert counts depend on the heal — everything else runs in
  // the same wave instead of waiting behind it.
  const healed = require('../../services/catalog/requests')
    .healRequestStatuses().catch(() => 0);
  const one = async (sql, p) => (await q(sql, p)).rows[0];
  const [online, counts, worker, recent, tasks, alertCounts, navCounts] =
    await Promise.all([
      // Online now = live presence heartbeats inside the TTL only.
      // Plays today/yesterday ride catalogCounts (one query, one
      // truth); pending requests ride ALERT_SQL below.
      presence.onlineCounts(),
      catalogCounts(),
      oracleStatus(),
      q(`SELECT * FROM (
           SELECT 'published' AS kind, title AS text, published_at AS at, NULL AS detail FROM titles
             WHERE published_at IS NOT NULL
           UNION ALL SELECT 'new_request', title, created_at, NULL FROM requests
           UNION ALL SELECT 'backup_done', 'Backup created', created_at, NULL FROM backups
           UNION ALL SELECT 'audit', action, created_at, detail FROM audit_log
         ) feed WHERE at IS NOT NULL ORDER BY at DESC LIMIT 40`),
      q(`SELECT 'episode_due' AS kind,
                CASE WHEN e.air_date = (now() AT TIME ZONE 'Asia/Dhaka')::date
                     THEN 'Episode due today — ' ELSE 'Episode due tomorrow — ' END
                || t.title || ' S' || e.season || ' E' || e.episode AS text,
                t.id AS title_id, e.air_date
         FROM episodes e JOIN titles t ON t.id=e.title_id
         WHERE t.status <> 'trash'
           AND e.air_date IN ((now() AT TIME ZONE 'Asia/Dhaka')::date,
                              (now() AT TIME ZONE 'Asia/Dhaka')::date + 1)
         ORDER BY e.air_date, t.title LIMIT 10`),
      healed.then(() => one(ALERT_SQL)),
      one(`SELECT
        (SELECT count(*) FROM titles WHERE status <> 'trash')::int AS library`),
    ]);
  navCounts.requests = alertCounts.requests;
  navCounts.apiKeys = alertCounts.token;
  // Needs-attention + Catalog + Total all read the SAME counts.
  const catalog = counts;
  const attentionFull = { broken_source: counts.broken,
    draft_processing: counts.draft_processing,
    processing_failed: counts.processing_failed,
    requests: alertCounts.requests, no_source: counts.no_source };
  const delta = counts.plays_yesterday > 0
    ? Math.round(((counts.plays_today - counts.plays_yesterday)
        / counts.plays_yesterday) * 100) : null;
  const workerStatus = worker.status;
  // Pending = the same needs-attention sum the dashboard
  // banner shows, computed once server-side from the one
  // count truth (broken + draft/processing + requests +
  // no-source) so banner, badge and cards can never disagree.
  const pendingTotal = attentionFull.broken_source
    + attentionFull.draft_processing
    + attentionFull.requests + attentionFull.no_source;
  const activity = dedupeActivity(recent.rows);
  // Today's tasks pipeline (one truth = the same counts the
  // cards/bell use): every task is actionable, carries its
  // dedicated link, and disappears when its count reaches 0.
  const todayTasks = [
    ...(counts.processing_failed > 0 ? [{ id: 'task-failed', kind: 'processing_failed',
      text: `Retry ${counts.processing_failed} failed processing title${counts.processing_failed === 1 ? '' : 's'}`,
      badge: counts.processing_failed, action: 'Open Failed', href: '/library/failed' }] : []),
    ...(counts.broken > 0 ? [{ id: 'task-broken', kind: 'broken_source',
      text: `Fix ${counts.broken} broken watch source${counts.broken === 1 ? '' : 's'}`,
      badge: counts.broken, action: 'Open Broken', href: '/library/broken' }] : []),
    ...(alertCounts.requests > 0 ? [{ id: 'task-requests', kind: 'requests',
      text: `Review ${alertCounts.requests} pending title request${alertCounts.requests === 1 ? '' : 's'}`,
      badge: alertCounts.requests, action: 'Open Requests', href: '/requests' }] : []),
    ...(counts.no_source > 0 ? [{ id: 'task-no-source', kind: 'no_source',
      text: `Add a watch source to ${counts.no_source} draft title${counts.no_source === 1 ? '' : 's'}`,
      badge: counts.no_source, action: 'Open Draft', href: '/library/draft' }] : []),
    ...(alertCounts.token > 0 ? [{ id: 'task-api-keys', kind: 'token',
      text: `Check ${alertCounts.token} API key${alertCounts.token === 1 ? '' : 's'} needing attention`,
      badge: alertCounts.token, action: 'Open API Keys', href: '/api-keys' }] : []),
    ...tasks.rows.map((t, i) => ({ id: `task-episode-${i}`, kind: t.kind,
      text: t.text, title_id: t.title_id, badge: 'Episode',
      action: 'Open title',
      href: `/add-content?edit=${encodeURIComponent(t.title_id)}` })),
  ];
  const domain = domainStatus();
  res.json({ connected: true,
    presence: { ...online, ttl_seconds: presence.TTL_SECONDS },
    live_at: new Date().toISOString(),
    stats: { online_now: online.total, onlineNow: online.total,
      plays_today: counts.plays_today, playsToday: counts.plays_today,
      // Total plays = sum of Library per-title plays (both count
      // views rows; catalogCounts is the one source for both).
      total_plays: counts.total_plays, totalPlays: counts.total_plays,
      plays_delta_pct: delta, playsDeltaPct: delta,
      // Total = Catalog total = Library All (non-trash). Ready is
      // its own number, never a contradicting "total".
      total_titles: counts.total, totalTitles: counts.total,
      ready_titles: counts.ready, readyTitles: counts.ready,
      running: worker.running ?? 0, queued: worker.queued ?? 0,
      pending: pendingTotal, pending_total: pendingTotal,
      processing: counts.processing },
    needs_attention: { ...attentionFull,
      pending_total: pendingTotal, pending: pendingTotal },
    attention: { broken: attentionFull.broken_source,
      processing: attentionFull.draft_processing,
      requests: attentionFull.requests,
      noSource: attentionFull.no_source },
    alerts: alertList(alertCounts), alert_counts: alertCounts,
    counts: { ...navCounts, ...counts },
    recent_activity: activity, activity, catalog,
    oracle: worker,
    storage: { worker: { ...worker, status: workerStatus } },
    storage_worker: { status: workerStatus, connected: worker.connected,
      note: worker.note, worker: { ...worker, status: workerStatus } },
    today_tasks: todayTasks, tasks: todayTasks,
    services: [
      { name: 'Website', host: 'mystreamx.site',
        status: domain.addresses[0].status,
        domain_connected: domain.domain_connected },
      { name: 'API', status: 'live' }, { name: 'Database', status: 'live' },
      { name: 'Oracle worker', status: workerStatus,
        connected: worker.connected },
    ],
    domain_connected: domain.domain_connected,
    environment: domain.environment,
    // Honest 2FA truth everywhere (same object Security serves):
    two_factor: { enabled: false, available: false,
      status: 'disabled_not_implemented', passkey_login: false,
      totp: false, recovery_code_login: true },
    health: { website: domain.addresses[0].status, api: 'live', database: 'live',
      worker: workerStatus, storage: 'not_connected' } });
}));

// Light live poll for the dashboard stat cards (one indexed count,
// no catalog/activity payload — egress-friendly). Broken-source and
// plays counts ride along so the cards tick without a full reload.
router.get('/v1/admin/presence', wrap(async (req, res) => {
  noStore(res);
  const online = await presence.onlineCounts();
  let playsToday = null, brokenSource = null, totalPlays = null;
  let alertCounts = null, counts = null;
  let badgeCounts = null, worker = null;
  if (hasDb()) {
    // Badge truth heals first (published title's old request
    // flips to Added) so the realtime poll never disagrees
    // with the Requests page badge — only ALERT_SQL waits for
    // the heal; plays/counts/worker/nav run in the same wave
    // (this poll fires every 30s, so serial waves were the lag).
    const healed = require('../../services/catalog/requests')
      .healRequestStatuses().catch(() => 0);
    // plays/broken already ride in catalogCounts — the separate
    // duplicate query on this 30s poll is gone.
    const [alerts, cnts, wrk, nav] = await Promise.all([
      healed.then(() => q(ALERT_SQL))
        .then((r) => r.rows[0]).catch(() => null),
      catalogCounts().catch(() => null),
      oracleStatus().catch(() => null),
      q(`SELECT
        (SELECT count(*) FROM titles WHERE status <> 'trash')::int AS library`)
        .then((r) => r.rows[0]).catch(() => ({})),
    ]);
    playsToday = cnts?.plays_today ?? null;
    totalPlays = cnts?.total_plays ?? null;
    brokenSource = cnts?.broken ?? null;
    alertCounts = alerts; counts = cnts; worker = wrk;
    if (alertCounts && counts) {
      badgeCounts = { ...nav, ...counts,
        requests: alertCounts.requests,
        apiKeys: alertCounts.token };
    }
  }
  res.json({ connected: hasDb(), online_now: online.total,
    onlineNow: online.total,
    storage: online.storage, ...(online.note ? { note: online.note } : {}),
    ttl_seconds: presence.TTL_SECONDS,
    plays_today: playsToday, playsToday,
    total_plays: totalPlays, totalPlays,
    broken_source: brokenSource, brokenSource,
    alert_counts: alertCounts,
    alerts: alertCounts ? alertList(alertCounts) : [],
    counts: badgeCounts || counts,
    badge_counts: badgeCounts,
    running: worker?.running ?? null,
    queued: worker?.queued ?? null,
    pending: counts && alertCounts
      ? counts.broken + counts.draft_processing
        + alertCounts.requests + counts.no_source : null,
    worker,
    at: new Date().toISOString() });
}));

// Bell popup + Ctrl+K search
router.get('/v1/admin/alerts', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res, { alerts: [], alert_counts: {} });
  // Same healed truth as dashboard: a published title's old
  // request must not keep the badge lit here.
  await require('../../services/catalog/requests')
    .healRequestStatuses().catch(() => 0);
  const { rows } = await q(ALERT_SQL);
  res.json({ connected: true, alerts: alertList(rows[0]),
    alert_counts: rows[0] });
}));
router.get('/v1/admin/search', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res);
  const { escapeLike } = require('../../utils/validation');
  const term = `%${escapeLike(
    String(req.query.q || '').trim().slice(0, 200))}%`;
  if (term === '%%') return res.json({ connected: true, items: [] });
  const t = await q(
    `SELECT id,sx_id,title,type,status FROM titles
     WHERE title ILIKE $1 OR sx_id ILIKE $1
     ORDER BY updated_at DESC LIMIT 10`, [term]);
  res.json({ connected: true, items:
    t.rows.map((r) => ({ kind: 'title', ...r })) });
}));

module.exports = router;
