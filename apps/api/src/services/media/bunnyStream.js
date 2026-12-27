'use strict';
// Bunny Stream API client (video.bunnycdn.com).
//   Create video : POST /library/{libraryId}/videos
//                  AccessKey = library API key (write key)
//   Fetch remote : POST /library/{libraryId}/videos/{videoId}/fetch
//                  AccessKey = library API key, body { url }
//                  (Bunny downloads the file from that URL itself)
//   Get video    : GET  /library/{libraryId}/videos/{videoId}
//                  AccessKey = READ-ONLY key when saved, else API key
// Webhook: Bunny POSTs { VideoLibraryId, VideoGuid, Status } to our
// /v1/webhooks/bunny. When a webhook secret is saved we verify an
// HMAC-SHA256 signature header over the raw body; either way the
// route re-reads the video status from Bunny before applying it, so
// a spoofed webhook cannot fake Ready.
// fetchImpl is injectable so tests stub Bunny (no real keys).
const crypto = require('crypto');

const API_BASE = 'https://video.bunnycdn.com';
const TIMEOUT_MS = 15000;

// Bunny video Status codes -> our one processing truth.
// stage = the pollable remote-upload stage (v1.0.23):
// pending -> fetching -> downloading -> processing/encoding
// -> ready | failed. Bunny reports no download % for a remote
// fetch, so fetching/downloading carry progress 0 until
// encodeProgress starts moving in Transcoding.
const STATUS_MAP = {
  0: { processing_status: 'processing', label: 'Created', stage: 'fetching' },
  1: { processing_status: 'processing', label: 'Uploaded', stage: 'processing' },
  2: { processing_status: 'processing', label: 'Processing', stage: 'processing' },
  3: { processing_status: 'processing', label: 'Transcoding', stage: 'encoding' },
  4: { processing_status: 'ready', label: 'Finished', stage: 'ready' },
  5: { processing_status: 'failed', label: 'Error', stage: 'failed' },
  6: { processing_status: 'failed', label: 'Upload failed', stage: 'failed' },
  7: { processing_status: 'processing', label: 'JIT segmenting', stage: 'encoding' },
};
function mapBunnyStatus(video) {
  const code = Number(video?.status ?? video?.Status);
  const mapped = STATUS_MAP[code]
    || { processing_status: 'processing', label: `Status ${code}` };
  const progress = mapped.processing_status === 'ready' ? 100
    : Math.min(99, Math.max(0,
      parseInt(video?.encodeProgress ?? video?.EncodeProgress) || 0));
  return { ...mapped, code: Number.isNaN(code) ? null : code, progress };
}

function bunnyFields(fields) {
  const f = fields || {};
  const pick = (...names) => {
    for (const n of names)
      if (f[n] && String(f[n]).trim()) return String(f[n]).trim();
    return '';
  };
  return {
    libraryId: pick('libraryId', 'library_id'),
    apiKey: pick('apiKey', 'api_key', 'key'),
    readOnlyApiKey: pick('readOnlyApiKey', 'read_only_api_key'),
    cdnHostname: pick('cdnHostname', 'cdn_hostname'),
    webhookSecret: pick('webhookSecret', 'webhook_secret'),
  };
}

