'use strict';
// Admin system + backup.
const express = require('express');
const { hasDb, q, dbStatus } = require('../../repositories/db');
const { wrap, bad, noStore } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, putSetting, mergeSetting } = require('../../repositories/settings');
const { uploadBackupToR2, downloadBackupFromR2, r2Config } =
  require('../../services/media/r2Backup');
const { oracleStatus } = require('../../services/media/oracleStatus');
const { domainStatus } = require('../../config/domainStatus');
const { providerInstance } =
  require('../../services/media/providerInstances');
const { backupDump, parseBackupInput, validateBackup, restoreBackup } =
  require('../../services/backup');
const { isUuid } = require('../../utils/validation');

// First ready R2 instance (unlimited instances per provider).
async function r2Fields() {
  const inst = await providerInstance('r2').catch(() => null);
  if (!inst) return { id: null, fields: null,
    status: 'not_connected',
    label: null, check_note: null, last_checked_at: null };
  return { id: inst.id, fields: inst.fields, status: inst.status,
    label: inst.label, check_note: inst.check_note || null,
    last_checked_at: inst.last_checked_at || null };
}
// ONE R2 truth for the Backup page, the services list and the
// backup action itself: connected only when the saved instance
// verified Ready AND its fields form a usable bucket config.
// Destination, label, reason and the upload decision all read
// this — they can never contradict each other again.
async function r2Truth() {
  let r2 = await r2Fields().catch(() => ({ fields: null,
    status: 'not_connected', label: null }));
  // Saved as Ready but the fields no longer form a usable config
  // (missing bucket / unreadable after encryption-key rotation):
  // run the real check once and persist its verdict, so the
  // API Keys card and this page stop contradicting each other.
  if (r2.status === 'ready' && !r2Config(r2.fields) && r2.id) {
    try {
      await require('../../services/media/providerRecheck')
        .recheckInstanceById(r2.id);
      r2 = await r2Fields();
    } catch { /* reason below stays honest */ }
  }
  const ready = r2.status === 'ready' && !!r2Config(r2.fields);
  const reason = ready ? null
    : r2.status === 'not_connected'
      ? 'R2 not connected — add R2 keys in API Keys'
      : r2.status === 'ready'
        ? 'R2 is saved as Ready but its bucket fields are missing or unreadable — open API Keys > Cloudflare R2 and save again before backups can go to R2'
        : `R2 is ${r2.status}${r2.check_note ? ` — ${r2.check_note}` : ''} — re-check it in API Keys before backups can go to R2`;
  return { ...r2, ready, reason,
    destination: ready ? 'r2' : 'not_connected',
    destination_label: ready ? 'Private R2'
      : 'Not connected — downloadable JSON only' };
}
// Retention: keep the newest N copies (owner setting,
// default 4 — "retention keeps 4"). Older copy rows are
// removed and their R2 objects deleted when R2 is ready;
// a failed object delete is reported, never silent.
async function pruneBackups(keepCopies, truth) {
  const keep = Math.min(20, Math.max(1,
    parseInt(keepCopies) || 4));
  const { rows: old } = await q(
    `SELECT id,object_key FROM backups
     ORDER BY created_at DESC, id DESC OFFSET $1`, [keep])
    .catch(() => ({ rows: [] }));
  let pruned = 0; const errors = [];
  for (const copy of old) {
    if (copy.object_key && truth?.ready) {
      const { deleteR2Object } =
        require('../../services/media/r2Backup');
      const out = await deleteR2Object(truth.fields,
        copy.object_key).catch((e) => ({ deleted: false,
          note: e.message }));
      if (!out.deleted)
        errors.push(`R2 object ${copy.object_key} not deleted: ${out.note || out.status || 'unknown'}`);
    }
    const gone = await q('DELETE FROM backups WHERE id=$1',
      [copy.id]).catch(() => ({ rowCount: 0 }));
    pruned += gone.rowCount || 0;
  }
  const total = (await q('SELECT count(*)::int AS n FROM backups')
    .catch(() => ({ rows: [{ n: null }] }))).rows[0].n;
  return { keep_copies: keep, pruned, copies_count: total,
    errors };
}

