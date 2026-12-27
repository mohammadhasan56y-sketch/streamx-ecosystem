'use strict';
// Admin API keys: UNLIMITED instances per provider (Bunny Stream One,
// Bunny Stream Two, ...). Encrypted at rest, masked in responses,
// real auto-check on save (ready/failed/unchecked — honest).
//
// Contract:
//   GET    /v1/admin/api-keys
//          -> { items: [every saved instance + one not_connected
//               placeholder per provider with no instance],
//               instances: [saved instances only],
//               catalog/groups: provider groups + fields for Add API }
//          Each item: { id, provider, label, name, group, status,
//               saved, connected, masked, base_url, last_checked_at,
//               check_note, created_at, updated_at }
//   POST   /v1/admin/api-keys { provider, label?, fields?|...fields }
//          -> ALWAYS creates a NEW instance. Label: the sent label,
//             else server-counted "<Name> One/Two/...".
//          POST with { id, ... } or { action:'update', id, ... }
//          updates that instance; { action:'delete', id } deletes it.
//   PUT    /v1/admin/api-keys/:id        update one instance (merge
//          fields over stored ones; label may be renamed)
//   DELETE /v1/admin/api-keys/:id        delete one instance
//   Legacy: PUT/DELETE /v1/admin/api-keys/:provider still work
//          (PUT updates the first instance or creates One; DELETE
//          removes every instance of that provider).
// Discover/backup/etc. use the first READY instance
// (services/media/providerInstances).
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { hasEncryptionKey, encryptValue, decryptValue, maskValue } =
  require('../../utils/crypto');
const { wrap, bad, noStore } = require('../../utils/http');
const { isUuid } = require('../../utils/validation');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { checkProvider } = require('../../services/media/providerCheck');
const { PROVIDERS, API_PROVIDERS, providerMeta, providerName,
  nextInstanceLabel, canonicalProvider, normalizeProvider } =
  require('../../services/media/providerCatalog');
const { invalidateProviderInstances } =
  require('../../services/media/providerInstances');
const { healProviderInstances, recheckInstanceById } =
  require('../../services/media/providerRecheck');

const router = express.Router();

// Catalog speaks canonical provider names (cloudflare_stream,
// telegram_public, telegram_admin, google_analytics); the legacy
// spelling rides along as provider_key and is accepted on save.
const catalogEntry = (meta) => ({ ...meta,
  provider: canonicalProvider(meta.provider),
  provider_key: meta.provider });
const catalogPayload = () => ({
  catalog: PROVIDERS.map(catalogEntry),
  groups: [...new Set(PROVIDERS.map((p) => p.group))].map((group) => ({
    group,
    providers: PROVIDERS.filter((p) => p.group === group)
      .map(catalogEntry),
  })),
});
// Bunny webhook receiver info for the admin copy box.
const bunnyWebhookInfo = (req, instances = []) => {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0].trim() || (req.secure ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const origin = host ? `${proto}://${host}` : '';
  return { webhook_url: `${origin}/v1/webhooks/bunny`,
    webhookUrl: `${origin}/v1/webhooks/bunny`,
    path: '/v1/webhooks/bunny', method: 'POST',
    signature_header: 'x-bunny-signature',
    note: 'Paste this URL into Bunny Stream library Webhooks. '
      + 'StreamX re-reads the video status from Bunny before applying it.',
    instances: instances.filter((i) => i.provider_key === 'bunny')
      .map((i) => ({ id: i.id, label: i.label, status: i.status,
        // Account/library IDs never leave plain — masked only.
        library_id: i.masked?.libraryId || null,
        library_id_set: !!i.masked?.libraryId,
        webhook_secret_set: !!i.masked?.webhookSecret })) };
};
// Masking contract (v1.0.13): NO plain secret and NO plain
// account/library/page/chat/token ID ever leaves this API —
// password-kind fields and ID fields return masked (••••last4)
// in both fields{} and masked{}, plus field_status/secrets_set
// so the UI can show "set" without the value. Only genuinely
// public config stays plain (channel @handle, bucket, hostname,
// from address, GA measurement ID, sanitized base URL). A masked
// placeholder sent back on save is ignored server-side (the
// stored value is kept), so editing a card can never overwrite
// a real credential with its own mask.
const ID_KEYS = new Set(['accountId', 'account_id', 'libraryId',
  'library_id', 'tokenId', 'token_id', 'zoneId', 'zone_id',
  'propertyId', 'property_id', 'pageId', 'page_id', 'chatId',
  'chat_id', 'customerSubdomain']);
