'use strict';
// Bunny remote upload + generic upload processing + Bunny webhook.
//
// Admin contract (all /v1/admin/* need the admin session):
//   POST /v1/admin/titles/:id/bunny/remote-upload
//     { url, episode_id?, instance_id?, video_title?, publish?,
//       own_or_licensed? }  <- licence tick NOT mandatory
//       (owner v1.0.23); recorded when ticked, never a gate.
//       publish:true = auto-publish when Ready; absent/false =
//       Ready lands in Draft.
//     -> 202 { ok, item: { upload_id, bunny_video_id, library_id,
//              processing_status:'processing', progress, note },
//              rights_note }
//     -> 409 not_connected (no Bunny instance), 400 rights/url,
//        502 Bunny rejected (item.processing_status:'failed',
//        item.error = reason; title also Failed + note)
//   GET  /v1/admin/titles/:id/bunny/status   (poll: re-reads Bunny
//   POST /v1/admin/bunny/uploads/:uploadId/refresh   with read-only key)
//     -> { ok, item: { processing_status, progress, note,
//              bunny_status, embed_url, hls_url } }
//   POST /v1/admin/bunny/uploads/:uploadId/retry { url?, publish? }
//   POST /v1/admin/titles/:id/uploads/remote
//     { url, destination:'bunny'|'r2_oracle', episode_id?,
//       publish? } -> 202 stage 'pending'/'fetching'
//   GET  /v1/admin/uploads/:uploadId/status   (admin poll:
//     stage pending->fetching->downloading %->processing/
//     encoding %->ready|failed+error; Bunny uploads re-read
//     Bunny on each poll)
//   GET  /v1/admin/titles/:id/processing  -> title processing truth
// Generic uploads (R2/Oracle, direct, folder) — same model:
//   POST /v1/admin/titles/:id/uploads/start
//     { destination:'r2_oracle'|'direct'|'folder'|'bunny',
//       episode_id?, file_name?, files?:[{name,size}], remote_url?,
//       publish?, own_or_licensed? (optional) }
//     -> 202 { upload_id, job_id, processing_status:'processing' }
//   POST /v1/admin/uploads/:uploadId/progress
//     { progress_pct, status?:'processing'|'ready'|'failed',
//       note?, error?, source_url?, storage? }
//     ready + source_url saves the watch source and publishes;
//     failed stores the reason. (Oracle worker / folder uploader
//     reports here; admin session or worker token header
//     x-worker-token matching the saved Oracle workerToken.)
// Webhook (public, Bunny calls it):
//   POST /v1/webhooks/bunny  { VideoLibraryId, VideoGuid, Status }
//     HMAC-SHA256 signature header x-bunny-signature (hex of raw
//     body) verified when a webhook secret is saved; status is then
//     re-read from Bunny with the read-only key before applying.
const express = require('express');
const { maskValue } = require('../../utils/crypto');
const { hasDb, q } = require('../../repositories/db');
const { wrap, bad, noStore } = require('../../utils/http');
const { isUuid, isHttpUrl, capStr } = require('../../utils/validation');
const { rateLimited } = require('../../services/auth/adminSession');
const { clientIp } = require('../../utils/clientInfo');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const bunny = require('../../services/media/bunnyStream');
const { providerInstance } =
  require('../../services/media/providerInstances');
const { RIGHTS_NOTE, latestUploadForTitle, uploadById, uploadByVideoId,
  uploadShape, startBunnyRemoteUpload, refreshBunnyUpload,
  retryBunnyUpload, normalizeRemoteUrl } =
  require('../../services/media/bunnyUploads');
const { startProcessing, updateProcessing, finishProcessing,
  processingShape, uploadStageShape, deriveStage, safeStage } =
  require('../../services/processing');
const { autoAttach } =
  require('../../services/catalog/autoAttach');

const router = express.Router();
// Licence tick is NOT mandatory (owner v1.0.23): record it
// when ticked, never block an upload for leaving it unticked.
const rightsTicked = (b) => b?.own_or_licensed === true
  || b?.ownOrLicensed === true || b?.rights_confirmed === true
  || b?.rightsConfirmed === true
  || b?.source?.rightsConfirmed === true;
async function recordRights(title, b) {
  if (title && rightsTicked(b) && !title.own_or_licensed)
    await q('UPDATE titles SET own_or_licensed=true WHERE id=$1',
      [title.id]).catch(() => {});
}
// publish:true = publish pressed (Ready auto-publishes);
// publish:false / status:'draft' = Ready stays Draft;
// absent = inherit the recorded intent.
const publishIntentOf = (b) => b?.publish !== undefined
  ? b.publish === true
  : b?.status === 'published' ? true
    : b?.status === 'draft' ? false : undefined;

// Add Content series target: season/episode in the call names
// the episode this upload belongs to — resolve (upsert) that
// episode row so the source lands per-episode, never as a
// title-level row covering the whole series.
async function resolveEpisodeId(titleId, b) {
  const given = b?.episode_id || b?.episodeId || null;
  if (given) return given;
  const season = parseInt(b?.season, 10);
  const episode = parseInt(b?.episode, 10);
  if (!Number.isInteger(season) || !Number.isInteger(episode)
      || season < 0 || season > 1000
      || episode < 0 || episode > 100000) return null;
  const { rows } = await q(
    `INSERT INTO episodes (title_id,season,episode,status)
     VALUES ($1,$2,$3,'no_source')
     ON CONFLICT (title_id,season,episode)
     DO UPDATE SET title_id=EXCLUDED.title_id RETURNING id`,
    [titleId, season, episode]);
  return rows[0]?.id || null;
}
async function episodeBelongs(episodeId, titleId) {
  if (!episodeId) return true;
  const { rows } = await q(
    'SELECT 1 FROM episodes WHERE id=$1 AND title_id=$2',
    [episodeId, titleId]);
  return !!rows[0];
}

