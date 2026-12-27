'use strict';
// Cloudflare R2 (S3-compatible, SigV4): backup upload/download +
// real credential check (signed HEAD on the bucket).
// Honest outcomes: uploaded/ready only when R2 answers 2xx;
// otherwise the caller records the real status/note — never a
// claimed R2 copy or a claimed Ready.
const crypto = require('crypto');

const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();

function r2Config(fields, { backup = false } = {}) {
  const f = fields || {};
  const accountId = String(f.accountId || f.account_id || '').trim();
  const accessKey = String(f.accessKey || f.access_key || '').trim();
  const secret = String(f.secret || f.secretAccessKey || '').trim();
  const bucket = String((backup ? f.backupBucket : null)
    || f.bucket || f.backupBucket || '').trim();
  let endpoint = String(f.endpoint || '').trim().replace(/\/$/, '');
  if (!endpoint && accountId)
    endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  if (!accessKey || !secret || !bucket || !endpoint) return null;
  // Signed headers only ever go to Cloudflare R2 hosts, and the
  // bucket can never break out of its path segment.
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return null;
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:'
        || !(u.hostname === 'r2.cloudflarestorage.com'
          || u.hostname.endsWith('.r2.cloudflarestorage.com')))
      return null;
    endpoint = u.origin;
  } catch { return null; }
  return { accessKey, secret, bucket, endpoint, accountId };
}
// Which required R2 fields are missing (names only, never values).
function r2MissingFields(fields) {
  const f = fields || {};
  const missing = [];
  if (!String(f.accessKey || f.access_key || '').trim())
    missing.push('Access key ID');
  if (!String(f.secret || f.secretAccessKey || '').trim())
    missing.push('Secret access key');
  if (!String(f.bucket || f.backupBucket || '').trim())
    missing.push('Bucket');
  if (!String(f.accountId || f.account_id || '').trim()
      && !String(f.endpoint || '').trim())
    missing.push('Account ID (or S3 endpoint)');
  return missing;
}