const isMaskedValue = (v) => /^\u2022+/.test(String(v || '').trim());
function publicTextKeys(meta) {
  const keys = new Set((meta?.fields || [])
    .filter((f) => f.kind === 'text' && !ID_KEYS.has(f.key))
    .map((f) => f.key));
  keys.add('base_url'); keys.add('baseUrl');
  return keys;
}
// Base URL is config, but a pasted one may carry ?api_key=... —
// strip query/hash/credentials before it is stored or returned.
function sanitizeBaseUrl(v) {
  try {
    const u = new URL(String(v || '').trim());
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    u.search = ''; u.hash = ''; u.username = ''; u.password = '';
    return u.toString().replace(/\/$/, '');
  } catch { return null; }
}
function shapeItem(row) {
  const meta = providerMeta(row.provider);
  const enc = row.fields_encrypted || {};
  const textKeys = publicTextKeys(meta);
  const fields = {}, masked = {}, fieldStatus = {}, secretsSet = [];
  for (const k of Object.keys(enc)) {
    let plain = null;
    try { plain = decryptValue(enc[k]); } catch { /* unreadable */ }
    if (plain == null && row.masked?.[k] != null
        && !isMaskedValue(row.masked[k]) && textKeys.has(k))
      plain = row.masked[k];
    if (textKeys.has(k)) {
      const v = (k === 'base_url' || k === 'baseUrl')
        ? sanitizeBaseUrl(plain) : plain;
      if (v != null) { fields[k] = v; masked[k] = v; }
    } else {
      // Secret / ID: masked only. Recompute from the decrypted
      // value when the stored masked copy is a legacy plain
      // value (old rows stored accountId plain in masked{}).
      const stored = row.masked?.[k];
      const m = isMaskedValue(stored) ? stored
        : plain != null ? maskValue(plain)
        : stored != null ? maskValue(stored) : '••••';
      fields[k] = m; masked[k] = m; secretsSet.push(k);
    }
    fieldStatus[k] = 'set';
  }
  const baseUrl = fields.base_url || fields.baseUrl || null;
  if (baseUrl) { masked.base_url = baseUrl; masked.baseUrl = baseUrl; }
  const { fields_encrypted, ...rest } = row;
  return { ...rest,
    provider: canonicalProvider(row.provider),
    provider_key: normalizeProvider(row.provider),
    canonical_provider: canonicalProvider(row.provider),
    name: meta?.name || row.provider,
    group: meta?.group || 'Other',
    label: row.label || providerName(row.provider),
    saved: true, connected: row.status === 'ready',
    encrypted: true, field_status: fieldStatus,
    secrets_set: secretsSet,
    check: { status: row.status, note: row.check_note || null,
      last_checked_at: row.last_checked_at || null,
      last_checked_ago: row.last_checked_at
        ? require('../../utils/time').timeAgo(row.last_checked_at)
        : null },
    fields, masked, base_url: baseUrl, baseUrl };
}
const blankItem = (meta) => ({ id: null,
  provider: canonicalProvider(meta.provider),
  provider_key: meta.provider,
  canonical_provider: canonicalProvider(meta.provider),
  label: meta.name, name: meta.name, group: meta.group,
  status: 'not_connected', saved: false, connected: false,
  check: { status: 'not_connected', note: null, last_checked_at: null },
  fields: {}, masked: {}, base_url: null, baseUrl: null,
  last_checked_at: null, check_note: null });