async function titleOr404(req, res) {
  if (!isUuid(req.params.id)) { bad(res, 'Invalid title id'); return null; }
  const title = (await q('SELECT * FROM titles WHERE id=$1',
    [req.params.id])).rows[0];
  if (!title) res.status(404).json({ error: 'Title not found' });
  return title || null;
}

router.post('/v1/admin/titles/:id/bunny/remote-upload', requireDb,
  wrap(async (req, res) => {
    const title = await titleOr404(req, res);
    if (!title) return;
    const b = req.body || {};
    const episodeId = await resolveEpisodeId(title.id, b);
    if (episodeId && !isUuid(episodeId)) return bad(res, 'episode_id is not valid');
    if (!(await episodeBelongs(episodeId, title.id)))
      return bad(res, 'episode_id does not belong to this title');
    await recordRights(title, b);
    const out = await startBunnyRemoteUpload({
      title, episodeId, publish: publishIntentOf(b),
      url: b.url || b.remote_url || b.remoteUrl || b.link,
      instanceId: b.instance_id || b.instanceId || null,
      videoTitle: b.video_title || b.videoTitle || null });
    await audit(req, 'content',
      out.ok ? 'Bunny remote upload started' : 'Bunny remote upload failed',
      `${title.title}: ${out.ok ? out.item.bunny_video_id : out.error}`);
    if (!out.ok)
      return res.status(out.status || 502).json(
        { ok: false, error: out.error, code: out.code || 'bunny_upload_failed',
          item: out.item || null, rights_note: RIGHTS_NOTE });
    res.status(202).json({ ok: true, connected: true, item: out.item,
      processing: processingShape(out.title), rights_note: RIGHTS_NOTE });
  }));

async function statusReply(req, res, upload) {
  if (!upload)
    return res.status(404).json({ error: 'No Bunny upload found for this title yet' });
  const out = await refreshBunnyUpload(upload);
  if (!out.ok)
    return res.status(out.status || 502).json(
      { ok: false, error: out.error, code: out.code || 'bunny_status_failed',
        item: uploadShape(upload) });
  res.json({ ok: true, connected: true, item: out.item,
    processing: processingShape(out.title) });
}
router.get('/v1/admin/titles/:id/bunny/status', requireDb,
  wrap(async (req, res) => {
    const title = await titleOr404(req, res);
    if (!title) return;
    await statusReply(req, res, await latestUploadForTitle(title.id));
  }));
router.post('/v1/admin/bunny/uploads/:uploadId/refresh', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.uploadId)) return bad(res, 'Invalid upload id');
    await statusReply(req, res, await uploadById(req.params.uploadId));
  }));
router.get('/v1/admin/bunny/uploads/:uploadId/status', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.uploadId)) return bad(res, 'Invalid upload id');
    await statusReply(req, res, await uploadById(req.params.uploadId));
  }));
router.post('/v1/admin/bunny/uploads/:uploadId/retry', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.uploadId)) return bad(res, 'Invalid upload id');
    const b = req.body || {};
    const upload = await uploadById(req.params.uploadId);
    if (!upload) return res.status(404).json({ error: 'Upload not found' });
    const out = await retryBunnyUpload(upload,
      { url: b.url || b.remote_url || null,
        publish: publishIntentOf(b) });
    await audit(req, 'content', 'Bunny remote upload retry',
      `${upload.title_id}: ${out.ok ? 'started' : out.error}`);
    if (!out.ok)
      return res.status(out.status || 502).json(
        { ok: false, error: out.error, item: out.item || null,
          rights_note: RIGHTS_NOTE });
    res.status(202).json({ ok: true, connected: true, item: out.item,
      rights_note: RIGHTS_NOTE });
  }));

// Title processing truth (Library tab signal).
router.get('/v1/admin/titles/:id/processing', requireDb,
  wrap(async (req, res) => {
    const title = await titleOr404(req, res);
    if (!title) return;
    const [job, upload] = await Promise.all([
      q(`SELECT * FROM processing_jobs WHERE title_id=$1
         ORDER BY created_at DESC LIMIT 1`, [title.id]),
      q(`SELECT * FROM uploads WHERE title_id=$1
         ORDER BY created_at DESC LIMIT 1`, [title.id]),
    ]);
    const stageShape = upload.rows[0]
      ? uploadStageShape(upload.rows[0], job.rows[0] || null) : null;
    res.json({ connected: true, title_id: title.id,
      status: title.status, ...processingShape(title),
      stage: stageShape?.stage || null,
      job: job.rows[0] || null,
      upload: stageShape
        ? { ...stageShape,
            bunny_video_id: upload.rows[0].external_id,
            poll_url: `/v1/admin/uploads/${upload.rows[0].id}/status` }
        : null });
  }));

