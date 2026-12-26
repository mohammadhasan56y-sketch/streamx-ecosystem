'use strict';
// Environment-derived config. Values are read once at require time, exactly
// as the original single-file API read them at boot.
// Localhost dev origins are allowed only outside production: in
// production they would widen both CORS and the CSRF origin check
// to any local page a signed-in admin happens to visit.
const isProd = process.env.NODE_ENV === 'production';
const origins = [process.env.ADMIN_ORIGIN, process.env.WEB_ORIGIN,
  ...(isProd ? [] : ['http://localhost:3001', 'http://localhost:3000'])]
  .filter(Boolean);
const port = process.env.PORT || 4000;

module.exports = { origins, port, isProd };