router.get('/v1/admin/api-keys', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return res.json({ connected: false,
    items: PROVIDERS.map(blankItem), instances: [],
    ...catalogPayload(), encryption_key_set: hasEncryptionKey(),
    bunny_webhook: bunnyWebhookInfo(req),
    note: 'Database not connected yet' });
  // Legacy generic Telegram -> public bot (+ same-token merge),
  // and stale unchecked Telegram/Sentry/R2 rows get a real check
  // right now (persisted) instead of sitting on "not checked".
  await healProviderInstances();
  let rows;
  try {
    ({ rows } = await q(
      `SELECT id,provider,label,status,masked,fields_encrypted,
              last_checked_at,check_note,created_at,updated_at
       FROM api_keys ORDER BY created_at ASC, id ASC`));
  } catch {
    // label column missing = v1.0.8 migration not run yet.
    ({ rows } = await q(
      `SELECT id,provider,NULL AS label,status,masked,fields_encrypted,
              last_checked_at,check_note,created_at,updated_at
       FROM api_keys ORDER BY created_at ASC, id ASC`));
  }
  const instances = rows.map(shapeItem);
  // Per-instance title count (Bunny One/Two cards show real usage).
  const titleCounts = await q(
    `SELECT provider_instance_id, count(DISTINCT title_id)::int AS n
     FROM sources WHERE provider_instance_id IS NOT NULL
     GROUP BY provider_instance_id`).catch(() => ({ rows: [] }));
  const countByInstance = Object.fromEntries(
    titleCounts.rows.map((r) => [r.provider_instance_id, r.n]));
  for (const i of instances) {
    i.titles_count = countByInstance[i.id] || 0;
    i.titles = i.titles_count;
  }
  const items = [];
  for (const meta of PROVIDERS) {
    const mine = instances.filter((i) => i.provider_key === meta.provider);
    if (mine.length) items.push(...mine);
    else items.push(blankItem(meta));
  }
  for (const i of instances) // unknown/legacy provider rows stay visible
    if (!providerMeta(i.provider_key)) items.push(i);
  // GA two doors, one value: saved in Site/SEO but no instance
  // yet (legacy) — the GA card shows that same ID as Ready
  // instead of pretending nothing is connected.
  const gaItem = items.find((i) => i.provider_key === 'google-analytics');
  if (gaItem && !gaItem.saved) {
    const { getSetting } = require('../../repositories/settings');
    const site = (await getSetting('site', {}).catch(() => ({ value: {} })))
      .value || {};
    const gaId = site.googleAnalyticsId ?? site.google_analytics_id
      ?? site.ga_measurement_id ?? null;
    if (gaId) {
      // Same truth as Site/SEO + public site-config: only a
      // valid G- measurement ID counts as connected.
      const gaValid = /^G-[A-Z0-9]{4,}$/i.test(String(gaId));
      gaItem.status = gaValid ? 'ready' : 'failed';
      gaItem.connected = gaValid;
      gaItem.saved = true;
      gaItem.fields = { measurementId: gaId };
      gaItem.masked = { measurementId: gaId };
      gaItem.check = { status: gaItem.status,
        note: gaValid
          ? 'Saved in Site/SEO — same measurement ID here'
          : 'Saved GA ID is not a valid G- measurement ID',
        last_checked_at: null };
      gaItem.check_note = gaItem.check.note;
    }
  }
  res.json({ connected: true, encryption_key_set: hasEncryptionKey(),
    items, instances, ...catalogPayload(),
    bunny_webhook: bunnyWebhookInfo(req, instances) });
}));

// Provider-level check: re-run the REAL checker for the best
// saved instance of a provider (or one instance by id) and
// persist Ready/Failed + reason + time. Nothing saved = honest
// not_connected (never a fake Ready). This is the endpoint the
// OpenSubtitles / Telegram cards' "check" reads.
async function runProviderCheck(req, res) {
  const { rateLimited } = require('../../services/auth/adminSession');
  if (rateLimited(`provider-check:${req.admin?.id || 'admin'}`, 60))
    return res.status(429).json({ error: 'Too many provider checks' });
  const b = { ...(req.query || {}), ...(req.body || {}) };
  let id = isUuid(b.id) ? b.id : null;
  if (!id && b.provider) {
    const provider = normalizeProvider(b.provider);
    if (!API_PROVIDERS.includes(provider))
      return bad(res, 'Unknown provider');
    const { providerVariants } =
      require('../../services/media/providerCatalog');
    const { rows } = await q(
      `SELECT id FROM api_keys WHERE provider = ANY($1)
       ORDER BY (status='ready') DESC, created_at ASC, id ASC
       LIMIT 1`, [providerVariants(provider)])
      .catch(() => ({ rows: [] }));
    if (!rows[0])
      return res.status(501).json({ ok: false, connected: false,
        provider: canonicalProvider(provider),
        status: 'not_connected', code: 'not_connected',
        error: `${providerName(provider)} is not connected — `
          + 'add its key in API Keys first' });
    id = rows[0].id;
  }
  if (!id) return bad(res, 'provider or id is required');
  const done = await recheckInstanceById(id);
  if (!done)
    return res.status(404).json(
      { error: 'API key instance not found' });
  const { rows } = await q(
    `SELECT id,provider,label,status,masked,fields_encrypted,
            last_checked_at,check_note,created_at,updated_at
     FROM api_keys WHERE id=$1`, [id]);
  const item = rows[0] ? shapeItem(rows[0]) : null;
  return res.json({ ok: done.status === 'ready',
    connected: done.status === 'ready',
    provider: item?.provider || canonicalProvider(done.provider),
    status: done.status, check: done.check, item });
}
router.get('/v1/admin/api-keys/check', wrap(runProviderCheck));
router.post('/v1/admin/api-keys/check', requireDb,
  wrap(runProviderCheck));

