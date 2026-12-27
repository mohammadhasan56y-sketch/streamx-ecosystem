'use strict';
// API-key provider catalog — the API-side mirror of the admin Add API
// groups (apps/admin/features/api-keys/providers.js), so GET
// /v1/admin/api-keys can hand the frontend the same groups/fields and
// the server can auto-label unlimited instances per provider
// ("Bunny Stream One", "Bunny Stream Two", ...).
// Field: [key, label, kind] — kind 'password' masks the input;
// 'text' fields (IDs, hostnames, base URLs) are not secrets.
// Groups: metadata providers stay in "Metadata & Images", video
// storage in "Video Storage" (owner spec).

const BUNNY_FIELDS = [
  ['libraryId', 'Library ID', 'text'],
  ['apiKey', 'Library API key', 'password'],
  ['readOnlyApiKey', 'Read-only API key', 'password'],
  ['cdnHostname', 'CDN hostname', 'text'],
  ['webhookSecret', 'Webhook secret (optional)', 'password'],
];
const R2_FIELDS = [
  ['accountId', 'Account ID', 'text'],
  ['accessKey', 'Access key ID', 'password'],
  ['secret', 'Secret access key', 'password'],
  ['bucket', 'Bucket', 'text'],
  ['endpoint', 'S3 endpoint (optional)', 'text'],
  ['publicUrl', 'Public CDN URL (optional)', 'text'],
  ['backupBucket', 'Backup bucket (optional)', 'text'],
];
const BASE_URL_FIELD = ['base_url', 'Base URL (optional)', 'text'];

const API_GROUPS = [
  ['Metadata & Images', [
    ['tmdb', 'TMDB', [['apiKey', 'API key', 'password'], BASE_URL_FIELD]],
    ['omdb', 'OMDb', [['apiKey', 'API key', 'password'], BASE_URL_FIELD]],
    ['fanart', 'Fanart.tv', [['apiKey', 'API key', 'password'],
      ['clientKey', 'Client key (optional)', 'password'], BASE_URL_FIELD]],
    ['tvdb', 'TheTVDB', [['apiKey', 'API key', 'password'],
      ['pin', 'PIN (optional)', 'password'], BASE_URL_FIELD]],
  ]],
  ['Video Storage', [
    ['bunny', 'Bunny Stream', BUNNY_FIELDS],
    ['r2', 'Cloudflare R2', R2_FIELDS],
    ['cloudflare-stream', 'Cloudflare Stream', [
      ['accountId', 'Account ID', 'text'],
      ['apiToken', 'API token', 'password'],
      ['customerSubdomain', 'Customer subdomain (optional)', 'text'],
    ]],
    ['mux', 'Mux', [
      ['tokenId', 'Token ID', 'text'],
      ['tokenSecret', 'Token secret', 'password'],
    ]],
    ['oracle', 'Oracle Worker', [
      ['workerUrl', 'Worker URL', 'text'],
      ['workerToken', 'Worker token', 'password'],
      ['region', 'Region (optional)', 'text'],
    ]],
  ]],
  ['Subtitles', [
    ['opensubtitles', 'OpenSubtitles', [
      ['apiKey', 'API key', 'password'],
      ['username', 'Username', 'text'],
      ['password', 'Password', 'password'],
    ]],
  ]],
  ['Email & Alerts', [
    ['resend', 'Resend Email', [
      ['apiKey', 'API key', 'password'],
      ['from', 'From address', 'text'],
    ]],
    // Private admin bot: warning/alert only, never public posts.
    // Separate provider so its status/test never mixes with the
    // public channel bot below.
    ['telegram-admin', 'Telegram Admin Bot (private alerts)', [
      ['botToken', 'Bot token', 'password'],
      ['chatId', 'Admin chat ID', 'text'],
      ['channel', 'Private channel (optional, instead of chat ID)', 'text'],
    ]],
  ]],
  ['Error & Analytics', [
    ['sentry', 'Sentry', [
      ['dsn', 'DSN', 'password'],
      ['environment', 'Environment (optional)', 'text'],
      ['org', 'Organization (optional)', 'text'],
      ['project', 'Project (optional)', 'text'],
      ['authToken', 'Auth token (optional, enables API check)', 'password'],
    ]],
    ['cloudflare-analytics', 'Cloudflare Analytics', [
      ['accountId', 'Account ID', 'text'],
      ['apiToken', 'API token', 'password'],
      ['zoneId', 'Zone ID (optional)', 'text'],
    ]],
    ['google-analytics', 'Google Analytics', [
      ['measurementId', 'Measurement ID (G-...)', 'text'],
      ['apiSecret', 'Measurement Protocol API secret (optional)', 'password'],
      ['propertyId', 'Property ID (optional)', 'text'],
    ]],
    ['indexnow', 'IndexNow', [
      ['apiKey', 'IndexNow key', 'password'],
      ['host', 'Host (optional, default mystreamx.site)', 'text'],
    ]],
  ]],
  ['Social Auto Post', [
    ['facebook', 'Facebook Page', [
      ['pageId', 'Page ID', 'text'],
      ['accessToken', 'Page access token', 'password'],
    ]],
    ['discord', 'Discord', [
      ['webhookUrl', 'Webhook URL', 'password'],
      ['channel', 'Channel', 'text'],
    ]],
    // Public bot: posts new titles to the public channel.
    ['telegram', 'Telegram Bot (public channel)', [
      ['botToken', 'Bot token', 'password'],
      ['channel', 'Channel (@name or -100... ID)', 'text'],
    ]],
  ]],
  ['Other', [
    ['other', 'Other API', [
      ['name', 'Provider name', 'text'],
      ['baseUrl', 'Base URL (optional)', 'text'],
      ['authType', 'Auth type (Bearer / API-key header / Basic / None)', 'text'],
      ['authHeader', 'Auth header name (optional)', 'text'],
      ['apiKey', 'Key / Token', 'password'],
    ]],
  ]],
];

