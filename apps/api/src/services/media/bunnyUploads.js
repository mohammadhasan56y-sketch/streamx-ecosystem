'use strict';
// Bunny remote-upload orchestration on the ONE processing model
// (services/processing): start -> title Processing + signal;
// Bunny Finished -> source Ready + title Published only when
// publish was pressed (else Draft); Bunny
// Error/UploadFailed (or create/fetch rejection) -> Failed + reason
// stored on title/job/upload for the admin to show.
//
// Licence tick is NOT mandatory (owner v1.0.23): the checkbox
// state is recorded on the title when ticked, but no upload is
// blocked for leaving it unticked. RIGHTS_NOTE stays as info.
const { q } = require('../../repositories/db');
const { providerInstance, providerInstanceById } =
  require('./providerInstances');
const bunny = require('./bunnyStream');
const { startProcessing, updateProcessing, finishProcessing,
  uploadStageShape } =
  require('../processing');

const RIGHTS_NOTE = 'Remote upload is only for your own or licensed files — Bunny will download the file from this link into your Bunny Stream library.';

// Cloud share links are not direct file links: Bunny/Oracle
// fetching a Drive/Dropbox share PAGE gets HTML, not the video.
// Rewrite the well-known share shapes to their direct-download
// form so "any cloud link" the owner pastes actually fetches the
// file (MKV included — the destination transcodes it).
function normalizeRemoteUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com') {
      const m = u.pathname.match(/\/file\/d\/([\w-]+)/)
        || u.pathname.match(/\/d\/([\w-]+)/);
      const id = m?.[1] || u.searchParams.get('id');
      if (id)
        return `https://drive.google.com/uc?export=download&id=${id}`;
    }
    if (host.endsWith('dropbox.com') || host === 'dl.dropboxusercontent.com') {
      u.hostname = 'dl.dropboxusercontent.com';
      u.searchParams.delete('dl');
      u.searchParams.delete('raw');
      return u.toString();
    }
    if (host === 'onedrive.live.com' || host.endsWith('1drv.ms')) {
      // OneDrive share -> direct download endpoint.
      const encoded = Buffer.from(s).toString('base64')
        .replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
      return `https://api.onedrive.com/v1.0/shares/u!${encoded}/root/content`;
    }
  } catch { /* not a URL — validation below rejects it */ }
  return s;
}

function validateRemoteUrl(raw) {
  const { isPublicHttpUrl } = require('../../utils/validation');
  const u = isPublicHttpUrl(normalizeRemoteUrl(raw));
  return u ? u.toString() : null;
}

async function resolveBunnyInstance(instanceId) {
  if (instanceId) {
    const inst = await providerInstanceById(instanceId);
    if (inst && inst.provider === 'bunny') return inst;
    return null;
  }
  return providerInstance('bunny');
}

const uploadShape = (u, extra = {}) => u && ({
  ...uploadStageShape(u),
  upload_id: u.id, title_id: u.title_id, episode_id: u.episode_id,
  provider: 'bunny', provider_instance_id: u.provider_instance_id,
  bunny_video_id: u.external_id,
  library_id: u.library_id
    ? require('../../utils/crypto').maskValue(u.library_id) : null,
  library_id_set: !!u.library_id,
  remote_url: u.remote_url,
  processing_status: u.status === 'uploaded' ? 'ready'
    : u.status === 'failed' ? 'failed' : 'processing',
  progress: u.progress_pct ?? 0,
  processing_progress: u.progress_pct ?? 0,
  note: u.error || null, error: u.error || null,
  created_at: u.created_at, updated_at: u.updated_at, ...extra,
});

// Auto-retry (owner preview-2 Library): finishProcessing says
// auto_retry when retries remain; the actual re-run is this
// re-fetch, after a short backoff (15s/30s/45s). The title
// stays Processing meanwhile — Failed only after retry 3.
function scheduleAutoRetry(upload, decision) {
  if (!upload?.id || !decision?.retry) return;
  const delay = 15000 * decision.retryNo;
  const timer = setTimeout(() => {
    uploadById(upload.id)
      .then((fresh) => fresh && retryBunnyUpload(fresh,
        { attempt: decision.nextAttempt, auto: true }))
      .catch(() => {});
  }, delay);
  if (timer.unref) timer.unref();
}

async function latestUploadForTitle(titleId) {
  const { rows } = await q(
    `SELECT * FROM uploads WHERE title_id=$1 AND provider='bunny'
     ORDER BY created_at DESC LIMIT 1`, [titleId]).catch(() => ({ rows: [] }));
  return rows[0] || null;
}
async function uploadById(id) {
  const { rows } = await q('SELECT * FROM uploads WHERE id=$1', [id])
    .catch(() => ({ rows: [] }));
  return rows[0] || null;
}
async function uploadByVideoId(videoId, libraryId) {
  const { rows } = await q(
    `SELECT * FROM uploads WHERE provider='bunny' AND external_id=$1
       AND ($2::text IS NULL OR library_id=$2)
     ORDER BY created_at DESC LIMIT 1`,
    [videoId, libraryId ? String(libraryId) : null])
    .catch(() => ({ rows: [] }));
  return rows[0] || null;
}