// Encrypt + auto-check a merged field set. base_url/baseUrl are kept
// as given (not secret, but stored encrypted like everything else;
// only the plain base URL is ever read back for the form).
async function prepareSave(provider, plain) {
  const check = await checkProvider(provider, plain);
  const meta = providerMeta(provider);
  const textKeys = publicTextKeys(meta);
  const encrypted = {}, masked = {};
  for (const [k, v] of Object.entries(plain)) {
    // An unsanitizable base URL (may carry ?api_key=...) is
    // dropped, never stored raw in encrypted+masked copies.
    const value = ['base_url', 'baseUrl', 'baseURL'].includes(k)
      ? sanitizeBaseUrl(v) : v;
    if (value == null) continue;
    encrypted[k] = encryptValue(value);
    masked[k] = textKeys.has(k) ? value : maskValue(value);
  }
  return { check, encrypted, masked };
}
const FIELD_ALIASES = new Set(['base_url', 'baseUrl', 'baseURL',
  'api_key', 'library_id', 'account_id', 'chat_id', 'bot_token',
  'worker_url', 'worker_token', 'measurement_id', 'access_key',
  'read_only_api_key', 'webhook_secret', 'cdn_hostname',
  'public_url', 'backup_bucket', 'token_id', 'zone_id', 'page_id',
  'property_id']);
function cleanFields(raw, provider = null) {
  // Trim pasted values; allowlist = this provider's catalog
  // fields + known aliases (arbitrary keys/objects never store).
  const meta = provider ? providerMeta(provider) : null;
  const allowed = meta
    ? new Set([...(meta.fields || []).map((f) => f.key),
        ...FIELD_ALIASES])
    : null;
  return Object.fromEntries(Object.entries(raw || {})
    .filter(([k, v]) => (!allowed || allowed.has(k))
      && k.length <= 64
      && (typeof v === 'string' || typeof v === 'number')
      && v !== '' && String(v).trim() !== '' && !isMaskedValue(v))
    .slice(0, 30)
    .map(([k, v]) => [k, String(v).trim().slice(0, 4096)]));
}
async function labelsOf(provider) {
  const { providerVariants } = require('../../services/media/providerCatalog');
  const { rows } = await q(
    'SELECT label FROM api_keys WHERE provider = ANY($1)',
    [providerVariants(provider)])
    .catch(() => ({ rows: [] }));
  return rows.map((r) => r.label).filter(Boolean);
}

async function createInstance(req, provider, rawFields, label) {
  const plain = cleanFields(rawFields, provider);
  if (!Object.keys(plain).length) return null;
  const finalLabel = String(label || '').trim().slice(0, 80)
    || nextInstanceLabel(provider, await labelsOf(provider));
  const { check, encrypted, masked } = await prepareSave(provider, plain);
  let rows;
  try {
    // Status + reason + check time persist for EVERY verdict
    // (ready/failed/unchecked) — the card always shows when the
    // last real auto-check ran and what it said.
    ({ rows } = await q(
      `INSERT INTO api_keys (provider,label,fields_encrypted,masked,status,check_note,last_checked_at)
       VALUES ($1,$2,$3,$4,$5,$6,now())
       RETURNING id,provider,label,status,masked,fields_encrypted,last_checked_at,check_note,created_at,updated_at`,
      [provider, finalLabel, JSON.stringify(encrypted),
       JSON.stringify(masked), check.status, check.note]));
  } catch (err) {
    if (!/label|unique/i.test(err.message || '')) throw err;
    // Pre-migration DB (provider still UNIQUE, no label column):
    // honest error instead of silently overwriting the one row.
    throw Object.assign(new Error(
      'API-key instances need the v1.0.8 database update — run db/migrations/v1.0.8-api-db.sql, then save again'),
      { status: 409, code: 'migration_required' });
  }
  invalidateProviderInstances(provider);
  try { require('./discover').invalidateDiscoverCache?.(); } catch {}
  await audit(req, 'security', 'API key instance added',
    `${provider} (${finalLabel})`); // never the value
  if (check.status === 'ready') await syncGaSetting(provider, plain);
  return { item: shapeItem(rows[0]), check };
}

