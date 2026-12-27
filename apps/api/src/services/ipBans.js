'use strict';
// IP ban list truth for admin payloads (Users + Security cards).
const { hasDb, q } = require('../repositories/db');

async function listIpBans() {
  if (!hasDb()) return [];
  const { rows } = await q(
    `SELECT id,ip,reason,created_by,created_at FROM ip_bans
     ORDER BY created_at DESC LIMIT 200`).catch(() => ({ rows: [] }));
  return rows.map((b) => ({ id: b.id, ip: b.ip,
    reason: b.reason || null, created_by: b.created_by || null,
    created_at: b.created_at, at: b.created_at }));
}

module.exports = { listIpBans };
