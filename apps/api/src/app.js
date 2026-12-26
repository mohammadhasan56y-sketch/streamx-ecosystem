'use strict';
/**
 * StreamX API — Express, /v1. Public site has no user accounts;
 * only the admin panel authenticates.
 * Source of truth: docs/PRD-admin-preview-a-z.md + docs/TRD-admin.md.
 *
 * Honesty rules:
 * - No DATABASE_URL  -> GET lists return empty + connected:false, writes 501.
 * - No provider key  -> discover/auto-post return not_connected, never fake.
 * - API keys are AES-256-GCM encrypted at rest, masked in every response.
 * - Save-time provider auto-check is real per provider (Telegram
 *   getMe+getChat, R2 signed HEAD, Sentry DSN parse/API, ...):
 *   Ready/Failed with a reason; 'unchecked' only when the provider
 *   could not be reached or has no checker (Other API).
 *
 * This file only assembles the app. Routers are mounted in the original
 * registration order (admin guard before every /v1/admin/* route), so
 * matching behaviour is identical to the former single-file API.
 */
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { origins } = require('./config/env');
const { adminGuard } = require('./middleware/adminGuard');
const { compress } = require('./middleware/compress');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();
app.disable('x-powered-by');
// Weak ETags on every JSON/XML body (Express default, pinned here
// so it is never lost): with the gzip middleware, a revalidating
// client gets 304 + no body when nothing changed.
app.set('etag', 'weak');
// Baseline response hardening for a JSON API: no MIME sniffing,
// no framing of API responses, no referrer leakage of API URLs.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(cors({ origin: origins, credentials: true }));
// gzip JSON/XML/text >= 1 KB (zlib, no dependency) — catalog/home
// and admin list payloads are the egress bulk.
app.use(compress);
// Body limits: 2mb default (title submit with episodes/cast fits
// easily). Only backup restore (full-DB JSON) gets 25mb — a 25mb
// body on every endpoint was free memory/DoS surface. rawBody
// kept for Bunny webhook HMAC.
const jsonWithRaw = (limit) => express.json({ limit,
  verify: (req, res, buf) => { req.rawBody = buf; } });
const largeJson = jsonWithRaw('25mb');
const defaultJson = jsonWithRaw('2mb');
app.use((req, res, next) => {
  if (req.path === '/v1/admin/system/restore'
      || req.path === '/v1/admin/system/restore-test')
    return largeJson(req, res, next);
  return defaultJson(req, res, next);
});
app.use(cookieParser());
// CSRF guard: session cookies are SameSite=None in production
// (cross-origin admin/web -> api), so a state-changing request
// carrying a session cookie must come from an allowed Origin.
// Non-browser callers (no Origin, e.g. the Oracle worker token
// or curl) are unaffected; browsers always send Origin on POST.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.cookies?.sx_admin) return next();
  let origin = req.headers.origin;
  if (!origin && req.headers.referer) {
    // Older browsers may omit Origin on same-site POSTs; the
    // Referer origin is the fallback proof of where it came from.
    try { origin = new URL(req.headers.referer).origin; }
    catch { origin = null; }
  }
  if (!origin) return next();
  if (origins.includes(origin)) return next();
  return res.status(403).json(
    { error: 'Origin not allowed', code: 'origin_not_allowed' });
});
// IP bans apply immediately on the public API (admin exempt).
app.use(require('./middleware/ipBan').ipBanGuard);

app.use(require('./routes/public/health'));
app.use(require('./routes/admin/auth'));
// Guard: with a DB, every /v1/admin/* route needs a session.
// Without a DB, GETs answer honest-empty and writes 501 (requireDb per route).
app.use('/v1/admin', adminGuard);
app.use(require('./routes/admin/dashboard'));
app.use(require('./routes/admin/titles'));
app.use(require('./routes/admin/discover'));
app.use(require('./routes/admin/rows'));
app.use(require('./routes/admin/requests'));
app.use(require('./routes/admin/mediaProviders'));
app.use(require('./routes/admin/apiKeys'));
app.use(require('./routes/admin/subtitles'));
app.use(require('./routes/admin/autoPost'));
app.use(require('./routes/admin/siteSeo'));
app.use(require('./routes/admin/security'));
app.use(require('./routes/admin/system'));
app.use(require('./routes/admin/processing'));
app.use(require('./routes/admin/bunny'));
app.use(require('./routes/public/catalog'));
app.use(require('./routes/public/presence'));
app.use(require('./routes/public/play'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
