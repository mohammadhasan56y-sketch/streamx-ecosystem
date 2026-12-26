'use strict';
// Embed host allowlist — server-side URL validation for every
// embed watch source (title submit, episode sources, auto-source,
// nested source CRUD, draft autosave) and for the public play
// endpoint, so a stored embed URL can never iframe an arbitrary
// host into the public site.
//
// Where the allowlist comes from (no hardcoded provider hosts):
//   1. Configured Embed providers in Media Server — the exact
//      hostname of their movie/episode template or base URL.
//      Adding a provider there is how the owner allowlists a host.
//   2. EMBED_ALLOWED_HOSTS env (comma/space separated exact
//      hostnames) for deploy-time extras.
//
// Exact-host rule: the embed URL hostname must EQUAL an
// allowlisted hostname (case-insensitive, trailing dot ignored,
// IDNA/punycode as the URL parser normalises it). A subdomain of
// an allowlisted host does NOT match, and neither does a
// look-alike suffix host (allowed.example.evil.example).
//
// Always rejected, allowlist or not: non-https links (mixed
// content on the https site), URLs with embedded credentials,
// non-standard ports, private/loopback/link-local hosts, and
// StreamX's own web/admin hosts (an embed on our own host with
// allow-scripts + allow-same-origin could escape the iframe
// sandbox and reach the parent page).
//
// Rollout truth: while NO embed provider/env host is configured
// the allowlist is empty and exact-host enforcement cannot run
// yet — embed saves still pass the always-on rules above, and
// the response/Security tab say plainly that the allowlist is
// not configured. The moment one Embed provider is saved in
// Media Server, exact-host enforcement is on for every new save
// and for public playback of stored sources.
const { q } = require('../../repositories/db');
const { isPrivateHost } = require('../../utils/validation');
const { origins } = require('../../config/env');

// The one sandbox policy for partner embed iframes. No
// allow-popups (ad popups), no allow-forms (phishing forms), no
// allow-top-navigation. allow-same-origin only ever reaches a
// cross-origin, exact-host-allowlisted frame (own hosts are
// rejected above), where it lets the partner player keep its
// own origin/storage — it cannot touch the StreamX page.
const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-presentation';

const normalizeHost = (raw) => {
  let h = String(raw || '').trim().toLowerCase();
  if (!h) return null;
  // Env entries may be pasted as full URLs — keep the host only.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(h)) {
    try { h = new URL(h).hostname; } catch { return null; }
  }
  h = h.replace(/^\[|\]$/g, '').replace(/:\d+$/, '')
    .replace(/\.$/, '');
  return h || null;
};