async function updateInstance(req, id, rawFields, label) {
  const existing = (await q(
    'SELECT * FROM api_keys WHERE id=$1', [id])).rows[0];
  if (!existing) return 'not_found';
  const plain = {};
  for (const [k, v] of Object.entries(existing.fields_encrypted || {})) {
    try { const d = decryptValue(v); if (d != null) plain[k] = d; }
    catch { /* unreadable old value: drop */ }
  }
  Object.assign(plain, cleanFields(rawFields, existing.provider));
  if (!Object.keys(plain).length) return null;
  const { check, encrypted, masked } =
    await prepareSave(existing.provider, plain);
  const finalLabel = String(label || '').trim().slice(0, 80)
    || existing.label
    || nextInstanceLabel(existing.provider,
      (await labelsOf(existing.provider))
        .filter((l) => l !== existing.label));
  const { rows } = await q(
    `UPDATE api_keys SET label=$1,fields_encrypted=$2,masked=$3,status=$4,
       check_note=$5,last_checked_at=now()
     WHERE id=$6
     RETURNING id,provider,label,status,masked,fields_encrypted,last_checked_at,check_note,created_at,updated_at`,
    [finalLabel, JSON.stringify(encrypted), JSON.stringify(masked),
     check.status, check.note, id]);
  invalidateProviderInstances(existing.provider);
  try { require('./discover').invalidateDiscoverCache?.(); } catch {}
  await audit(req, 'security', 'API key saved',
    `${existing.provider} (${finalLabel})`);
  // Only a Ready GA ID mirrors into Site/SEO — a failed/invalid
  // ID must never overwrite the working one in site-config.
  if (check.status === 'ready')
    await syncGaSetting(existing.provider, plain);
  return { item: shapeItem(rows[0]), check };
}

// GA measurement ID is public config: mirror it into the site
// setting so Site/SEO + public site-config read the same value.
async function syncGaSetting(provider, plain) {
  if (normalizeProvider(provider) !== 'google-analytics') return;
  const gaId = String(plain.measurementId || plain.measurement_id || '')
    .trim().toUpperCase();
  if (!gaId) return;
  const { mergeSetting } = require('../../repositories/settings');
  await mergeSetting('site', { googleAnalyticsId: gaId,
    google_analytics_id: gaId, ga_measurement_id: gaId })
    .catch(() => {});
}

async function deleteInstance(req, id) {
  const { rows } = await q(
    'DELETE FROM api_keys WHERE id=$1 RETURNING provider,label', [id]);
  if (!rows[0]) return null;
  invalidateProviderInstances(rows[0].provider);
  try { require('./discover').invalidateDiscoverCache?.(); } catch {}
  await audit(req, 'security', 'API key instance removed',
    `${rows[0].provider} (${rows[0].label || ''})`);
  // GA two-door sync on delete too: Site/SEO falls back to the
  // next Ready GA instance, or clears when none is left.
  if (normalizeProvider(rows[0].provider) === 'google-analytics') {
    const { providerInstance } =
      require('../../services/media/providerInstances');
    const next = await providerInstance('google-analytics')
      .catch(() => null);
    const gaId = next?.status === 'ready'
      ? (next.fields.measurementId || next.fields.measurement_id || null)
      : null;
    const { mergeSetting } = require('../../repositories/settings');
    await mergeSetting('site', { googleAnalyticsId: gaId,
      google_analytics_id: gaId, ga_measurement_id: gaId })
      .catch(() => {});
  }
  return rows[0];
}

const fieldsOf = (b) => (b.fields && typeof b.fields === 'object'
  ? b.fields
  : Object.fromEntries(Object.entries(b).filter(([k]) =>
      !['provider', 'action', 'id', 'label'].includes(k))));

