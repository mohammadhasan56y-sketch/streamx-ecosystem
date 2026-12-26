// API provider catalog — ONE source for the API Keys page (flat
// instance cards) and the Add API popup (grouped picker), so every
// provider shows the same complete fields everywhere.
//
// Groups (locked preview APICAT + owner v1.0.8 list):
//   Metadata & Images 3 — TMDB, OMDb, Fanart.tv
//   Video Storage     5 — Bunny Stream, Cloudflare R2,
//                         Cloudflare Stream, Mux, Oracle Worker
//   Subtitles         1 — OpenSubtitles
//   Email & Alerts    3 — Resend Email, Telegram Public Bot (post),
//                         Telegram Private Admin Bot (warning)
//   Error & Analytics 3 — Sentry, Cloudflare Analytics, Google Analytics
//   Social Auto Post  2 — Facebook Page, Discord
//   Other             1 — Other API
// Telegram is one provider listed in two groups (alerts + auto post);
// it is still a single catalog entry for cards/instances.
//
// Field: [key, label, kind, defaultValue?] — kind 'password' masks
// the input. Account/library/token/page/chat IDs are masked too:
// no identifier or key is ever shown plain in admin; only
// hostnames, buckets, URLs and names stay readable.
// Base URL fields carry their real default so the form is never
// blank-or-guesswork; the owner can override for a proxy/mirror.
const BUNNY_FIELDS = [
  ['libraryId', 'Library ID', 'password'],
  ['apiKey', 'Library API key', 'password'],
  ['readOnlyApiKey', 'Read-only API key (optional)', 'password'],
  ['cdnHostname', 'CDN hostname', 'text'],
  ['webhookSecret', 'Webhook secret (optional)', 'password'],
];
const R2_FIELDS = [
  ['accountId', 'Account ID', 'password'],
  ['accessKey', 'Access key ID', 'password'],
  ['secret', 'Secret access key', 'password'],
  ['bucket', 'Bucket', 'text'],
  ['endpoint', 'S3 endpoint (optional)', 'text'],
  ['publicUrl', 'Public CDN URL (optional)', 'text'],
  ['backupBucket', 'Backup bucket (optional)', 'text'],
];

// TWO separate Telegram bots, never merged: the PUBLIC bot posts
// new titles to the public channel; the PRIVATE admin bot sends
// warnings only to the owner. Legacy saved provider 'telegram'
// is the public bot (alias handled on the API Keys page).
const TELEGRAM_PUBLIC = ['telegram_public', 'Telegram Public Bot', 'TG', '#14506e', [
  ['botToken', 'Public bot token', 'password'],
  ['channel', 'Public channel (e.g. @MyStreamX02)', 'text'],
]];
const TELEGRAM_ADMIN = ['telegram_admin', 'Telegram Private Admin Bot', 'TG', '#5c2a4a', [
  ['botToken', 'Private admin bot token', 'password'],
  ['chatId', 'Owner private chat ID', 'password'],
]];

