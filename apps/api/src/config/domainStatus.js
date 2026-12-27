'use strict';
// Honest domain state from env origins. mystreamx.site is only
// "live"/connected when the configured origin really is that host;
// a *.vercel.app (or any other) origin is testing, never Live.
function hostOf(v) {
  if (!v) return null;
  try { return new URL(String(v)).host.toLowerCase(); }
  catch { return String(v).replace(/^https?:\/\//, '').split('/')[0].toLowerCase() || null; }
}
function address(host, envValue, aliases = []) {
  const current = hostOf(envValue);
  const connected = !!current && [host, ...aliases].includes(current);
  return { host, domain_connected: connected, current_host: current,
    status: connected ? 'live' : current ? 'testing' : 'not_connected',
    note: connected ? null
      : current ? `Running on ${current} — ${host} is not attached yet`
        : `${host} is not attached yet (no origin configured)` };
}
function domainStatus() {
  const addresses = [
    address('mystreamx.site', process.env.WEB_ORIGIN, ['www.mystreamx.site']),
    address('admin.mystreamx.site', process.env.ADMIN_ORIGIN),
    address('api.mystreamx.site',
      process.env.API_ORIGIN || process.env.PUBLIC_API_URL),
    address('media.mystreamx.site', process.env.MEDIA_ORIGIN),
  ];
  const web = addresses[0];
  return { domain_connected: web.domain_connected,
    environment: web.domain_connected ? 'production' : 'testing',
    live: web.domain_connected, addresses };
}
module.exports = { domainStatus, hostOf };
