'use strict';
// Real provider auto-check on API-key save (TMDB / OMDb / Bunny Stream /
// Fanart.tv / TheTVDB / Cloudflare Stream / Mux).
// Honest outcomes only:
//   ready     — provider accepted the credential
//   failed    — provider rejected it (bad key / wrong library), note says why
//   unchecked — could not verify (network error, provider down, or no
//               checker wired for this provider yet); never claimed Ready.
// fetchImpl is injectable so tests can stub the provider (no real keys).
// A base_url / baseUrl field from the key form overrides the default
// API base (e.g. a proxy) for TMDB/OMDb/Fanart/TheTVDB.

const { isPublicHttpUrl } = require('../../utils/validation');
const TIMEOUT_MS = 8000;
const OMDB_DEFAULT_BASE = 'https://www.omdbapi.com/';
const TMDB_DEFAULT_BASE = 'https://api.themoviedb.org/3';

function field(fields, names) {
  for (const n of names) {
    const v = fields && fields[n];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}
// Valid http(s) base URL from the form, else the provider default.
// Query strings in a pasted base are dropped (params are set by us).
function baseUrl(fields, fallback) {
  const raw = field(fields, ['base_url', 'baseUrl', 'baseURL']);
  if (!raw) return fallback;
  const u = isPublicHttpUrl(raw);
  if (!u) return fallback; // private/invalid base never receives keys
  u.search = ''; u.hash = ''; u.username = ''; u.password = '';
  return u.toString().replace(/\/$/, '') || fallback;
}
// OMDb-style URL: base + ?apikey=..&s=..|i=..&type=..&page=..&y=..
function omdbUrl(fields, params) {
  const base = baseUrl(fields, OMDB_DEFAULT_BASE.replace(/\/$/, ''));
  const u = new URL(base.endsWith('/') ? base : base + '/');
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  return u.toString();
}

async function call(fetchImpl, url, options) {
  const r = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let data = null;
  try {
    if (typeof r.text === 'function') {
      const text = String(await r.text()).slice(0, 262144);
      data = text ? JSON.parse(text) : null;
    } else data = await r.json();
  } catch { /* non-JSON / oversized body */ }
  return { status: r.status, ok: r.ok, data };
}
const verdict = (r, name) => r.ok
  ? { status: 'ready', note: `${name} accepted the API key` }
  : (r.status === 401 || r.status === 403)
    ? { status: 'failed', note: `${name} rejected the API key — check the key and save again` }
    : { status: 'unchecked', note: `${name} check could not be confirmed (HTTP ${r.status})` };

async function checkTmdb(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key', 'key']);
  if (!key) return { status: 'failed', note: 'TMDB API key is empty' };
  const base = baseUrl(fields, TMDB_DEFAULT_BASE);
  // TMDB v4 read-access tokens are JWTs; v3 keys go in the query string.
  const isBearer = key.split('.').length === 3 && key.length > 60;
  const url = isBearer
    ? `${base}/configuration`
    : `${base}/configuration?api_key=${encodeURIComponent(key)}`;
  const r = await call(fetchImpl, url, isBearer
    ? { headers: { Authorization: `Bearer ${key}` } } : undefined);
  return verdict(r, 'TMDB');
}

async function checkOmdb(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key', 'key']);
  if (!key) return { status: 'failed', note: 'OMDb API key is empty' };
  const r = await call(fetchImpl, omdbUrl(fields, { apikey: key, i: 'tt0133093' }));
  if (r.data && r.data.Response === 'True')
    return { status: 'ready', note: 'OMDb accepted the API key' };
  const err = (r.data && r.data.Error) || '';
  if (r.status === 401 || /invalid api key/i.test(err))
    return { status: 'failed',
      note: `OMDb rejected the API key${err ? ` (${err})` : ''} — check the key and save again` };
  if (r.ok && err) return { status: 'unchecked', note: `OMDb answered: ${err}` };
  return { status: 'unchecked', note: `OMDb check could not be confirmed (HTTP ${r.status})` };
}

async function checkBunny(fields, fetchImpl) {
  const libraryId = field(fields, ['libraryId', 'library_id']);
  const apiKey = field(fields, ['apiKey', 'api_key', 'key']);
  if (!libraryId || !apiKey)
    return { status: 'failed',
      note: 'Bunny Stream needs both Library ID and API key' };
  const r = await call(fetchImpl,
    `https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}`,
    { headers: { AccessKey: apiKey, accept: 'application/json' } });
  if (r.ok) {
    if (r.data && r.data.Id != null && String(r.data.Id) !== libraryId)
      return { status: 'failed', note: 'Bunny answered for a different library — check the Library ID' };
    return { status: 'ready', note: 'Bunny Stream library verified' };
  }
  if (r.status === 401 || r.status === 403)
    return { status: 'failed', note: 'Bunny rejected the API key — check the key and save again' };
  if (r.status === 404)
    return { status: 'failed', note: 'Bunny library not found — check the Library ID' };
  return { status: 'unchecked', note: `Bunny check could not be confirmed (HTTP ${r.status})` };
}

async function checkFanart(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key', 'key']);
  if (!key) return { status: 'failed', note: 'Fanart.tv API key is empty' };
  const base = baseUrl(fields, 'https://webservice.fanart.tv/v3');
  const client = field(fields, ['clientKey', 'client_key']);
  const r = await call(fetchImpl,
    `${base}/movies/tt0133093?api_key=${encodeURIComponent(key)}`
    + (client ? `&client_key=${encodeURIComponent(client)}` : ''));
  return verdict(r, 'Fanart.tv');
}

async function checkTvdb(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key', 'key']);
  if (!key) return { status: 'failed', note: 'TheTVDB API key is empty' };
  const base = baseUrl(fields, 'https://api4.thetvdb.com/v4');
  const pin = field(fields, ['pin']);
  const r = await call(fetchImpl, `${base}/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(pin ? { apikey: key, pin } : { apikey: key }),
  });
  if (r.ok && r.data?.data?.token)
    return { status: 'ready', note: 'TheTVDB accepted the API key' };
  return verdict(r, 'TheTVDB');
}

async function checkCloudflareStream(fields, fetchImpl) {
  const accountId = field(fields, ['accountId', 'account_id']);
  const token = field(fields, ['apiToken', 'api_token', 'apiKey', 'key']);
  if (!accountId || !token)
    return { status: 'failed',
      note: 'Cloudflare Stream needs both Account ID and API token' };
  const r = await call(fetchImpl,
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/stream?limit=1`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (r.ok && r.data?.success !== false)
    return { status: 'ready', note: 'Cloudflare Stream token verified' };
  return verdict(r, 'Cloudflare Stream');
}

async function checkMux(fields, fetchImpl) {
  const tokenId = field(fields, ['tokenId', 'token_id']);
  const tokenSecret = field(fields, ['tokenSecret', 'token_secret']);
  if (!tokenId || !tokenSecret)
    return { status: 'failed', note: 'Mux needs both Token ID and Token secret' };
  const basic = Buffer.from(`${tokenId}:${tokenSecret}`).toString('base64');
  const r = await call(fetchImpl,
    'https://api.mux.com/video/v1/assets?limit=1',
    { headers: { Authorization: `Basic ${basic}` } });
  return verdict(r, 'Mux');
}

// Telegram: getMe proves the token; getChat proves the bot can
// reach the channel/chat it must post to. Both must pass for Ready
// — a good token with a channel the bot cannot access is Failed
// with the reason, not a silent "saved".
async function checkTelegram(fields, fetchImpl, adminBot = false) {
  const token = field(fields, ['botToken', 'bot_token', 'apiKey', 'token']);
  const chat = field(fields, adminBot
    ? ['chatId', 'chat_id', 'channel'] : ['channel', 'chatId', 'chat_id']);
  const label = adminBot ? 'Telegram admin bot' : 'Telegram public bot';
  if (!token) return { status: 'failed', note: `${label} token is empty` };
  const api = `https://api.telegram.org/bot${token}`;
  const me = await call(fetchImpl, `${api}/getMe`);
  if (!me.ok || me.data?.ok === false)
    return { status: 'failed',
      note: `${label} token was rejected by Telegram — check the token from BotFather and save again` };
  if (!chat) return { status: 'failed',
    note: adminBot
      ? 'Telegram bot token is valid, but the admin chat ID is missing (send /start to the bot, then use your chat ID)'
      : 'Telegram bot token is valid, but the channel is missing (@name or -100... ID)' };
  const chatRes = await call(fetchImpl,
    `${api}/getChat?chat_id=${encodeURIComponent(chat)}`);
  if (!chatRes.ok || chatRes.data?.ok === false)
    return { status: 'failed',
      note: adminBot
        ? 'Telegram bot is valid, but it cannot reach that admin chat — send /start to the bot from that account, check the chat ID, then save again'
        : 'Telegram bot is valid, but it cannot access that channel — add the bot as channel admin, check the channel name/ID, then save again' };
  // A public channel getChat succeeds even when the bot is not a
  // channel admin — then every post fails at send time. When the
  // target is a channel/group, prove the bot can actually post:
  // getChatMember must say administrator/creator (or carry
  // can_post_messages). Private user chats skip this (the owner
  // only has to /start the bot, which getChat already proved).
  const chatType = chatRes.data?.result?.type;
  const botId = me.data?.result?.id;
  if (botId && ['channel', 'supergroup', 'group'].includes(chatType)) {
    const member = await call(fetchImpl,
      `${api}/getChatMember?chat_id=${encodeURIComponent(chat)}`
      + `&user_id=${encodeURIComponent(botId)}`);
    const m = member.data?.result;
    const canPost = m && (m.status === 'administrator'
      || m.status === 'creator' || m.can_post_messages === true);
    if (!member.ok || member.data?.ok === false || !canPost)
      return { status: 'failed',
        note: adminBot
          ? 'Telegram bot can see that private channel, but it is not an admin there — add the bot as channel admin (post permission), then save again'
          : 'Telegram bot can see the channel, but it is not a channel admin — add the bot as admin with post permission, then save again' };
  }
  const botName = me.data?.result?.username;
  const chatTitle = chatRes.data?.result?.title
    || chatRes.data?.result?.username
    || (/^@/.test(chat) ? chat : 'the saved chat');
  return { status: 'ready',
    note: `${label} verified${botName ? ` (@${botName})` : ''} — can post to ${chatTitle}` };
}

async function checkFacebook(fields, fetchImpl) {
  const pageId = field(fields, ['pageId', 'page_id']);
  const token = field(fields, ['accessToken', 'access_token', 'apiKey']);
  if (!pageId || !token)
    return { status: 'failed',
      note: 'Facebook Page needs both Page ID and page access token' };
  const r = await call(fetchImpl,
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}`
    + `?fields=id,name&access_token=${encodeURIComponent(token)}`);
  if (r.ok && r.data?.id)
    return { status: 'ready',
      note: `Facebook Page verified${r.data.name ? ` (${r.data.name})` : ''}` };
  const msg = r.data?.error?.message;
  if (r.status === 400 || r.status === 401 || r.status === 403 || msg)
    return { status: 'failed',
      note: `Facebook rejected the page token${msg ? ` (${msg})` : ''} — generate a fresh page access token and save again` };
  return { status: 'unchecked',
    note: `Facebook check could not be confirmed (HTTP ${r.status})` };
}

async function checkDiscord(fields, fetchImpl) {
  const url = field(fields, ['webhookUrl', 'webhook_url']);
  if (!url) return { status: 'failed', note: 'Discord webhook URL is empty' };
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(url))
    return { status: 'failed',
      note: 'Discord webhook URL does not look like a Discord webhook (https://discord.com/api/webhooks/...) — copy it from Channel Settings > Integrations > Webhooks' };
  const r = await call(fetchImpl, url);
  if (r.ok && r.data?.id)
    return { status: 'ready',
      note: `Discord webhook verified${r.data.name ? ` (${r.data.name})` : ''}` };
  if (r.status === 401 || r.status === 403 || r.status === 404)
    return { status: 'failed',
      note: 'Discord rejected the webhook (deleted or wrong URL) — create a new webhook and save again' };
  return { status: 'unchecked',
    note: `Discord check could not be confirmed (HTTP ${r.status})` };
}

// Sentry: DSN parse first (public key, ingest host, numeric
// project — malformed = Failed with why), then a REAL API check
// against the ingest endpoint: a client_report envelope (the
// same item SDKs send for discarded events; it creates no issue)
// proves Sentry accepts this key for this project. 401/403/404 =
// Failed with reason. When org+project+authToken are also saved,
// the project API check runs too and its verdict wins.
function parseSentryDsn(dsn) {
  let u;
  try { u = new URL(String(dsn || '').trim()); } catch { return null; }
  const projectId = u.pathname.replace(/\//g, '');
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  if (!/^[0-9a-f]{32}$/i.test(u.username || '')) return null;
  if (!/^\d+$/.test(projectId)) return null;
  if (!u.hostname
      || !(u.hostname === 'sentry.io'
        || u.hostname.endsWith('.sentry.io'))) return null;
  return { host: u.hostname, projectId,
    publicKey: u.username };
}
async function checkSentry(fields, fetchImpl) {
  const dsn = field(fields, ['dsn', 'apiKey']);
  if (!dsn) return { status: 'failed', note: 'Sentry DSN is empty' };
  const parsed = parseSentryDsn(dsn);
  if (!parsed)
    return { status: 'failed',
      note: 'Sentry DSN is not valid — it must look like https://<32-char key>@o<org>.ingest.sentry.io/<project id>. Copy the full DSN from Sentry Project Settings > Client Keys.' };
  // Real ingest check: client_report envelope, no issue created.
  const report = JSON.stringify({
    timestamp: new Date().toISOString(), discarded_events: [] });
  const envelope = [
    JSON.stringify({ dsn, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: 'client_report',
      length: Buffer.byteLength(report) }),
    report,
  ].join('\n');
  let ingest;
  try {
    ingest = await fetchImpl(
      `https://${parsed.host}/api/${parsed.projectId}/envelope/`
      + `?sentry_key=${parsed.publicKey}&sentry_version=7`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: envelope,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
  } catch {
    return { status: 'unchecked',
      note: 'Sentry DSN parses, but the Sentry ingest host could not be reached to verify — status stays Saved, not Ready. Save again to re-check.' };
  }
  if (ingest.status === 401 || ingest.status === 403
      || ingest.status === 404)
    return { status: 'failed',
      note: `Sentry rejected this DSN at ingest (HTTP ${ingest.status}) — the key/project does not exist or was disabled. Copy a fresh DSN from Sentry Project Settings > Client Keys.` };
  if (!ingest.ok)
    return { status: 'unchecked',
      note: `Sentry DSN parses, but the ingest check could not be confirmed (HTTP ${ingest.status}) — status stays Saved, not Ready.` };
  const org = field(fields, ['org', 'organization']);
  const project = field(fields, ['project']);
  const authToken = field(fields, ['authToken', 'auth_token']);
  if (org && project && authToken) {
    const r = await call(fetchImpl,
      `https://sentry.io/api/0/projects/${encodeURIComponent(org)}/${encodeURIComponent(project)}/`,
      { headers: { Authorization: `Bearer ${authToken}` } });
    if (r.ok)
      return { status: 'ready',
        note: `Sentry DSN valid and API verified project ${org}/${project}` };
    if (r.status === 401 || r.status === 403 || r.status === 404)
      return { status: 'failed',
        note: `Sentry DSN parses, but the API rejected org/project/auth token (HTTP ${r.status}) — check Organization, Project and auth token` };
    return { status: 'unchecked',
      note: `Sentry DSN is valid, but the API check could not be confirmed (HTTP ${r.status})` };
  }
  return { status: 'ready',
    note: 'Sentry DSN verified at ingest' };
}

// Cloudflare Analytics: account + API token, verified against the
// Cloudflare API (the admin catalog card existed with no checker
// behind it — saving it was an "unknown provider" error).
async function checkCloudflareAnalytics(fields, fetchImpl) {
  const accountId = field(fields, ['accountId', 'account_id']);
  const token = field(fields, ['apiToken', 'api_token', 'apiKey', 'key']);
  if (!accountId || !token)
    return { status: 'failed',
      note: 'Cloudflare Analytics needs both Account ID and API token' };
  const r = await call(fetchImpl,
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (r.ok && r.data?.success !== false)
    return { status: 'ready',
      note: 'Cloudflare Analytics token verified for this account' };
  const msg = r.data?.errors?.[0]?.message;
  if (r.status === 401 || r.status === 403 || r.status === 404)
    return { status: 'failed',
      note: `Cloudflare rejected the API token / account (HTTP ${r.status}${msg ? `: ${msg}` : ''}) — check Account ID and token permissions, then save again` };
  return { status: 'unchecked',
    note: `Cloudflare Analytics check could not be confirmed (HTTP ${r.status}) — status stays Saved, not Ready` };
}

// Other API: real GET on the saved Base URL with the saved auth
// style. No Base URL = nothing to call, said honestly (Saved).
async function checkOther(fields, fetchImpl) {
  const base = field(fields, ['baseUrl', 'base_url']);
  const key = field(fields, ['apiKey', 'api_key', 'key', 'token']);
  const name = field(fields, ['name']) || 'Other API';
  if (!base)
    return { status: 'unchecked',
      note: `${name} saved encrypted. Add a Base URL so StreamX can auto-check it — status stays Saved, not Ready.` };
  if (!isPublicHttpUrl(base))
    return { status: 'failed',
      note: `${name} Base URL must be a public http(s) URL` };
  const authType = field(fields, ['authType', 'auth_type']).toLowerCase();
  const headers = {};
  if (key && /bearer/.test(authType)) headers.Authorization = `Bearer ${key}`;
  else if (key && /basic/.test(authType))
    headers.Authorization = `Basic ${Buffer.from(key).toString('base64')}`;
  else if (key && !/none/.test(authType)) {
    const headerName = field(fields, ['authHeader', 'auth_header']);
    headers[/^[A-Za-z0-9-]{1,64}$/.test(headerName)
      ? headerName : 'x-api-key'] = key;
  }
  const r = await call(fetchImpl, base, { headers });
  if (r.ok)
    return { status: 'ready',
      note: `${name} answered at its Base URL with the saved key` };
  if (r.status === 401 || r.status === 403)
    return { status: 'failed',
      note: `${name} rejected the saved key (HTTP ${r.status}) — check the key / auth type and save again` };
  return { status: 'unchecked',
    note: `${name} Base URL answered HTTP ${r.status} — key could not be confirmed, status stays Saved, not Ready` };
}

async function checkR2(fields, fetchImpl) {
  return require('./r2Backup').checkR2Bucket(fields, fetchImpl);
}

async function checkGoogleAnalytics(fields) {
  const id = field(fields, ['measurementId', 'measurement_id', 'apiKey'])
    .toUpperCase();
  if (!id) return { status: 'failed',
    note: 'Google Analytics measurement ID is empty' };
  if (!/^G-[A-Z0-9]{4,}$/.test(id))
    return { status: 'failed',
      note: 'Google Analytics measurement ID must look like G-XXXXXXXXXX — copy it from GA Admin > Data streams' };
  return { status: 'ready',
    note: 'Google Analytics measurement ID saved — the public site reads it from site-config' };
}

async function checkResend(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key']);
  if (!key) return { status: 'failed', note: 'Resend API key is empty' };
  const r = await call(fetchImpl, 'https://api.resend.com/domains',
    { headers: { Authorization: `Bearer ${key}` } });
  if (r.ok) return { status: 'ready', note: 'Resend accepted the API key' };
  return verdict(r, 'Resend');
}

async function checkOpenSubtitles(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key']);
  if (!key) return { status: 'failed', note: 'OpenSubtitles API key is empty' };
  const username = field(fields, ['username']);
  const password = field(fields, ['password']);
  if (username && password) {
    const r = await call(fetchImpl,
      'https://api.opensubtitles.com/api/v1/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'Api-Key': key,
          'User-Agent': 'StreamX v1.0.9' },
        body: JSON.stringify({ username, password }) });
    if (r.ok && r.data?.token)
      return { status: 'ready', note: 'OpenSubtitles login verified' };
    if (r.status === 401 || r.status === 403)
      return { status: 'failed',
        note: 'OpenSubtitles rejected the API key / username / password — check all three and save again' };
    return { status: 'unchecked',
      note: `OpenSubtitles check could not be confirmed (HTTP ${r.status})` };
  }
  const r = await call(fetchImpl,
    'https://api.opensubtitles.com/api/v1/infos/formats',
    { headers: { 'Api-Key': key, 'User-Agent': 'StreamX v1.0.9' } });
  if (r.ok) return { status: 'ready',
    note: 'OpenSubtitles accepted the API key' };
  return verdict(r, 'OpenSubtitles');
}

