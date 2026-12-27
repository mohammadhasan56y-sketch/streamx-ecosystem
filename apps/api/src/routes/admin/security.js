'use strict';
// Admin security: sessions, passkeys, recovery codes.
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { hasEncryptionKey, encryptionKeyWorks } =
  require('../../utils/crypto');
const { parseUserAgent } = require('../../utils/clientInfo');
const { generateRecoveryCodes, recoveryCodeStatus } =
  require('../../services/auth/recoveryCodes');
// Honest 2FA truth: no WebAuthn (passkey/Face ID/fingerprint/
// PC QR) and no TOTP verifier exists in this API, so 2FA is
// DISABLED — saved passkey rows (if any) cannot sign anyone
// in and are never reported as "On". Recovery codes DO work
// (one code = one sign-in, POST /v1/auth/recovery-code).
const TWO_FACTOR = {
  enabled: false, available: false,
  status: 'disabled_not_implemented',
  passkey_login: false, face_id: false, fingerprint: false,
  pc_qr: false, totp: false,
  recovery_code_login: true,
  note: 'Passkey/Face ID/fingerprint/PC QR/TOTP sign-in is '
    + 'not implemented in this API and is disabled. Password '
    + 'and one-time recovery codes are the working sign-ins.',
};
const { wrap, notConnected, bad } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, mergeSetting } = require('../../repositories/settings');
const { clearCookieOptions } = require('../../utils/cookies');
const { listIpBans } = require('../../services/ipBans');
const { loadEmbedAllowlist } =
  require('../../services/media/embedAllowlist');

const router = express.Router();
const { isUuid } = require('../../utils/validation');
// Log retention truth: the setting existed with no enforcement.
// Opportunistic cleanup (at most hourly) deletes audit/login/
// auto-post rows older than the clamped retention and expired
// admin sessions. Fire-and-forget: never blocks the page.
let lastRetentionRun = 0;
function enforceRetention(settingValue) {
  if (Date.now() - lastRetentionRun < 3600000) return;
  lastRetentionRun = Date.now();
  const days = Math.min(365, Math.max(7,
    parseInt(settingValue?.log_retention_days, 10) || 30));
  const cutoff = `now() - (${days} || ' days')::interval`;
  for (const table of ['audit_log', 'login_activity',
      'auto_post_log'])
    q(`DELETE FROM ${table} WHERE created_at < ${cutoff}`)
      .catch(() => {});
  q('DELETE FROM admin_sessions WHERE expires_at < now()')
    .catch(() => {});
}

