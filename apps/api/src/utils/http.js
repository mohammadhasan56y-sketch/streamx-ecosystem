'use strict';
// Shared HTTP response helpers (verbatim from the original index.js).
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const notConnected = (res, extra = {}) => res.json(
  { connected: false, items: [], note: 'Database not connected yet', ...extra });
const bad = (res, msg) => res.status(400).json({ error: msg });

// Live admin/user counts + session state must never be served stale
// from a browser/CDN cache (badge/count lag, Sign In flicker).
const noStore = (res) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Vary', 'Cookie');
  return res;
};

// JSON + strong ETag: the browser must revalidate (private,
// max-age=0 — an adult-gated or per-user body is NEVER shared-
// cached), but an unchanged catalog answers 304 with no body
// instead of re-sending rows (home/catalog egress + speed).
const crypto = require('crypto');
function sendJsonEtag(req, res, body) {
  const text = JSON.stringify(body);
  const etag = `"${crypto.createHash('sha1').update(text)
    .digest('hex')}"`;
  res.setHeader('ETag', etag);
  if (!res.getHeader('Cache-Control'))
    res.setHeader('Cache-Control',
      'private, max-age=0, must-revalidate');
  res.setHeader('Vary', 'Cookie');
  if (req.headers['if-none-match'] === etag)
    return res.status(304).end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.send(text);
}

module.exports = { wrap, notConnected, bad, noStore, sendJsonEtag };
