'use strict';
// Unlimited API-key instances: one provider can hold many saved
// instances (Bunny Stream One/Two/...). Anything that needs "the"
// key for a provider (Discover, R2 backup, Oracle status, auto-post)
// resolves the FIRST READY instance here — oldest ready first; if
// none is ready, the oldest saved instance (so its real failed /
// unchecked status and error surface honestly instead of a fake
// not-connected). Results cache for 60s (egress) and are invalidated
// on every api-key save/delete.
const { hasDb, q } = require('../../repositories/db');
const { decryptValue } = require('../../utils/crypto');
const { providerVariants, normalizeProvider } =
  require('./providerCatalog');

const cache = new Map(); // provider -> {at, value}
const TTL = 60 * 1000;
function invalidateProviderInstances(provider) {
  if (!provider) { cache.clear(); return; }
  // Cache keys are whatever spelling the caller asked with
  // (telegram / telegram_public / telegram_admin ...): a save
  // under one spelling must evict every spelling, or auto-post /
  // backup keep reading the stale unchecked instance for 60s.
  for (const v of providerVariants(provider)) cache.delete(v);
  cache.delete(String(provider).toLowerCase());
}

function decryptFields(row) {
  const plain = {};
  for (const [k, v] of Object.entries(row?.fields_encrypted || {})) {
    try {
      const d = decryptValue(v);
      if (d != null) plain[k] = d;
    } catch { /* unreadable old value: drop */ }
  }
  return plain;
}
const fieldOf = (fields, names) => {
  for (const n of names) {
    const v = fields?.[n];
    if (v !== undefined && v !== null && String(v).trim() !== '')
      return String(v).trim();
  }
  return '';
};
// base_url / baseUrl from the key form (not a secret).
const baseUrlOf = (fields) =>
  fieldOf(fields, ['base_url', 'baseUrl', 'baseURL']) || null;
const apiKeyOf = (fields) =>
  fieldOf(fields, ['apiKey', 'api_key', 'key', 'apiToken', 'token']) || null;

// -> { id, provider, label, status, fields, apiKey, baseUrl } | null
async function providerInstance(provider) {
  const p = normalizeProvider(provider);
  const hit = cache.get(p);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  if (!hasDb()) return null;
  let rows;
  try {
    ({ rows } = await q(
      `SELECT id,provider,label,status,fields_encrypted,check_note,
              last_checked_at FROM api_keys
       WHERE provider = ANY($1)
       ORDER BY (status='ready') DESC, created_at ASC, id ASC`,
      [providerVariants(p)]));
  } catch {
    // label column missing = v1.0.8 migration not run yet; fall back
    // to the old single-row shape so Discover keeps working.
    ({ rows } = await q(
      `SELECT id,provider,status,fields_encrypted FROM api_keys
       WHERE provider = ANY($1)
       ORDER BY (status='ready') DESC, created_at ASC LIMIT 1`,
      [providerVariants(p)])
      .catch(() => ({ rows: [] })));
  }
  const row = rows[0] || null;
  const value = row ? (() => {
    const fields = decryptFields(row);
    return { id: row.id, provider: p, label: row.label || null,
      status: row.status, check_note: row.check_note || null,
      last_checked_at: row.last_checked_at || null,
      fields, apiKey: apiKeyOf(fields),
      baseUrl: baseUrlOf(fields) };
  })() : null;
  // Never cache "nothing saved": a key saved a second later
  // (possibly through another server instance) must be found
  // by the very next search/check, not after a 60s stale null.
  if (value) {
    if (cache.size > 100) cache.clear();
    cache.set(p, { at: Date.now(), value });
  }
  return value;
}

// One specific saved instance by id (admin picked Bunny Two etc.).
async function providerInstanceById(id) {
  if (!hasDb() || !id) return null;
  const { rows } = await q(
    `SELECT id,provider,label,status,fields_encrypted FROM api_keys
     WHERE id=$1`, [id]).catch(() => ({ rows: [] }));
  const row = rows[0];
  if (!row) return null;
  const fields = decryptFields(row);
  return { id: row.id, provider: row.provider, label: row.label || null,
    status: row.status, fields, apiKey: apiKeyOf(fields),
    baseUrl: baseUrlOf(fields) };
}

// Best status across instances: ready > unchecked > failed >
// not_connected (for storage/channel cards with many instances).
async function providerBestStatus(provider) {
  if (!hasDb()) return 'not_connected';
  const { rows } = await q(
    'SELECT status FROM api_keys WHERE provider = ANY($1)',
    [providerVariants(provider)]).catch(() => ({ rows: [] }));
  if (!rows.length) return 'not_connected';
  for (const s of ['ready', 'unchecked', 'failed'])
    if (rows.some((r) => r.status === s)) return s;
  return rows[0].status;
}

// Every saved instance of a provider (decrypted), oldest first.
// Auto-post needs this: the public Telegram bot and the private
// admin bot are different instances/roles, not "the first ready".
async function providerInstancesAll(provider) {
  if (!hasDb()) return [];
  const p = normalizeProvider(provider);
  const { rows } = await q(
    `SELECT id,provider,label,status,fields_encrypted,check_note,
            last_checked_at
     FROM api_keys WHERE provider = ANY($1)
     ORDER BY created_at ASC, id ASC`, [providerVariants(p)])
    .catch(() => ({ rows: [] }));
  return rows.map((row) => {
    const fields = decryptFields(row);
    return { id: row.id, provider: p, label: row.label || null,
      status: row.status, check_note: row.check_note || null,
      last_checked_at: row.last_checked_at || null, fields,
      apiKey: apiKeyOf(fields), baseUrl: baseUrlOf(fields) };
  });
}

module.exports = { providerInstance, providerInstanceById, providerBestStatus,
  providerInstancesAll,
  invalidateProviderInstances, decryptFields, baseUrlOf, apiKeyOf,
  fieldOf };
