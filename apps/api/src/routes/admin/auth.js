'use strict';
// Admin auth: status / first-run setup / login / logout /
// recovery-code sign-in / email code. Mounted BEFORE the guard.
//
// Sign-in method truth (GET /v1/auth/status `methods`):
// - password: always on.
// - recovery: on only while unused recovery codes exist
//   (Security generates them; each signs in exactly once).
// - email_code: on only when ADMIN_EMAIL is configured AND a
//   Ready Resend instance can send — otherwise honestly off
//   (501 on use, never a claimed send).
// - passkey / face_id / fingerprint / pc_qr / totp: OFF.
//   There is no WebAuthn/TOTP verification in this API, so
//   they are disabled honestly instead of faking a sign-in.
const express = require('express');
const crypto = require('crypto');
const { clientIp } = require('../../utils/clientInfo');
const { hasDb, q, withTransaction } = require('../../repositories/db');
const { hashPassword, verifyPassword, sha256,
  MAX_PASSWORD_LEN, DUMMY_PASSWORD_HASH, codeHash,
  codeHashMatches } =
  require('../../utils/crypto');
const { wrap, bad, noStore } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { throttled, noteAttempt, rateLimited,
  startAdminSession, currentAdmin } =
  require('../../services/auth/adminSession');
const { consumeRecoveryCode } =
  require('../../services/auth/recoveryCodes');
const { getSetting, putSetting } =
  require('../../repositories/settings');
const { clearCookieOptions } = require('../../utils/cookies');

const router = express.Router();
const adminEmail = () =>
  String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();

async function resendReady() {
  try {
    const { providerInstance } =
      require('../../services/media/providerInstances');
    const inst = await providerInstance('resend');
    return inst && inst.status === 'ready' ? inst : null;
  } catch { return null; }
}
async function signinMethods() {
  let recovery = false;
  if (hasDb()) {
    const { rows } = await q(
      `SELECT count(*)::int AS n FROM recovery_codes
       WHERE used_at IS NULL`).catch(() => ({ rows: [{ n: 0 }] }));
    recovery = rows[0].n > 0;
  }
  const emailCode = !!(adminEmail() && await resendReady());
  const onOff = (v) => (v ? 'on' : 'off');
  return {
    password: 'on', email_password: 'on',
    recovery: onOff(recovery), recovery_code: onOff(recovery),
    email_code: onOff(emailCode), emailCode: onOff(emailCode),
    // Honestly disabled: no WebAuthn/TOTP verifier exists.
    passkey: 'off', face_id: 'off', fingerprint: 'off',
    pc_qr: 'off', totp: 'off', two_factor: 'off',
  };
}
async function logLogin(req, admin, username, ok, method) {
  await q(`INSERT INTO login_activity
      (actor_type,actor_id,username,result,reason,device,browser,ip)
     VALUES ('admin',$1,$2,$3,$4,$5,$6,$7)`,
    [admin?.id || null,
     String(username || admin?.username || '').slice(0, 80) || null,
     ok ? 'success' : 'failed', method || null,
     String(req.headers['x-device'] || '').slice(0, 80) || null,
     String(req.headers['user-agent'] || '').slice(0, 512) || null,
     clientIp(req)])
    .catch(() => {});
}

router.get('/v1/auth/status', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return res.json({ connected: false,
    setup_required: null, authenticated: false,
    methods: { password: 'off', recovery: 'off',
      email_code: 'off', passkey: 'off', face_id: 'off',
      fingerprint: 'off', pc_qr: 'off', totp: 'off' },
    note: 'Database not connected yet' });
  const { rows } = await q('SELECT count(*)::int AS n FROM admins');
  const admin = await currentAdmin(req);
  const methods = await signinMethods();
  res.json({ connected: true, setup_required: rows[0].n === 0,
    authenticated: !!admin,
    admin: admin ? { username: admin.username } : null,
    methods, signin_methods: methods });
}));

