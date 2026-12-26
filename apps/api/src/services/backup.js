'use strict';
// Full-DB JSON backup: export / validate (restore-test) / restore.
//
// Export: catalog + rows/hero + requests + settings etc.
// SECRETS NEVER LEAVE: api_keys (ciphertext or not), admin
// password hashes, media-provider secrets, session tokens and
// recovery hashes are excluded by construction (explicit
// column lists / table allowlist). Removed user-system tables
// in an old backup file are ignored on restore (unknown-table
// warning), never recreated.
//
// Restore: merge-restore inside ONE transaction — rows are upserted
// by primary key in FK-safe order, existing rows not in the file are
// kept (deletions are NOT propagated; that is the honest limit),
// secret columns/tables in an uploaded file are ignored, and any
// error rolls the whole restore back. The caller takes a
// pre-restore snapshot first.
const { q, withTransaction } = require('../repositories/db');

// FK-safe order (parents before children).
const BACKUP_TABLES = ['titles', 'episodes', 'media_providers', 'sources',
  'tracks', 'download_links', 'rows', 'title_rows', 'hero_slides',
  'requests', 'settings', 'search_misses', 'moderation_records',
  'ip_bans'];
// Explicit safe columns where a table also holds secrets.
const SAFE_COLS = {
  media_providers: 'id,name,type,template_url,base_url,config,plays_first,status,last_checked_at,created_at,updated_at',
  // Admin FKs are not backed up (admins/secrets never export),
  // so created_by exports as NULL.
  ip_bans: 'id,ip,reason,NULL::uuid AS created_by,created_at',
};
// Never restored even if present in an uploaded file.
const SECRET_TABLES = new Set(['api_keys', 'admins', 'admin_sessions',
  'passkeys', 'recovery_codes',
  'presence_sessions', 'audit_log', 'login_activity']);
const SECRET_COLS = new Set(['password_hash', 'pin_hash',
  'secret_encrypted', 'fields_encrypted', 'token_hash', 'code_hash',
  'totp_secret_encrypted', 'public_key']);

// Settings rows that hold auth material — or belong to the
// removed user system — must never export or restore.
const REMOVED_SETTING_KEYS = new Set(['coin', 'referral', 'guest',
  'premium', 'ads', 'announcement_rotation', 'comments', 'app']);
const SENSITIVE_SETTING = (key) => key === 'admin_email_code'
  || key === 'recognised_sessions'
  || REMOVED_SETTING_KEYS.has(key)
  || key.startsWith('password_reset:')
  || key.startsWith('delete_code:')
  || key.startsWith('email_verify:')
  || key.startsWith('profile_prefs:');
const SECRET_CONFIG_KEY = /secret|token|password|api_?key|access_?key|webhook/i;
function sanitizeBackupRow(table, row) {
  if (table === 'settings' && SENSITIVE_SETTING(String(row.key || '')))
    return null;
  if (table === 'media_providers' && row.config
      && typeof row.config === 'object') {
    const config = { ...row.config };
    for (const k of Object.keys(config))
      if (SECRET_CONFIG_KEY.test(k)) delete config[k];
    return { ...row, config };
  }
  return row;
}

async function backupDump() {
  const tables = {}, counts = {};
  // Bounded parallel dump.
  for (let i = 0; i < BACKUP_TABLES.length; i += 8) {
    await Promise.all(BACKUP_TABLES.slice(i, i + 8).map(async (t) => {
      const cols = SAFE_COLS[t] || '*';
      const rows = (await q(`SELECT ${cols} FROM ${t}`)
        .catch(() => ({ rows: [] }))).rows;
      tables[t] = rows.map((r) => sanitizeBackupRow(t, r))
        .filter(Boolean);
      counts[t] = tables[t].length;
    }));
  }
  return { format: 'streamx-backup', version: 2,
    exported_at: new Date().toISOString(), counts,
    total_rows: Object.values(counts)
      .reduce((a, n) => a + n, 0),
    tables };
}
const backupJson = async () => JSON.stringify(await backupDump(), null, 2);

// Accept the dump object, a JSON string, or { backup: ... } wrappers.
function parseBackupInput(body) {
  let v = body;
  if (v && typeof v === 'object' && !v.tables
      && (v.backup !== undefined || v.json !== undefined
        || v.data !== undefined))
    v = v.backup ?? v.json ?? v.data;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  return v && typeof v === 'object' ? v : null;
}