// Admin poll for ANY upload (remote/direct, Bunny/R2/Oracle):
// stage pending -> fetching -> downloading % -> processing/
// encoding % -> ready | failed (+ error কারণ). A Bunny upload
// re-reads Bunny on each poll so the stage advances by itself;
// other destinations report the worker's stored progress.
router.get('/v1/admin/uploads/:uploadId/status', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.uploadId)) return bad(res, 'Invalid upload id');
    noStore(res);
    let upload = await uploadById(req.params.uploadId);
    if (!upload) return res.status(404).json({ error: 'Upload not found' });
    let warning = null;
    // Self-heal: a Bunny remote upload row with a link but no
    // Bunny video never actually started (Pending 0% forever,
    // Bunny got no signal — owner v1.0.47). Start it on poll.
    if ((upload.provider === 'bunny' || upload.destination === 'bunny')
        && !upload.external_id && upload.remote_url
        && !['uploaded', 'failed'].includes(upload.status)) {
      const out = await retryBunnyUpload(upload).catch((err) =>
        ({ ok: false, error: err.message }));
      if (!out.ok) warning = out.error;
      upload = await uploadById(upload.id) || upload;
    }
    if ((upload.provider === 'bunny' || upload.destination === 'bunny')
        && upload.external_id
        && !['uploaded', 'failed'].includes(upload.status)) {
      const out = await refreshBunnyUpload(upload).catch((err) =>
        ({ ok: false, error: err.message }));
      if (!out.ok) warning = out.error;
      upload = await uploadById(upload.id) || upload;
    }
    const [job, title] = await Promise.all([
      q(`SELECT * FROM processing_jobs WHERE upload_id=$1
         ORDER BY created_at DESC LIMIT 1`, [upload.id])
        .catch(() => ({ rows: [] })),
      q('SELECT * FROM titles WHERE id=$1', [upload.title_id])
        .catch(() => ({ rows: [] })),
    ]);
    const item = uploadStageShape(upload, job.rows[0] || null);
    res.json({ ok: true, connected: true, item,
      stage: item.stage, progress: item.progress,
      download_progress_pct: item.download_progress_pct,
      encoding_progress_pct: item.encoding_progress_pct,
      error: item.error,
      title_status: title.rows[0]?.status || null,
      processing: processingShape(title.rows[0]),
      ...(warning ? { warning } : {}) });
  }));

// Unified remote upload start (either destination): the title
// flips to Processing immediately, stage pending/fetching, and
// admin polls GET /v1/admin/uploads/:uploadId/status.
// Licence tick optional; publish:true = auto-publish on Ready.
router.post('/v1/admin/titles/:id/uploads/remote', requireDb,
  wrap(async (req, res) => {
    const title = await titleOr404(req, res);
    if (!title) return;
    const b = req.body || {};
    await recordRights(title, b);
    const destRaw = String(b.destination || b.dest || 'bunny')
      .toLowerCase();
    const destination = destRaw === 'bunny' ? 'bunny'
      : ['r2', 'r2_oracle', 'oracle'].includes(destRaw)
        ? 'r2_oracle' : null;
    if (!destination)
      return bad(res, 'destination must be bunny or r2_oracle');
    const episodeId = await resolveEpisodeId(title.id, b);
    if (episodeId && !isUuid(episodeId))
      return bad(res, 'episode_id is not valid');
    if (!(await episodeBelongs(episodeId, title.id)))
      return bad(res, 'episode_id does not belong to this title');
    const url = b.url || b.remote_url || b.remoteUrl || b.link;
    if (destination === 'bunny') {
      const out = await startBunnyRemoteUpload({ title, episodeId,
        url, publish: publishIntentOf(b),
        instanceId: b.instance_id || b.instanceId || null });
      await audit(req, 'content',
        out.ok ? 'Remote upload started' : 'Remote upload failed',
        `${title.title} -> Bunny`);
      if (!out.ok)
        return res.status(out.status || 502).json(
          { ok: false, error: out.error, item: out.item || null,
            rights_note: RIGHTS_NOTE });
      return res.status(202).json({ ok: true, connected: true,
        item: { ...out.item,
          poll_url: `/v1/admin/uploads/${out.item.upload_id}/status` },
        processing: processingShape(out.title),
        rights_note: RIGHTS_NOTE });
    }
    const remoteUrl = normalizeRemoteUrl(url || '') || null;
    if (!remoteUrl || !isHttpUrl(remoteUrl))
      return bad(res, 'A valid public http(s) file link is required for remote upload');
    const upload = (await q(
      `INSERT INTO uploads (title_id,episode_id,kind,destination,
         provider,remote_url,status,progress_pct)
       VALUES ($1,$2,'video','r2_oracle','r2_oracle',$3,'pending',0)
       RETURNING *`, [title.id, episodeId, remoteUrl])).rows[0];
    const oracleReady = await require(
      '../../services/media/providerInstances')
      .providerBestStatus('oracle').catch(() => 'not_connected');
    // Honest stage: pending until the Oracle worker CLAIMS
    // the job (POST /v1/admin/worker/jobs/claim) — a ready
    // key alone does not mean downloading has started.
    const note = oracleReady === 'ready'
      ? 'Queued for the Oracle worker — download, encode, then upload to R2'
      : 'Queued for R2/Oracle — Oracle worker is not connected yet, so the download cannot start until it is connected (API Keys → Oracle Worker)';
    const stage = 'pending';
    const started = await startProcessing({ titleId: title.id,
      episodeId, uploadId: upload.id, provider: 'r2_oracle',
      note, stage, publish: publishIntentOf(b) });
    await q(`INSERT INTO sources (title_id,episode_id,kind,url,storage,status)
             VALUES ($1,$2,'direct_upload',$3,'r2_oracle','processing')`,
      [title.id, episodeId, remoteUrl]).catch(() => {});
    await audit(req, 'content', 'Remote upload started',
      `${title.title} -> R2/Oracle`);
    res.status(202).json({ ok: true, connected: true,
      item: { upload_id: upload.id, job_id: started?.job?.id,
        title_id: title.id, episode_id: episodeId,
        destination, provider: 'r2_oracle', stage,
        publish_on_ready: started?.publish_on_ready ?? null,
        poll_url: `/v1/admin/uploads/${upload.id}/status`,
        processing_status: 'processing', progress: 0, note },
      processing: processingShape(started?.title),
      rights_note: RIGHTS_NOTE });
  }));


