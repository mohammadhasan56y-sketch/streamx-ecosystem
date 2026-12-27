'use strict';
// Admin recovery codes: generated fresh in Security, shown
// ONCE, only sha256 hashes stored. A code signs the admin in
// exactly once (POST /v1/auth/recovery-code consumes it).
// Plaintext can never be viewed again — the view API returns
// remaining count + creation dates only.
const crypto = require('crypto');
const { q, withTransaction } = require('../../repositories/db');
const { sha256 } = require('../../utils/crypto');

// 32-symbol alphabet (no 0/O/1/I confusion), 12 chars in
// XXXX-XXXX-XXXX form = 60 bits from crypto.randomInt.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRecoveryCode() {
  const chars = Array.from({ length: 12 },
    () => ALPHABET[crypto.randomInt(ALPHABET.length)]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8)]
    .map((g) => g.join('')).join('-');
}
const normalizeCode = (code) => String(code || '')
  .toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeHash = (code) => sha256(normalizeCode(code));

async function generateRecoveryCodes(adminId, count = 8) {
  const codes = Array.from({ length: count }, newRecoveryCode);
  // One transaction + one multi-row insert: a partial failure
  // must not leave the admin with fewer/no recovery codes.
  await withTransaction(async (tq) => {
    await tq('DELETE FROM recovery_codes WHERE admin_id=$1 AND used_at IS NULL',
      [adminId]);
    const vals = codes.map((_, i) => `($1,$${i + 2})`).join(',');
    await tq(`INSERT INTO recovery_codes (admin_id,code_hash)
              VALUES ${vals}`,
      [adminId, ...codes.map(codeHash)]);
  });
  return codes;
}
async function recoveryCodeStatus(adminId) {
  const { rows } = await q(
    `SELECT id,created_at,used_at FROM recovery_codes
     WHERE admin_id=$1 ORDER BY created_at`, [adminId])
    .catch(() => ({ rows: [] }));
  const remaining = rows.filter((r) => !r.used_at);
  return {
    remaining: remaining.length,
    recovery_remaining: remaining.length,
    recoveryRemaining: remaining.length,
    total: rows.length,
    used: rows.length - remaining.length,
    codes: null, // plaintext is shown once at generation only
    can_view_plaintext: false,
    shown_once: true,
    items: rows.map((r) => ({ id: r.id,
      created_at: r.created_at, used_at: r.used_at,
      used: !!r.used_at })),
    note: 'Recovery codes are shown once when generated; '
      + 'only their hashes are stored, so they cannot be '
      + 'viewed again. Generate new codes to replace them.',
  };
}
// Consume one unused code for an admin (username optional when
// a single admin exists). Returns the admin row or null.
async function consumeRecoveryCode(username, code) {
  if (!normalizeCode(code)) return null;
  const admin = username
    ? (await q('SELECT id,username FROM admins WHERE username=$1',
        [String(username).trim()])).rows[0]
    : (await q('SELECT id,username FROM admins ORDER BY created_at LIMIT 2'))
        .rows;
  const target = Array.isArray(admin)
    ? (admin.length === 1 ? admin[0] : null) : admin;
  if (!target) return null;
  const { rows } = await q(
    `UPDATE recovery_codes SET used_at=now()
     WHERE id=(SELECT id FROM recovery_codes
               WHERE admin_id=$1 AND code_hash=$2 AND used_at IS NULL
               LIMIT 1)
     RETURNING id`, [target.id, codeHash(code)]);
  return rows[0] ? target : null;
}

module.exports = { newRecoveryCode, normalizeCode,
  generateRecoveryCodes, recoveryCodeStatus, consumeRecoveryCode };