// First-run only: creates the first admin. Refuses once any
// admin exists.
router.post('/v1/auth/setup', requireDb, wrap(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password || String(password).length < 10
      || String(password).length > MAX_PASSWORD_LEN)
    return bad(res, 'Username and a password of at least 10 characters are required');
  if (rateLimited(`setup:${clientIp(req)}`, 10))
    return res.status(429).json(
      { error: 'Too many attempts — try again in 15 minutes',
        code: 'throttled' });
  // Advisory lock inside one transaction: two concurrent
  // first-run requests must not both create an admin.
  const ins = await withTransaction(async (tq) => {
    await tq('SELECT pg_advisory_xact_lock(727001)');
    const { rows } = await tq(
      'SELECT count(*)::int AS n FROM admins');
    if (rows[0].n > 0) return null;
    return tq(
      'INSERT INTO admins (username,password_hash) VALUES ($1,$2) RETURNING id,username',
      [String(username).trim().slice(0, 80), hashPassword(password)]);
  });
  if (!ins) return res.status(409).json(
    { error: 'Admin already set up — use login', code: 'setup_done' });
  await startAdminSession(req, res, ins.rows[0]);
  await audit({ ...req, admin: ins.rows[0] }, 'security',
    'First admin created', username);
  res.status(201).json({ ok: true,
    admin: { username: ins.rows[0].username } });
}));

router.post('/v1/auth/login', requireDb, wrap(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password)
    return bad(res, 'Username and password are required');
  if (String(password).length > MAX_PASSWORD_LEN)
    return res.status(401).json(
      { error: 'Wrong username or password' });
  const uname = String(username).trim().slice(0, 80);
  const key = `${clientIp(req)}:${uname.toLowerCase()}`;
  // Account-wide ceiling too: rotating IPs must not reset the
  // guessing budget (limit is higher so a stranger cannot easily
  // lock the owner out from one address — that hits the IP key).
  const acctKey = `acct:admin:${uname.toLowerCase()}`;
  if (throttled(key) || throttled(acctKey, 30))
    return res.status(429).json(
      { error: 'Too many attempts — try again in 15 minutes',
        code: 'throttled' });
  const { rows } = await q(
    'SELECT id,username,password_hash FROM admins WHERE lower(username)=lower($1)',
    [uname]);
  const admin = rows[0];
  // Dummy verify when the username does not exist: timing must
  // not reveal which usernames are registered.
  const ok = verifyPassword(password,
    admin ? admin.password_hash : DUMMY_PASSWORD_HASH) && !!admin;
  await logLogin(req, admin, uname, ok, 'password');
  noteAttempt(key, !!ok);
  noteAttempt(acctKey, !!ok);
  if (!ok)
    return res.status(401).json(
      { error: 'Wrong username or password' });
  await startAdminSession(req, res, admin);
  res.json({ ok: true, admin: { username: admin.username } });
}));

// Recovery code sign-in: one unused code = one sign-in.
// Body: { code, username? } (admin login page sends code only;
// with a single admin the username is not needed).
router.post('/v1/auth/recovery-code', requireDb,
  wrap(async (req, res) => {
    const b = req.body || {};
    const code = b.code || b.recovery_code || b.recoveryCode;
    if (!code) return bad(res, 'Recovery code is required');
    const key = `recovery:${clientIp(req)}`;
    if (throttled(key, 5)) return res.status(429).json(
      { error: 'Too many attempts — try again in 15 minutes',
        code: 'throttled' });
    const admin = await consumeRecoveryCode(
      b.username || null, code).catch(() => null);
    await logLogin(req, admin, b.username || null, !!admin,
      'recovery_code');
    noteAttempt(key, !!admin);
    if (!admin) return res.status(401).json({
      error: 'Recovery code is wrong or already used',
      code: 'recovery_code_invalid' });
    await startAdminSession(req, res, admin);
    await audit({ ...req, admin }, 'security',
      'Signed in with recovery code', admin.username);
    const { rows } = await q(
      `SELECT count(*)::int AS n FROM recovery_codes
       WHERE admin_id=$1 AND used_at IS NULL`, [admin.id]);
    res.json({ ok: true, admin: { username: admin.username },
      recovery_remaining: rows[0].n });
  }));