/* ------------------------------------------- generic upload model */
router.post('/v1/admin/titles/:id/uploads/start', requireDb,
  wrap(async (req, res) => {
    const title = await titleOr404(req, res);
    if (!title) return;
    const b = req.body || {};
    const destRaw = String(b.destination || b.provider || 'direct')
      .toLowerCase();
    const destMap = { bunny: 'bunny', r2: 'r2_oracle',
      r2_oracle: 'r2_oracle', oracle: 'r2_oracle',
      direct: 'r2_oracle', folder: 'r2_oracle' };
    const destination = destMap[destRaw];
    if (!destination)
      return bad(res, 'destination must be bunny, r2_oracle, direct or folder');
    if (destination === 'bunny' && (b.remote_url || b.url))
      return res.status(400).json({ error:
        'Use POST /v1/admin/titles/:id/bunny/remote-upload for a Bunny remote link (it creates the Bunny video + fetch)',
        code: 'use_bunny_remote_upload' });
    await recordRights(title, b);
    const episodeId = await resolveEpisodeId(title.id, b);
    if (episodeId && !isUuid(episodeId)) return bad(res, 'episode_id is not valid');
    if (!(await episodeBelongs(episodeId, title.id)))
      return bad(res, 'episode_id does not belong to this title');
    const remoteUrl = normalizeRemoteUrl(b.remote_url || b.remoteUrl || b.url || '') || null;
    if (remoteUrl && !isHttpUrl(remoteUrl))
      return bad(res, 'remote_url must be an http(s) link');
    const files = (Array.isArray(b.files) ? b.files : [])
      .slice(0, 500).map((f) => ({
        name: capStr(f?.name, 255),
        size: Number.isFinite(Number(f?.size))
          ? Math.min(10 ** 13, Math.max(0, Math.floor(Number(f.size))))
          : null }));
    const fileName = capStr(b.file_name || b.fileName
      || files[0]?.name, 255);
    const upload = (await q(
      `INSERT INTO uploads (title_id,episode_id,kind,file_name,file_size,
         destination,provider,remote_url,status,progress_pct)
       VALUES ($1,$2,'video',$3,$4,$5,$6,$7,$8,0) RETURNING *`,
      [title.id, episodeId, fileName,
       Number.isFinite(Number(b.file_size))
         ? Math.min(10 ** 13, Math.max(0, Math.floor(Number(b.file_size))))
         : files[0]?.size || null, destination,
       destRaw, remoteUrl,
       remoteUrl ? 'pending' : 'uploading'])).rows[0];
    const oracleReady = destination === 'r2_oracle' && remoteUrl
      ? await require('../../services/media/providerInstances')
          .providerBestStatus('oracle').catch(() => 'not_connected')
      : null;
    const note = destRaw === 'folder'
      ? `Folder upload started (${files.length || 1} file(s))…`
      : remoteUrl && destination === 'r2_oracle'
        ? (oracleReady === 'ready'
          ? 'Queued for the Oracle worker — download, encode, then upload to R2'
          : 'Queued for R2/Oracle — Oracle worker is not connected yet, so the download cannot start until it is connected (API Keys → Oracle Worker)')
        : destination === 'r2_oracle'
          ? 'Upload started — R2/Oracle processing…'
          : 'Upload started…';
    if (remoteUrl)
      await q(`INSERT INTO sources (title_id,episode_id,kind,url,storage,status)
               VALUES ($1,$2,'remote_link',$3,$4,'processing')`,
        [title.id, episodeId, remoteUrl, destination]).catch(() => {});
    const stage = remoteUrl ? 'pending' : 'downloading';
    const started = await startProcessing({
      titleId: title.id, episodeId, uploadId: upload.id,
      provider: destRaw, note, stage,
      publish: publishIntentOf(b),
      meta: { files } });
    await audit(req, 'content', 'Upload started',
      `${title.title} (${destRaw})`);
    res.status(202).json({ ok: true, connected: true,
      item: { upload_id: upload.id, job_id: started?.job?.id,
        title_id: title.id, episode_id: episodeId,
        destination, provider: destRaw, stage,
        publish_on_ready: started?.publish_on_ready ?? null,
        poll_url: `/v1/admin/uploads/${upload.id}/status`,
        processing_status: 'processing', progress: 0, note },
      processing: processingShape(started?.title),
      rights_note: RIGHTS_NOTE });
  }));