/* ---------------------------------------------------------------- security */
router.get('/v1/admin/security', wrap(async (req, res) => {
  if (!hasDb()) return notConnected(res, { sessions: [], login_activity: [],
    audit_log: [], passkeys: [], recovery_remaining: null,
    ipBans: [], ip_bans: [],
    log_retention_days: 30 });
  const [sessions, activity, auditRows, passkeys, recovery, setting,
    ipBans] =
    await Promise.all([
      q(`SELECT s.id,s.device,s.browser,s.ip,s.last_seen_at,s.created_at,
           a.username, (s.id=$1) AS is_current
         FROM admin_sessions s JOIN admins a ON a.id=s.admin_id
         WHERE s.expires_at > now() ORDER BY s.last_seen_at DESC`,
        [req.admin?.session_id || null]),
      q(`SELECT * FROM login_activity ORDER BY created_at DESC LIMIT 50`),
      q(`SELECT * FROM audit_log
         ${req.query.category ? 'WHERE category=$1' : ''}
         ORDER BY created_at DESC LIMIT 50`,
        req.query.category ? [req.query.category] : []),
      q(`SELECT id,label,created_at,last_used_at FROM passkeys
         WHERE admin_id=$1 ORDER BY created_at`, [req.admin?.id || null]),
      q(`SELECT count(*)::int AS n FROM recovery_codes
         WHERE admin_id=$1 AND used_at IS NULL`, [req.admin?.id || null]),
      getSetting('security', { log_retention_days: 30, session_hours: 24 }),
      listIpBans(),
    ]);
  const maskIp = (ip) => ip ? String(ip).replace(/(\d+\.\d+)\..*/, '$1.••.••') : null;
  enforceRetention(setting.value);
  const { timeAgo } = require('../../utils/time');
  // Audit log: raw UUIDs in action/detail resolve to real
  // names (title / admin); an unresolvable UUID is dropped,
  // never shown raw.
  const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  const uuids = [...new Set(auditRows.rows.flatMap((a) =>
    `${a.action || ''} ${a.detail || ''}`.match(uuidRe) || []))];
  const nameById = new Map();
  if (uuids.length) {
    const [tRows, aRows] = await Promise.all([
      q('SELECT id,title AS name FROM titles WHERE id = ANY($1)',
        [uuids]).catch(() => ({ rows: [] })),
      q('SELECT id,username AS name FROM admins WHERE id = ANY($1)',
        [uuids]).catch(() => ({ rows: [] })),
    ]);
    for (const r of [...tRows.rows, ...aRows.rows])
      if (r.name) nameById.set(String(r.id).toLowerCase(), r.name);
  }
  const deUuid = (text) => text == null ? text
    : String(text).replace(uuidRe, (m) =>
        nameById.get(m.toLowerCase()) || '')
        .replace(/\s{2,}/g, ' ').trim();
  const shapeAudit = (a) => ({ ...a, ip: maskIp(a.ip),
    action: deUuid(a.action), detail: deUuid(a.detail),
    at: a.created_at, time_ago: timeAgo(a.created_at),
    ago: timeAgo(a.created_at) });
  const shapedSessions = sessions.rows.map((s) => {
    const info = parseUserAgent(s.browser, s.device);
    return { ...s, ip: maskIp(s.ip),
      device: info.device, browser: info.browser,
      os: info.os, device_label: info.label,
      user_agent: info.user_agent,
      current: s.is_current, at: s.last_seen_at,
      time_ago: timeAgo(s.last_seen_at),
      ago: timeAgo(s.last_seen_at) };
  });
  res.json({ connected: true, settings: setting.value,
    log_retention_days: setting.value.log_retention_days ?? 30,
    encryption_key_set: hasEncryptionKey(),
    encryption_key_works: encryptionKeyWorks(),
    two_factor: TWO_FACTOR, twoFactor: TWO_FACTOR,
    sessions: shapedSessions,
    devices: shapedSessions,
    login_activity: activity.rows.map((a) => ({ ...a,
      ip: maskIp(a.ip), at: a.created_at,
      time_ago: timeAgo(a.created_at), ago: timeAgo(a.created_at) })),
    loginActivity: activity.rows.map((a) => ({ ...a,
      ip: maskIp(a.ip), at: a.created_at,
      time_ago: timeAgo(a.created_at), ago: timeAgo(a.created_at) })),
    audit_log: auditRows.rows.map(shapeAudit),
    auditLog: auditRows.rows.map(shapeAudit),
    passkeys: passkeys.rows.map((pk) => ({ ...pk,
      name: pk.label || 'Passkey',
      label: pk.label || 'Passkey',
      time_ago: timeAgo(pk.last_used_at || pk.created_at) })),
    ipBans, ip_bans: ipBans,
    recovery_remaining: recovery.rows[0].n,
    recoveryRemaining: recovery.rows[0].n,
    passkey_count: passkeys.rows.length,
    // Never "On": passkey sign-in is not implemented (above).
    adminPasskey: 'Not available', faceId: 'Not available',
    fingerprint: 'Not available', pcQr: 'Not available',
    active_sessions: sessions.rows.length,
    failed_logins_50: activity.rows.filter(
      (a) => /fail|block/i.test(String(a.result || a.status || ''))).length,
    ip_ban_count: ipBans.length });
}));
router.delete('/v1/admin/security/sessions/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Session id is not valid');
  const { rows } = await q(
    'DELETE FROM admin_sessions WHERE id=$1 AND admin_id=$2 RETURNING id',
    [req.params.id, req.admin.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Session not found' });
  require('../../services/auth/adminSession').invalidateAdminSession();
  await audit(req, 'security', 'Session logged out', req.params.id);
  res.json({ ok: true });
}));
router.post('/v1/admin/security/logout-everywhere', requireDb, wrap(async (req, res) => {
  await q('DELETE FROM admin_sessions WHERE admin_id=$1', [req.admin.id]);
  require('../../services/auth/adminSession').invalidateAdminSession();
  res.clearCookie('sx_admin', clearCookieOptions(req));
  res.json({ ok: true, note: 'All sessions logged out, including this device' });
}));
router.delete('/v1/admin/security/passkeys/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Passkey id is not valid');
  const { rows } = await q(
    'DELETE FROM passkeys WHERE id=$1 AND admin_id=$2 RETURNING label',
    [req.params.id, req.admin.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Passkey not found' });
  await audit(req, 'security', 'Passkey removed', rows[0].label);
  res.json({ ok: true });
}));
// Recovery codes: generated fresh, shown ONCE (codes +
// recoveryCodes + recovery_codes aliases for the admin page),
// only hashes stored. GET is the view API: remaining count +
// dates only — plaintext cannot be viewed again.
router.get('/v1/admin/security/recovery-codes', wrap(async (req, res) => {
  if (!hasDb()) return notConnected(res,
    { remaining: null, recovery_remaining: null, codes: null });
  const status = await recoveryCodeStatus(req.admin.id);
  res.json({ connected: true, ok: true, ...status,
    recoveryCodes: null, recovery_codes: null });
}));
router.post('/v1/admin/security/recovery-codes', requireDb, wrap(async (req, res) => {
  const codes = await generateRecoveryCodes(req.admin.id);
  await audit(req, 'security', 'Recovery codes generated');
  res.json({ ok: true, connected: true, codes,
    recoveryCodes: codes, recovery_codes: codes,
    recovery_remaining: codes.length,
    recoveryRemaining: codes.length,
    note: 'Shown once — store them safely. Each code signs '
      + 'you in once at the admin login (Recovery code).' });
}));


