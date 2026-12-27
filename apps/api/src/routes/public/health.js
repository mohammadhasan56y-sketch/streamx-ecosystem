'use strict';
// GET /v1/health. Public: coarse truth only — the raw DB error
// reason (hostnames, auth detail) never leaves the API.
const express = require('express');
const { dbStatus } = require('../../repositories/db');
const { hasEncryptionKey } = require('../../utils/crypto');
const { wrap } = require('../../utils/http');
const { dhakaNow } = require('../../utils/time');
const { version } = require('../../../package.json');

const router = express.Router();

/* ------------------------------------------------------------------ health */
router.get('/v1/health', wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const db = await dbStatus();
  res.json({ ok: true, service: 'streamx-api', version,
    database: { connected: !!db.connected },
    encryption_key_set: hasEncryptionKey(),
    time_dhaka: dhakaNow() });
}));

module.exports = router;
