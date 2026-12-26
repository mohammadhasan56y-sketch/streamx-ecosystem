'use strict';
const { hasDb } = require('../repositories/db');
const { wrap } = require('../utils/http');
const { currentAdmin } = require('../services/auth/adminSession');
const crypto = require('crypto');

// Oracle worker calls (no admin browser session): progress
// reports + queue claim, authenticated by x-worker-token
// matching ANY saved Oracle instance's workerToken (unlimited
// instances — the old check only tried the first ready one, so
// a second worker could never report).
const WORKER_PATHS = [
  /^\/uploads\/[0-9a-f-]{36}\/progress$/i,
  /^\/worker\/jobs\/claim$/i,
];
async function workerTokenOk(req) {
  const given = String(req.headers['x-worker-token'] || '');
  if (!given) return false;
  try {
    const { providerInstancesAll } =
      require('../services/media/providerInstances');
    const instances = await providerInstancesAll('oracle');
    return instances.some((inst) => {
      const expected = inst?.fields?.workerToken
        || inst?.fields?.worker_token || '';
      return expected && given.length === expected.length
        && crypto.timingSafeEqual(
          Buffer.from(given), Buffer.from(expected));
    });
  } catch { return false; }
}

// Guard: with a DB, every /v1/admin/* route needs a session.
// Without a DB, GETs answer honest-empty and writes 501 (requireDb per route).
const adminGuard = wrap(async (req, res, next) => {
  if (!hasDb()) return next();
  if (req.method === 'POST'
      && WORKER_PATHS.some((re) => re.test(req.path))
      && req.headers['x-worker-token']) {
    if (await workerTokenOk(req)) {
      req.worker = true;
      return next();
    }
    // A worker call with a wrong token is a worker auth
    // failure, not an admin-login prompt.
    return res.status(401).json(
      { error: 'Worker token is not valid', code: 'worker_unauthorized' });
  }
  req.admin = await currentAdmin(req);
  if (!req.admin) return res.status(401).json(
    { error: 'Admin login required', code: 'unauthorized' });
  next();
});

module.exports = { adminGuard, workerTokenOk };
