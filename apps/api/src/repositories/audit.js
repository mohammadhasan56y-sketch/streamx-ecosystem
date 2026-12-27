'use strict';
// Audit-log writes. Audit must never break the action it records.
const { hasDb, q } = require('./db');
const { clientIp } = require('../utils/clientInfo');

async function audit(req, category, action, detail) {
  if (!hasDb()) return;
  try {
    await q('INSERT INTO audit_log (admin_id,category,action,detail,ip) VALUES ($1,$2,$3,$4,$5)',
      [req.admin?.id || null, category, action, detail || null, clientIp(req)]);
  } catch (_) { /* audit must never break the action */ }
}

module.exports = { audit };
