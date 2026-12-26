'use strict';
// Legacy Telegram migration + automatic re-check of stale
// unchecked instances.
//
// Why: instances saved before a checker existed (or while the
// provider was unreachable) sit on status 'unchecked' forever —
// the card says "Saved — not checked" even though the credential
// is fine, and auto-post/backup refuse to use it. Saving again
// was the only cure. Now:
//   - a legacy generic 'telegram' instance is migrated to the
//     PUBLIC bot (telegram_public), a telegram_private/alerts or
//     role:'admin' row to the PRIVATE admin bot (telegram_admin);
//     exact same-token duplicates merge (missing fields filled,
//     nothing else dropped), different tokens stay as separate
//     unlimited instances — no data loss either way;
//   - unchecked Telegram/Sentry/R2 instances whose last check is
//     missing or older than 5 minutes are re-checked for real on
//     the next admin read (API Keys / Auto Post / System), and
//     Ready/Failed + reason + time persist. A still-unreachable
//     provider stays honestly unchecked with a fresh timestamp,
//     so reads do not hammer it more than once per 5 minutes.
const { hasDb, q } = require('../../repositories/db');
const { encryptValue, decryptValue, maskValue } =
  require('../../utils/crypto');
const { checkProvider } = require('./providerCheck');
const { normalizeProvider, providerVariants, providerMeta } =
  require('./providerCatalog');
const { invalidateProviderInstances, decryptFields } =
  require('./providerInstances');

const STALE_MS = 5 * 60 * 1000;
const AUTO_RECHECK_PROVIDERS = ['telegram', 'telegram-admin',
  'sentry', 'r2', 'opensubtitles', 'facebook', 'discord'];

const tokenOf = (fields) => String(
  fields?.botToken || fields?.bot_token || fields?.token || '').trim();
// Which bot a row is: explicit provider/role first, then the
// legacy generic row's own shape — private bot saved with
// chatId and no channel (or a private/admin/warning label) is
// the admin bot, never the public one.
const isAdminRow = (row, fields) => {
  if (normalizeProvider(row.provider) === 'telegram-admin')
    return true;
  if (fields?.role === 'admin') return true;
  if (fields?.role === 'public') return false;
  if (normalizeProvider(row.provider) !== 'telegram') return false;
  const label = String(row.label || '').toLowerCase();
  if (/private|admin|warning|alert/.test(label)
      && !/public/.test(label)) return true;
  if (/public|channel post/.test(label)) return false;
  const hasChat = !!(fields?.chatId || fields?.chat_id);
  return hasChat && !fields?.channel;
};

function encryptFields(provider, plain) {
  const meta = providerMeta(provider);
  const textKeys = new Set((meta?.fields || [])
    .filter((f) => f.kind === 'text').map((f) => f.key));
  const encrypted = {}, masked = {};
  for (const [k, v] of Object.entries(plain)) {
    if (v === '' || v == null) continue;
    encrypted[k] = encryptValue(String(v));
    masked[k] = textKeys.has(k) || ['base_url', 'baseUrl'].includes(k)
      ? String(v) : maskValue(String(v));
  }
  return { encrypted, masked };
}