// Dedicated section payloads (owner 2026-12-25): each Security
// page (/security, /security/sessions, /security/login-activity,
// /security/sign-in-methods, /security/audit-log) loads ONLY its
// own data — the audit page no longer waits for sessions,
// passkeys, IP bans and login rows it never shows.
const SECURITY_SECTIONS = ['account', 'sessions', 'login', 'methods', 'audit'];
router.get('/v1/admin/security/:section', wrap(async (req, res) => {
  const section = req.params.section;
  if (!SECURITY_SECTIONS.includes(section))
    return res.status(404).json({ error: 'Unknown security section' });
  if (!hasDb()) return notConnected(res, { section, sessions: [],
    login_activity: [], loginActivity: [], audit_log: [], auditLog: [],
    passkeys: [], recovery_remaining: null, recoveryRemaining: null,
    ipBans: [], ip_bans: [], log_retention_days: 30 });
  const { timeAgo } = require('../../utils/time');
  const maskIp = (ip) => ip ? String(ip).replace(/(\d+\.\d+)\..*/, '$1.••.••') : null;
  const base = { connected: true, section,
    encryption_key_set: hasEncryptionKey(),
    encryption_key_works: encryptionKeyWorks(),
    two_factor: TWO_FACTOR, twoFactor: TWO_FACTOR,
    adminPasskey: 'Not available', faceId: 'Not available',
    fingerprint: 'Not available', pcQr: 'Not available' };
  if (section === 'account') {
    const [sessions, passkeys, ipBans, setting, embedHosts,
      allowlist] = await Promise.all([
      q(`SELECT count(*)::int AS n FROM admin_sessions
         WHERE expires_at > now()`),
      q(`SELECT count(*)::int AS n FROM passkeys WHERE admin_id=$1`,
        [req.admin?.id || null]),
      listIpBans(),
      getSetting('security', { log_retention_days: 30, session_hours: 24 }),
      // Blocked embed hosts (preview-2 Security): catalog embed
      // hosts that exact-host enforcement blocks at play — the
      // same query/truth as Media Server, never a second rule.
      q(`SELECT lower(substring(url from '^https?://([^/:?#]+)'))
            AS host,
          count(*)::int AS sources,
          count(DISTINCT title_id)::int AS titles
        FROM sources WHERE kind='embed' AND url IS NOT NULL
          AND btrim(url) <> ''
        GROUP BY 1 ORDER BY sources DESC, host LIMIT 100`)
        .catch(() => ({ rows: [] })),
      loadEmbedAllowlist().catch(() => ({ configured: false,
        hosts: new Set(), list: [] })),
    ]);
    enforceRetention(setting.value);
    const blockedEmbedHosts = embedHosts.rows
      .filter((h) => h.host && allowlist.configured
        && !allowlist.hosts.has(h.host));
    return res.json({ ...base, settings: setting.value,
      log_retention_days: setting.value.log_retention_days ?? 30,
      active_sessions: sessions.rows[0].n,
      passkey_count: passkeys.rows[0].n,
      ip_ban_count: ipBans.length, ipBans, ip_bans: ipBans,
      session_hours: setting.value.session_hours ?? 24,
      embed_allowlist_configured: !!allowlist.configured,
      embed_allowlisted_hosts: allowlist.list || [],
      blocked_embed_hosts: blockedEmbedHosts,
      blocked_embed_sources: blockedEmbedHosts
        .reduce((sum, h) => sum + (h.sources || 0), 0),
      // Counts only — the lists live on their own pages.
      sessions: [], passkeys: [] });
  }
  if (section === 'sessions') {
    const sessions = await q(
      `SELECT s.id,s.device,s.browser,s.ip,s.last_seen_at,s.created_at,
         a.username, (s.id=$1) AS is_current
       FROM admin_sessions s JOIN admins a ON a.id=s.admin_id
       WHERE s.expires_at > now() ORDER BY s.last_seen_at DESC`,
      [req.admin?.session_id || null]);
    const shaped = sessions.rows.map((row) => {
      const info = parseUserAgent(row.browser, row.device);
      return { ...row, ip: maskIp(row.ip), device: info.device,
        browser: info.browser, os: info.os, device_label: info.label,
        user_agent: info.user_agent, current: row.is_current,
        at: row.last_seen_at, time_ago: timeAgo(row.last_seen_at),
        ago: timeAgo(row.last_seen_at) };
    });
    return res.json({ ...base, sessions: shaped, devices: shaped,
      active_sessions: shaped.length });
  }
  if (section === 'login') {
    const activity = await q(
      `SELECT * FROM login_activity ORDER BY created_at DESC LIMIT 50`);
    const rows = activity.rows.map((a) => ({ ...a, ip: maskIp(a.ip),
      at: a.created_at, time_ago: timeAgo(a.created_at),
      ago: timeAgo(a.created_at) }));
    return res.json({ ...base, login_activity: rows, loginActivity: rows,
      failed_logins_50: rows.filter(
        (a) => /fail|block/i.test(String(a.result || a.status || ''))).length });
  }
  if (section === 'methods') {
    const [passkeys, recovery] = await Promise.all([
      q(`SELECT id,label,created_at,last_used_at FROM passkeys
         WHERE admin_id=$1 ORDER BY created_at`, [req.admin?.id || null]),
      q(`SELECT count(*)::int AS n FROM recovery_codes
         WHERE admin_id=$1 AND used_at IS NULL`, [req.admin?.id || null]),
    ]);
    return res.json({ ...base,
      passkeys: passkeys.rows.map((pk) => ({ ...pk,
        name: pk.label || 'Passkey', label: pk.label || 'Passkey',
        time_ago: timeAgo(pk.last_used_at || pk.created_at) })),
      passkey_count: passkeys.rows.length,
      recovery_remaining: recovery.rows[0].n,
      recoveryRemaining: recovery.rows[0].n });
  }
  // audit
  const auditRows = await q(
    `SELECT * FROM audit_log
     ${req.query.category ? 'WHERE category=$1' : ''}
     ORDER BY created_at DESC LIMIT 50`,
    req.query.category ? [req.query.category] : []);
  const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  const uuids = [...new Set(auditRows.rows.flatMap((a) =>
    `${a.action || ''} ${a.detail || ''}`.match(uuidRe) || []))];
  const nameById = new Map();
  if (uuids.length) {
    const [tRows, aRows] = await Promise.all([
      q('SELECT id,title AS name FROM titles WHERE id = ANY($1)',
        [uuids]).catch(() => ({ rows: [] })),
      q('SELECT id,username AS name FROM admins WHERE id = ANY($1)',
        [uuids]).catch(() => ({ rows: [] })),
    ]);
    for (const r of [...tRows.rows, ...aRows.rows])
      if (r.name) nameById.set(String(r.id).toLowerCase(), r.name);
  }
  const deUuid = (text) => text == null ? text
    : String(text).replace(uuidRe, (m) =>
        nameById.get(m.toLowerCase()) || '')
        .replace(/\s{2,}/g, ' ').trim();
  const rows = auditRows.rows.map((a) => ({ ...a, ip: maskIp(a.ip),
    action: deUuid(a.action), detail: deUuid(a.detail),
    at: a.created_at, time_ago: timeAgo(a.created_at),
    ago: timeAgo(a.created_at) }));
  return res.json({ ...base, audit_log: rows, auditLog: rows });
}));