// POST = new instance (or update/delete dispatch when id/action sent)
router.post('/v1/admin/api-keys', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.action === 'recheck' || b.action === 'check') {
    if (!isUuid(b.id)) return bad(res, 'id is required');
    const done = await recheckInstanceById(b.id);
    if (!done)
      return res.status(404).json({ error: 'API key instance not found' });
    const { rows } = await q(
      `SELECT id,provider,label,status,masked,fields_encrypted,
              last_checked_at,check_note,created_at,updated_at
       FROM api_keys WHERE id=$1`, [b.id]);
    return res.json({ ok: true, connected: true,
      item: rows[0] ? shapeItem(rows[0]) : null,
      check: done.check, status: done.status });
  }
  if (b.action === 'delete' || b.action === 'remove') {
    if (!isUuid(b.id)) return bad(res, 'id is required');
    const gone = await deleteInstance(req, b.id);
    if (!gone) return res.status(404).json({ error: 'API key instance not found' });
    return res.json({ ok: true, connected: true, deleted: b.id,
      provider: gone.provider, label: gone.label });
  }
  if (b.action === 'update' || isUuid(b.id)) {
    if (!isUuid(b.id)) return bad(res, 'id is required');
    const saved = await updateInstance(req, b.id, fieldsOf(b), b.label);
    if (saved === 'not_found')
      return res.status(404).json({ error: 'API key instance not found' });
    if (!saved) return bad(res, 'No key fields provided');
    return res.json({ ok: true, connected: true, ...saved });
  }
  const provider = normalizeProvider(b.provider);
  if (!API_PROVIDERS.includes(provider)) return bad(res, 'Unknown provider');
  const saved = await createInstance(req, provider, fieldsOf(b), b.label);
  if (!saved) return bad(res, 'No key fields provided');
  // 200 (not 201) keeps the old frontend save-dispatch contract.
  res.json({ ok: true, connected: true, ...saved });
}));

router.post('/v1/admin/api-keys/:id/recheck', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return bad(res, 'id is required');
    const done = await recheckInstanceById(req.params.id);
    if (!done)
      return res.status(404).json({ error: 'API key instance not found' });
    const { rows } = await q(
      `SELECT id,provider,label,status,masked,fields_encrypted,
              last_checked_at,check_note,created_at,updated_at
       FROM api_keys WHERE id=$1`, [req.params.id]);
    res.json({ ok: true, connected: true,
      item: rows[0] ? shapeItem(rows[0]) : null,
      check: done.check, status: done.status });
  }));

router.put('/v1/admin/api-keys/:idOrProvider', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  const param = req.params.idOrProvider;
  if (isUuid(param)) {
    const saved = await updateInstance(req, param, fieldsOf(b), b.label);
    if (saved === 'not_found')
      return res.status(404).json({ error: 'API key instance not found' });
    if (!saved) return bad(res, 'No key fields provided');
    return res.json({ ok: true, connected: true, ...saved });
  }
  // Legacy provider PUT: update the first instance, else create One.
  const provider = normalizeProvider(param);
  if (!API_PROVIDERS.includes(provider)) return bad(res, 'Unknown provider');
  const { providerVariants } = require('../../services/media/providerCatalog');
  const first = (await q(
    `SELECT id FROM api_keys WHERE provider = ANY($1)
     ORDER BY created_at ASC, id ASC LIMIT 1`,
    [providerVariants(provider)])).rows[0];
  const saved = first
    ? await updateInstance(req, first.id, fieldsOf(b), b.label)
    : await createInstance(req, provider, fieldsOf(b), b.label);
  if (!saved || saved === 'not_found')
    return bad(res, 'No key fields provided');
  res.json({ ok: true, connected: true, ...saved });
}));

router.delete('/v1/admin/api-keys/:idOrProvider', requireDb, wrap(async (req, res) => {
  const param = req.params.idOrProvider;
  if (isUuid(param)) {
    const gone = await deleteInstance(req, param);
    if (!gone) return res.status(404).json({ error: 'API key instance not found' });
    return res.json({ ok: true, deleted: param, provider: gone.provider,
      label: gone.label, status: 'not_connected' });
  }
  // Legacy provider DELETE: removes every instance of that provider.
  const provider = normalizeProvider(param);
  const { providerVariants } = require('../../services/media/providerCatalog');
  const { rows } = await q(
    'DELETE FROM api_keys WHERE provider = ANY($1) RETURNING id',
    [providerVariants(provider)]);
  invalidateProviderInstances(provider);
  if (provider === 'google-analytics') {
    const { mergeSetting } = require('../../repositories/settings');
    await mergeSetting('site', { googleAnalyticsId: null,
      google_analytics_id: null, ga_measurement_id: null })
      .catch(() => {});
  }
  await audit(req, 'security', 'API key removed', provider);
  res.json({ ok: true, provider: canonicalProvider(provider), deleted: rows.length,
    status: 'not_connected' });
}));

module.exports = router;