/* ------------------------------------------- direct file upload */
// Browser sends the file bytes straight to the destination:
//   bunny     -> TUS resumable upload to Bunny Stream (signed
//                authorization, API key stays on the server)
//   r2_oracle -> presigned PUT to Cloudflare R2
// POST /v1/admin/titles/:id/uploads/direct
//   { destination:'bunny'|'r2', file_name, file_size,
//     own_or_licensed:true, upload_id? (reuse the Processing row
//     the Add Content submit already created) }
//   -> 202 { item:{ upload_id, transport, ... }, processing }
//   -> 409 not_connected + title Failed with the reason (never a
//      silent Draft with no source)
// POST /v1/admin/uploads/:uploadId/complete
//   Server verifies the bytes really arrived (R2 HEAD / Bunny
//   status re-read) -> Ready, still Processing, or Failed+reason.
router.post('/v1/admin/titles/:id/uploads/direct', requireDb,
  wrap(async (req, res) => {
    const title = await titleOr404(req, res);
    if (!title) return;
    const b = req.body || {};
    await recordRights(title, b);
    const destRaw = String(b.destination || b.dest || 'r2').toLowerCase();
    const destination = destRaw === 'bunny' ? 'bunny'
      : ['r2', 'r2_oracle', 'oracle'].includes(destRaw) ? 'r2_oracle' : null;
    if (!destination)
      return bad(res, 'destination must be bunny or r2');
    const episodeId = await resolveEpisodeId(title.id, b);
    if (episodeId && !(await episodeBelongs(episodeId, title.id)))
      return bad(res, 'episode_id does not belong to this title');
    const fileName = capStr(b.file_name || b.fileName, 255);
    if (!fileName) return bad(res, 'file_name is required — choose a video file first');
    const fileSize = Number.isFinite(Number(b.file_size ?? b.fileSize))
      ? Math.max(0, Math.floor(Number(b.file_size ?? b.fileSize))) : null;
    // Reuse the submit-created Processing upload when given, else
    // create it now — either way the title is Processing BEFORE
    // any byte moves, so Library shows it immediately.
    let upload = null;
    if (isUuid(b.upload_id || b.uploadId)) {
      const existing = await uploadById(b.upload_id || b.uploadId);
      if (existing && existing.title_id === title.id) upload = existing;
    }
    if (!upload) {
      upload = (await q(
        `INSERT INTO uploads (title_id,episode_id,kind,file_name,
           file_size,destination,provider,status,progress_pct)
         VALUES ($1,$2,'video',$3,$4,$5,$6,'uploading',0) RETURNING *`,
        [title.id, episodeId, fileName, fileSize, destination,
         destination === 'bunny' ? 'bunny' : 'r2_oracle'])).rows[0];
      await q(`INSERT INTO sources
                 (title_id,episode_id,kind,url,storage,status)
               VALUES ($1,$2,'direct_upload',NULL,$3,'processing')`,
        [title.id, episodeId, destination]).catch(() => {});
    } else {
      await q(`UPDATE uploads SET file_name=$1,file_size=$2,
                 destination=$3,provider=$4,status='uploading',error=NULL
               WHERE id=$5`,
        [fileName, fileSize, destination,
         destination === 'bunny' ? 'bunny' : 'r2_oracle', upload.id]);
      upload = await uploadById(upload.id);
    }
    const started = await startProcessing({
      titleId: title.id, episodeId, uploadId: upload.id,
      provider: destination === 'bunny' ? 'bunny' : 'r2_oracle',
      step: 'uploading', stage: 'downloading',
      publish: publishIntentOf(b),
      note: `Direct upload: uploading ${fileName} to `
        + (destination === 'bunny' ? 'Bunny Stream…' : 'Cloudflare R2…') });
    const jobId = started?.job?.id;
    const fail = async (error, status = 409) => {
      const t = await finishProcessing({ titleId: title.id,
        jobId, uploadId: upload.id, ok: false, note: error });
      await audit(req, 'content', 'Direct upload failed',
        `${title.title}: ${error}`);
      return res.status(status).json({ ok: false, error,
        code: 'not_connected',
        item: { upload_id: upload.id, processing_status: 'failed',
          progress: 0, note: error, error },
        processing: processingShape(t), rights_note: RIGHTS_NOTE });
    };

    if (destination === 'bunny') {
      const inst = await providerInstance('bunny').catch(() => null);
      const fields = inst?.fields || {};
      const { libraryId, apiKey } = bunny.bunnyFields(fields);
      if (!inst || !libraryId || !apiKey)
        return fail('Bunny Stream is not connected — add a Bunny Stream instance (Library ID + API key) in API Keys first, then upload again');
      const created = await bunny.createVideo(fields, title.title);
      if (!created.ok) return fail(created.error, created.status || 502);
      await q(`UPDATE uploads SET external_id=$1,library_id=$2,
                 provider_instance_id=$3 WHERE id=$4`,
        [created.videoId, libraryId, inst.id, upload.id]);
      const urls = bunny.playbackUrls(fields, created.videoId);
      await q(`UPDATE sources SET url=$1,external_id=$2,
                 provider_instance_id=$3,status='processing'
               WHERE id=(SELECT id FROM sources WHERE title_id=$4
                 AND storage='bunny' AND status='processing'
                 ORDER BY created_at DESC LIMIT 1)`,
        [urls.hls_url || urls.embed_url, created.videoId, inst.id, title.id])
        .catch(() => {});
      await audit(req, 'content', 'Direct upload started',
        `${title.title} -> Bunny (${fileName})`);
      return res.status(202).json({ ok: true, connected: true,
        item: { upload_id: upload.id, job_id: jobId, title_id: title.id,
          destination, transport: 'bunny-tus',
          bunny_video_id: created.videoId,
          tus: bunny.tusAuth(fields, created.videoId),
          stage: 'downloading',
          publish_on_ready: started?.publish_on_ready ?? null,
          poll_url: `/v1/admin/uploads/${upload.id}/status`,
          processing_status: 'processing', progress: 0,
          note: 'Direct upload: uploading to Bunny Stream…' },
        processing: processingShape(started?.title),
        rights_note: RIGHTS_NOTE });
    }

    const inst = await providerInstance('r2').catch(() => null);
    const { presignR2PutUrl, r2PublicUrl, r2MissingFields,
      ensureR2Cors } = require('../../services/media/r2Backup');
    // Bucket CORS gates the browser PUT — set it server-side for
    // this admin origin before presigning (owner v1.0.47).
    const cors = inst ? await ensureR2Cors(inst.fields,
      [req.headers.origin, process.env.ADMIN_ORIGIN]).catch(() => null)
      : null;
    const missing = inst ? r2MissingFields(inst.fields) : ['R2 instance'];
    const safeName = fileName.replace(/[^\w.\-]+/g, '_').slice(-120);
    const key = `videos/${title.id}/${Date.now()}-${safeName}`;
    const putUrl = inst && !missing.length
      ? presignR2PutUrl(inst.fields, key) : null;
    if (!putUrl)
      return fail(`Cloudflare R2 is not connected${missing.length ? ` (missing: ${missing.join(', ')})` : ''} — add/fix the Cloudflare R2 instance in API Keys first, then upload again`);
    await q(`UPDATE uploads SET provider_instance_id=$1,remote_url=$2
             WHERE id=$3`, [inst.id, key, upload.id]);
    await audit(req, 'content', 'Direct upload started',
      `${title.title} -> R2 (${fileName})`);
    return res.status(202).json({ ok: true, connected: true,
      item: { upload_id: upload.id, job_id: jobId, title_id: title.id,
        destination, transport: 'r2-put', put_url: putUrl,
        object_key: key, public_url: r2PublicUrl(inst.fields, key),
        stage: 'downloading',
        publish_on_ready: started?.publish_on_ready ?? null,
        poll_url: `/v1/admin/uploads/${upload.id}/status`,
        processing_status: 'processing', progress: 0,
        note: 'Direct upload: uploading to Cloudflare R2…'
          + (cors && !cors.ok
            ? ' (bucket CORS could not be auto-set — if the browser blocks it, allow PUT from this admin site in Cloudflare → R2 → bucket → Settings → CORS)'
            : '') },
      processing: processingShape(started?.title),
      rights_note: RIGHTS_NOTE });
  }));