// Migrate/merge legacy Telegram rows. Returns a summary; safe to
// call on every admin read (no-op once rows are canonical).
async function migrateLegacyTelegram() {
  if (!hasDb()) return { migrated: 0, merged: 0 };
  const variants = [...new Set([
    ...providerVariants('telegram'),
    ...providerVariants('telegram-admin')])];
  const { rows } = await q(
    `SELECT id,provider,label,status,fields_encrypted,masked
     FROM api_keys WHERE provider = ANY($1)
     ORDER BY created_at ASC, id ASC`, [variants])
    .catch(() => ({ rows: [] }));
  if (!rows.length) return { migrated: 0, merged: 0 };
  let migrated = 0, merged = 0;
  const keptByToken = new Map(); // role|token -> {row, fields}
  for (const row of rows) {
    const fields = decryptFields(row);
    const admin = isAdminRow(row, fields);
    const role = admin ? 'admin' : 'public';
    const target = admin ? 'telegram_admin' : 'telegram_public';
    const internal = admin ? 'telegram-admin' : 'telegram';
    // Field-shape repair: public bot posts to `channel`, admin
    // bot alerts `chatId` (a private channel id also fits chatId).
    if (!admin && !fields.channel && (fields.chatId || fields.chat_id))
      fields.channel = fields.chatId || fields.chat_id;
    if (admin && !fields.chatId && !fields.chat_id && fields.channel)
      fields.chatId = fields.channel;
    const token = tokenOf(fields);
    const key = token ? `${role}|${token}` : null;
    const kept = key ? keptByToken.get(key) : null;
    if (kept) {
      // Same bot saved twice (generic + public): merge missing
      // fields into the oldest row, then remove the duplicate.
      let changed = false;
      for (const [k, v] of Object.entries(fields))
        if (kept.fields[k] === undefined || kept.fields[k] === '') {
          kept.fields[k] = v; changed = true;
        }
      if (changed) {
        const { encrypted, masked } =
          encryptFields(internal, kept.fields);
        await q(`UPDATE api_keys SET fields_encrypted=$1,masked=$2
                 WHERE id=$3`,
          [JSON.stringify(encrypted), JSON.stringify(masked),
            kept.row.id]).catch(() => {});
      }
      await q('DELETE FROM api_keys WHERE id=$1', [row.id])
        .catch(() => {});
      merged += 1;
      continue;
    }
    if (key) keptByToken.set(key, { row, fields });
    const genericLabel = /^telegram bot( one| two| three)?$/i
      .test(String(row.label || '').trim());
    const label = genericLabel
      ? (admin ? 'Telegram Private Admin Bot · Warning'
        : 'Telegram Public Bot · Post')
      : row.label;
    if (row.provider !== target || label !== row.label
        || fields.channel !== decryptFields(row).channel
        || fields.chatId !== decryptFields(row).chatId) {
      const { encrypted, masked } = encryptFields(internal, fields);
      await q(`UPDATE api_keys
               SET provider=$1,label=$2,fields_encrypted=$3,masked=$4
               WHERE id=$5`,
        [target, label, JSON.stringify(encrypted),
          JSON.stringify(masked), row.id]).catch(() => {});
      migrated += 1;
    }
  }
  if (migrated || merged) {
    invalidateProviderInstances('telegram');
    invalidateProviderInstances('telegram-admin');
  }
  return { migrated, merged };
}

// Real check for one saved instance; persists status+reason+time.
async function recheckInstanceById(id, fetchImpl = fetch) {
  const { rows } = await q('SELECT * FROM api_keys WHERE id=$1', [id])
    .catch(() => ({ rows: [] }));
  const row = rows[0];
  if (!row) return null;
  const fields = decryptFields(row);
  const provider = isAdminRow(row, fields)
    && normalizeProvider(row.provider) === 'telegram'
    ? 'telegram-admin' : normalizeProvider(row.provider);
  const check = await checkProvider(provider, fields, fetchImpl);
  await q(`UPDATE api_keys SET status=$1,check_note=$2,
             last_checked_at=now() WHERE id=$3`,
    [check.status, check.note, id]).catch(() => {});
  invalidateProviderInstances(provider);
  return { id, provider, label: row.label || null,
    status: check.status, note: check.note, check };
}

// Heal stale unchecked Telegram/Sentry/R2 rows (see header).
async function recheckStaleInstances(fetchImpl = fetch) {
  if (!hasDb()) return [];
  const variants = [...new Set(AUTO_RECHECK_PROVIDERS
    .flatMap((p) => providerVariants(p)))];
  const { rows } = await q(
    `SELECT id FROM api_keys
     WHERE provider = ANY($1)
       AND ((status IN ('unchecked','not_connected')
             AND fields_encrypted <> '{}'::jsonb)
            OR (status='ready'
                AND fields_encrypted = '{}'::jsonb))
       AND (last_checked_at IS NULL
            OR last_checked_at < now() - ($2 || ' milliseconds')::interval)
     ORDER BY created_at ASC LIMIT 12`,
    [variants, String(STALE_MS)]).catch(() => ({ rows: [] }));
  const out = [];
  for (let i = 0; i < rows.length; i += 4) {
    const done = await Promise.all(rows.slice(i, i + 4).map(
      (r) => recheckInstanceById(r.id, fetchImpl).catch(() => null)));
    out.push(...done.filter(Boolean));
  }
  return out;
}

// One call for admin reads: migrate legacy Telegram, then heal
// stale unchecked rows. Never throws into the read path.
async function healProviderInstances(fetchImpl = fetch) {
  try {
    const migration = await migrateLegacyTelegram();
    const rechecked = await recheckStaleInstances(fetchImpl);
    return { migration, rechecked };
  } catch {
    return { migration: { migrated: 0, merged: 0 }, rechecked: [] };
  }
}

module.exports = { migrateLegacyTelegram, recheckInstanceById,
  recheckStaleInstances, healProviderInstances,
  AUTO_RECHECK_PROVIDERS, STALE_MS };