// Apply a Bunny video object to DB truth (source/job/title/episode).
async function applyBunnyVideo(upload, fields, video) {
  const mapped = bunny.mapBunnyStatus(video);
  const urls = bunny.playbackUrls(fields, upload.external_id);
  const playUrl = urls.hls_url || urls.embed_url;
  const job = (await q(
    `SELECT id,step FROM processing_jobs WHERE upload_id=$1
     ORDER BY created_at DESC LIMIT 1`, [upload.id])).rows[0];
  // Cancelled by admin: a late Bunny Finished/Error must not
  // resurrect the title out of Failed. Manual Retry is the
  // only way back.
  if (job?.step === 'cancelled') {
    const title = (await q('SELECT * FROM titles WHERE id=$1',
      [upload.title_id])).rows[0];
    return { ...mapped, processing_status: 'failed',
      stage: 'failed', title, urls,
      error: 'Processing cancelled by admin' };
  }
  if (mapped.processing_status === 'ready') {
    // Upsert: if the source row was deleted mid-processing, the
    // title must not publish sourceless — recreate the source.
    const upd = await q(
      `UPDATE sources SET url=$1,status='ready',broken_reason=NULL,
         last_checked_at=now()
       WHERE title_id=$2 AND external_id=$3`,
      [playUrl, upload.title_id, upload.external_id])
      .catch(() => ({ rowCount: 0 }));
    if (!upd.rowCount && playUrl)
      await q(
        `INSERT INTO sources (title_id,episode_id,kind,url,storage,
           status,external_id,provider_instance_id)
         VALUES ($1,$2,'direct_upload',$3,'bunny','ready',$4,$5)`,
        [upload.title_id, upload.episode_id, playUrl,
         upload.external_id, upload.provider_instance_id])
        .catch(() => {});
    const title = await finishProcessing({
      titleId: upload.title_id, episodeId: upload.episode_id,
      jobId: job?.id, uploadId: upload.id, ok: true,
      note: 'Bunny Stream: Finished — Ready' });
    return { ...mapped, title, urls };
  }
  if (mapped.processing_status === 'failed') {
    const reason = `Bunny Stream: ${mapped.label}`
      + (video?.errorMessage || video?.ErrorMessage
        ? ` — ${video.errorMessage || video.ErrorMessage}` : '')
      + ' (check the remote link is a direct public file URL, then retry)';
    await q(`UPDATE sources SET status='broken',broken_reason=$1,
               last_checked_at=now()
             WHERE title_id=$2 AND external_id=$3`,
      [reason, upload.title_id, upload.external_id]).catch(() => {});
    const title = await finishProcessing({
      titleId: upload.title_id, episodeId: upload.episode_id,
      jobId: job?.id, uploadId: upload.id, ok: false, note: reason,
      autoRetry: true });
    if (title?.auto_retry) scheduleAutoRetry(upload, title.auto_retry);
    return { ...mapped,
      ...(title?.auto_retry
        ? { processing_status: 'processing', stage: 'pending' } : {}),
      title, urls, error: reason };
  }
  const note = `Bunny Stream: ${mapped.label}`
    + (mapped.progress ? ` ${mapped.progress}%` : '');
  const title = await updateProcessing({
    titleId: upload.title_id, jobId: job?.id, uploadId: upload.id,
    progress: mapped.progress, note, stage: mapped.stage,
    encodingProgress: mapped.stage === 'encoding'
      || mapped.stage === 'processing' ? mapped.progress : null,
    downloadProgress: mapped.stage === 'fetching' ? 0 : 100,
    step: mapped.stage === 'encoding' ? 'encoding'
      : mapped.stage === 'processing' ? 'processing'
        : 'downloading' });
  return { ...mapped, title, urls, note };
}