async function checkOracle(fields, fetchImpl) {
  const rawUrl = field(fields,
    ['workerUrl', 'worker_url', 'base_url', 'baseUrl']);
  const token = field(fields, ['workerToken', 'worker_token']);
  if (!rawUrl) return { status: 'failed', note: 'Oracle worker URL is empty' };
  const parsed = isPublicHttpUrl(rawUrl);
  if (!parsed)
    return { status: 'failed',
      note: 'Oracle worker URL must be a public http(s) URL' };
  parsed.search = ''; parsed.hash = '';
  parsed.username = ''; parsed.password = '';
  const url = parsed.toString().replace(/\/$/, '');
  const r = await call(fetchImpl, `${url}/health`,
    token ? { headers: { 'x-worker-token': token } } : undefined);
  if (r.ok) return { status: 'ready', note: 'Oracle worker answered /health' };
  if (r.status === 401 || r.status === 403)
    return { status: 'failed',
      note: 'Oracle worker rejected the worker token — check the token and save again' };
  return { status: 'unchecked',
    note: `Oracle worker did not answer /health (HTTP ${r.status}) — status stays Saved, not Ready` };
}

// IndexNow: the key is proven by the key file the host
// serves at https://<host>/<key>.txt containing the key.
// Format-valid but file not live yet = unchecked (honest),
// never Ready on format alone.
async function checkIndexNow(fields, fetchImpl) {
  const key = field(fields, ['apiKey', 'api_key', 'key']);
  if (!key) return { status: 'failed', note: 'IndexNow key is empty' };
  if (!/^[A-Za-z0-9-]{8,128}$/.test(key))
    return { status: 'failed',
      note: 'IndexNow key must be 8-128 letters, digits or dashes' };
  const host = field(fields, ['host'])
    .replace(/^https?:\/\//i, '').replace(/\/$/, '')
    || 'mystreamx.site';
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(host)
      || !isPublicHttpUrl(`https://${host}`))
    return { status: 'failed', note: 'IndexNow host is not valid' };
  try {
    const r = await fetchImpl(`https://${host}/${key}.txt`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = r.ok
      ? String(await r.text()).slice(0, 4096).trim() : '';
    if (r.ok && text === key)
      return { status: 'ready',
        note: `IndexNow key file verified at ${host}` };
    return { status: 'unchecked',
      note: `IndexNow key saved \u2014 key file https://${host}/<key>.txt is not live yet (HTTP ${r.status}), so IndexNow is not claimed Ready` };
  } catch {
    return { status: 'unchecked',
      note: `IndexNow key saved \u2014 ${host} could not be reached to verify the key file, not claimed Ready` };
  }
}

const CHECKERS = { tmdb: checkTmdb, omdb: checkOmdb, bunny: checkBunny,
  fanart: checkFanart, tvdb: checkTvdb,
  'cloudflare-stream': checkCloudflareStream, mux: checkMux,
  telegram: (f, fetchImpl) => checkTelegram(f, fetchImpl, false),
  'telegram-admin': (f, fetchImpl) => checkTelegram(f, fetchImpl, true),
  facebook: checkFacebook, discord: checkDiscord, sentry: checkSentry,
  r2: checkR2, 'google-analytics': checkGoogleAnalytics,
  'cloudflare-analytics': checkCloudflareAnalytics,
  other: checkOther,
  resend: checkResend, opensubtitles: checkOpenSubtitles,
  oracle: checkOracle, indexnow: checkIndexNow };

// Every catalog provider has a real checker above. An unknown
// provider name is a save error upstream (apiKeys rejects it);
// if one still arrives, say so plainly instead of a vague
// "not wired" Saved state.
async function checkProvider(provider, fields, fetchImpl = fetch) {
  const { normalizeProvider } = require('./providerCatalog');
  const checker = CHECKERS[normalizeProvider(provider)];
  if (!checker)
    return { status: 'failed',
      note: `Unknown provider "${provider}" — pick a provider from the Add API list and save again` };
  try {
    return await checker(fields || {}, fetchImpl);
  } catch {
    return { status: 'unchecked',
      note: 'Saved encrypted, but the provider could not be reached to verify — status stays Saved, not Ready.' };
  }
}

module.exports = { checkProvider, CHECKERS, baseUrl, omdbUrl,
  parseSentryDsn, OMDB_DEFAULT_BASE, TMDB_DEFAULT_BASE };