export const API_GROUPS = [
  ['Metadata & Images', [
    ['tmdb', 'TMDB', 'T', '#0d5c63', [
      ['apiKey', 'API key', 'password'],
      ['baseUrl', 'Base URL', 'text', 'https://api.themoviedb.org/3'],
    ]],
    ['omdb', 'OMDb', 'O', '#5c4a0d', [
      ['apiKey', 'API key', 'password'],
      ['baseUrl', 'Base URL', 'text', 'https://www.omdbapi.com'],
    ]],
    ['fanart', 'Fanart.tv', 'F', '#4a2a6e', [
      ['apiKey', 'API key', 'password'],
      ['clientKey', 'Client key (optional)', 'password'],
      ['baseUrl', 'Base URL', 'text', 'https://webservice.fanart.tv/v3'],
    ]],
  ]],
  ['Video Storage', [
    ['bunny', 'Bunny Stream', 'B', '#123a6e', BUNNY_FIELDS],
    ['r2', 'Cloudflare R2', 'R2', '#7a3a00', R2_FIELDS],
    ['cloudflare_stream', 'Cloudflare Stream', 'CS', '#7a3a00', [
      ['accountId', 'Account ID', 'password'],
      ['apiToken', 'API token', 'password'],
      ['customerSubdomain', 'Customer subdomain (optional)', 'text'],
    ]],
    ['mux', 'Mux', 'M', '#3a2a3a', [
      ['tokenId', 'Token ID', 'password'],
      ['tokenSecret', 'Token secret', 'password'],
    ]],
    ['oracle', 'Oracle Worker', 'OR', '#6e2a12', [
      ['workerUrl', 'Worker URL', 'text'],
      ['workerToken', 'Worker token', 'password'],
      ['region', 'Region (optional)', 'text'],
    ]],
  ]],
  ['Subtitles', [
    ['opensubtitles', 'OpenSubtitles', 'OS', '#3a2a6e', [
      ['apiKey', 'API key', 'password'],
      ['username', 'Username', 'text'],
      ['password', 'Password', 'password'],
    ]],
  ]],
  ['Email & Alerts', [
    ['resend', 'Resend Email', 'R', '#26262e', [
      ['apiKey', 'API key', 'password'],
      ['from', 'From address', 'text'],
    ]],
    TELEGRAM_PUBLIC,
    TELEGRAM_ADMIN,
  ]],
  ['Error & Analytics', [
    ['sentry', 'Sentry', 'S', '#3a1450', [
      ['dsn', 'DSN', 'password'],
      ['environment', 'Environment (optional)', 'text', 'production'],
      ['org', 'Organization (optional)', 'text'],
      ['project', 'Project (optional)', 'text'],
    ]],
    ['cloudflare_analytics', 'Cloudflare Analytics', 'CA', '#7a3a00', [
      ['accountId', 'Account ID', 'password'],
      ['apiToken', 'API token', 'password'],
      ['zoneId', 'Zone ID (optional)', 'password'],
    ]],
    ['google_analytics', 'Google Analytics', 'GA', '#7a4a00', [
      ['measurementId', 'Measurement ID (G-…)', 'text'],
      ['apiSecret', 'API secret (optional)', 'password'],
      ['propertyId', 'Property ID (optional)', 'password'],
    ]],
  ]],
  ['Social Auto Post', [
    ['facebook', 'Facebook Page', 'f', '#123a7a', [
      ['pageId', 'Page ID', 'password'],
      ['accessToken', 'Page access token', 'password'],
    ]],
    ['discord', 'Discord', 'D', '#2a2a6e', [
      ['webhookUrl', 'Webhook URL', 'password'],
      ['channel', 'Channel (optional)', 'text'],
    ]],
    // Both Telegram bots live under Email & Alerts with clear
    // roles — the Add API popup never lists a provider twice.
  ]],
  ['Other', [
    ['other', 'Other API', '+', '#33333c', [
      ['name', 'Provider name', 'text'],
      ['baseUrl', 'Base URL (optional)', 'text'],
      ['authType', 'Auth type (Bearer / API-key header / Basic / None)', 'text'],
      ['authHeader', 'Auth header name (optional)', 'text'],
      ['apiKey', 'Key / Token', 'password'],
    ]],
  ]],
];

// Flat unique provider list — deduped by provider id, so no
// provider (Cloudflare Stream included) ever shows twice.
export const API_PROVIDERS = [...new Map(
  API_GROUPS.flatMap(([, list]) => list).map((p) => [p[0], p])).values()];

export const providerById = id =>
  API_PROVIDERS.find(p => p[0] === String(id || '').toLowerCase()) || null;

// Unlimited instances: the Nth saved instance of a provider is named
// "<Provider> One", "<Provider> Two", … The first keeps the plain
// provider name only when it is the only one; once a second exists
// both are numbered so cards stay unambiguous.
const NUMBER_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six',
  'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const instanceName = (providerName, index, total) => {
  if (total <= 1) return providerName;
  return `${providerName} ${NUMBER_WORDS[index] || index + 1}`;
};
export const nextInstanceLabel = (providerName, existingCount) =>
  existingCount === 0 ? providerName
    : `${providerName} ${NUMBER_WORDS[existingCount] || existingCount + 1}`;
