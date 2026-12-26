'use strict';
// Admin media providers, download settings, broken-source check.
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { encryptValue, maskValue } = require('../../utils/crypto');
const { wrap, notConnected, bad, noStore } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, putSetting, mergeSetting } = require('../../repositories/settings');
const { settingsSection } = require('./settingsSection');
const { isUuid, isHttpUrl, isPublicHttpUrl, capStr } =
  require('../../utils/validation');
const { loadEmbedAllowlist, validateEmbedUrl, EMBED_SANDBOX } =
  require('../../services/media/embedAllowlist');
// ONE broken truth: Library > Broken / Dashboard count TITLES
// in the broken partition (catalogCounts BROKEN_WHERE). Media
// used to count broken SOURCE rows here (37 sources vs 17
// broken titles vs 36 embed-broken) — every `broken` number
// below is now broken TITLES, so it can never disagree with
// Library again. Raw broken source rows ride separately as
// broken_sources where a source-level number is really meant.
const { BROKEN_WHERE } =
  require('../../services/catalog/catalogCounts');
const { runBrokenCheckBatch } =
  require('../../services/media/brokenCheck');

const router = express.Router();

// Config may hold account/library IDs (entered on the Media
// Server form): responses mask them; stored config is untouched
// so the provider keeps working. Secret fields are never in
// config (encrypted separately, has_secret only).
const CONFIG_ID_KEYS = ['accountId', 'account_id', 'libraryId',
  'library_id', 'tokenId', 'zoneId', 'pageId', 'chatId'];
const SECRET_CONFIG_KEY = /secret|token|password|api_?key|access_?key|webhook/i;
function maskConfig(config) {
  if (!config || typeof config !== 'object') return config;
  const out = { ...config };
  for (const k of Object.keys(out))
    if (SECRET_CONFIG_KEY.test(k)) delete out[k];
  for (const k of CONFIG_ID_KEYS)
    if (out[k]) out[k] = maskValue(out[k]);
  return out;
}
// Config is plain (non-secret) settings only: allowlisted keys,
// capped string values, secret-named keys never stored here.
const CONFIG_KEYS = ['movieTemplate', 'episodeTemplate', 'path',
  'format', 'authType', 'endpoint', 'bucket', 'cdn', 'libraryId',
  'cdnHostname', 'accountId', 'publicUrl', 'backupBucket',
  'workerUrl', 'region', 'authHeader', 'provider_kind', 'zoneId',
  'pageId', 'chatId', 'tokenId'];
function cleanConfig(config) {
  const out = {};
  if (!config || typeof config !== 'object' || Array.isArray(config))
    return out;
  for (const k of CONFIG_KEYS)
    if (config[k] !== undefined && config[k] !== null
        && config[k] !== '')
      out[k] = capStr(config[k], 2048);
  return out;
}
const maskProviderRow = (row) => row && ({
  ...row, config: maskConfig(row.config),
  ...(row.config ? Object.fromEntries(
    Object.entries(maskConfig(row.config))) : {}) });

