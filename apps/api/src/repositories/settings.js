'use strict';
// Key/value settings table access (honest default when unsaved / no DB).
const { hasDb, q } = require('./db');
const { isPlainObject, cleanObject } = require('../utils/validation');

// 10s in-process cache (v1.0.51): settings are read on hot
// paths (hero toggle, security, auto-post, site) and change
// only through put/merge below, which invalidate at once on
// this instance; another instance catches up within 10s.
const settingCache = new Map(); // key -> {at, row|null}
function invalidateSetting(key) {
  if (key) settingCache.delete(key); else settingCache.clear();
}
async function getSetting(key, fallback = {}) {
  if (!hasDb()) return { value: fallback, source: 'default', connected: false };
  const hit = settingCache.get(key);
  let row;
  if (hit && Date.now() - hit.at < 10000) row = hit.row;
  else {
    const { rows } = await q('SELECT value FROM settings WHERE key=$1', [key]);
    row = rows[0] || null;
    if (settingCache.size > 100) settingCache.clear();
    settingCache.set(key, { at: Date.now(), row });
  }
  return row ? { value: row.value, source: 'saved', connected: true }
    : { value: fallback, source: 'default', connected: true };
}
async function putSetting(key, value) {
  const { rows } = await q(
    `INSERT INTO settings (key,value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value RETURNING value`,
    [key, JSON.stringify(value)]);
  invalidateSetting(key);
  return rows[0].value;
}
// Atomic shallow merge in ONE statement: the old read-modify-write
// lost concurrent updates (two admin saves at once) and spread
// arrays/garbage into the stored object. Non-object patches and
// prototype-polluting keys are dropped; a stored non-object value
// (legacy damage) is replaced by fallback+patch instead of
// crashing the merge.
async function mergeSetting(key, patch, fallback = {}) {
  const clean = cleanObject(patch);
  const base = isPlainObject(fallback) ? cleanObject(fallback) : {};
  const { rows } = await q(
    `INSERT INTO settings (key,value) VALUES ($1,$2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value =
       (CASE WHEN jsonb_typeof(settings.value) = 'object'
             THEN settings.value ELSE $3::jsonb END) || $4::jsonb
     RETURNING value`,
    [key, JSON.stringify({ ...base, ...clean }),
     JSON.stringify(base), JSON.stringify(clean)]);
  invalidateSetting(key);
  return rows[0].value;
}

module.exports = { getSetting, putSetting, mergeSetting, invalidateSetting };