// Validate + count an uploaded backup WITHOUT writing anything.
function validateBackup(dump) {
  const errors = [], warnings = [], counts = {};
  if (!dump || typeof dump !== 'object')
    return { valid: false, errors: ['Backup JSON could not be read'],
      warnings, counts, total_rows: 0 };
  if (dump.format && dump.format !== 'streamx-backup')
    warnings.push(`Unknown backup format "${dump.format}" — reading tables anyway`);
  const tables = dump.tables;
  if (!tables || typeof tables !== 'object' || Array.isArray(tables))
    return { valid: false,
      errors: ['Backup has no "tables" object — not a StreamX backup file'],
      warnings, counts, total_rows: 0 };
  let total = 0;
  for (const [name, rows] of Object.entries(tables)) {
    if (SECRET_TABLES.has(name)) {
      warnings.push(`Table "${name}" is secret/session data — it will be ignored on restore`);
      continue;
    }
    if (!BACKUP_TABLES.includes(name)) {
      warnings.push(`Unknown table "${name}" — it will be ignored on restore`);
      continue;
    }
    if (!Array.isArray(rows)) {
      errors.push(`Table "${name}" is not a list of rows`);
      continue;
    }
    counts[name] = rows.length;
    total += rows.length;
    if (total > 500000)
      errors.push('Backup holds too many rows to restore safely');
    const badRow = rows.findIndex((r) => !r || typeof r !== 'object'
      || Array.isArray(r));
    if (badRow >= 0) errors.push(`Table "${name}" row ${badRow} is not an object`);
    const secretCol = rows.length
      ? Object.keys(rows[0]).find((c) => SECRET_COLS.has(c)) : null;
    if (secretCol)
      warnings.push(`Column "${name}.${secretCol}" is secret — it will be ignored on restore`);
  }
  if (!Object.keys(counts).length && !errors.length)
    errors.push('Backup contains no restorable tables');
  // Basic FK sanity: episodes/sources must point at titles in the file
  // (when the file carries titles at all).
  if (Array.isArray(tables.titles) && tables.titles.length) {
    const titleIds = new Set(tables.titles.map((t) => t.id));
    for (const child of ['episodes', 'sources']) {
      const orphan = (tables[child] || [])
        .filter((r) => r.title_id && !titleIds.has(r.title_id)).length;
      if (orphan)
        warnings.push(`${orphan} ${child} row(s) point at titles not in this backup — they restore only if those titles already exist in the database`);
    }
  }
  // Header counts must match the rows actually in the file.
  if (dump.counts && typeof dump.counts === 'object')
    for (const [name, n] of Object.entries(counts))
      if (dump.counts[name] != null
          && Number(dump.counts[name]) !== n)
        warnings.push(`Backup header says ${dump.counts[name]} ${name} row(s) but the file holds ${n} \u2014 the file rows are the truth`);
  return { valid: errors.length === 0, errors, warnings, counts,
    total_rows: total, exported_at: dump.exported_at || null,
    version: dump.version || null };
}

