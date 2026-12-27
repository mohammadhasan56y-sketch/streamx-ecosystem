'use strict';
// Admin login throttling + admin session cookie lifecycle.
const { hasDb, q } = require('../../repositories/db');
const { clientIp } = require('../../utils/clientInfo');
const { randomToken, sha256 } = require('../../utils/crypto');
const { sessionCookieOptions } = require('../../utils/cookies');

const loginAttempts = new Map(); // ip+username -> {count, until}
const MAX_ATTEMPT_KEYS = 10000;
function pruneAttempts() {
  const now = Date.now();
  for (const [k, a] of loginAttempts)
    if (a.until <= now) loginAttempts.delete(k);
  // Hard bound: an attacker spraying unique keys must not grow
  // this map without limit (oldest entries drop first).
  while (loginAttempts.size > MAX_ATTEMPT_KEYS)
    loginAttempts.delete(loginAttempts.keys().next().value);
}
function throttled(key, limit = 10) {
  const a = loginAttempts.get(key);
  return !!(a && a.count >= limit && a.until > Date.now());
}
function noteAttempt(key, ok) {
  if (ok) return loginAttempts.delete(key);
  if (loginAttempts.size > MAX_ATTEMPT_KEYS) pruneAttempts();
  const a = loginAttempts.get(key) || { count: 0, until: 0 };
  a.count += 1; a.until = Date.now() + 15 * 60 * 1000;
  loginAttempts.set(key, a);
}
// Generic fixed-window limiter for register / reset / code
// endpoints (same bounded map, count = attempts in window).
function rateLimited(key, limit = 10) {
  if (throttled(key, limit)) return true;
  noteAttempt(key, false);
  return false;
}
async function startAdminSession(req, res, admin) {
  const token = randomToken();
  // Security setting session_hours is the truth (was hardcoded
  // 24 while the admin page saved a different value).
  let hours = 24;
  try {
    const { getSetting } = require('../../repositories/settings');
    const v = (await getSetting('security', {})).value || {};
    const n = Number(v.session_hours ?? v.sessionHours);
    if (Number.isFinite(n) && n >= 1) hours = Math.min(168, n);
  } catch { /* default 24h */ }
  await q(`INSERT INTO admin_sessions (admin_id,token_hash,device,browser,ip,expires_at)
           VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval)`,
    [admin.id, sha256(token),
     String(req.headers['x-device'] || '').slice(0, 80) || null,
     String(req.headers['user-agent'] || '').slice(0, 512) || null,
     clientIp(req), String(hours)]);
  res.cookie('sx_admin', token, sessionCookieOptions(req, hours * 3600 * 1000));
}
// 15s session cache (v1.0.51): every admin request paid one
// session JOIN round-trip, and admin pages fire many in
// parallel. Logout/revoke invalidate on this instance at
// once; another instance catches up within 15s. Only
// positive hits cache — a fresh login is never blocked by a
// cached miss.
const sessionCache = new Map(); // tokenHash -> {at, admin}
function invalidateAdminSession(tokenHash) {
  if (tokenHash) sessionCache.delete(tokenHash);
  else sessionCache.clear();
}
async function currentAdmin(req) {
  const token = req.cookies?.sx_admin;
  if (!token || !hasDb()) return null;
  const hash = sha256(token);
  const hit = sessionCache.get(hash);
  if (hit && Date.now() - hit.at < 15000) return hit.admin;
  const { rows } = await q(
    `SELECT a.id, a.username, s.id AS session_id,
            s.last_seen_at AS session_last_seen
     FROM admin_sessions s
     JOIN admins a ON a.id = s.admin_id
     WHERE s.token_hash=$1 AND s.expires_at > now()`, [hash]);
  if (!rows[0]) return null;
  // last_seen write at most once a minute per session: updating
  // on every authenticated request is pure write amplification.
  const seen = rows[0].session_last_seen
    ? new Date(rows[0].session_last_seen).getTime() : 0;
  if (Date.now() - seen > 60000)
    q('UPDATE admin_sessions SET last_seen_at=now() WHERE id=$1',
      [rows[0].session_id]).catch(() => {});
  if (sessionCache.size > 100) sessionCache.clear();
  sessionCache.set(hash, { at: Date.now(), admin: rows[0] });
  return rows[0];
}

module.exports = { throttled, noteAttempt, rateLimited,
  startAdminSession, currentAdmin, invalidateAdminSession };
