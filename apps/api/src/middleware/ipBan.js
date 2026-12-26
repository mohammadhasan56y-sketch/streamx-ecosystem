'use strict';
// IP ban enforcement: a banned IP gets 403 on the public
// API immediately (checked against ip_bans on every request, no
// cache). Admin routes are exempt so the owner can never lock
// themselves out by banning their own IP; health stays open.
const { hasDb, q } = require('../repositories/db');

const { clientIp } = require('../utils/clientInfo');

async function ipBanGuard(req, res, next) {
  try {
    if (!hasDb()) return next();
    if (!/^\/v1\/public\b/.test(req.path)) return next();
    const ip = clientIp(req) || '';
    if (!ip) return next();
    const { rows } = await q('SELECT 1 FROM ip_bans WHERE ip=$1', [ip])
      .catch(() => ({ rows: [] }));
    if (rows[0])
      return res.status(403).json({
        error: 'This IP address is banned', code: 'ip_banned' });
    return next();
  } catch {
    return next(); // enforcement must never break the API itself
  }
}

module.exports = { ipBanGuard, clientIp };
