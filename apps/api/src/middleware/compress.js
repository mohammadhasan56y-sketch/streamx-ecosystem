'use strict';
// Response compression with Node zlib only (no new dependency).
// Home/catalog/admin-list JSON is the big egress item (rows repeat
// cards, titles+items aliases), and JSON gzips 80-95%. Async gzip
// so a large payload never blocks the event loop; mtime pinned to
// 0 so the same body always gzips to the same bytes — Express then
// derives a stable ETag from the gzipped body and If-None-Match
// revalidation can answer 304 (zero body bytes) instead of
// re-sending the whole catalog.
//
// Skips: HEAD, 204/304, bodies < 1 KB (gzip header would grow
// them), non-text types, already-encoded bodies, and any response
// marked Cache-Control: no-transform. Clients that do not send
// Accept-Encoding: gzip get the plain body, byte for byte.
const zlib = require('zlib');

const MIN_BYTES = 1024;
const COMPRESSIBLE = /^(application\/(json|manifest\+json|xml)|text\/)/i;

function acceptsGzip(req) {
  const ae = String(req.headers['accept-encoding'] || '');
  // 'gzip', 'gzip, deflate, br', but not 'gzip;q=0'.
  return /(^|,)\s*gzip\s*(;q=(?!0(\.0+)?\s*(,|$))[^,]*)?\s*(,|$)/i.test(ae)
    || /(^|,)\s*\*\s*(;q=(?!0(\.0+)?\s*(,|$))[^,]*)?\s*(,|$)/i.test(ae);
}

function compress(req, res, next) {
  if (req.method === 'HEAD' || !acceptsGzip(req)) return next();
  const origJson = res.json.bind(res);
  const origSend = res.send.bind(res);

  const sendMaybeGzipped = (body, contentType) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    const cc = String(res.getHeader('Cache-Control') || '');
    if (buf.length < MIN_BYTES
      || res.statusCode === 204 || res.statusCode === 304
      || res.getHeader('Content-Encoding')
      || /no-transform/i.test(cc)
      || !COMPRESSIBLE.test(contentType || '')) {
      return origSend(buf);
    }
    zlib.gzip(buf, { level: 6, mtime: 0 }, (err, gz) => {
      if (err || res.writableEnded || res.destroyed) {
        if (!res.writableEnded && !res.destroyed) origSend(buf);
        return;
      }
      // A fresher ETag check happens inside Express send(): it
      // hashes the gzipped bytes, so gzip and plain variants get
      // different validators and a match answers 304 with no body.
      res.setHeader('Content-Encoding', 'gzip');
      const vary = String(res.getHeader('Vary') || '');
      if (!/accept-encoding/i.test(vary))
        res.setHeader('Vary', vary ? `${vary}, Accept-Encoding`
          : 'Accept-Encoding');
      res.removeHeader('Content-Length');
      origSend(gz);
    });
    return res;
  };

  res.json = (obj) => {
    // Mirror Express res.json: honour a preset Content-Type
    // (manifest.webmanifest), else application/json.
    if (!res.getHeader('Content-Type'))
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    let body;
    try { body = JSON.stringify(obj); } catch { return origJson(obj); }
    if (body === undefined) return origJson(obj);
    return sendMaybeGzipped(body, res.getHeader('Content-Type'));
  };

  res.send = (body) => {
    if (typeof body !== 'string' && !Buffer.isBuffer(body))
      return origSend(body); // objects/arrays: Express json path
    const type = res.getHeader('Content-Type')
      || (Buffer.isBuffer(body) ? 'application/octet-stream'
        : 'text/html; charset=utf-8');
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', type);
    return sendMaybeGzipped(body, type);
  };

  return next();
}

module.exports = { compress, acceptsGzip, MIN_BYTES };