// Start: create video in Bunny + fetch remote URL. The title flips
// to Processing BEFORE the Bunny calls, so the admin signal exists
// even if Bunny rejects — then Failed + reason.
async function startBunnyRemoteUpload({ title, episodeId = null, url,
  instanceId = null, videoTitle = null, publish = undefined,
  fetchImpl = fetch, attempt = 1 }) {
  const remoteUrl = validateRemoteUrl(url);
  if (!remoteUrl)
    return { ok: false, status: 400,
      error: 'A valid public http(s) file link is required for Bunny remote upload' };
  const inst = await resolveBunnyInstance(instanceId);
  const fields = inst?.fields || {};
  const { libraryId, apiKey } = bunny.bunnyFields(fields);
  if (!inst || !libraryId || !apiKey)
    return { ok: false, status: 409, code: 'not_connected',
      error: 'Bunny Stream is not connected — add a Bunny Stream instance (Library ID + API key) in API Keys first, then upload again' };
  const upload = (await q(
    `INSERT INTO uploads (title_id,episode_id,kind,destination,provider,
       provider_instance_id,library_id,remote_url,status,progress_pct)
     VALUES ($1,$2,'video','bunny','bunny',$3,$4,$5,'uploading',0)
     RETURNING *`,
    [title.id, episodeId, inst.id, libraryId, remoteUrl])).rows[0];
  const started = await startProcessing({
    titleId: title.id, episodeId, uploadId: upload.id,
    provider: 'bunny', providerInstanceId: inst.id, publish,
    stage: 'pending', attempt,
    note: `Bunny Stream (${inst.label || 'Bunny'}): creating video…`,
    meta: { remote_url: remoteUrl } });
  const jobId = started?.job?.id;
  const fail = async (error, status = 502) => {
    // A 4xx from Bunny (bad link / bad key) will fail identically
    // on every auto-retry and leave the title Pending 0% with no
    // visible reason (owner v1.0.47) — fail NOW with the reason.
    // Only transient 5xx/network failures auto-retry.
    const retryable = !(status >= 400 && status < 500);
    const t = await finishProcessing({
      titleId: title.id, episodeId, jobId, uploadId: upload.id,
      ok: false, note: error, autoRetry: retryable });
    if (t?.auto_retry) {
      scheduleAutoRetry(upload, t.auto_retry);
      // Still Processing (auto-retry queued) — not a Failed yet.
      return { ok: true, status: 202, auto_retry: t.auto_retry,
        item: uploadShape({ ...upload, status: 'uploading', error }),
        title: t, rights_note: RIGHTS_NOTE };
    }
    return { ok: false, status, error,
      item: uploadShape({ ...upload, status: 'failed', error }),
      title: t, rights_note: RIGHTS_NOTE };
  };
  const created = await bunny.createVideo(fields,
    videoTitle || title.title, fetchImpl);
  if (!created.ok) return fail(created.error, created.status);
  const videoId = created.videoId;
  await q(`UPDATE uploads SET external_id=$1 WHERE id=$2`,
    [videoId, upload.id]);
  upload.external_id = videoId;
  // Source row exists from the start, status 'processing' — never
  // playable/public-Ready until Bunny says Finished.
  const urls = bunny.playbackUrls(fields, videoId);
  await q(
    `INSERT INTO sources (title_id,episode_id,kind,url,storage,status,
       external_id,provider_instance_id)
     VALUES ($1,$2,'direct_upload',$3,'bunny','processing',$4,$5)`,
    [title.id, episodeId, urls.hls_url || urls.embed_url, videoId, inst.id]);
  await updateProcessing({ titleId: title.id, jobId, uploadId: upload.id,
    progress: 0, externalId: videoId, stage: 'fetching',
    downloadProgress: 0,
    note: 'Fetching — Bunny Stream is downloading the remote file…' });
  const fetched = await bunny.fetchRemote(fields, videoId, remoteUrl, fetchImpl);
  if (!fetched.ok) return fail(fetched.error, fetched.status);
  // Verify Bunny really took it: re-read the video once so the
  // note carries Bunny's own status, never a guessed Pending.
  const verify = await bunny.getVideo(fields, videoId, fetchImpl)
    .catch(() => null);
  const vLabel = verify?.ok
    ? bunny.mapBunnyStatus(verify.video).label : null;
  await updateProcessing({ titleId: title.id, jobId, uploadId: upload.id,
    progress: 0, stage: 'downloading', downloadProgress: 0,
    note: 'Fetching — Bunny Stream is downloading the remote file, then processing…'
      + (vLabel ? ` (Bunny status: ${vLabel})` : '') });
  const fresh = await uploadById(upload.id);
  return { ok: true, status: 202,
    item: uploadShape(fresh, { embed_url: urls.embed_url,
      hls_url: urls.hls_url, instance_label: inst.label }),
    title: started.title, rights_note: RIGHTS_NOTE };
}