/* ------------------------------------------------- media server tabs data */
// Real aggregates for the Media Server tabs (Overview / Sources /
// Storage / Queue / Jobs / Delivery / Security / Logs) — every
// number/row below comes from the existing tables (sources,
// processing_jobs, uploads, views, download_links, audit_log,
// settings); nothing is estimated or invented. Lists are bounded;
// counts are full-table truths.
async function mediaTabsData() {
  const safe = (p, fallback) => p.catch(() => fallback);
  const [sourceCounts, embedHosts, brokenSources, jobsActive,
    jobsRecent, uploadCounts, uploadsActive, delivery, logs,
    brokenSetting, allowlist] = await Promise.all([
    safe(q(`SELECT s.kind,s.status,s.storage,count(*)::int AS n,
        count(DISTINCT s.title_id)::int AS titles,
        count(DISTINCT s.title_id) FILTER (
          WHERE s.status='broken' AND ${BROKEN_WHERE})::int
          AS broken
      FROM sources s JOIN titles ON titles.id=s.title_id
      GROUP BY s.kind,s.status,s.storage
      ORDER BY s.kind,s.status`), { rows: [] }),
    safe(q(`WITH broken_titles AS (
        SELECT id FROM titles WHERE ${BROKEN_WHERE})
      SELECT lower(substring(s.url from '^https?://([^/:?#]+)'))
          AS host,
        count(*)::int AS sources,
        count(DISTINCT s.title_id)::int AS titles,
        count(DISTINCT bt.id)::int AS broken,
        count(*) FILTER (WHERE s.status='broken')::int
          AS broken_sources,
        count(*) FILTER (WHERE s.url LIKE 'http://%')::int
          AS http_sources
      FROM sources s
      LEFT JOIN broken_titles bt ON bt.id=s.title_id
      WHERE s.kind='embed' AND s.url IS NOT NULL
        AND btrim(s.url) <> ''
      GROUP BY 1 ORDER BY sources DESC, host LIMIT 100`),
      { rows: [] }),
    safe(q(`SELECT * FROM (
        SELECT DISTINCT ON (titles.id)
          s.id,s.title_id,s.kind,s.storage,s.status,
          s.broken_reason,s.last_checked_at,s.updated_at,
          lower(substring(s.url from '^https?://([^/:?#]+)'))
            AS host,
          titles.title,titles.sx_id
        FROM sources s JOIN titles ON titles.id=s.title_id
        WHERE s.status='broken' AND ${BROKEN_WHERE}
        ORDER BY titles.id,
          s.last_checked_at DESC NULLS LAST, s.created_at DESC
      ) one_per_title
      ORDER BY last_checked_at DESC NULLS LAST, updated_at DESC
      LIMIT 20`), { rows: [] }),
    safe(q(`SELECT j.id,j.step,j.progress_pct,j.attempt,
        j.queue_position,j.emergency,j.error,j.provider,
        j.created_at,j.updated_at,t.title,t.sx_id,
        e.season,e.episode
      FROM processing_jobs j JOIN titles t ON t.id=j.title_id
      LEFT JOIN episodes e ON e.id=j.episode_id
      WHERE j.step NOT IN ('done','failed','cancelled')
      ORDER BY j.emergency DESC,j.queue_position,j.created_at
      LIMIT 50`), { rows: [] }),
    safe(q(`SELECT j.id,j.step,j.progress_pct,j.attempt,
        j.queue_position,j.emergency,j.error,j.provider,
        j.created_at,j.updated_at,t.title,t.sx_id,
        e.season,e.episode
      FROM processing_jobs j JOIN titles t ON t.id=j.title_id
      LEFT JOIN episodes e ON e.id=j.episode_id
      ORDER BY j.updated_at DESC LIMIT 50`), { rows: [] }),
    safe(q(`SELECT destination,provider,status,stage,
        count(*)::int AS n
      FROM uploads GROUP BY destination,provider,status,stage
      ORDER BY destination,status`), { rows: [] }),
    safe(q(`SELECT u.id,u.file_name,u.file_size,u.destination,
        u.provider,u.status,u.stage,u.progress_pct,
        u.download_progress_pct,u.encoding_progress_pct,
        u.created_at,u.updated_at,t.title,t.sx_id
      FROM uploads u LEFT JOIN titles t ON t.id=u.title_id
      WHERE u.status IN ('pending','uploading')
      ORDER BY u.created_at LIMIT 50`), { rows: [] }),
    safe(q(`SELECT
        (SELECT count(*) FROM views
          WHERE created_at > now() - interval '7 days')::int
          AS views_7d,
        (SELECT count(*) FROM views)::int AS views_total,
        (SELECT count(*) FROM download_links)::int
          AS download_links,
        (SELECT count(*) FROM sources
          WHERE status IN ('ready','unchecked')
            AND url IS NOT NULL AND btrim(url) <> '')::int
          AS playable_sources`), { rows: [{}] }),
    safe(q(`SELECT id,category,action,detail,created_at
      FROM audit_log
      WHERE action ILIKE ANY(ARRAY['%provider%','%processing%',
          '%upload%','%bunny%','%source%','%download%',
          '%backup%','%media%','%orphan%'])
         OR detail ILIKE ANY(ARRAY['%bunny%','%r2%'])
      ORDER BY created_at DESC LIMIT 50`), { rows: [] }),
    safe(getSetting('broken_check', {}), { value: {} }),
    loadEmbedAllowlist(),
  ]);
  const hosts = embedHosts.rows.map((r) => ({ ...r,
    allowed: allowlist.hosts.has(r.host),
    // Blocked at public playback only once exact-host
    // enforcement is configured (see embedAllowlist rollout).
    blocked_at_play: allowlist.configured
      && !allowlist.hosts.has(r.host) }));
  const brokenCheck = (() => {
    const v = brokenSetting.value || {};
    const repeat = String(v.repeat || 'daily').toLowerCase();
    const hours = repeat === 'hourly' ? 1
      : repeat === 'weekly' ? 168 : 24;
    const last = v.last_check || null;
    return { last, repeat, auto_check: v.auto_check === true,
      next: last ? new Date(new Date(last).getTime()
        + hours * 3600000).toISOString() : null };
  })();
  const brokenTitlesTotal = await safe(q(
    `SELECT count(*)::int AS n FROM titles WHERE ${BROKEN_WHERE}`),
    { rows: [{ n: null }] });
  return {
    // Same number as Library > Broken and Dashboard.
    broken_titles_total: brokenTitlesTotal.rows[0].n,
    broken: brokenTitlesTotal.rows[0].n,
    source_counts: sourceCounts.rows,
    embed_hosts: hosts,
    broken_sources: brokenSources.rows,
    queue: jobsActive.rows,
    jobs: jobsRecent.rows,
    upload_counts: uploadCounts.rows,
    uploads_active: uploadsActive.rows,
    delivery: { ...(delivery.rows[0] || {}),
      broken_check: brokenCheck },
    logs: logs.rows,
    embed_allowlist: {
      configured: allowlist.configured,
      hosts: allowlist.list,
      sandbox: EMBED_SANDBOX,
      catalog_hosts: hosts.length,
      blocked_hosts: hosts.filter((h) => h.blocked_at_play).length,
      blocked_sources: hosts.filter((h) => h.blocked_at_play)
        .reduce((sum, h) => sum + (h.sources || 0), 0),
      http_embed_sources: hosts
        .reduce((sum, h) => sum + (h.http_sources || 0), 0),
      note: allowlist.configured
        ? 'Exact-host enforcement is ON: embed sources save and play only from the allowlisted hosts below.'
        : 'No Embed provider host is configured yet, so exact-host enforcement is not on. Add an Embed provider in Sources — its template host becomes allowlisted and enforcement turns on. Https/public/non-StreamX host rules already apply to every embed save.',
    },
  };
}