// Email code sign-in: only when ADMIN_EMAIL is configured and
// Resend is Ready. The code goes to the configured admin email
// only — a different address gets the same honest 501, so the
// endpoint never becomes an open mail relay.
router.post('/v1/auth/email-code', requireDb, wrap(async (req, res) => {
  const email = String((req.body || {}).email || '')
    .trim().toLowerCase();
  const resend = adminEmail() ? await resendReady() : null;
  if (!adminEmail() || !resend || email !== adminEmail())
    return res.status(501).json({
      error: 'Email code sign-in is not connected yet — '
        + 'set ADMIN_EMAIL and connect Resend in API Keys, '
        + 'or sign in with password / recovery code',
      code: 'email_code_not_connected' });
  if (rateLimited(`email-code:${clientIp(req)}`, 5)
      || rateLimited('email-code:global', 10))
    return res.status(429).json(
      { error: 'Too many attempts — try again in 15 minutes',
        code: 'throttled' });
  const code = String(crypto.randomInt(100000, 1000000));
  await putSetting('admin_email_code', {
    hash: codeHash(code, 'admin_email_code'),
    expires_at: new Date(Date.now() + 10 * 60000).toISOString() });
  const from = resend.fields.from
    || 'StreamX <noreply@mystreamx.site>';
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resend.apiKey}`,
      'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [adminEmail()],
      subject: 'StreamX admin sign-in code',
      text: `Your StreamX admin sign-in code is ${code}. `
        + 'It expires in 10 minutes. If you did not ask for '
        + 'this, ignore this email.' }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r || !r.ok) return res.status(502).json(
    { error: 'The sign-in code email could not be sent — try again' });
  res.json({ ok: true, code_sent: true, expires_in_minutes: 10 });
}));
router.post('/v1/auth/email-code/verify', requireDb,
  wrap(async (req, res) => {
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const code = String(b.code || '').trim();
    if (!adminEmail() || email !== adminEmail() || !code)
      return res.status(501).json({
        error: 'Email code sign-in is not connected yet',
        code: 'email_code_not_connected' });
    const key = `email-code-verify:${clientIp(req)}`;
    if (throttled(key, 5)) return res.status(429).json(
      { error: 'Too many attempts — try again in 15 minutes',
        code: 'throttled' });
    const saved = (await getSetting('admin_email_code', {}))
      .value || {};
    const ok = codeHashMatches(code, 'admin_email_code', saved.hash)
      && new Date(saved.expires_at) > new Date();
    noteAttempt(key, !!ok);
    if (!ok) return res.status(401).json(
      { error: 'Code is wrong or expired — request a new code',
        code: 'code_invalid' });
    await putSetting('admin_email_code', {});
    const admin = (await q(
      'SELECT id,username FROM admins ORDER BY created_at LIMIT 1'))
      .rows[0];
    if (!admin) return res.status(409).json(
      { error: 'Admin not set up yet', code: 'setup_required' });
    await logLogin(req, admin, admin.username, true, 'email_code');
    await startAdminSession(req, res, admin);
    res.json({ ok: true, admin: { username: admin.username } });
  }));

router.post('/v1/auth/logout', wrap(async (req, res) => {
  const token = req.cookies?.sx_admin;
  if (token && hasDb()) {
    require('../../services/auth/adminSession')
      .invalidateAdminSession(sha256(token));
    await q('DELETE FROM admin_sessions WHERE token_hash=$1',
      [sha256(token)]).catch(() => {});
  }
  res.clearCookie('sx_admin', clearCookieOptions(req));
  res.json({ ok: true });
}));

module.exports = router;