router.post('/v1/admin/uploads/:uploadId/complete', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.uploadId)) return bad(res, 'Invalid upload id');
    const upload = await uploadById(req.params.uploadId);
    if (!upload) return res.status(404).json({ error: 'Upload not found' });
    const job = (await q(
      `SELECT id FROM processing_jobs WHERE upload_id=$1
       ORDER BY created_at DESC LIMIT 1`, [upload.id])).rows[0];

    if (upload.provider === 'bunny' || upload.destination === 'bunny') {
      // Bytes are in; Bunny transcoding decides Ready/Failed.
      const out = await refreshBunnyUpload(upload, fetch,
        { confirmFailed: 2 });
      if (!out.ok) {
        // Bytes already landed in Bunny; a failed STATUS CHECK
        // (wrong read-only key / network) is not a failed upload.
        // Stay Processing and keep polling — never show Failed
        // while Bunny is still uploading/transcoding (v1.0.47).
        const note = `Uploaded to Bunny Stream — status check failed (${out.error}); still Processing, checking again automatically`;
        await updateProcessing({ titleId: upload.title_id,
          jobId: job?.id, uploadId: upload.id, progress: 99,
          stage: 'processing', note }).catch(() => {});
        return res.status(202).json({ ok: true, connected: true,
          item: { upload_id: upload.id, stage: 'processing',
            processing_status: 'processing', progress: 99,
            note, warning: out.error },
          title_status: 'processing' });
      }
      const attached = out.item?.processing_status === 'ready'
        ? await attachFromReport(upload, req.body || {}, null)
        : null;
      return res.json({ ok: true, connected: true, item: out.item,
        title_status: out.title?.status || null,
        ...(attached ? { auto_attach: attached } : {}),
        processing: processingShape(out.title) });
    }

    // R2: verify the object really landed before claiming Ready.
    const inst = upload.provider_instance_id
      ? await require('../../services/media/providerInstances')
          .providerInstanceById(upload.provider_instance_id)
      : await providerInstance('r2').catch(() => null);
    const { headR2Object, r2PublicUrl } =
      require('../../services/media/r2Backup');
    const key = upload.remote_url;
    const head = inst && key
      ? await headR2Object(inst.fields, key) : { ok: false, status: 'not_connected' };
    if (!head.ok) {
      const reason = `Direct upload did not arrive in Cloudflare R2 (check ${head.status}) — the browser upload was interrupted or R2 rejected it; choose the file and upload again`;
      const title = await finishProcessing({ titleId: upload.title_id,
        episodeId: upload.episode_id, jobId: job?.id,
        uploadId: upload.id, ok: false, note: reason });
      return res.status(502).json({ ok: false, error: reason,
        item: { upload_id: upload.id, processing_status: 'failed',
          note: reason, error: reason },
        processing: processingShape(title) });
    }
    const publicUrl = r2PublicUrl(inst.fields, key);
    if (!publicUrl) {
      const reason = 'File uploaded to Cloudflare R2, but no Public CDN URL is saved for the R2 instance, so viewers cannot play it — add Public CDN URL in API Keys → Cloudflare R2, then press Complete/retry';
      const title = await finishProcessing({ titleId: upload.title_id,
        episodeId: upload.episode_id, jobId: job?.id,
        uploadId: upload.id, ok: false, note: reason });
      return res.status(409).json({ ok: false, error: reason,
        code: 'public_url_missing',
        item: { upload_id: upload.id, processing_status: 'failed',
          note: reason, error: reason },
        processing: processingShape(title) });
    }
    const upd = await q(
      `UPDATE sources SET url=$1,status='ready',broken_reason=NULL
       WHERE id=(SELECT id FROM sources WHERE title_id=$2
         AND storage='r2_oracle' AND status='processing'
         ORDER BY created_at DESC LIMIT 1) RETURNING id`,
      [publicUrl, upload.title_id]).catch(() => ({ rowCount: 0 }));
    if (!upd.rowCount)
      await q(`INSERT INTO sources (title_id,episode_id,kind,url,storage,status)
               VALUES ($1,$2,'direct_upload',$3,'r2_oracle','ready')`,
        [upload.title_id, upload.episode_id, publicUrl]);
    const title = await finishProcessing({ titleId: upload.title_id,
      episodeId: upload.episode_id, jobId: job?.id,
      uploadId: upload.id, ok: true,
      publish: publishIntentOf(req.body || {}),
      note: 'Cloudflare R2: upload complete — Ready' });
    const attached = await attachFromReport(
      upload, req.body || {}, publicUrl);
    res.json({ ok: true, connected: true,
      item: { upload_id: upload.id, stage: 'ready',
        processing_status: 'ready',
        progress: 100, download_progress_pct: 100,
        encoding_progress_pct: 100,
        note: 'Cloudflare R2: upload complete — Ready',
        source_url: publicUrl },
      title_status: title?.status || null,
      ...(attached ? { auto_attach: attached } : {}),
      processing: processingShape(title) });
  }));