// Hostname of a provider template/base URL. Templates carry
// {tmdb}-style placeholders (path/query in practice); fill them
// with a sample value so the URL parses, and fall back to a
// host-prefix read for odd shapes.
function hostOfTemplate(value) {
  const v = String(value || '').trim();
  if (!v) return null;
  const filled = v.replace(/\{[^{}]*\}/g, '1');
  try { return normalizeHost(new URL(filled).hostname); }
  catch { /* fall through */ }
  const m = filled.match(/^https?:\/\/([^/:?#\s]+)/i);
  return m ? normalizeHost(m[1]) : null;
}

function envAllowedHosts() {
  return [...new Set(String(process.env.EMBED_ALLOWED_HOSTS || '')
    .split(/[\s,]+/).map(normalizeHost).filter(Boolean))];
}

// StreamX's own hosts (web + admin origins): never embeddable,
// and neither is a subdomain of them.
function ownHosts() {
  const hosts = new Set();
  for (const origin of [...origins,
    process.env.WEB_ORIGIN, process.env.ADMIN_ORIGIN,
    process.env.API_ORIGIN]) {
    const h = hostOfTemplate(origin);
    if (h) hosts.add(h);
  }
  return [...hosts];
}
const isOwnHost = (host) => ownHosts()
  .some((own) => host === own || host.endsWith(`.${own}`));

// Exact hosts one provider row allowlists (Embed providers only;
// a storage/API provider's CDN host is delivery, not an embed).
function providerEmbedHosts(row) {
  if (!row) return [];
  const cfg = (row.config && typeof row.config === 'object')
    ? row.config : {};
  const isEmbed = row.type === 'embed'
    || cfg.provider_kind === 'embed';
  if (!isEmbed) return [];
  return [...new Set([row.template_url, row.base_url,
    cfg.movieTemplate, cfg.episodeTemplate, cfg.template]
    .map(hostOfTemplate).filter(Boolean))];
}

// { hosts:Set, list:[{host, via}], configured:boolean }
// via = provider name or 'EMBED_ALLOWED_HOSTS' (for the Security
// tab — the owner sees exactly which hosts may embed and why).
async function loadEmbedAllowlist() {
  const list = [];
  const seen = new Set();
  const add = (host, via) => {
    if (!host || seen.has(host)) return;
    seen.add(host);
    list.push({ host, via });
  };
  for (const host of envAllowedHosts()) add(host, 'EMBED_ALLOWED_HOSTS');
  try {
    const { rows } = await q(
      `SELECT name,type,template_url,base_url,config
       FROM media_providers WHERE type='embed'
          OR config->>'provider_kind'='embed'
       ORDER BY created_at`);
    for (const row of rows)
      for (const host of providerEmbedHosts(row)) add(host, row.name);
  } catch { /* DB down: env hosts only, still enforced */ }
  return { hosts: seen, list, configured: seen.size > 0 };
}

// Pure validation against a loaded allowlist (unit-testable).
// -> { ok, host, code, reason, allowed, allowlist_configured }
function validateEmbedUrl(rawUrl, allowlist) {
  const configured = !!(allowlist && allowlist.configured);
  const fail = (code, reason, host = null) => ({
    ok: false, host, code, reason, allowed: false,
    allowlist_configured: configured });
  const v = String(rawUrl || '').trim();
  if (!v) return fail('embed_url_missing', 'Embed link is empty');
  if (v.length > 2048)
    return fail('embed_url_too_long', 'Embed link is too long');
  let u;
  try { u = new URL(v); } catch {
    return fail('embed_url_invalid',
      'Embed link is not a valid URL — source not saved');
  }
  const host = normalizeHost(u.hostname);
  if (u.protocol !== 'https:')
    return fail('embed_https_required',
      `Embed link must start with https:// (host ${host || 'unknown'} sent ${u.protocol}//) — an http embed cannot play on the https site, source not saved`,
      host);
  if (u.username || u.password)
    return fail('embed_url_credentials',
      'Embed link must not contain a username/password — source not saved',
      host);
  if (u.port)
    return fail('embed_url_port',
      `Embed link uses non-standard port ${u.port} on ${host} — source not saved`,
      host);
  if (!host || isOwnHost(host))
    return fail('embed_own_host',
      `Embed host ${host || 'unknown'} is a StreamX host — embeds must come from a provider host, source not saved`,
      host);
  const privateAllowed =
    process.env.ALLOW_PRIVATE_PROVIDER_URLS === '1';
  if (isPrivateHost(host) && !privateAllowed)
    return fail('embed_private_host',
      `Embed host ${host} is a private/local address — source not saved`,
      host);
  // A raw IP embed host is never a real provider player; it may
  // only embed when that exact IP was deliberately allowlisted.
  const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
    || host.includes(':');
  if (isIpLiteral && !(configured && allowlist.hosts.has(host)))
    return fail('embed_ip_host',
      `Embed host ${host} is a raw IP address, not a provider hostname — source not saved`,
      host);
  if (configured && !allowlist.hosts.has(host))
    return fail('embed_host_not_allowlisted',
      `Embed host ${host} is not allowlisted — add an Embed provider with this exact host in Media Server first, then save the source again. Source not saved`,
      host);
  return { ok: true, host, code: null, reason: null,
    allowed: configured, allowlist_configured: configured };
}

async function checkEmbedUrl(rawUrl) {
  return validateEmbedUrl(rawUrl, await loadEmbedAllowlist());
}

module.exports = { EMBED_SANDBOX, normalizeHost, hostOfTemplate,
  envAllowedHosts, ownHosts, isOwnHost, providerEmbedHosts,
  loadEmbedAllowlist, validateEmbedUrl, checkEmbedUrl };
