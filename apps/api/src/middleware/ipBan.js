'use strict';
// IP ban enforcement: a banned IP gets 403 on the public API.
// The banned set is cached in-process for 15s (v1.0.51: this
// was one DB round-trip on EVERY public request) and
// invalidated the moment the owner bans/unbans in Security,
// so on this instance a ban still applies immediately; a
// second server instance catches up within 15s. Admin routes
// are exempt so the owner can never lock themselves out by
// banning their own IP; health stays open.
const { hasDb, q } = require('../repositories/db');

const { clientIp } = require('../utils/clientInfo');

let banCache = null; // {at, ips:Set}
let banInflight = null;
function invalidateIpBanCache() { banCache = null; }
async function bannedIps() {
  if (banCache && Date.now() - banCache.at < 15000)
    return banCache.ips;
  if (!banInflight) {
    banInflight = q('SELECT ip FROM ip_bans')
      .then(({ rows }) => {
        banCache = { at: Date.now(),
          ips: new Set(rows.map((r) => String(r.ip))) };
        return banCache.ips;
      })
      .catch(() => banCache?.ips || new Set())
      .finally(() => { banInflight = null; });
  }
  return banInflight;
}
async function ipBanGuard(req, res, next) {
  try {
    if (!hasDb()) return next();
    if (!/^\/v1\/public\b/.test(req.path)) return next();
    const ip = clientIp(req) || '';
    if (!ip) return next();
    if ((await bannedIps()).has(ip))
      return res.status(403).json({
        error: 'This IP address is banned', code: 'ip_banned' });
    return next();
  } catch {
    return next(); // enforcement must never break the API itself
  }
}

module.exports = { ipBanGuard, clientIp, invalidateIpBanCache };