// Downloads/subtitles/trailer carried by a Ready report attach
// idempotently beside the source (auto-attach place, v1.0.23).
async function attachFromReport(upload, b, sourceUrl = null) {
  const payload = b?.auto_attach || b?.autoAttach || null;
  const downloads = [...(payload?.downloads || []),
    ...(Array.isArray(b?.downloads) ? b.downloads : [])];
  // A ready direct file + download enabled = its own download
  // link (quality from the report, else Auto), auto-filled.
  if (!downloads.length && sourceUrl
      && /\.(mp4|mkv|webm|mov)(\?|$)/i.test(sourceUrl)) {
    const t = (await q(
      'SELECT download_enabled FROM titles WHERE id=$1',
      [upload.title_id]).catch(() => ({ rows: [] }))).rows[0];
    if (t?.download_enabled)
      downloads.push({ quality: b?.quality || 'Auto', url: sourceUrl });
  }
  const subtitles = [...(payload?.subtitles || []),
    ...(Array.isArray(b?.subtitles) ? b.subtitles : [])];
  const trailer = payload?.trailer_url || payload?.trailer
    || b?.trailer_url || b?.trailer || null;
  if (!downloads.length && !subtitles.length && !trailer)
    return null;
  return autoAttach(upload.title_id,
    { downloads, subtitles, trailer_url: trailer,
      force_trailer: b?.force_trailer === true },
    { episodeId: upload.episode_id || null })
    .catch((err) => ({ warnings: [`Auto-attach failed: ${err.message}`] }));
}