/* ----------------------------------------------------------- media providers */
router.get('/v1/admin/media-providers', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res, { download: null });
  const { rows } = await q(
    `SELECT p.id,p.name,p.type,p.template_url,p.base_url,p.config,p.plays_first,
       p.status,p.last_checked_at,p.created_at,p.updated_at,
       (p.secret_encrypted IS NOT NULL) AS has_secret,
       (SELECT count(DISTINCT title_id) FROM sources s WHERE s.provider_id=p.id)::int AS titles_live,
       (SELECT count(*) FROM sources s WHERE s.provider_id=p.id)::int AS sources_total,
       (SELECT count(*) FROM sources s WHERE s.provider_id=p.id
          AND s.last_checked_at IS NOT NULL)::int AS sources_checked,
       (SELECT count(*) FROM sources s WHERE s.provider_id=p.id AND s.status='broken')::int AS broken_sources,
       (SELECT count(DISTINCT titles.id) FROM titles
          JOIN sources s ON s.title_id=titles.id
          WHERE s.provider_id=p.id AND ${BROKEN_WHERE})::int AS broken
     FROM media_providers p ORDER BY p.plays_first DESC, p.created_at`);
  const download = (await getSetting('download', { enabled: false, website: false, gate: 'everyone' })).value;
  const orphans = await q(
    `SELECT count(*)::int AS n FROM uploads
     WHERE status='uploaded' AND title_id IS NULL`).catch(() => ({ rows: [{ n: 0 }] }));
  const typeBack = { direct_hls: 'hls', upload_storage: 'upload' };
  const keyRows = await q(
    `SELECT provider,status FROM api_keys
     WHERE provider IN ('bunny','r2','cloudflare-stream',
       'cloudflare_stream','mux','oracle')`)
    .catch(() => ({ rows: [] }));
  // Best status across unlimited instances: ready wins.
  const keyStatus = {};
  for (const r of keyRows.rows) {
    const key = r.provider.replace('_', '-');
    if (keyStatus[key] !== 'ready') keyStatus[key] = r.status;
  }
  // Real title/video counts per storage provider (sources + uploads),
  // so a Bunny card shows how many titles actually live there.
  const storageCounts = {};
  for (const [name, storage] of [['bunny', 'bunny'], ['r2', 'r2_oracle']]) {
    const c = (await q(
      `SELECT (SELECT count(DISTINCT title_id) FROM sources
                WHERE storage=$1)::int AS titles,
              (SELECT count(*) FROM sources WHERE storage=$1)::int AS videos,
              (SELECT count(*) FROM uploads
                WHERE destination=$1 AND status='uploading')::int AS processing,
              (SELECT count(*) FROM sources
                WHERE storage=$1 AND status='broken')::int
                AS broken_sources,
              (SELECT count(DISTINCT titles.id) FROM titles
                JOIN sources s ON s.title_id=titles.id
                WHERE s.storage=$1 AND ${BROKEN_WHERE})::int
                AS broken`,
      [storage]).catch(() => ({ rows: [{}] }))).rows[0];
    storageCounts[name] = { titles: c.titles ?? 0,
      titles_count: c.titles ?? 0, videos: c.videos ?? 0,
      processing: c.processing ?? 0, broken: c.broken ?? 0,
      broken_titles: c.broken ?? 0,
      broken_sources: c.broken_sources ?? 0 };
  }
  const storageStatus = (name) => keyStatus[name]
    ? { status: keyStatus[name], connected: keyStatus[name] === 'ready',
        used: null, quota: null, pct: null,
        videos: storageCounts[name]?.videos ?? null,
        titles: storageCounts[name]?.titles ?? null,
        titles_count: storageCounts[name]?.titles_count ?? null,
        processing: storageCounts[name]?.processing ?? null,
        broken: storageCounts[name]?.broken ?? null,
        broken_titles: storageCounts[name]?.broken ?? null,
        broken_sources: storageCounts[name]?.broken_sources ?? null }
    : (storageCounts[name]
        ? { status: 'not_connected', connected: false, used: null,
            quota: null, pct: null, ...storageCounts[name] }
        : null);
  // Add Content truth (owner v1.0.30): every Embed provider
  // added in Media Server shows here as an embed choice, and
  // every upload destination shows — Bunny / R2 / Oracle from
  // API Keys plus any new server added as an upload provider.
  // Status is the saved key/provider truth, never invented.
  const embedProviders = rows
    .filter((p) => p.type === 'embed'
      || p.config?.provider_kind === 'embed')
    .map((p) => ({ id: p.id, name: p.name, label: p.name,
      type: 'embed', kind: 'embed', status: p.status,
      template_url: p.template_url, template: p.template_url,
      base_url: p.base_url, plays_first: p.plays_first }));
  const destinations = [
    { id: 'bunny', kind: 'bunny', destination: 'bunny',
      label: 'Bunny Stream',
      status: storageStatus('bunny')?.status || 'not_connected',
      connected: storageStatus('bunny')?.connected === true },
    { id: 'r2', kind: 'r2', destination: 'r2_oracle',
      label: 'Cloudflare R2',
      status: storageStatus('r2')?.status || 'not_connected',
      connected: storageStatus('r2')?.connected === true },
    { id: 'oracle', kind: 'oracle', destination: 'r2_oracle',
      label: 'Oracle Worker + R2',
      status: storageStatus('oracle')?.status || 'not_connected',
      connected: storageStatus('oracle')?.connected === true },
    ...rows.filter((p) => p.type === 'upload_storage')
      .map((p) => ({ id: p.id,
        kind: p.config?.provider_kind || 'upload_storage',
        destination: p.config?.provider_kind === 'bunny'
          ? 'bunny' : 'r2_oracle',
        label: p.name, name: p.name, status: p.status,
        connected: p.status === 'ready' })),
  ];
  const brokenTotal = (await q(
    `SELECT count(*)::int AS n FROM titles WHERE ${BROKEN_WHERE}`)
    .catch(() => ({ rows: [{ n: null }] }))).rows[0].n;
  res.json({ connected: true,
    // One broken truth (titles), same as Library + Dashboard.
    broken_count: brokenTotal,
    broken_titles: brokenTotal,
    broken: brokenTotal,
    counts: { broken: brokenTotal },
    embed_providers: embedProviders,
    embedProviders,
    destinations,
    upload_destinations: destinations,
    items: rows.map((p) => ({ ...maskProviderRow(p),
      type: p.config?.provider_kind || typeBack[p.type] || p.type,
      template: p.template_url, baseUrl: p.base_url,
      titles: p.titles_live, titles_count: p.titles_live,
      titles_live: p.titles_live, broken: p.broken,
      broken_titles: p.broken, broken_sources: p.broken_sources,
      playsFirst: p.plays_first,
      sources_total: p.sources_total, sources_checked: p.sources_checked,
      // Health truth: Healthy requires a real check. A
      // provider never checked (status unchecked / no source
      // ever probed) is "Not checked yet" with no score —
      // never Healthy just because nothing is marked broken
      // yet (that was the contradiction). Score = share of
      // CHECKED sources not broken.
      ...(() => {
        if (!p.sources_total && !p.titles_live)
          return { health: 'No titles yet', score: null,
            health_note: 'No titles use this provider yet' };
        const checked = p.sources_checked || 0;
        if (!checked && p.status !== 'ready')
          return { health: 'Not checked yet', score: null,
            health_note: 'Provider has not been checked yet \u2014 save it again or run the broken-source check' };
        if (p.broken_sources > 0) {
          const denom = Math.max(checked, p.broken_sources);
          const score = Math.round(
            ((denom - p.broken_sources) / denom) * 100);
          return { score,
            health: score >= 80 ? 'Slow' : 'Weak',
            health_note: `${p.broken_sources} broken source(s) of ${denom} checked` };
        }
        if (!checked)
          return { health: 'Not checked yet', score: null,
            health_note: 'No source has been probed yet \u2014 run the broken-source check' };
        return { health: 'Healthy', score: 100,
          health_note: `${checked} source(s) checked, none broken` };
      })() })),
    // Download backend is OFF for now (owner v1.0.30): the
    // saved setting cannot turn it back on from here.
    download: { website: false, enabled: false, disabled: true,
      gate: 'everyone', who: 'everyone',
      note: 'Download is off for now' },
    storage: { bunny: storageStatus('bunny'), r2: storageStatus('r2'),
      'cloudflare-stream': storageStatus('cloudflare-stream'),
      cloudflare_stream: storageStatus('cloudflare-stream'),
      mux: storageStatus('mux'), oracle: storageStatus('oracle') },
    orphans: [],
    orphaned_files: { count: orphans.rows[0].n,
      note: 'R2 orphan scan needs R2 keys connected' },
    // Media Server tabs aggregates only when asked (?tabs=1) —
    // Add Content loads this resource for provider buttons and
    // must not pay for queue/jobs/logs queries.
    ...(req.query.tabs === '1'
      ? { media: await mediaTabsData() } : {}) });
}));
const PROVIDER_TYPE = { embed: 'embed', hls: 'direct_hls', direct_hls: 'direct_hls',
  api: 'api', upload: 'upload_storage', upload_storage: 'upload_storage',
  oracle_r2: 'upload_storage', bunny: 'upload_storage' };
