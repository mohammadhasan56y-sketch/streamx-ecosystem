'use strict';
// Backup-page storage cleanup (owner 2026-12-26): cache/temp
// files, R2 orphan files, orphan/missing upload data and old
// logs — with hard safety rules:
//  - a file referenced by ANY database row is NEVER deleted;
//  - backups/ objects are NEVER deleted here (retention owns
//    backup copies);
//  - young objects are never deleted (an upload may not be
//    attached to its title yet): cache/temp 1h, orphans 24h;
//  - missing files (referenced key not in R2) are REPORTED
//    only — fixing them is Library > Broken's job, no row is
//    deleted for a missing file;
//  - a run re-scans server-side and deletes only what is
//    still eligible; the client never sends keys to delete.
const CACHE_PREFIXES = ['cache/', 'tmp/', 'temp/'];
const PROTECTED_PREFIXES = ['backups/'];
const KNOWN_PREFIXES = ['videos/', 'images/', 'posters/',
  'banners/', 'subtitles/', 'audio/', 'backups/'];
const CACHE_GRACE_MS = 60 * 60 * 1000;
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
const MAX_DELETE_PER_RUN = 500;
const CATEGORIES = ['cache_files', 'orphan_files',
  'orphan_upload_data', 'old_logs'];

// Every string a DB row might use to point at an R2 object:
// raw key, public URL, URL with bucket segment, JSON text.
// Normalise to candidate keys; protection is deliberately
// broad (a false "referenced" only keeps a file).
function refCandidates(value) {
  const out = new Set();
  const raw = String(value || '').trim();
  if (!raw) return out;
  const add = (v) => {
    const t = String(v || '').replace(/^\/+/, '').split(/[?#]/)[0];
    if (t) out.add(t);
  };
  add(raw);
  try {
    const u = new URL(raw);
    add(decodeURIComponent(u.pathname));
  } catch { /* not a URL */ }
  // JSON / free text (screenshots, settings): pull out any
  // known-prefix key mentioned inside.
  for (const prefix of KNOWN_PREFIXES) {
    let at = raw.indexOf(prefix);
    while (at !== -1) {
      const tail = raw.slice(at).split(/[\s"'\\,}\]]/)[0];
      add(tail);
      at = raw.indexOf(prefix, at + prefix.length);
    }
  }
  return out;
}
function buildReferenced(values) {
  const set = new Set();
  for (const v of values || [])
    for (const c of refCandidates(v)) set.add(c);
  return set;
}
function isReferenced(key, referenced) {
  if (referenced.has(key)) return true;
  // Referenced as a URL/path with extra leading segments
  // (bucket name, CDN prefix): …/<key> still protects <key>.
  for (const ref of referenced)
    if (ref.endsWith(`/${key}`)) return true;
  return false;
}
// Referenced keys under known prefixes that should exist in
// R2 — used for the missing-file report (never deleted).
function referencedKnownKeys(referenced) {
  const out = new Set();
  for (const ref of referenced) {
    for (const prefix of KNOWN_PREFIXES) {
      const at = ref.indexOf(prefix);
      if (at !== -1) { out.add(ref.slice(at)); break; }
    }
  }
  return out;
}

function classifyObjects(objects, referenced, now = Date.now()) {
  const out = { cache_files: [], orphan_files: [],
    referenced: 0, recent: 0, protected: 0, total: 0,
    total_bytes: 0 };
  for (const obj of objects || []) {
    const key = String(obj.key || '');
    if (!key || key.endsWith('/')) continue; // folder marker
    out.total += 1;
    out.total_bytes += Number(obj.size) || 0;
    if (PROTECTED_PREFIXES.some(p => key.startsWith(p))) {
      out.protected += 1; continue;
    }
    if (isReferenced(key, referenced)) {
      out.referenced += 1; continue;
    }
    const modified = obj.lastModified
      ? new Date(obj.lastModified).getTime() : NaN;
    const age = Number.isFinite(modified) ? now - modified : Infinity;
    if (CACHE_PREFIXES.some(p => key.startsWith(p))) {
      if (age > CACHE_GRACE_MS) out.cache_files.push(obj);
      else out.recent += 1;
      continue;
    }
    if (age > ORPHAN_GRACE_MS) out.orphan_files.push(obj);
    else out.recent += 1;
  }
  return out;
}

const sumBytes = (rows) => rows
  .reduce((n, r) => n + (Number(r.size) || 0), 0);
const sample = (rows) => rows.slice(0, 10)
  .map(r => ({ key: r.key, size: Number(r.size) || 0,
    last_modified: r.lastModified || null }));

// DB truth for one scan. `q` is injected (repositories/db).
async function scanCleanup({ q, listObjects, now = Date.now() }) {
  const safe = (p, fallback) => p.catch(() => fallback);
  const refQueries = [
    `SELECT url AS v FROM sources WHERE url IS NOT NULL`,
    `SELECT url AS v FROM tracks WHERE url IS NOT NULL`,
    `SELECT url AS v FROM download_links WHERE url IS NOT NULL`,
    `SELECT poster_url AS v FROM titles WHERE poster_url IS NOT NULL
     UNION ALL SELECT banner_url FROM titles
       WHERE banner_url IS NOT NULL
     UNION ALL SELECT screenshots::text FROM titles`,
    `SELECT object_key AS v FROM backups
       WHERE object_key IS NOT NULL`,
    // Uploads attached to a title protect their file; orphan
    // upload rows (no title) do not — their file is exactly
    // what orphan cleanup is for.
    `SELECT remote_url AS v FROM uploads
       WHERE remote_url IS NOT NULL AND title_id IS NOT NULL`,
    `SELECT poster_url AS v FROM requests
       WHERE poster_url IS NOT NULL
     UNION ALL SELECT banner_url FROM requests
       WHERE banner_url IS NOT NULL`,
    `SELECT value::text AS v FROM settings`,
    `SELECT config::text AS v FROM media_providers`,
  ];
  const refRows = await Promise.all(refQueries.map(sql =>
    safe(q(sql), { rows: [] })));
  const referenced = buildReferenced(
    refRows.flatMap(r => r.rows.map(x => x.v)));

  const [orphanUploads, oldLogs] = await Promise.all([
    safe(q(`SELECT count(*)::int AS n FROM uploads
      WHERE title_id IS NULL AND (
        (status IN ('uploaded','failed')
          AND updated_at < now() - interval '24 hours')
        OR (status IN ('pending','uploading')
          AND updated_at < now() - interval '7 days'))`),
      { rows: [{ n: 0 }] }),
    safe(q(`SELECT
        (SELECT count(*) FROM audit_log
          WHERE created_at < now() - interval '30 days')::int
          AS audit_log,
        (SELECT count(*) FROM login_activity
          WHERE created_at < now() - interval '30 days')::int
          AS login_activity,
        (SELECT count(*) FROM auto_post_log
          WHERE created_at < now() - interval '30 days')::int
          AS auto_post_log,
        (SELECT count(*) FROM presence_sessions
          WHERE last_seen_at < now() - interval '30 days')::int
          AS presence_sessions`),
      { rows: [{}] }),
  ]);
  const logCounts = oldLogs.rows[0] || {};
  const oldLogTotal = ['audit_log', 'login_activity',
    'auto_post_log', 'presence_sessions']
    .reduce((n, k) => n + (logCounts[k] || 0), 0);

  let objects = [], listError = null, truncated = false;
  if (listObjects) {
    const listed = await listObjects().catch((e) => ({
      objects: [], error: e.message }));
    objects = listed.objects || [];
    truncated = !!listed.truncated;
    listError = listed.error || null;
  }
  const classified = classifyObjects(objects, referenced, now);
  const objectKeys = new Set(objects.map(o => o.key));
  const missing = listObjects && !listError
    ? [...referencedKnownKeys(referenced)]
        .filter(k => !objectKeys.has(k))
    : [];

  return {
    scanned_at: new Date(now).toISOString(),
    r2_scanned: !!listObjects && !listError,
    r2_error: listError,
    r2_truncated: truncated,
    objects_total: classified.total,
    objects_bytes: classified.total_bytes,
    referenced_kept: classified.referenced,
    recent_kept: classified.recent,
    protected_kept: classified.protected,
    categories: {
      cache_files: { count: classified.cache_files.length,
        bytes: sumBytes(classified.cache_files),
        sample: sample(classified.cache_files),
        deletable: true },
      orphan_files: { count: classified.orphan_files.length,
        bytes: sumBytes(classified.orphan_files),
        sample: sample(classified.orphan_files),
        deletable: true },
      orphan_upload_data: {
        count: orphanUploads.rows[0].n || 0, bytes: 0,
        sample: [], deletable: true },
      old_logs: { count: oldLogTotal, bytes: 0, sample: [],
        detail: logCounts, deletable: true },
      missing_files: { count: missing.length, bytes: 0,
        sample: missing.slice(0, 10).map(key => ({ key })),
        deletable: false },
    },
    // Internal: exact eligible objects for a run. The route
    // strips this before responding to a scan.
    _eligible: { cache_files: classified.cache_files,
      orphan_files: classified.orphan_files },
  };
}

async function runCleanup({ q, listObjects, deleteObject,
  categories, now = Date.now() }) {
  const wanted = CATEGORIES
    .filter(c => (categories || []).includes(c));
  const scan = await scanCleanup({ q, listObjects, now });
  const deleted = { cache_files: 0, orphan_files: 0,
    orphan_upload_data: 0, old_logs: 0 };
  const errors = [];
  let bytesFreed = 0;
  let budget = MAX_DELETE_PER_RUN;

  for (const cat of ['cache_files', 'orphan_files']) {
    if (!wanted.includes(cat)) continue;
    if (!deleteObject) {
      errors.push(`${cat}: R2 is not connected/Ready — no file deleted`);
      continue;
    }
    const rows = scan._eligible[cat].slice(0, budget);
    budget -= rows.length;
    for (let i = 0; i < rows.length; i += 10) {
      await Promise.all(rows.slice(i, i + 10).map(async (obj) => {
        const out = await deleteObject(obj.key)
          .catch((e) => ({ deleted: false, note: e.message }));
        if (out.deleted) {
          deleted[cat] += 1;
          bytesFreed += Number(obj.size) || 0;
        } else if (errors.length < 10) {
          errors.push(`${obj.key}: ${out.note || out.status || 'delete failed'}`);
        }
      }));
    }
  }
  if (wanted.includes('orphan_upload_data')) {
    const out = await q(`DELETE FROM uploads
      WHERE title_id IS NULL AND (
        (status IN ('uploaded','failed')
          AND updated_at < now() - interval '24 hours')
        OR (status IN ('pending','uploading')
          AND updated_at < now() - interval '7 days'))`)
      .catch((e) => { errors.push(`orphan_upload_data: ${e.message}`);
        return { rowCount: 0 }; });
    deleted.orphan_upload_data = out.rowCount || 0;
  }
  if (wanted.includes('old_logs')) {
    let n = 0;
    for (const sql of [
      `DELETE FROM audit_log
        WHERE created_at < now() - interval '30 days'`,
      `DELETE FROM login_activity
        WHERE created_at < now() - interval '30 days'`,
      `DELETE FROM auto_post_log
        WHERE created_at < now() - interval '30 days'`,
      `DELETE FROM presence_sessions
        WHERE last_seen_at < now() - interval '30 days'`,
    ]) {
      const out = await q(sql).catch((e) => {
        errors.push(`old_logs: ${e.message}`);
        return { rowCount: 0 }; });
      n += out.rowCount || 0;
    }
    deleted.old_logs = n;
  }
  const remaining = {};
  for (const cat of CATEGORIES)
    remaining[cat] = Math.max(0,
      (scan.categories[cat]?.count || 0) - deleted[cat]);
  return { deleted, bytes_freed: bytesFreed, errors, remaining,
    scanned_at: scan.scanned_at, r2_scanned: scan.r2_scanned,
    r2_error: scan.r2_error };
}

module.exports = { CATEGORIES, CACHE_PREFIXES,
  refCandidates, buildReferenced, isReferenced,
  referencedKnownKeys, classifyObjects, scanCleanup,
  runCleanup };