// Flat unique catalog in display order (telegram appears in two
// groups, once as a provider).
const PROVIDERS = [];
const byProvider = new Map();
for (const [group, list] of API_GROUPS)
  for (const [provider, name, fields] of list) {
    if (byProvider.has(provider)) continue;
    const meta = { provider, name, group, addable: true,
      fields: fields.map(([key, label, kind]) => ({ key, label, kind })) };
    byProvider.set(provider, meta);
    PROVIDERS.push(meta);
  }
const API_PROVIDERS = PROVIDERS.map((p) => p.provider);

// Canonical provider names the admin UI speaks (underscores).
// Internal/legacy DB keys use hyphens for some providers; both
// spellings are accepted everywhere, responses carry canonical.
const CANONICAL = { 'cloudflare-stream': 'cloudflare_stream',
  'cloudflare-analytics': 'cloudflare_analytics',
  telegram: 'telegram_public', 'telegram-admin': 'telegram_admin',
  'google-analytics': 'google_analytics' };
// Every spelling an old DB row / old admin build may hold, mapped
// to the ONE internal key. The generic legacy 'telegram' row is
// the PUBLIC bot (it predates the two-bot split); the private
// admin bot was also saved as telegram_private / telegram_alerts.
// Public and admin spellings never cross: a public variant list
// must never resolve an admin-bot row and vice versa.
const ALIASES = {
  telegram: 'telegram', telegram_public: 'telegram',
  'telegram-public': 'telegram', telegram_bot: 'telegram',
  'telegram-bot': 'telegram',
  'telegram-admin': 'telegram-admin', telegram_admin: 'telegram-admin',
  telegram_private: 'telegram-admin',
  'telegram-private': 'telegram-admin',
  telegram_alerts: 'telegram-admin',
  'telegram-alerts': 'telegram-admin',
  cloudflare_stream: 'cloudflare-stream',
  'cloudflare-stream': 'cloudflare-stream',
  cf_stream: 'cloudflare-stream',
  cloudflare_analytics: 'cloudflare-analytics',
  'cloudflare-analytics': 'cloudflare-analytics',
  google_analytics: 'google-analytics',
  'google-analytics': 'google-analytics', ga4: 'google-analytics',
  cloudflare_r2: 'r2', 'cloudflare-r2': 'r2',
  bunny_stream: 'bunny', 'bunny-stream': 'bunny',
  // OpenSubtitles / Oracle spellings older builds and the
  // owner may send — both must stay addable (owner v1.0.18).
  open_subtitles: 'opensubtitles',
  'open-subtitles': 'opensubtitles',
  opensubtitle: 'opensubtitles',
  oracle_worker: 'oracle', 'oracle-worker': 'oracle',
  oracle_cloud: 'oracle', 'oracle-cloud': 'oracle',
  index_now: 'indexnow', 'index-now': 'indexnow',
};
const canonicalProvider = (provider) => {
  const p = String(provider || '').toLowerCase();
  return CANONICAL[ALIASES[p] || p] || p;
};
// Any spelling -> internal key used in DB/catalog/checkers.
const normalizeProvider = (provider) => {
  const p = String(provider || '').toLowerCase();
  return ALIASES[p] || p;
};
// All DB spellings of one provider (old rows may hold any).
const providerVariants = (provider) => {
  const internal = normalizeProvider(provider);
  const spellings = Object.entries(ALIASES)
    .filter(([, v]) => v === internal).map(([k]) => k);
  return [...new Set([internal, canonicalProvider(internal),
    ...spellings])];
};
for (const meta of PROVIDERS) {
  meta.provider_key = meta.provider;
  meta.canonical_provider = canonicalProvider(meta.provider);
}
const providerMeta = (provider) =>
  byProvider.get(normalizeProvider(provider)) || null;
const providerName = (provider) =>
  providerMeta(provider)?.name || String(provider || 'API');

const NUMBER_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six',
  'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
  'Twenty'];
const numberWord = (n) => NUMBER_WORDS[n - 1] || String(n);

// Next free auto label for a provider given its existing labels:
// smallest unused "<Name> <Word>" (One, Two, ...), so deleting One
// and adding again reuses One instead of colliding with Two.
function nextInstanceLabel(provider, existingLabels = []) {
  const name = providerName(provider);
  const used = new Set(existingLabels.map((l) => String(l || '').trim()));
  for (let n = 1; ; n++) {
    const label = `${name} ${numberWord(n)}`;
    if (!used.has(label)) return label;
  }
}

module.exports = { API_GROUPS, PROVIDERS, API_PROVIDERS, providerMeta,
  providerName, nextInstanceLabel, numberWord, canonicalProvider,
  normalizeProvider, providerVariants, ALIASES };