function signedRequest(cfg, method, path, body, extraHeaders = {},
    query = '') {
  const url = `${cfg.endpoint}${path}${query ? `?${query}` : ''}`;
  const host = new URL(url).host;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256hex(body || '');
  const canonicalHeaders =
    `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [method, path, query, canonicalHeaders,
    signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
    sha256hex(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(
    `AWS4${cfg.secret}`, dateStamp), 'auto'), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning)
    .update(stringToSign).digest('hex');
  return { url, headers: {
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    ...extraHeaders,
    Authorization: 'AWS4-HMAC-SHA256 '
      + `Credential=${cfg.accessKey}/${scope}, `
      + `SignedHeaders=${signedHeaders}, Signature=${signature}`,
  } };
}

// Real save-time check: signed HEAD /{bucket} with the saved
// credential; if HEAD is refused, a signed ListObjectsV2
// (max-keys=1) is tried before any verdict — some scoped tokens
// answer one and not the other. 200 either way = bucket
// reachable with this key; 403 = key rejected / no permission;
// 404 = bucket missing. The backup bucket (when saved) is
// checked the same way, so Ready means both buckets answered.
async function checkOneBucket(cfg, fetchImpl) {
  const head = signedRequest(cfg, 'HEAD', `/${cfg.bucket}`, '');
  let r = await fetchImpl(head.url, { method: 'HEAD',
    headers: head.headers, signal: AbortSignal.timeout(10000) });
  if (r.ok) return { ok: true, via: 'HEAD' };
  if (r.status === 404) return { ok: false, status: 404 };
  const list = signedRequest(cfg, 'GET', `/${cfg.bucket}`, '', {},
    'list-type=2&max-keys=1');
  const lr = await fetchImpl(list.url, { method: 'GET',
    headers: list.headers, signal: AbortSignal.timeout(10000) });
  if (lr.ok) return { ok: true, via: 'list' };
  return { ok: false, status: lr.status, headStatus: r.status };
}
async function checkR2Bucket(fields, fetchImpl = fetch) {
  const missing = r2MissingFields(fields);
  if (missing.length)
    return { status: 'failed',
      note: `R2 needs ${missing.join(', ')} — fill every field and save again` };
  const cfg = r2Config(fields);
  const backupName = String(fields.backupBucket || '').trim();
  const targets = [{ cfg, label: 'bucket' }];
  if (backupName && backupName !== cfg.bucket)
    targets.push({ cfg: { ...cfg, bucket: backupName },
      label: 'backup bucket' });
  const verified = [];
  for (const { cfg: target, label } of targets) {
    let out;
    try {
      out = await checkOneBucket(target, fetchImpl);
    } catch {
      return { status: 'unchecked',
        note: `Saved encrypted, but R2 could not be reached to verify the ${label} "${target.bucket}" — status stays Saved, not Ready. Save again to re-check.` };
    }
    if (out.ok) { verified.push(`"${target.bucket}" (${out.via})`); continue; }
    if (out.status === 403)
      return { status: 'failed',
        note: `R2 rejected the credential for ${label} "${target.bucket}" (HTTP 403 on HEAD and list) — check the access key, secret and bucket permission, then save again` };
    if (out.status === 404)
      return { status: 'failed',
        note: `R2 ${label} "${target.bucket}" was not found (HTTP 404) — check the bucket name and account, then save again` };
    return { status: 'unchecked',
      note: `R2 check for ${label} "${target.bucket}" could not be confirmed (HTTP ${out.status}) — status stays Saved, not Ready. Save again to re-check.` };
  }
  return { status: 'ready',
    note: `R2 verified with this credential: ${verified.join(', ')}` };
}

async function uploadBackupToR2(fields, key, body, fetchImpl = fetch) {
  const cfg = r2Config(fields, { backup: true });
  if (!cfg) return { uploaded: false, status: 'not_connected',
    note: 'R2 not connected — add R2 keys in API Keys to store backups in R2' };
  const safeKey = String(key).split('/').map(encodeURIComponent).join('/');
  const { url, headers } = signedRequest(cfg, 'PUT',
    `/${cfg.bucket}/${safeKey}`, body,
    { 'content-type': 'application/json' });
  try {
    const r = await fetchImpl(url, { method: 'PUT', body, headers,
      signal: AbortSignal.timeout(30000) });
    if (r.ok) return { uploaded: true, status: 'uploaded_r2',
      note: `Stored in R2 bucket ${cfg.bucket} as ${key}`, key };
    return { uploaded: false, status: 'r2_upload_failed',
      note: `R2 rejected the backup upload (HTTP ${r.status}) — download the JSON copy now` };
  } catch (err) {
    return { uploaded: false, status: 'r2_upload_failed',
      note: `R2 could not be reached (${err.message}) — download the JSON copy now` };
  }
}

// Signed GET of a stored backup object (restore-by-id from R2).
async function downloadBackupFromR2(fields, key, fetchImpl = fetch) {
  const cfg = r2Config(fields, { backup: true });
  if (!cfg) return { downloaded: false, status: 'not_connected',
    note: 'R2 not connected — upload the downloaded JSON to restore instead' };
  const safeKey = String(key).split('/').map(encodeURIComponent).join('/');
  const { url, headers } = signedRequest(cfg, 'GET',
    `/${cfg.bucket}/${safeKey}`, '');
  try {
    const r = await fetchImpl(url, { method: 'GET', headers,
      signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { downloaded: false, status: 'r2_download_failed',
      note: `R2 rejected the backup download (HTTP ${r.status})` };
    const declared = Number(r.headers?.get?.('content-length'));
    if (declared > 67108864)
      return { downloaded: false, status: 'r2_download_failed',
        note: 'Stored backup is too large to restore safely' };
    const body = typeof r.text === 'function' ? await r.text()
      : JSON.stringify(await r.json());
    if (body.length > 67108864)
      return { downloaded: false, status: 'r2_download_failed',
        note: 'Stored backup is too large to restore safely' };
    return { downloaded: true, status: 'downloaded_r2', body, key };
  } catch (err) {
    return { downloaded: false, status: 'r2_download_failed',
      note: `R2 could not be reached (${err.message})` };
  }
}

// Signed DELETE of one R2 object (source/orphan cleanup).
// keyOrUrl: object key, or a public URL whose path is the key.
async function deleteR2Object(fields, keyOrUrl, fetchImpl = fetch) {
  const cfg = r2Config(fields);
  if (!cfg) return { deleted: false, status: 'not_connected',
    note: 'R2 not connected — add R2 keys in API Keys first; nothing was deleted' };
  let key = String(keyOrUrl || '').trim();
  if (/^https?:\/\//i.test(key)) {
    try { key = decodeURIComponent(new URL(key).pathname.replace(/^\//, '')); }
    catch { /* keep raw */ }
    if (key.startsWith(`${cfg.bucket}/`))
      key = key.slice(cfg.bucket.length + 1);
  }
  if (!key) return { deleted: false, status: 'no_key',
    note: 'No R2 object key/path was given — nothing was deleted' };
  const path = `/${cfg.bucket}/`
    + key.split('/').map(encodeURIComponent).join('/');
  const { url, headers } = signedRequest(cfg, 'DELETE', path, '');
  try {
    const r = await fetchImpl(url, { method: 'DELETE', headers,
      signal: AbortSignal.timeout(15000) });
    if (r.ok || r.status === 204)
      return { deleted: true, status: 'deleted', key,
        note: `Deleted ${key} from R2 bucket "${cfg.bucket}"` };
    if (r.status === 404)
      return { deleted: true, status: 'already_gone', key,
        note: `${key} was already gone from R2 bucket "${cfg.bucket}"` };
    return { deleted: false, status: 'r2_delete_failed', key,
      note: `R2 rejected the delete (HTTP ${r.status}) — file kept` };
  } catch (err) {
    return { deleted: false, status: 'r2_delete_failed', key,
      note: `R2 could not be reached (${err.message}) — file kept` };
  }
}

// Direct browser upload: a short-lived SigV4 presigned PUT URL so
// the admin browser sends the file bytes straight to R2 (the API
// never proxies a multi-GB video). UNSIGNED-PAYLOAD + host-only
// signed headers, the shape R2 documents for presigned URLs.
function presignR2PutUrl(fields, key, expiresSec = 6 * 3600) {
  const cfg = r2Config(fields);
  if (!cfg) return null;
  const safeKey = String(key).split('/').map(encodeURIComponent).join('/');
  const path = `/${cfg.bucket}/${safeKey}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${cfg.accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.min(7 * 86400, Math.max(60, expiresSec))),
    'X-Amz-SignedHeaders': 'host',
  });
  const host = new URL(cfg.endpoint).host;
  const canonicalRequest = ['PUT', path, params.toString(),
    `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
    sha256hex(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(
    `AWS4${cfg.secret}`, dateStamp), 'auto'), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning)
    .update(stringToSign).digest('hex');
  return `${cfg.endpoint}${path}?${params.toString()}`
    + `&X-Amz-Signature=${signature}`;
}

// Public playback URL for an object key, only when the owner saved
// a Public CDN URL for the R2 instance — never guessed.
function r2PublicUrl(fields, key) {
  const base = String(fields?.publicUrl || fields?.public_url || '')
    .trim().replace(/\/$/, '');
  if (!/^https?:\/\//i.test(base)) return null;
  return `${base}/${String(key).split('/').map(encodeURIComponent).join('/')}`;
}

// Signed HEAD: did the direct upload really land in R2, and how big?
async function headR2Object(fields, key, fetchImpl = fetch) {
  const cfg = r2Config(fields);
  if (!cfg) return { ok: false, status: 'not_connected' };
  const safeKey = String(key).split('/').map(encodeURIComponent).join('/');
  const { url, headers } = signedRequest(cfg, 'HEAD',
    `/${cfg.bucket}/${safeKey}`, '');
  try {
    const r = await fetchImpl(url, { method: 'HEAD', headers,
      signal: AbortSignal.timeout(15000) });
    const size = Number(r.headers?.get?.('content-length'));
    return { ok: r.ok, status: r.status,
      size: Number.isFinite(size) ? size : null };
  } catch (err) {
    return { ok: false, status: 'unreachable', error: err.message };
  }
}

// Signed ListObjectsV2 of the main bucket (cleanup scan).
// Bounded pagination; keys are XML-unescaped, never guessed.
// Returns { objects:[{key,size,lastModified}], truncated } or
// { objects:[], error } — an error means "not scanned", and
// callers must not treat it as an empty bucket.
const xmlUnescape = (v) => String(v || '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&amp;/g, '&');
async function listR2Objects(fields, fetchImpl = fetch,
  maxObjects = 20000) {
  const cfg = r2Config(fields);
  if (!cfg) return { objects: [],
    error: 'R2 not connected — add R2 keys in API Keys first' };
  const objects = [];
  let token = null;
  for (let page = 0; page < 25; page += 1) {
    const params = [['list-type', '2'], ['max-keys', '1000']];
    if (token) params.push(['continuation-token', token]);
    params.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const query = params
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const { url, headers } = signedRequest(cfg, 'GET',
      `/${cfg.bucket}`, '', {}, query);
    let r;
    try {
      r = await fetchImpl(url, { method: 'GET', headers,
        signal: AbortSignal.timeout(20000) });
    } catch (err) {
      return { objects: [],
        error: `R2 could not be reached (${err.message}) — nothing was scanned` };
    }
    if (!r.ok)
      return { objects: [],
        error: `R2 rejected the file list (HTTP ${r.status}) — nothing was scanned` };
    const xml = await r.text();
    for (const block of xml.match(/<Contents>[\s\S]*?<\/Contents>/g) || []) {
      const key = xmlUnescape((block.match(/<Key>([\s\S]*?)<\/Key>/) || [])[1]);
      if (!key) continue;
      objects.push({ key,
        size: Number((block.match(/<Size>(\d+)<\/Size>/) || [])[1]) || 0,
        lastModified: (block.match(/<LastModified>([^<]+)<\/LastModified>/) || [])[1] || null });
      if (objects.length >= maxObjects)
        return { objects, truncated: true };
    }
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
    token = xmlUnescape(
      (xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/) || [])[1]);
    if (!truncated || !token) return { objects, truncated: false };
  }
  return { objects, truncated: true };
}

// Browser direct PUT is CORS-gated by the BUCKET, not by our API:
// without a bucket CORS rule allowing the admin origin, the
// browser blocks the PUT before any byte moves (owner v1.0.47:
// "network/CORS blocked"). Set the rule server-side with the
// saved R2 credential (S3 PutBucketCors) right before presigning,
// so the owner never has to hand-edit Cloudflare CORS JSON.
// Best-effort: a scoped token may refuse — caller surfaces that.
async function ensureR2Cors(fields, origins, fetchImpl = fetch) {
  const cfg = r2Config(fields);
  if (!cfg) return { ok: false, status: 'not_connected' };
  const clean = [...new Set((origins || [])
    .map((o) => String(o || '').trim().replace(/\/$/, ''))
    .filter((o) => /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(o)
      || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)))];
  if (!clean.length) return { ok: false, status: 'no_origin' };
  const esc = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xml = '<CORSConfiguration><CORSRule>'
    + clean.map((o) => `<AllowedOrigin>${esc(o)}</AllowedOrigin>`).join('')
    + '<AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod>'
    + '<AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader>'
    + '<ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3600</MaxAgeSeconds>'
    + '</CORSRule></CORSConfiguration>';
  const { url, headers } = signedRequest(cfg, 'PUT', `/${cfg.bucket}`,
    xml, { 'content-type': 'application/xml',
      'content-md5': crypto.createHash('md5').update(xml).digest('base64') },
    'cors');
  try {
    const r = await fetchImpl(url, { method: 'PUT', body: xml, headers,
      signal: AbortSignal.timeout(15000) });
    return { ok: r.ok, status: r.status, origins: clean };
  } catch (err) {
    return { ok: false, status: 'unreachable', error: err.message };
  }
}

module.exports = { r2Config, r2MissingFields, checkR2Bucket, ensureR2Cors,
  uploadBackupToR2, downloadBackupFromR2, deleteR2Object,
  presignR2PutUrl, r2PublicUrl, headR2Object, listR2Objects };