async function call(fetchImpl, method, path, accessKey, body) {
  const r = await fetchImpl(`${API_BASE}${path}`, {
    method,
    headers: { AccessKey: accessKey, accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let data = null;
  try { data = await r.json(); } catch { /* non-JSON */ }
  return { status: r.status, ok: r.ok, data };
}
const errText = (r, what) =>
  `Bunny ${what} failed (HTTP ${r.status})`
  + (r.data?.message || r.data?.Message
    ? `: ${r.data.message || r.data.Message}` : '')
  + (r.status === 401 || r.status === 403
    ? ' — check the Bunny Stream Library ID / API key in API Keys' : '');

// -> { ok, videoId, video } | { ok:false, status, error }
async function createVideo(fields, title, fetchImpl = fetch) {
  const { libraryId, apiKey } = bunnyFields(fields);
  if (!libraryId || !apiKey)
    return { ok: false, status: 409,
      error: 'Bunny Stream is not connected — add Library ID + API key in API Keys first' };
  try {
    const r = await call(fetchImpl, 'POST',
      `/library/${encodeURIComponent(libraryId)}/videos`, apiKey,
      { title: String(title || 'StreamX video').slice(0, 200) });
    const videoId = r.data?.guid || r.data?.Guid || r.data?.videoId || null;
    if (!r.ok || !videoId)
      return { ok: false, status: r.status || 502,
        error: errText(r, 'create video') };
    return { ok: true, videoId, video: r.data, libraryId };
  } catch (err) {
    return { ok: false, status: 502,
      error: `Bunny could not be reached to create the video (${err.message})` };
  }
}

// Tell Bunny to download the owner's own/licensed file from `url`.
async function fetchRemote(fields, videoId, url, fetchImpl = fetch) {
  const { libraryId, apiKey } = bunnyFields(fields);
  if (!libraryId || !apiKey)
    return { ok: false, status: 409,
      error: 'Bunny Stream is not connected — add Library ID + API key in API Keys first' };
  try {
    const r = await call(fetchImpl, 'POST',
      `/library/${encodeURIComponent(libraryId)}/videos/${encodeURIComponent(videoId)}/fetch`,
      apiKey, { url });
    if (!r.ok || r.data?.success === false)
      return { ok: false, status: r.status || 502,
        error: errText(r, 'remote fetch')
          + ' — Bunny could not download that link (check the link is a direct, public file URL)' };
    return { ok: true, data: r.data };
  } catch (err) {
    return { ok: false, status: 502,
      error: `Bunny could not be reached for remote fetch (${err.message})` };
  }
}

// Status read uses the READ-ONLY key when one is saved.
async function getVideo(fields, videoId, fetchImpl = fetch) {
  const { libraryId, apiKey, readOnlyApiKey } = bunnyFields(fields);
  if (!libraryId || !(readOnlyApiKey || apiKey))
    return { ok: false, status: 409,
      error: 'Bunny Stream is not connected — add Library ID + API key in API Keys first' };
  try {
    const r = await call(fetchImpl, 'GET',
      `/library/${encodeURIComponent(libraryId)}/videos/${encodeURIComponent(videoId)}`,
      readOnlyApiKey || apiKey);
    if (!r.ok || !r.data)
      return { ok: false, status: r.status || 502,
        error: errText(r, 'status check') };
    return { ok: true, video: r.data, usedReadOnlyKey: !!readOnlyApiKey };
  } catch (err) {
    return { ok: false, status: 502,
      error: `Bunny could not be reached for status check (${err.message})` };
  }
}

function playbackUrls(fields, videoId) {
  const { libraryId, cdnHostname } = bunnyFields(fields);
  return {
    embed_url: `https://iframe.mediadelivery.net/embed/${libraryId}/${videoId}`,
    hls_url: cdnHostname
      ? `https://${cdnHostname.replace(/^https?:\/\//, '').replace(/\/$/, '')}/${videoId}/playlist.m3u8`
      : null,
  };
}

// HMAC-SHA256 over the RAW request body, hex (optional sha256=
// prefix) or base64. Constant-time compare.
function verifyWebhookSignature(secret, rawBody, signature) {
  if (!secret || !signature) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody
    : Buffer.from(String(rawBody || ''), 'utf8');
  const mac = crypto.createHmac('sha256', String(secret)).update(body);
  const hex = mac.digest('hex');
  const given = String(signature).trim().replace(/^sha256=/i, '');
  const eq = (a, b) => a.length === b.length
    && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  if (eq(given.toLowerCase(), hex)) return true;
  const b64 = crypto.createHmac('sha256', String(secret))
    .update(body).digest('base64');
  return eq(given, b64);
}

// Direct browser upload (TUS resumable): the API creates the video
// and signs the TUS authorization — SHA256(libraryId + apiKey +
// expiration + videoId) — so the API key itself never reaches the
// browser; the browser then PATCHes the file bytes to Bunny.
function tusAuth(fields, videoId, expiresInSec = 24 * 3600) {
  const { libraryId, apiKey } = bunnyFields(fields);
  if (!libraryId || !apiKey || !videoId) return null;
  const expiration = Math.floor(Date.now() / 1000) + expiresInSec;
  const signature = crypto.createHash('sha256')
    .update(`${libraryId}${apiKey}${expiration}${videoId}`).digest('hex');
  return {
    endpoint: `${API_BASE}/tusupload`,
    headers: {
      AuthorizationSignature: signature,
      AuthorizationExpire: String(expiration),
      VideoId: String(videoId),
      LibraryId: String(libraryId),
    },
  };
}

module.exports = { API_BASE, STATUS_MAP, mapBunnyStatus, bunnyFields,
  createVideo, fetchRemote, getVideo, playbackUrls,
  verifyWebhookSignature, tusAuth };
