'use strict';
// Session cookie attributes.
//
// Production runs admin/web and api on DIFFERENT origins
// (streamx-admin-testing.vercel.app -> streamx-api-testing.vercel.app,
// later admin.mystreamx.site -> api.mystreamx.site). A SameSite=Lax cookie
// is NOT sent on cross-site fetch, so every /v1/admin/* call arrived
// without the session and returned 401 — login appeared to work, then
// nothing saved. Cross-site HTTPS therefore needs SameSite=None + Secure.
// Local http://localhost keeps Lax (None requires Secure, which http
// localhost would reject outside Chrome's localhost exception).
function isHttps(req) {
  if (!req) return process.env.NODE_ENV === 'production';
  const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  if (proto) return proto === 'https';
  if (req.secure) return true;
  const origin = String(req.headers?.origin || '');
  if (origin) return origin.startsWith('https://');
  return process.env.NODE_ENV === 'production';
}

function sessionCookieOptions(req, maxAge) {
  const https = isHttps(req);
  return {
    httpOnly: true,
    sameSite: https ? 'none' : 'lax',
    secure: https,
    ...(maxAge ? { maxAge } : {}),
    path: '/',
  };
}

// clearCookie must repeat the same SameSite/Secure attributes or the
// browser keeps the original cookie and logout silently does nothing.
function clearCookieOptions(req) {
  const { httpOnly, sameSite, secure, path } = sessionCookieOptions(req);
  return { httpOnly, sameSite, secure, path };
}

module.exports = { sessionCookieOptions, clearCookieOptions, isHttps };