async function tableColumns(queryFn, table) {
  const { rows } = await queryFn(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema='public' AND table_name=$1`, [table]);
  return rows.map((r) => r.column_name);
}
async function primaryKey(queryFn, table) {
  const { rows } = await queryFn(
    `SELECT a.attname AS col
     FROM pg_index i
     JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
     WHERE i.indrelid=$1::regclass AND i.indisprimary
     ORDER BY array_position(i.indkey, a.attnum)`, [table]);
  return rows.map((r) => r.col);
}

// Natural (secondary-unique) keys: restoring into a database that
// already holds the same logical row under a DIFFERENT id (fresh
// DB row seeds; a re-added title with the same tmdb_id) used to
// abort the whole restore on the unique index. Now that row is
// matched, updated in place, and every later FK pointing at the
// backup id is remapped to the live id.
const NATURAL_KEYS = {
  titles: [['tmdb_id'], ['sx_id']],
  episodes: [['title_id', 'season', 'episode']],
  rows: [['slug']],
  hero_slides: [['page', 'title_id']],
  search_misses: [['normalized_query', 'type', 'language']],
};
// Tables with no PK: identity is these columns (delete + insert).
const NO_PK_KEYS = {};

// Merge-restore in one transaction. Returns per-table restored
// counts. A single bad/orphan row no longer kills the restore:
// it is rolled back to its savepoint, named in `skipped`, and
// the rest still lands (the pre-restore snapshot is the undo).
async function restoreBackup(dump) {
  const check = validateBackup(dump);
  if (!check.valid) {
    throw Object.assign(new Error(
      `Backup is not restorable: ${check.errors.join('; ')}`),
      { status: 400, code: 'invalid_backup' });
  }
  const restored = {}, skipped = [...check.warnings];
  const remap = new Map(); // backup id -> live id (natural-key match)
  const remapped = (v) => (typeof v === 'string' && remap.has(v)
    ? remap.get(v) : v);
  await withTransaction(async (queryFn) => {
    for (const table of BACKUP_TABLES) {
      const rows = dump.tables[table];
      if (!Array.isArray(rows) || !rows.length) {
        if (Array.isArray(rows)) restored[table] = 0;
        continue;
      }
      const cols = (await tableColumns(queryFn, table))
        .filter((c) => !SECRET_COLS.has(c));
      const pk = await primaryKey(queryFn, table);
      if (!cols.length || (!pk.length && !NO_PK_KEYS[table])) {
        skipped.push(`Table "${table}" has no primary key — skipped`);
        continue;
      }
      let n = 0;
      for (const rawRow0 of rows) {
        const rawRow = sanitizeBackupRow(table, rawRow0);
        if (!rawRow) continue; // sensitive setting: never restore
        // FK values follow natural-key remaps from earlier tables.
        // Columns removed in v1.0.26 (e.g. requests.user_id in an
        // old backup) are dropped by the `use` filter below,
        // which only keeps columns the live table still has.
        const row = Object.fromEntries(Object.entries(rawRow)
          .map(([k, v]) => [k, k === 'id' ? v : remapped(v)]));
        const use = cols.filter((c) => row[c] !== undefined);
        if (!use.length || (pk.length
            && pk.some((c) => row[c] === undefined || row[c] === null))) {
          skipped.push(`A ${table} row without its key was skipped`);
          continue;
        }
        await queryFn('SAVEPOINT sx_restore_row');
        try {
          // sources.provider_instance_id points at api_keys, which
          // is never in a backup: keep the source, drop the link
          // when that instance does not exist in this database.
          if (table === 'sources' && row.provider_instance_id) {
            const hit = await queryFn(
              'SELECT 1 FROM api_keys WHERE id=$1',
              [row.provider_instance_id]).catch(() => ({ rows: [] }));
            if (!hit.rows[0]) row.provider_instance_id = null;
          }
          // Natural-key match under a different id -> update that
          // live row and remap the backup id onto it.
          let targetId = null;
          if (pk.length === 1 && pk[0] === 'id' && NATURAL_KEYS[table]) {
            for (const keys of NATURAL_KEYS[table]) {
              if (keys.some((k) => row[k] === undefined
                  || row[k] === null || row[k] === '')) continue;
              const where = keys.map((k, i) =>
                `${k} IS NOT DISTINCT FROM $${i + 1}`).join(' AND ');
              const hit = await queryFn(
                `SELECT id FROM ${table} WHERE ${where} LIMIT 1`,
                keys.map((k) => row[k]));
              if (hit.rows[0]) { targetId = hit.rows[0].id; break; }
            }
          }
          const vals = use.map((c) => {
            if (c === 'id' && targetId) return targetId;
            const v = row[c];
            return v !== null && typeof v === 'object'
              ? JSON.stringify(v) : v;
          });
          if (!pk.length) {
            const keys = NO_PK_KEYS[table];
            const where = keys.map((k, i) =>
              `${k} IS NOT DISTINCT FROM $${i + 1}`).join(' AND ');
            await queryFn(`DELETE FROM ${table} WHERE ${where}`,
              keys.map((k) => row[k] ?? null));
            await queryFn(`INSERT INTO ${table} (${use.join(',')})
              VALUES (${use.map((_, i) => `$${i + 1}`).join(',')})`, vals);
          } else {
            const updates = use.filter((c) => !pk.includes(c));
            const sql = `INSERT INTO ${table} (${use.join(',')})
              VALUES (${use.map((_, i) => `$${i + 1}`).join(',')})
              ON CONFLICT (${pk.join(',')}) DO ${updates.length
                ? `UPDATE SET ${updates.map((c) => `${c}=EXCLUDED.${c}`).join(',')}`
                : 'NOTHING'}`;
            await queryFn(sql, vals);
          }
          if (targetId && row.id && targetId !== row.id)
            remap.set(row.id, targetId);
          await queryFn('RELEASE SAVEPOINT sx_restore_row');
          n++;
        } catch (err) {
          await queryFn('ROLLBACK TO SAVEPOINT sx_restore_row')
            .catch(() => {});
          await queryFn('RELEASE SAVEPOINT sx_restore_row')
            .catch(() => {});
          skipped.push(`A ${table} row was skipped: ${err.message}`);
        }
      }
      restored[table] = n;
    }
    // Keep SX IDs unique after restoring titles with old numbers.
    await queryFn(
      `SELECT setval('sx_id_seq',
         GREATEST((SELECT COALESCE(MAX(NULLIF(regexp_replace(sx_id,'\\D','','g'),'')::bigint),1000) FROM titles),
                  (SELECT last_value FROM sx_id_seq)))`).catch(() => {});
  });
  return { restored, skipped,
    total_restored: Object.values(restored).reduce((a, b) => a + b, 0) };
}

module.exports = { BACKUP_TABLES, backupDump, backupJson,
  parseBackupInput, validateBackup, restoreBackup };
