'use strict';
// Public presence heartbeat + leave beacon (drives admin Online now).
// Contract for the web frontend:
//   - Keep ONE stable session_id per browser tab/device (e.g.
//     sessionStorage 'sx_presence_id', crypto.randomUUID()).
//   - POST /v1/public/presence { session_id, page } every ~20s and on
//     every route change. Response is tiny on purpose (egress).
//   - On pagehide/visibilitychange-hidden send the leave beacon:
//     navigator.sendBeacon('/v1/public/presence/leave',
//       new Blob([JSON.stringify({ session_id })],
//                { type: 'application/json' }))
//   - Entries expire server-side after 60s without a heartbeat, so a
//     missed beacon still clears within a minute.
// No public accounts: every heartbeat is anonymous.
const express = require('express');
const { wrap, bad } = require('../../utils/http');
const { hasDb } = require('../../repositories/db');
const presence = require('../../services/presence');
const { clientIp } = require('../../utils/clientInfo');
const { rateLimited } = require('../../services/auth/adminSession');

const router = express.Router();

function sessionIdOf(body) {
  const raw = body?.session_id || body?.sessionId || body?.id || '';
  const id = String(raw).trim();
  return /^[A-Za-z0-9_-]{8,128}$/.test(id) ? id : null;
}
const pageOf = (body) => {
  const p = String(body?.page || body?.path || '').trim().slice(0, 200);
  return p || null;
};

router.post('/v1/public/presence', wrap(async (req, res) => {
  const b = req.body || {};
  const sessionId = sessionIdOf(b);
  if (!sessionId)
    return bad(res, 'session_id is required (8-128 chars: letters, digits, - or _)');
  if (b.action === 'leave' || b.event === 'leave') {
    const r = await presence.leave(sessionId);
    return res.json({ ok: true, connected: hasDb(), storage: r.storage,
      ttl_seconds: presence.TTL_SECONDS });
  }
  // Generous per-IP ceiling (20s heartbeat = 45/15min per tab;
  // shared NATs carry many tabs) — stops bulk session minting.
  if (rateLimited(`presence:${clientIp(req)}`, 900))
    return res.status(429).json(
      { error: 'Too many requests — try again later',
        code: 'throttled' });
  const r = await presence.heartbeat({
    sessionId, page: pageOf(b),
  });
  res.json({ ok: true, connected: hasDb(), storage: r.storage,
    ...(r.note ? { note: r.note } : {}),
    ttl_seconds: presence.TTL_SECONDS,
    heartbeat_seconds: 20 });
}));

router.post('/v1/public/presence/leave', wrap(async (req, res) => {
  const sessionId = sessionIdOf(req.body || {});
  if (!sessionId)
    return bad(res, 'session_id is required (8-128 chars: letters, digits, - or _)');
  const r = await presence.leave(sessionId);
  res.json({ ok: true, connected: hasDb(), storage: r.storage,
    ttl_seconds: presence.TTL_SECONDS });
}));

module.exports = router;