// IP bans (admin security): dedicated read + ban/unban. A ban
// applies immediately (middleware cache invalidated here;
// other instances within 15s) and answers with the list.
router.get('/v1/admin/ip-bans', wrap(async (req, res) => {
  const ipBans = await listIpBans();
  res.json({ connected: hasDb(), ipBans, ip_bans: ipBans,
    items: ipBans });
}));
async function unbanIp(req, res, ref) {
  if (!ref) return bad(res, 'id or ip is required');
  const { rows } = isUuid(ref)
    ? await q('DELETE FROM ip_bans WHERE id=$1 RETURNING ip', [ref])
    : await q('DELETE FROM ip_bans WHERE ip=$1 RETURNING ip', [ref]);
  if (!rows[0])
    return res.status(404).json({ error: 'IP ban not found' });
  require('../../middleware/ipBan').invalidateIpBanCache();
  await audit(req, 'security', 'IP unbanned', rows[0].ip);
  const ipBans = await listIpBans();
  return res.json({ ok: true, connected: true, unbanned: rows[0].ip,
    ip: rows[0].ip, ipBans, ip_bans: ipBans, items: ipBans });
}
router.post('/v1/admin/ip-bans', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (['unban', 'ip-unban', 'ip_unban', 'delete', 'remove']
      .includes(b.action))
    return unbanIp(req, res, b.id || b.ip);
  if (['ban', 'ip-ban', 'ip_ban'].includes(b.action)) {
    const { cleanIp } = require('../../utils/clientInfo');
    const ip = cleanIp(b.ip);
    if (!ip) return bad(res, 'A valid ip is required');
    await q(`INSERT INTO ip_bans (ip,reason,created_by) VALUES ($1,$2,$3)
             ON CONFLICT (ip) DO NOTHING`,
      [ip, b.reason ? String(b.reason).slice(0, 200) : null,
       req.admin?.id || null]);
    require('../../middleware/ipBan').invalidateIpBanCache();
    await audit(req, 'security', 'IP banned', ip);
    const ipBans = await listIpBans();
    return res.json({ ok: true, connected: true, banned: ip,
      ipBans, ip_bans: ipBans, items: ipBans });
  }
  return bad(res, `Unknown ip-bans action: ${b.action || '(none)'}`);
}));
router.delete('/v1/admin/ip-bans/:idOrIp', requireDb,
  wrap(async (req, res) =>
    unbanIp(req, res, decodeURIComponent(req.params.idOrIp))));