async function createBackup(req) {
  const truth = await r2Truth();
  const dump = await backupDump();
  // Counts from the dump itself — the copy row, the response
  // and the file always agree (no pre-dump race).
  const counts = { rows: [{ titles: dump.counts.titles ?? 0 }] };
  const body = JSON.stringify(dump, null, 2);
  const key = `backups/streamx-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  // Upload only to a verified-Ready bucket: an unchecked/failed
  // credential must not produce an "uploaded_r2" copy while the
  // Backup page says R2 is not connected.
  const up = truth.ready
    ? await uploadBackupToR2(truth.fields, key, body)
    : { uploaded: false, status: 'not_connected',
        note: `${truth.reason} — download the JSON copy now` };
  const { rows } = await q(
    `INSERT INTO backups (status,storage,object_key,titles_count,size_bytes,note)
     VALUES ('created',$1,$2,$3,$4,$5) RETURNING *`,
    [up.status, up.uploaded ? key : null, counts.rows[0].titles,
     Buffer.byteLength(body), up.note]);
  await audit(req, 'settings', 'Backup created', up.status);
  const backupSetting = (await getSetting('backup',
    { keep_copies: 4 })).value;
  const retention = await pruneBackups(
    backupSetting.keep_copies ?? 4, truth)
    .catch((e) => ({ keep_copies: 4, pruned: 0,
      copies_count: null, errors: [e.message] }));
  return { retention, copies_count: retention.copies_count,
    keep_copies: retention.keep_copies,
    item: { ...rows[0],
      destination: up.uploaded ? 'r2' : 'downloadable_json',
      storage_label: up.uploaded ? 'Private R2'
        : up.status === 'r2_upload_failed'
          ? 'R2 upload failed — downloadable JSON'
          : truth.ready
            ? 'Downloadable JSON (this copy was not uploaded to R2)'
            : 'Downloadable JSON (R2 not connected)' },
    r2: { ...up, connected: truth.ready, status: up.status,
      r2_status: truth.status, reason: truth.reason },
    backup_destination: truth.destination,
    backup_destination_label: truth.destination_label,
    r2_connected: truth.ready, r2_status: truth.status,
    counts: dump.counts };
}
function sendBackupFile(res, body, id) {
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `streamx-backup-${stamp}${id ? '-' + String(id).slice(0, 8) : ''}.json`;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
}
// Restore-test: validate an uploaded backup JSON (or, with no body,
// validate a fresh export of the current DB). Writes nothing except
// the last_restore_test timestamp when the file is valid.
async function runRestoreTest(req, res, body) {
  const uploaded = parseBackupInput(body);
  const dump = uploaded && uploaded.tables ? uploaded : await backupDump();
  const result = validateBackup(dump);
  if (result.valid) {
    const setting = (await getSetting('backup', {})).value;
    await putSetting('backup',
      { ...setting, last_restore_test: new Date().toISOString() });
    await audit(req, 'settings', 'Restore test run',
      `${result.total_rows} rows validated`);
  }
  return res.status(result.valid ? 200 : 400).json({
    ok: result.valid, connected: true, valid: result.valid,
    source: uploaded && uploaded.tables ? 'uploaded' : 'current_export',
    counts: result.counts, total_rows: result.total_rows,
    errors: result.errors, warnings: result.warnings,
    exported_at: result.exported_at,
    note: result.valid
      ? 'Backup file is readable and restorable (secrets are never in a backup; restore merges by ID and never deletes newer rows)'
      : 'Backup file failed validation — nothing was changed' });
}
// Real restore: confirm required, pre-restore snapshot first, then
// one transaction (any error = full rollback, nothing half-restored).
async function runRestore(req, res, dump, sourceLabel) {
  const check = validateBackup(dump);
  if (!check.valid)
    return res.status(400).json({ error:
      `Backup is not restorable: ${check.errors.join('; ')}`,
      code: 'invalid_backup', warnings: check.warnings });
  const snapshot = await createBackup(req);
  const out = await restoreBackup(dump);
  await q(`UPDATE backups SET status='restored' WHERE id=$1`,
    [snapshot.item.id]).catch(() => {});
  await audit(req, 'settings', 'Backup restored',
    `${sourceLabel}: ${out.total_restored} rows`);
  return res.json({ ok: true, connected: true,
    restored: out.restored, total_restored: out.total_restored,
    skipped: out.skipped, warnings: check.warnings,
    pre_restore_snapshot: snapshot.item.id,
    note: 'Merge-restore done: rows upserted by ID in one transaction (natural-key matches remapped, bad rows named in skipped); newer rows not in the file were kept; API keys/secrets were not touched' });
}
const confirmOk = (b) => b && (b.confirm === true
  || b.confirm === 'RESTORE' || b.confirmed === true);

const router = express.Router();

/* ------------------------------------------------------------ system/backup */
router.get('/v1/admin/system', wrap(async (req, res) => {
  noStore(res);
  // Stale unchecked Sentry/R2 rows get a real check before this
  // page reads their status (same heal as API Keys).
  if (hasDb())
    await require('../../services/media/providerRecheck')
      .healProviderInstances().catch(() => null);
  const backupSetting = await getSetting('backup',
    { interval_days: 7, keep_copies: 4, last_restore_test: null });
  let copies = [], activity = [], copiesTotal = 0,
    activityTotal = 0;
  // Activity limit: ?activity_limit= (clamped 1-100, default
  // 30) — the page can ask for more history without a rebuild.
  const activityLimit = Math.min(100, Math.max(1,
    parseInt(req.query.activity_limit
      ?? req.query.activityLimit) || 30));
  const db = await dbStatus();
  if (hasDb()) {
    // Retention enforce on read too: "keeps 4" must mean the
    // list/count really hold 4, even when copies piled up
    // before the setting was lowered (was: prune only ran on
    // create, so 6 copies showed under a keep-4 setting).
    const truth0 = await r2Truth().catch(() => null);
    await pruneBackups(
      backupSetting.value.keep_copies ?? 4, truth0)
      .catch(() => null);
    const [c, ct, a, at] = await Promise.all([
      q(`SELECT * FROM backups
         ORDER BY created_at DESC, id DESC LIMIT $1`,
        [Math.min(20, Math.max(1,
          parseInt(backupSetting.value.keep_copies) || 4))]),
      q('SELECT count(*)::int AS n FROM backups'),
      q(`SELECT action, category, created_at
         FROM audit_log ORDER BY created_at DESC LIMIT $1`,
        [activityLimit]),
      q('SELECT count(*)::int AS n FROM audit_log'),
    ]);
    copies = c.rows; copiesTotal = ct.rows[0].n;
    activity = a.rows; activityTotal = at.rows[0].n;
  }
  const oracle = hasDb() ? await oracleStatus()
    : { status: 'not_connected', connected: false, running: 0, queued: 0, failed: 0 };
  const domain = domainStatus();
  const r2 = hasDb() ? await r2Truth()
    : { fields: null, status: 'not_connected', ready: false,
        reason: 'R2 not connected — add R2 keys in API Keys',
        destination: 'not_connected',
        destination_label: 'Not connected — downloadable JSON only' };
  const r2Ready = r2.ready;
  const r2Reason = r2.reason;
  const sentry = hasDb()
    ? await require('../../services/media/providerInstances')
        .providerInstance('sentry').catch(() => null)
    : null;
  // Per-copy label is that copy's history; the CURRENT R2 state
  // is r2_connected/backup_destination above (same r2Truth).
  // An old JSON-only copy must not claim "R2 not connected"
  // after R2 has since verified Ready.
  const copyLabel = (c) => (['uploaded_r2', 'private_r2'].includes(c.storage)
    ? 'Private R2'
    : c.storage === 'r2_upload_failed'
      ? 'R2 upload failed — downloadable JSON'
      : r2Ready
        ? 'Downloadable JSON (this copy was not uploaded to R2)'
        : 'Downloadable JSON (R2 not connected)');
  res.json({ connected: hasDb(), backup: backupSetting.value,
    backupDestination: r2.destination,
    backup_destination: r2.destination,
    backup_destination_label: r2.destination_label,
    r2_status: r2.status, r2_connected: !!r2Ready,
    r2_reason: r2Reason, r2_label: r2.label || null,
    r2_check_note: r2.check_note || null,
    r2_last_checked_at: r2.last_checked_at || null,
    sentry_status: sentry ? sentry.status : 'not_connected',
    sentry_connected: sentry?.status === 'ready',
    // Actual copy count — never "Latest 4" when only 1 copy exists.
    copies_count: copiesTotal, copiesCount: copiesTotal,
    copies_label: copiesTotal === 0 ? 'No copies yet'
      : copiesTotal === 1 ? 'Latest 1 copy'
      : `Latest ${Math.min(copiesTotal,
          copies.length)} of ${copiesTotal} copies`,
    keep_copies: backupSetting.value.keep_copies ?? 4,
    oracle, domain_connected: domain.domain_connected,
    environment: domain.environment,
    backupNote: r2Ready
      ? 'Backups upload to your R2 bucket'
      : `${r2Reason} — backups stay as downloadable JSON until R2 verifies Ready`, 
    backupInterval: backupSetting.value.interval_days ?? 7,
    lastRestoreTest: backupSetting.value.last_restore_test ?? null,
    version: `v${require('../../../package.json').version}`,
    nextBackup: copies[0]
      ? new Date(new Date(copies[0].created_at).getTime()
          + (backupSetting.value.interval_days ?? 7) * 86400000).toISOString()
      : null,
    items: copies.map((c) => ({ ...c, at: c.created_at,
      download_url: `/v1/admin/system/backup/${c.id}/download`,
      titles: c.titles_count,
      destination: ['uploaded_r2', 'private_r2'].includes(c.storage)
        ? 'r2' : 'downloadable_json',
      storage_label: copyLabel(c),
      size: c.size_bytes ? `${(c.size_bytes / 1048576).toFixed(1)} MB` : null })),
    copies: copies.map((c) => ({ ...c, at: c.created_at,
      download_url: `/v1/admin/system/backup/${c.id}/download`,
      titles: c.titles_count,
      destination: ['uploaded_r2', 'private_r2'].includes(c.storage)
        ? 'r2' : 'downloadable_json',
      storage_label: copyLabel(c),
      size: c.size_bytes ? `${(c.size_bytes / 1048576).toFixed(1)} MB` : null })),
    activity, activity_limit: activityLimit,
    activity_total: activityTotal,
    services: [
      { name: 'Website', host: 'mystreamx.site',
        status: domain.addresses[0].status,
        domain_connected: domain.addresses[0].domain_connected,
        current_host: domain.addresses[0].current_host },
      { name: 'Admin', host: 'admin.mystreamx.site',
        status: domain.addresses[1].status,
        domain_connected: domain.addresses[1].domain_connected,
        current_host: domain.addresses[1].current_host },
      { name: 'API', host: 'api.mystreamx.site', status: 'live',
        domain_connected: domain.addresses[2].domain_connected,
        current_host: domain.addresses[2].current_host },
      { name: 'Database', host: 'Postgres', status: db.connected ? 'live' : 'not_connected' },
      { name: 'Storage', host: 'Cloudflare R2',
        status: r2Ready ? 'live' : r2.status,
        connected: !!r2Ready, reason: r2Reason },
      // Same oracleStatus() source as the dashboard — one value.
      { name: 'Oracle worker', host: 'Oracle', status: oracle.status,
        connected: oracle.connected },
      { name: 'Error monitoring', host: 'Sentry',
        status: sentry ? (sentry.status === 'ready' ? 'live' : sentry.status)
          : 'not_connected',
        connected: sentry?.status === 'ready',
        reason: sentry ? (sentry.status === 'ready' ? null
          : `Sentry is ${sentry.status} — check it in API Keys`)
          : 'Sentry not connected — add its DSN in API Keys' },
    ] });
}));
router.post('/v1/admin/system/backup', requireDb, wrap(async (req, res) => {
  const out = await createBackup(req);
  res.status(201).json({ connected: true, ...out,
    download_url: `/v1/admin/system/backup/${out.item.id}/download` });
}));
// Full-DB JSON export as a REAL file download. Secrets are excluded
// by construction (see services/backup). The dump is generated at
// download time; when the copy lives in R2 its stored object is
// served instead, so the file matches the copy the admin clicked.
router.get('/v1/admin/system/backup/:id/download', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid backup id');
  const { rows } = await q('SELECT * FROM backups WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Backup not found' });
  if (rows[0].object_key) {
    const { fields } = await r2Fields();
    const dl = await downloadBackupFromR2(fields, rows[0].object_key);
    if (dl.downloaded) return sendBackupFile(res, dl.body, rows[0].id);
    // Honest fallback: fresh export, header says it is not the R2 copy.
    res.setHeader('X-StreamX-Backup-Source', 'fresh-export-r2-unavailable');
  }
  // Fresh export of the CURRENT database — it is not the
  // stored copy, so the copy row's size/counts stay as they
  // were when that copy was created.
  res.setHeader('X-StreamX-Backup-Source', 'fresh-export');
  const body = JSON.stringify(await backupDump(), null, 2);
  sendBackupFile(res, body, rows[0].id);
}));
// One-click export without creating a copy row first.
router.get('/v1/admin/system/backup/download', requireDb, wrap(async (req, res) => {
  sendBackupFile(res, JSON.stringify(await backupDump(), null, 2), null);
}));
router.post('/v1/admin/system/restore-test', requireDb, wrap(async (req, res) => {
  await runRestoreTest(req, res, req.body || {});
}));
// Restore from an uploaded backup JSON: { backup: {...}, confirm: true }
router.post('/v1/admin/system/restore', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (!confirmOk(b))
    return res.status(409).json({ error:
      'Restore needs confirmation — send confirm:true after the admin confirms the copy',
      code: 'confirm_required' });
  const dump = parseBackupInput(b);
  if (!dump || !dump.tables)
    return bad(res, 'backup JSON is required ({ backup: {...}, confirm: true })');
  await runRestore(req, res, dump, 'uploaded file');
}));
// Restore a stored copy: from R2 when the object exists, else the
// admin uploads the downloaded JSON in the same call.
router.post('/v1/admin/system/backup/:id/restore', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (!isUuid(req.params.id)) return bad(res, 'Invalid backup id');
  if (!confirmOk(b))
    return res.status(409).json({ error:
      'Restore needs confirmation — send confirm:true after the admin confirms the copy',
      code: 'confirm_required' });
  const { rows } = await q('SELECT * FROM backups WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Backup not found' });
  let dump = parseBackupInput(b);
  if (!dump || !dump.tables) {
    if (!rows[0].object_key)
      return res.status(409).json({ error:
        'This copy is not stored in R2 — download its JSON and upload it here to restore',
        code: 'upload_required' });
    const { fields } = await r2Fields();
    const dl = await downloadBackupFromR2(fields, rows[0].object_key);
    if (!dl.downloaded)
      return res.status(502).json({ error: dl.note, code: dl.status });
    dump = parseBackupInput(dl.body);
  }
  await runRestore(req, res, dump, `backup ${req.params.id}`);
}));

// Frontend save dispatch: POST /v1/admin/system { action, ... }
router.post('/v1/admin/system', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.action === 'backup-now') {
    const out = await createBackup(req);
    return res.status(201).json({ ok: true, connected: true, ...out,
      download_url: `/v1/admin/system/backup/${out.item.id}/download` });
  }
  if (b.action === 'backup-interval') {
    const days = parseInt(b.days);
    if (!days || days < 1 || days > 365)
      return bad(res, 'days must be between 1 and 365');
    const saved = await mergeSetting('backup', { interval_days: days },
      { interval_days: 7, keep_copies: 4, last_restore_test: null });
    await audit(req, 'settings', 'Backup schedule saved', `${days} days`);
    return res.json({ ok: true, connected: true, backup: saved });
  }
  if (b.action === 'restore-test')
    return runRestoreTest(req, res, b);
  if (b.action === 'cleanup-scan' || b.action === 'cleanup-run') {
    // Storage cleanup (Backup page): scan is read-only; a run
    // needs confirm:true + named categories, re-scans here and
    // deletes only still-eligible cache/orphan files and data.
    // Referenced files and backups/ objects are never deleted
    // (services/cleanup). R2 file categories need R2 Ready.
    const { scanCleanup, runCleanup, CATEGORIES } =
      require('../../services/cleanup');
    const { listR2Objects, deleteR2Object } =
      require('../../services/media/r2Backup');
    const truth = await r2Truth();
    const listObjects = truth.ready
      ? () => listR2Objects(truth.fields) : null;
    if (b.action === 'cleanup-scan') {
      const scan = await scanCleanup({ q, listObjects });
      const { _eligible, ...pub } = scan;
      return res.json({ ok: true, connected: true,
        r2_connected: truth.ready,
        r2_reason: truth.ready ? null : truth.reason,
        cleanup: pub });
    }
    if (!confirmOk(b))
      return res.status(409).json({ error:
        'Cleanup needs confirmation — scan first, then send confirm:true with the categories to clean',
        code: 'confirm_required' });
    const categories = (Array.isArray(b.categories)
      ? b.categories : []).filter(c => CATEGORIES.includes(c));
    if (!categories.length)
      return bad(res, `categories must name at least one of: ${CATEGORIES.join(', ')}`);
    const out = await runCleanup({ q, listObjects,
      deleteObject: truth.ready
        ? (key) => deleteR2Object(truth.fields, key) : null,
      categories });
    await audit(req, 'settings', 'Storage cleanup run',
      JSON.stringify({ categories, deleted: out.deleted,
        bytes_freed: out.bytes_freed }));
    return res.json({ ok: true, connected: true,
      r2_connected: truth.ready, cleanup: out });
  }
  if (b.action === 'clear-history-logs') {
    // Owner clean (v1.0.45): history logs only, all ages.
    // Backup copies and movie/content data are NEVER touched.
    if (!confirmOk(b))
      return res.status(409).json({ error:
        'Clearing history logs needs confirm:true',
        code: 'confirm_required' });
    let cleared = 0;
    for (const table of ['audit_log', 'login_activity',
        'auto_post_log', 'presence_sessions']) {
      const out = await q(`DELETE FROM ${table}`)
        .catch(() => ({ rowCount: 0 }));
      cleared += out.rowCount || 0;
    }
    return res.json({ ok: true, connected: true, cleared });
  }
  if (b.action === 'download-backup') {
    if (!b.id || !isUuid(b.id)) return bad(res, 'id is required');
    const found = await q('SELECT id FROM backups WHERE id=$1', [b.id]);
    if (!found.rows[0]) return res.status(404).json({ error: 'Backup not found' });
    // Frontend must navigate to download_url (or fetch it as a blob)
    // for the file to actually save — a JSON response alone cannot.
    return res.json({ ok: true, connected: true,
      download_url: `/v1/admin/system/backup/${b.id}/download` });
  }
  if (b.action === 'restore') {
    if (!confirmOk(b))
      return res.status(409).json({ error:
        'Restore needs confirmation — send confirm:true after the admin confirms the copy',
        code: 'confirm_required' });
    const dump = parseBackupInput(b);
    if (!dump || !dump.tables)
      return bad(res, 'backup JSON is required ({ action:"restore", backup: {...}, confirm: true })');
    return runRestore(req, res, dump, 'uploaded file');
  }
  if (b.action === 'remove-test-data'
      || b.action === 'remove_test_data') {
    // Only narrowly test-marked rows, only the selected
    // categories, confirm required. Real data and backup
    // copies are never touched by this action.
    if (!confirmOk(b))
      return bad(res, 'confirm is required to remove test data');
    const remove = b.remove || {};
    const wanted = (k) => remove[k] === true
      || (Array.isArray(remove) && remove.includes(k));
    const removed = { titles: 0, requests: 0 };
    const TEST_TITLE = `(lower(title) ~ '^(test|demo|sample)([ :_-]|$)'
      OR lower(slug) ~ '^(test|demo|sample)(-|$)'
      OR title ILIKE '[test]%')`;
    if (wanted('requests'))
      removed.requests = (await q(
        `DELETE FROM requests WHERE ${TEST_TITLE}`).catch(
        () => ({ rowCount: 0 }))).rowCount || 0;
    if (wanted('titles'))
      removed.titles = (await q(
        `DELETE FROM titles WHERE ${TEST_TITLE}`).catch(
        () => ({ rowCount: 0 }))).rowCount || 0;
    const total = Object.values(removed)
      .reduce((a, n) => a + n, 0);
    await audit(req, 'settings', 'Test data removed',
      JSON.stringify(removed));
    return res.json({ ok: true, connected: true, removed,
      counts: removed, total_removed: total,
      note: 'Only test-marked rows in the selected categories '
        + 'were deleted; real data and backup copies untouched' });
  }
  return bad(res, `Unknown system action: ${b.action || '(none)'}`);
}));

module.exports = router;