// Progress/finish report (admin UI, folder uploader, Oracle worker).
// Stage report: { stage:'pending'|'fetching'|'downloading'|
//   'processing'|'encoding'|'ready'|'failed', progress_pct?,
//   download_progress_pct?, encoding_progress_pct?, error?,
//   source_url? (ready), downloads?/subtitles?/trailer_url? }
router.post('/v1/admin/uploads/:uploadId/progress', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.uploadId)) return bad(res, 'Invalid upload id');
    const b = req.body || {};
    const upload = await uploadById(req.params.uploadId);
    if (!upload) return res.status(404).json({ error: 'Upload not found' });
    const job = (await q(
      `SELECT id,step FROM processing_jobs WHERE upload_id=$1
       ORDER BY created_at DESC LIMIT 1`, [upload.id])).rows[0];
    // Cancelled means cancelled: a late worker/Bunny finish
    // report must not resurrect the title to Ready.
    if (job?.step === 'cancelled')
      return res.status(409).json({ ok: false,
        code: 'cancelled',
        error: 'Processing was cancelled by admin — Retry it from Library → Failed to run it again' });
    const status = String(b.stage || b.status
      || b.processing_status || 'processing').toLowerCase();
    if (status === 'ready' || status === 'done' || status === 'finished') {
      const sourceUrl = b.source_url || b.sourceUrl || b.url || null;
      if (sourceUrl && !isHttpUrl(sourceUrl))
        return bad(res, 'source_url must be an http(s) link');
      if (!sourceUrl) {
        // Ready must not publish a sourceless title.
        const has = await q(
          `SELECT 1 FROM sources WHERE title_id=$1
             AND ($2::uuid IS NULL OR episode_id=$2
                  OR episode_id IS NULL)
             AND status='ready' AND url IS NOT NULL LIMIT 1`,
          [upload.title_id, upload.episode_id]);
        if (!has.rows[0])
          return res.status(400).json({ error:
            'Ready needs a source_url — the title has no ready source yet',
            code: 'source_required' });
      }
      if (sourceUrl) {
        const exists = await q(
          `SELECT id FROM sources WHERE title_id=$1 AND url=$2 LIMIT 1`,
          [upload.title_id, sourceUrl]);
        if (exists.rows[0])
          await q(`UPDATE sources SET status='ready',broken_reason=NULL
                   WHERE id=$1`, [exists.rows[0].id]);
        else
          await q(`INSERT INTO sources (title_id,episode_id,kind,url,storage,status)
                   VALUES ($1,$2,'direct_upload',$3,$4,'ready')`,
            [upload.title_id, upload.episode_id, sourceUrl,
             upload.destination]);
      }
      const title = await finishProcessing({
        titleId: upload.title_id, episodeId: upload.episode_id,
        jobId: job?.id, uploadId: upload.id, ok: true,
        publish: publishIntentOf(b),
        note: capStr(b.note, 500) || 'Ready' });
      const attached = await attachFromReport(upload, b, sourceUrl);
      return res.json({ ok: true, connected: true,
        item: { upload_id: upload.id, stage: 'ready',
          processing_status: 'ready',
          progress: 100, download_progress_pct: 100,
          encoding_progress_pct: 100,
          note: capStr(b.note, 500) || 'Ready' },
        title_status: title?.status || null,
        ...(attached ? { auto_attach: attached } : {}),
        processing: processingShape(title) });
    }
    if (status === 'failed' || status === 'error') {
      const reason = capStr(b.error || b.note, 1000)
        || 'Upload/processing failed';
      const title = await finishProcessing({
        titleId: upload.title_id, episodeId: upload.episode_id,
        jobId: job?.id, uploadId: upload.id, ok: false, note: reason });
      return res.json({ ok: true, connected: true,
        item: { upload_id: upload.id, stage: 'failed',
          processing_status: 'failed',
          progress: title?.processing_progress ?? 0, note: reason,
          error: reason },
        title_status: title?.status || null,
        processing: processingShape(title) });
    }
    const stage = safeStage(status)
      || (b.step ? deriveStage(upload, { step: b.step }) : null)
      || 'processing';
    const downloadPct = b.download_progress_pct
      ?? b.downloadProgress ?? null;
    const encodingPct = b.encoding_progress_pct
      ?? b.encodingProgress ?? null;
    const title = await updateProcessing({
      titleId: upload.title_id, jobId: job?.id, uploadId: upload.id,
      progress: b.progress_pct ?? b.progress
        ?? encodingPct ?? downloadPct ?? 0,
      note: capStr(b.note, 500), step: b.step || null, stage,
      downloadProgress: downloadPct, encodingProgress: encodingPct });
    const fresh = await uploadById(upload.id) || upload;
    const item = uploadStageShape(fresh,
      job ? { ...job, step: b.step || stage } : null);
    res.json({ ok: true, connected: true,
      item: { ...item, stage,
        processing_status: 'processing',
        note: title?.processing_note || item.note },
      title_status: title?.status || null,
      processing: processingShape(title) });
  }));

/* ------------------------------------------------------ Bunny webhook */
// Public: Bunny has no admin session. Signature (when a webhook
// secret is saved) + status re-read from Bunny = the verification.
router.post('/v1/webhooks/bunny', wrap(async (req, res) => {
  if (!hasDb()) return res.status(501).json(
    { error: 'Database not connected', code: 'db_not_connected' });
  const b = req.body || {};
  const videoId = b.VideoGuid || b.videoGuid || b.guid || b.video_id;
  if (rateLimited(
      `bunny-webhook:${clientIp(req)}:${String(videoId || '').slice(0, 64)}`,
      120))
    return res.status(429).json({ error: 'Too many webhook calls' });
  const libraryId = b.VideoLibraryId || b.videoLibraryId || b.library_id;
  if (!videoId) return bad(res, 'VideoGuid is required');
  const upload = await uploadByVideoId(String(videoId),
    libraryId != null ? String(libraryId) : null);
  if (!upload)
    return res.json({ ok: true, ignored: true,
      note: 'No matching Bunny upload in StreamX' });
  const inst = upload.provider_instance_id
    ? await require('../../services/media/providerInstances')
        .providerInstanceById(upload.provider_instance_id)
    : await providerInstance('bunny');
  const secret = inst ? bunny.bunnyFields(inst.fields).webhookSecret : '';
  let signatureVerified = false;
  if (secret) {
    const sig = req.headers['x-bunny-signature']
      || req.headers['x-webhook-signature']
      || req.headers['x-signature'];
    signatureVerified = bunny.verifyWebhookSignature(
      secret, req.rawBody || JSON.stringify(b), sig);
    if (!signatureVerified)
      return res.status(401).json(
        { error: 'Invalid webhook signature', code: 'bad_signature' });
  }
  // Never trust the payload status alone: re-read from Bunny with
  // the read-only key, then apply that truth.
  const out = await refreshBunnyUpload(upload);
  if (!out.ok)
    return res.status(502).json({ ok: false, error: out.error,
      signature_verified: signatureVerified });
  res.json({ ok: true, matched: true,
    signature_verified: signatureVerified,
    item: out.item, processing: processingShape(out.title) });
}));

module.exports = router;