function providerFields(b) {
  const { action, id, type, name, secret, key, config, ...rest } = b;
  const cfg = cleanConfig(config);
  for (const k of ['movieTemplate', 'episodeTemplate', 'path', 'format', 'authType',
      'endpoint', 'bucket', 'cdn', 'libraryId', 'cdnHostname', 'accountId',
      'publicUrl', 'backupBucket', 'workerUrl', 'region', 'authHeader'])
    if (rest[k] !== undefined && rest[k] !== '')
      cfg[k] = capStr(rest[k], 2048);
  if (['bunny', 'oracle_r2'].includes(String(type || '').toLowerCase()))
    cfg.provider_kind = String(type).toLowerCase();
  // All secret fields (key/secret/read-only/webhook/worker token) are
  // encrypted together — never stored in plain config.
  const secrets = {};
  for (const [k, v] of [['key', key], ['secret', secret],
      ['apiKey', rest.apiKey], ['readOnlyApiKey', rest.readOnlyApiKey],
      ['webhookSecret', rest.webhookSecret], ['workerToken', rest.workerToken],
      ['accessKey', rest.accessKey]])
    if (v) secrets[k] = String(v);
  const template = capStr(b.template_url || b.movieTemplate
    || b.template, 2048);
  const base = capStr(b.base_url || b.baseUrl, 2048);
  return { name: capStr(name, 120),
    type: PROVIDER_TYPE[String(type || '').toLowerCase()] || null,
    template_url: template && /^https?:\/\//i.test(template)
      ? template : null,
    base_url: base && isHttpUrl(base) ? base : null, config: cfg,
    secret_encrypted: Object.keys(secrets).length
      ? encryptValue(JSON.stringify(secrets)) : null,
    plays_first: !!(b.plays_first ?? b.playsFirst) };
}
// An Embed provider's template/base host becomes an allowlisted
// embed host, so it must itself be a safe embed host: https,
// public, no credentials/port, never a StreamX host. Without
// this, saving a provider could allowlist our own host and
// defeat the iframe sandbox. Returns a reason or null.
function embedProviderError(f) {
  if (f.type !== 'embed') return null;
  const cfg = f.config || {};
  const values = [f.template_url, f.base_url, cfg.movieTemplate,
    cfg.episodeTemplate, cfg.template].filter(Boolean);
  if (!values.length)
    return 'Embed provider needs a movie and/or episode template — its exact host becomes the allowlisted embed host';
  for (const value of values) {
    const filled = String(value).replace(/\{[^{}]*\}/g, '1');
    const out = validateEmbedUrl(filled,
      { configured: false, hosts: new Set() });
    if (!out.ok) return out.reason;
  }
  return null;
}
// Real save-time probe (was "auto-check is not wired"): HEAD the
// base URL, else the template with sample IDs filled. Any answer
// under 400 = Ready; 404/410 = Failed (wrong base/template);
// 401/403/5xx/no answer = Saved with the reason, never fake Ready.
async function checkMediaProvider(f) {
  const sample = String(f.template_url || '')
    .replace(/\{(tmdb|tmdb_id|id)\}/gi, '550')
    .replace(/\{(imdb|imdb_id)\}/gi, 'tt0137523')
    .replace(/\{(season|s)\}/gi, '1')
    .replace(/\{(episode|e)\}/gi, '1');
  const url = f.base_url || (/^https?:\/\//i.test(sample) ? sample : '');
  if (!url || !isPublicHttpUrl(url))
    return { status: 'unchecked',
      note: 'Saved. Add a Base URL or a full template URL so StreamX can auto-check this provider — not claimed Ready.' };
  let r;
  try {
    r = await fetch(url, { method: 'HEAD',
      signal: AbortSignal.timeout(8000) });
    if (r.status === 405)
      r = await fetch(url, { method: 'GET',
        signal: AbortSignal.timeout(8000) });
  } catch (err) {
    return { status: 'unchecked',
      note: `Saved, but the provider did not answer (${err.message}) — not claimed Ready. Save again to re-check.` };
  }
  if (r.ok || (r.status >= 300 && r.status < 400))
    return { status: 'ready',
      note: `Provider answered HTTP ${r.status} at ${new URL(url).host}` };
  if (r.status === 404 || r.status === 410)
    return { status: 'failed',
      note: `Provider answered HTTP ${r.status} — check the Base URL / template and save again` };
  return { status: 'unchecked',
    note: `Provider answered HTTP ${r.status} — reachability could not be confirmed (bot protection is common for embed hosts), not claimed Ready` };
}
router.post('/v1/admin/media-providers', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.action === 'download-settings') {
    // Download backend OFF for now (owner v1.0.30): honest
    // disabled answer, nothing saved as enabled.
    return res.status(501).json({ ok: false, connected: true,
      code: 'download_disabled',
      error: 'Download is off for now — it will be turned on later',
      download: { enabled: false, website: false,
        disabled: true } });
  }
  if (b.action === 'delete-orphan') {
    // Real signed R2 DELETE of the orphan object; the uploads
    // row (when given) goes only after R2 confirms.
    const { providerInstance } =
      require('../../services/media/providerInstances');
    const inst = await providerInstance('r2').catch(() => null);
    if (!inst || inst.status !== 'ready')
      return res.status(501).json({
        error: 'R2 is not connected/Ready — connect R2 in API Keys first; no file was deleted',
        code: 'not_connected' });
    const { deleteR2Object } = require('../../services/media/r2Backup');
    const out = await deleteR2Object(inst.fields, b.path || b.key || b.url);
    if (!out.deleted)
      return res.status(502).json({ ok: false, error: out.note,
        code: out.status, result: out });
    if (b.id && /^[0-9a-f-]{36}$/i.test(String(b.id)))
      await q('DELETE FROM uploads WHERE id=$1', [b.id]).catch(() => {});
    await audit(req, 'settings', 'R2 orphan deleted', out.key);
    return res.json({ ok: true, connected: true, deleted: true,
      result: out });
  }
  if (b.action === 'delete' || b.action === 'remove') {
    if (!b.id || !isUuid(b.id)) return bad(res, 'id is required');
    const used = await q(
      'SELECT count(DISTINCT title_id)::int AS n FROM sources WHERE provider_id=$1',
      [b.id]);
    if (used.rows[0].n > 0 && !b.force)
      return res.status(409).json({
        error: `This provider is used by ${used.rows[0].n} title(s). Remove anyway? Their source link stays, provider link is cleared.`,
        code: 'provider_in_use', titles: used.rows[0].n });
    await q('UPDATE sources SET provider_id=NULL WHERE provider_id=$1', [b.id]);
    const { rows } = await q(
      'DELETE FROM media_providers WHERE id=$1 RETURNING name', [b.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Provider not found' });
    await audit(req, 'settings', 'Media provider removed', rows[0].name);
    return res.json({ ok: true, connected: true, removed: rows[0].name,
      titles_unlinked: used.rows[0].n });
  }
  if (b.action && !['create', 'update'].includes(b.action))
    return bad(res, `Unknown media-providers action: ${b.action}`);
  const f = providerFields(b);
  if (!f.name || !f.type)
    return bad(res, 'name and a valid type (embed, hls, api, upload) are required');
  if (b.action === 'update') {
    if (!b.id || !isUuid(b.id)) return bad(res, 'id is required');
    const existing = await q(
      'SELECT config,template_url,base_url FROM media_providers WHERE id=$1',
      [b.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: 'Provider not found' });
    f.config = { ...cleanConfig(existing.rows[0].config), ...f.config };
    // An edit that sends no template keeps the saved one (the
    // form's blank secret/template fields must not wipe it).
    if (!f.template_url) f.template_url = existing.rows[0].template_url;
    if (!f.base_url) f.base_url = existing.rows[0].base_url;
    const embedError = embedProviderError(f);
    if (embedError) return bad(res, embedError);
    const check = await checkMediaProvider(f);
    const { rows } = await q(
      `UPDATE media_providers SET name=$1,type=$2,template_url=$3,base_url=$4,
         config=$5,plays_first=$6,
         secret_encrypted=COALESCE($7,secret_encrypted),
         status=$9,last_checked_at=now()
       WHERE id=$8
       RETURNING id,name,type,template_url,base_url,config,plays_first,status,last_checked_at`,
      [f.name, f.type, f.template_url, f.base_url, JSON.stringify(f.config),
       f.plays_first, f.secret_encrypted, b.id, check.status]);
    if (!rows[0]) return res.status(404).json({ error: 'Provider not found' });
    await audit(req, 'settings', 'Media provider updated', f.name);
    return res.json({ ok: true, connected: true,
      item: maskProviderRow(rows[0]), check });
  }
  const embedError = embedProviderError(f);
  if (embedError) return bad(res, embedError);
  const check = await checkMediaProvider(f);
  const { rows } = await q(
    `INSERT INTO media_providers (name,type,template_url,base_url,config,secret_encrypted,plays_first,status,last_checked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
     RETURNING id,name,type,template_url,base_url,config,plays_first,status,last_checked_at`,
    [f.name, f.type, f.template_url, f.base_url, JSON.stringify(f.config),
     f.secret_encrypted, f.plays_first, check.status]);
  await audit(req, 'settings', 'Media provider added', f.name);
  res.status(201).json({ ok: true, connected: true, item: maskProviderRow(rows[0]), check });
}));
router.put('/v1/admin/media-providers/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid provider id');
  const b = req.body || {};
  const f = providerFields({ ...b,
    type: b.type || 'embed', name: b.name || 'x' });
  const secret = b.secret ? encryptValue(String(b.secret).slice(0, 4096)) : null;
  // Same embed-host guard as create/update: the resulting
  // provider (sent fields over the stored row) must not
  // allowlist an unsafe embed host.
  const current = (await q(
    'SELECT type,template_url,base_url,config FROM media_providers WHERE id=$1',
    [req.params.id])).rows[0];
  if (!current) return res.status(404).json({ error: 'Provider not found' });
  const embedError = embedProviderError({
    type: b.type !== undefined ? f.type : current.type,
    template_url: b.template_url !== undefined
      ? f.template_url : current.template_url,
    base_url: b.base_url !== undefined ? f.base_url : current.base_url,
    config: b.config ? cleanConfig(b.config) : current.config });
  if (embedError) return bad(res, embedError);
  const { rows } = await q(
    `UPDATE media_providers SET name=COALESCE($1,name), type=COALESCE($2,type),
       template_url=COALESCE($3,template_url), base_url=COALESCE($4,base_url),
       config=COALESCE($5,config), plays_first=COALESCE($6,plays_first),
       secret_encrypted=COALESCE($7,secret_encrypted)
     WHERE id=$8 RETURNING id,name,type,template_url,base_url,config,plays_first,status`,
    [b.name !== undefined ? f.name : null,
     b.type !== undefined ? f.type : null,
     b.template_url !== undefined ? f.template_url : null,
     b.base_url !== undefined ? f.base_url : null,
     b.config ? JSON.stringify(cleanConfig(b.config)) : null,
     b.plays_first !== undefined ? !!b.plays_first : null, secret,
     req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Provider not found' });
  await audit(req, 'settings', 'Media provider updated', rows[0].name);
  res.json({ connected: true, item: maskProviderRow(rows[0]) });
}));
router.delete('/v1/admin/media-providers/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid provider id');
  const { rows } = await q('DELETE FROM media_providers WHERE id=$1 RETURNING name',
    [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Provider not found' });
  await audit(req, 'settings', 'Media provider deleted', rows[0].name);
  res.json({ ok: true });
}));
// Download settings endpoint stays, honestly disabled.
router.get('/v1/admin/download-settings', wrap(async (req, res) => {
  res.json({ connected: hasDb(), source: 'disabled',
    settings: { enabled: false, website: false, disabled: true,
      gate: 'everyone' },
    download: { enabled: false, website: false, disabled: true } });
}));
router.put('/v1/admin/download-settings', requireDb,
  wrap(async (req, res) => res.status(501).json({
    ok: false, connected: true, code: 'download_disabled',
    error: 'Download is off for now — it will be turned on later',
    settings: { enabled: false, website: false, disabled: true } })));
// Broken-source auto-check schedule (Library card)
settingsSection(router, '/v1/admin/broken-check', 'broken_check',
  { repeat: 'daily', date: null, time: null, auto_check: false, last_check: null },
  'content');
router.post('/v1/admin/broken-check/run', requireDb, wrap(async (req, res) => {
  // One fast batch (services/media/brokenCheck): settled
  // embed/remote sources only, HEAD->GET fallback, timeout =
  // unknown. Same truth as Library check-now + automatic run.
  const { broken, okCount, unknown, checked, setting } =
    await runBrokenCheckBatch(50);
  await audit(req, 'content', 'Broken-source check run',
    `${okCount} ok, ${broken} broken`);
  const hours = setting.repeat === 'hourly' ? 1
    : setting.repeat === 'weekly' ? 168 : 24;
  res.json({ connected: true, checked, ok: okCount,
    okCount, broken, unknown,
    brokenCheck: { last: setting.last_check,
      next: new Date(new Date(setting.last_check).getTime()
        + hours * 3600000).toISOString(),
      repeat: setting.repeat || 'daily',
      auto_check: setting.auto_check === true } });
}));

module.exports = router;