// Frontend save dispatch: POST /v1/admin/security { action, ... }
router.post('/v1/admin/security', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.action === 'recognise-session') {
    if (!b.id || !isUuid(b.id)) return bad(res, 'id is required');
    const cur = (await getSetting('recognised_sessions', { ids: [] })).value;
    await mergeSetting('recognised_sessions',
      { ids: [...new Set([...(cur.ids || []), b.id])].slice(-100) });
    await audit(req, 'security', 'Session recognised', b.id);
    return res.json({ ok: true, connected: true });
  }
  if (b.action === 'logout-session') {
    if (!isUuid(b.id)) return bad(res, 'Session id is not valid');
    const { rows } = await q(
      'DELETE FROM admin_sessions WHERE id=$1 AND admin_id=$2 RETURNING id',
      [b.id, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Session not found' });
    require('../../services/auth/adminSession').invalidateAdminSession();
    await audit(req, 'security', 'Session logged out', b.id);
    return res.json({ ok: true, connected: true });
  }
  if (b.action === 'logout-everywhere') {
    await q('DELETE FROM admin_sessions WHERE admin_id=$1', [req.admin.id]);
    require('../../services/auth/adminSession').invalidateAdminSession();
    res.clearCookie('sx_admin', clearCookieOptions(req));
    await audit(req, 'security', 'Logged out everywhere');
    return res.json({ ok: true, connected: true,
      note: 'All sessions logged out, including this device' });
  }
  if (b.action === 'remove-passkey') {
    if (!isUuid(b.id)) return bad(res, 'Passkey id is not valid');
    const { rows } = await q(
      'DELETE FROM passkeys WHERE id=$1 AND admin_id=$2 RETURNING label',
      [b.id, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Passkey not found' });
    await audit(req, 'security', 'Passkey removed', rows[0].label);
    return res.json({ ok: true, connected: true });
  }
  if (b.action === 'generate-recovery-codes'
      || b.action === 'recovery-codes') {
    const codes = await generateRecoveryCodes(req.admin.id);
    await audit(req, 'security', 'Recovery codes generated');
    return res.json({ ok: true, connected: true, codes,
      recoveryCodes: codes, recovery_codes: codes,
      recovery_remaining: codes.length,
      recoveryRemaining: codes.length,
      note: 'Shown once — store them safely. Each code signs '
        + 'you in once at the admin login (Recovery code).' });
  }
  if (b.action === 'view-recovery-codes'
      || b.action === 'recovery-status') {
    const status = await recoveryCodeStatus(req.admin.id);
    return res.json({ ok: true, connected: true, ...status,
      recoveryCodes: null, recovery_codes: null });
  }
  if (['ip-unban', 'ip_unban', 'unban-ip'].includes(b.action)) {
    const ref = b.id || b.ip;
    if (!ref) return bad(res, 'id or ip is required');
    const { isUuid } = require('../../utils/validation');
    const { rows } = isUuid(ref)
      ? await q('DELETE FROM ip_bans WHERE id=$1 RETURNING ip', [ref])
      : await q('DELETE FROM ip_bans WHERE ip=$1 RETURNING ip', [ref]);
    if (!rows[0])
      return res.status(404).json({ error: 'IP ban not found' });
    require('../../middleware/ipBan').invalidateIpBanCache();
  await audit(req, 'security', 'IP unbanned', rows[0].ip);
    const ipBans = await listIpBans();
    return res.json({ ok: true, connected: true,
      unbanned: rows[0].ip, ipBans, ip_bans: ipBans });
  }
  if (b.action === 'clear-login-history'
      || b.action === 'clear-audit-log') {
    // Owner clean (v1.0.45): history rows only — sessions,
    // passkeys, bans and all content data stay untouched.
    const table = b.action === 'clear-login-history'
      ? 'login_activity' : 'audit_log';
    const { rowCount } = await q(`DELETE FROM ${table}`)
      .catch(() => ({ rowCount: 0 }));
    if (table === 'login_activity')
      await audit(req, 'security', 'Login history cleared',
        `${rowCount || 0} entries`);
    return res.json({ ok: true, connected: true,
      cleared: rowCount || 0 });
  }
  if (b.action === 'settings') {
    const saved = await mergeSetting('security', b.settings || {},
      { log_retention_days: 30, session_hours: 24 });
    await audit(req, 'security', 'Security settings saved');
    return res.json({ ok: true, connected: true, settings: saved });
  }
  return bad(res, `Unknown security action: ${b.action || '(none)'}`);
}));

module.exports = router;
