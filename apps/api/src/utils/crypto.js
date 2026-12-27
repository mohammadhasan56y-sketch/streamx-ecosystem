'use strict';
const crypto = require('crypto');

// AES-256-GCM for provider/API keys at rest.
// Key: PROVIDER_KEYS_ENCRYPTION_KEY = 64 hex chars (32 bytes) or base64 32 bytes.
function encryptionKey() {
  const raw = process.env.PROVIDER_KEYS_ENCRYPTION_KEY || '';
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  try {
    const b = Buffer.from(raw, 'base64');
    if (b.length === 32) return b;
  } catch (_) { /* fall through */ }
  return null;
}
const hasEncryptionKey = () => encryptionKey() !== null;

function encryptValue(plain) {
  const key = encryptionKey();
  if (!key) throw Object.assign(
    new Error('PROVIDER_KEYS_ENCRYPTION_KEY is not set (64 hex chars) — refusing to store a secret unencrypted'),
    { status: 501, code: 'encryption_key_missing' });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'),
    data.toString('base64')].join(':');
}

function decryptValue(stored) {
  const key = encryptionKey();
  if (!key || !stored) return null;
  try {
    const parts = String(stored).split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')),
      decipher.final()]).toString('utf8');
  } catch (_) { return null; }
}
// Round-trip proof the configured key actually encrypts/decrypts
// (a malformed-but-32-byte value still passes hasEncryptionKey).
function encryptionKeyWorks() {
  try {
    const probe = 'streamx-key-probe';
    return decryptValue(encryptValue(probe)) === probe;
  } catch (_) { return false; }
}

const maskValue = (v) => {
  const s = String(v || '');
  return s.length <= 4 ? '••••' : '••••' + s.slice(-4);
};

// Passwords: scrypt (N=32768,r=8,p=1), per-password salt.
// New format carries its params: scrypt$N$r$p$salt$hash.
// Legacy scrypt$salt$hash (Node defaults N=16384) still verifies,
// so existing admin/user passwords keep working; the next
// password change upgrades the stored hash.
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MAX_PASSWORD_LEN = 256;
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password).slice(0, MAX_PASSWORD_LEN),
    salt, 64, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p,
    salt.toString('base64'), hash.toString('base64')].join('$');
}
function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts[0] !== 'scrypt') return false;
    let params = { N: 16384, r: 8, p: 1,
      maxmem: 128 * 1024 * 1024 };
    let saltB64, hashB64;
    if (parts.length === 6) {
      const [N, r, p] = parts.slice(1, 4).map(Number);
      // Bound stored params: a tampered hash must not turn
      // verification into a memory/CPU DoS.
      if (!Number.isInteger(N) || N < 1024 || N > 131072
          || (N & (N - 1)) !== 0 || r < 1 || r > 32
          || p < 1 || p > 16) return false;
      params = { N, r, p, maxmem: 256 * 1024 * 1024 };
      saltB64 = parts[4]; hashB64 = parts[5];
    } else if (parts.length === 3) {
      saltB64 = parts[1]; hashB64 = parts[2];
    } else return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    if (salt.length < 8 || expected.length !== 64) return false;
    const actual = crypto.scryptSync(
      String(password).slice(0, MAX_PASSWORD_LEN), salt, 64, params);
    return crypto.timingSafeEqual(expected, actual);
  } catch (_) { return false; }
}
// Fixed dummy hash: login verifies against it when the account
// does not exist, so response timing does not reveal which
// usernames/emails are registered.
const DUMMY_PASSWORD_HASH = (() => {
  const salt = Buffer.from('streamx-dummy-salt');
  const hash = crypto.scryptSync('not-a-real-password', salt, 64, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p,
    salt.toString('base64'), hash.toString('base64')].join('$');
})();

const randomToken = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

// Short numeric codes (email sign-in, account delete) must never
// be stored as a bare sha256: 6 digits brute-force instantly from
// a leaked settings row. HMAC with the server encryption key
// makes a leaked hash useless without the key; the purpose label
// stops a code for one flow verifying in another.
function codeHash(code, purpose) {
  const key = encryptionKey();
  const msg = `${purpose}:${String(code)}`;
  return key
    ? crypto.createHmac('sha256', key).update(msg).digest('hex')
    : sha256(msg);
}
function codeHashMatches(code, purpose, stored) {
  if (!stored) return false;
  const a = Buffer.from(codeHash(code, purpose), 'hex');
  const b = Buffer.from(String(stored), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { hasEncryptionKey, encryptionKeyWorks,
  encryptValue, decryptValue, maskValue, hashPassword,
  verifyPassword, randomToken, sha256, MAX_PASSWORD_LEN,
  DUMMY_PASSWORD_HASH, codeHash, codeHashMatches };