// Poll Bunny once and apply (admin polling endpoint + webhook).
async function refreshBunnyUpload(upload, fetchImpl = fetch,
  { confirmFailed = 0, delayMs = 2000 } = {}) {
  if (!upload?.external_id)
    return { ok: false, status: 409,
      error: 'This upload has no Bunny video yet — retry the upload' };
  const inst = upload.provider_instance_id
    ? await providerInstanceById(upload.provider_instance_id)
    : await providerInstance('bunny');
  if (!inst)
    return { ok: false, status: 409, code: 'not_connected',
      error: 'Bunny Stream instance for this upload no longer exists in API Keys' };
  let got = await bunny.getVideo(inst.fields, upload.external_id, fetchImpl);
  if (!got.ok) return { ok: false, status: got.status, error: got.error };
  // Right after a direct TUS upload Bunny can briefly report
  // Error/UploadFailed while the file is still landing (owner
  // v1.0.47: admin Failed, Bunny still uploading). Re-read a few
  // times before believing a Failed verdict from /complete.
  for (let i = 0; i < confirmFailed
      && bunny.mapBunnyStatus(got.video).processing_status === 'failed';
      i += 1) {
    await new Promise((res) => setTimeout(res, delayMs));
    const again = await bunny.getVideo(inst.fields,
      upload.external_id, fetchImpl).catch(() => null);
    if (again?.ok) got = again; else break;
  }
  const applied = await applyBunnyVideo(upload, inst.fields, got.video);
  const fresh = await uploadById(upload.id);
  return { ok: true, item: uploadShape(fresh, {
      bunny_status: applied.label, bunny_status_code: applied.code,
      embed_url: applied.urls.embed_url, hls_url: applied.urls.hls_url,
      instance_label: inst.label }),
    title: applied.title };
}

// Retry a failed upload: re-fetch into the same Bunny video when it
// exists, otherwise start a fresh create+fetch.
async function retryBunnyUpload(upload, { url = null, publish = undefined, fetchImpl = fetch, attempt = 1, auto = false } = {}) {
  // An auto-retry scheduled before the owner pressed Cancel
  // must not restart the upload behind their back.
  if (auto) {
    const job = (await q(
      `SELECT step FROM processing_jobs WHERE upload_id=$1
       ORDER BY created_at DESC LIMIT 1`, [upload.id])
      .catch(() => ({ rows: [] }))).rows[0];
    if (job?.step === 'cancelled')
      return { ok: false, status: 409, code: 'cancelled',
        error: 'Processing cancelled by admin' };
  }
  const title = (await q('SELECT * FROM titles WHERE id=$1',
    [upload.title_id])).rows[0];
  if (!title) return { ok: false, status: 404, error: 'Title not found' };
  const remoteUrl = validateRemoteUrl(url || upload.remote_url);
  if (!remoteUrl)
    return { ok: false, status: 400,
      error: 'A valid public http(s) file link is required to retry' };
  if (!upload.external_id)
    return startBunnyRemoteUpload({ title, episodeId: upload.episode_id,
      url: remoteUrl, publish, attempt,
      instanceId: upload.provider_instance_id, fetchImpl });
  const inst = upload.provider_instance_id
    ? await providerInstanceById(upload.provider_instance_id)
    : await providerInstance('bunny');
  if (!inst)
    return { ok: false, status: 409, code: 'not_connected',
      error: 'Bunny Stream instance for this upload no longer exists in API Keys' };
  await q(`UPDATE uploads SET status='uploading',error=NULL,remote_url=$1,
             progress_pct=0 WHERE id=$2`, [remoteUrl, upload.id]);
  await q(`UPDATE sources SET status='processing',broken_reason=NULL
           WHERE title_id=$1 AND external_id=$2`,
    [upload.title_id, upload.external_id]).catch(() => {});
  const started = await startProcessing({
    titleId: title.id, episodeId: upload.episode_id, uploadId: upload.id,
    provider: 'bunny', externalId: upload.external_id,
    providerInstanceId: inst.id, stage: 'fetching', publish, attempt,
    note: 'Bunny Stream: retrying remote fetch…' });
  const fetched = await bunny.fetchRemote(
    inst.fields, upload.external_id, remoteUrl, fetchImpl);
  if (!fetched.ok) {
    const t = await finishProcessing({ titleId: title.id,
      episodeId: upload.episode_id, jobId: started?.job?.id,
      uploadId: upload.id, ok: false, note: fetched.error,
      autoRetry: true });
    if (t?.auto_retry) {
      scheduleAutoRetry(upload, t.auto_retry);
      return { ok: true, status: 202, auto_retry: t.auto_retry,
        item: uploadShape(await uploadById(upload.id)) };
    }
    return { ok: false, status: fetched.status, error: fetched.error,
      item: uploadShape(await uploadById(upload.id)) };
  }
  return { ok: true, status: 202,
    item: uploadShape(await uploadById(upload.id),
      { instance_label: inst.label }),
    rights_note: RIGHTS_NOTE };
}

module.exports = { RIGHTS_NOTE, validateRemoteUrl, normalizeRemoteUrl, uploadShape,
  latestUploadForTitle, uploadById, uploadByVideoId,
  startBunnyRemoteUpload, refreshBunnyUpload, retryBunnyUpload,
  applyBunnyVideo, resolveBunnyInstance };
