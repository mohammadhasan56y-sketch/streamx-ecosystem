'use strict';
// ONE processing truth for every upload kind (Bunny remote,
// R2/Oracle, direct, folder):
//
//   upload starts   -> title status 'processing',
//                      processing_status 'processing', progress, note
//                      (Library Draft/Processing tab shows the signal;
//                      public never sees it as Ready/playable — at
//                      most Coming Soon)
//   upload finishes -> processing_status 'ready', progress 100.
//                      Published ONLY when publish was asked for
//                      (publish_on_ready intent, or the title was
//                      already published/upcoming before the
//                      upload): Processing-এ publish দিলে complete
//                      হলেই auto Published; publish না দিলে complete
//                      হয়ে Draft থাকে (owner v1.0.23).
//   upload fails    -> processing_status 'failed', note = reason,
//                      title back to 'draft' (Failed + কারণ in admin)
//
// Remote/direct upload STAGE (what admin polls, v1.0.23):
//   pending -> fetching -> downloading % -> processing/encoding %
//   -> ready | failed (+ কারণ)
// The stage lives on uploads.stage (+ download/encoding %
// columns) when the v1.0.23 migration has run, and is always
// derivable from processing_jobs.step + uploads.status, so
// polling works before the migration too.
//
// The title row carries processing_status/progress/note (what admin
// lists read); processing_jobs + uploads carry the per-job detail.
// Hidden/trash titles keep their status — an upload never unhides
// or untrashes a title, and Ready does not publish those.
const { q, hasColumn } = require('../repositories/db');

const clampProgress = (v) =>
  Math.min(100, Math.max(0, parseInt(v) || 0));
// Auto-retry (owner preview-2 Library): a retryable processing
// failure retries ITSELF up to 3 times; only after the 3rd
// retry also fails does the title land in Failed (reason in
// Logs). attempt 1 = first run, attempts 2-4 = retries 1-3.
// Only callers that can really re-run the work (Bunny remote
// fetch) pass autoRetry — a direct/R2/report failure needs the
// file or worker again, so it goes Failed at once, never a
// fake Processing that nothing is driving.
const MAX_AUTO_RETRIES = 3;
function autoRetryDecision(attempt) {
  const a = Math.max(1, parseInt(attempt) || 1);
  return a <= MAX_AUTO_RETRIES
    ? { retry: true, retryNo: a, nextAttempt: a + 1,
        maxRetries: MAX_AUTO_RETRIES }
    : { retry: false, retryNo: MAX_AUTO_RETRIES,
        nextAttempt: a, maxRetries: MAX_AUTO_RETRIES };
}
const STEPS = ['queued', 'fetching', 'downloading', 'processing',
  'encoding', 'uploading', 'audio_import', 'done', 'failed',
  'paused', 'cancelled'];
const safeStep = (step, fallback = 'downloading') =>
  STEPS.includes(step) ? step : fallback;

// Pollable upload stages, in order. 'processing' and 'encoding'
// are the same phase (worker reports either spelling).
const STAGES = ['pending', 'fetching', 'downloading', 'processing',
  'encoding', 'ready', 'failed'];
const safeStage = (stage, fallback = null) =>
  STAGES.includes(stage) ? stage : fallback;
// processing_jobs.step -> poll stage.
const stageForStep = (step) => ({
  queued: 'pending', fetching: 'fetching',
  downloading: 'downloading', uploading: 'downloading',
  processing: 'processing', encoding: 'encoding',
  audio_import: 'processing', done: 'ready', failed: 'failed',
  paused: 'pending', cancelled: 'failed',
}[step] || 'pending');
// Poll stage -> processing_jobs.step (kept in sync both ways).
const stepForStage = (stage) => ({
  pending: 'queued', fetching: 'fetching',
  downloading: 'downloading', processing: 'processing',
  encoding: 'encoding', ready: 'done', failed: 'failed',
}[stage] || 'downloading');

// Derive the stage for an upload row (+ its newest job) even
// when uploads.stage does not exist yet / was never written.
function deriveStage(upload, job) {
  if (!upload) return null;
  if (upload.status === 'failed' || job?.step === 'failed')
    return 'failed';
  if (upload.status === 'uploaded' || job?.step === 'done')
    return 'ready';
  const stored = safeStage(upload.stage);
  if (stored && stored !== 'ready' && stored !== 'failed')
    return stored;
  if (job?.step) return stageForStep(job.step);
  if (upload.status === 'pending') return 'pending';
  return upload.remote_url ? 'fetching' : 'downloading';
}

// Shape admin polls: stage + per-phase % + reason, always.
function uploadStageShape(upload, job = null, extra = {}) {
  if (!upload) return null;
  const stage = deriveStage(upload, job);
  const progress = stage === 'ready' ? 100
    : clampProgress(upload.progress_pct ?? job?.progress_pct);
  return {
    upload_id: upload.id, title_id: upload.title_id,
    episode_id: upload.episode_id || null,
    provider: upload.provider || null,
    destination: upload.destination || null,
    kind: upload.kind || 'video',
    file_name: upload.file_name || null,
    remote_url: upload.remote_url || null,
    stage,
    status: stage,
    processing_status: stage === 'ready' ? 'ready'
      : stage === 'failed' ? 'failed' : 'processing',
    progress, progress_pct: progress,
    download_progress_pct: upload.download_progress_pct
      ?? (stage === 'downloading' ? progress
        : ['processing', 'encoding', 'ready'].includes(stage)
          ? 100 : 0),
    encoding_progress_pct: upload.encoding_progress_pct
      ?? (['processing', 'encoding'].includes(stage) ? progress
        : stage === 'ready' ? 100 : 0),
    error: upload.error || job?.error || null,
    note: upload.error || job?.error || null,
    job_id: job?.id || null, step: job?.step || stepForStage(stage),
    created_at: upload.created_at, updated_at: upload.updated_at,
    ...extra };
}

async function writeUploadStage(uploadId, { stage, progress,
  downloadProgress, encodingProgress, error } = {}) {
  if (!uploadId) return;
  const sets = [], vals = [];
  const push = (col, val) => { vals.push(val); sets.push(`${col}=$${vals.length}`); };
  if (stage && await hasColumn('uploads', 'stage'))
    push('stage', safeStage(stage, 'pending'));
  if (progress != null) push('progress_pct', clampProgress(progress));
  if (downloadProgress != null
      && await hasColumn('uploads', 'download_progress_pct'))
    push('download_progress_pct', clampProgress(downloadProgress));
  if (encodingProgress != null
      && await hasColumn('uploads', 'encoding_progress_pct'))
    push('encoding_progress_pct', clampProgress(encodingProgress));
  if (error !== undefined) push('error', error);
  if (!sets.length) return;
  vals.push(uploadId);
  await q(`UPDATE uploads SET ${sets.join(',')}
           WHERE id=$${vals.length}`, vals).catch(() => {});
}

// Publish intent (owner v1.0.23): recorded on
// titles.publish_on_ready when the column exists AND in the
// job meta, so it survives browser close / API restart either
// way. undefined = inherit (title column, previous job, or a
// title that was already published/upcoming before upload).
async function readPublishIntent(title, jobId = null) {
  if (title && typeof title.publish_on_ready === 'boolean')
    return title.publish_on_ready;
  if (jobId) {
    const job = (await q(
      'SELECT meta FROM processing_jobs WHERE id=$1', [jobId])
      .catch(() => ({ rows: [] }))).rows[0];
    if (typeof job?.meta?.publish_on_ready === 'boolean')
      return job.meta.publish_on_ready;
  }
  if (title?.id) {
    const job = (await q(
      `SELECT meta FROM processing_jobs WHERE title_id=$1
       ORDER BY created_at DESC LIMIT 1`, [title.id])
      .catch(() => ({ rows: [] }))).rows[0];
    if (typeof job?.meta?.publish_on_ready === 'boolean')
      return job.meta.publish_on_ready;
  }
  return null; // unknown (legacy job) — caller decides
}
async function setPublishIntent(titleId, publish) {
  const intent = publish === true;
  if (await hasColumn('titles', 'publish_on_ready'))
    await q('UPDATE titles SET publish_on_ready=$1 WHERE id=$2',
      [intent, titleId]).catch(() => {});
  // Keep the newest job's meta in step (pre-migration truth).
  await q(
    `UPDATE processing_jobs
     SET meta = COALESCE(meta,'{}'::jsonb)
       || jsonb_build_object('publish_on_ready', $1::boolean)
     WHERE id=(SELECT id FROM processing_jobs WHERE title_id=$2
               ORDER BY created_at DESC LIMIT 1)`,
    [intent, titleId]).catch(() => {});
  return intent;
}

// Start (or restart) processing for a title. Creates the job row and
// flips the title to Processing immediately.
// publish: true = publish pressed (auto-publish on Ready),
//          false = no publish (Ready lands in Draft),
//          undefined = inherit the recorded intent.
async function startProcessing({ titleId, episodeId = null, uploadId = null,
  provider = null, externalId = null, providerInstanceId = null,
  note = null, step = 'downloading', stage = null, publish = undefined,
  meta = {}, attempt = 1 }) {
  const title = (await q('SELECT * FROM titles WHERE id=$1', [titleId])).rows[0];
  if (!title) return null;
  let intent;
  if (publish !== undefined) intent = publish === true;
  else if (['published', 'upcoming'].includes(title.status))
    intent = true; // re-upload on a live/coming-soon title stays live
  else intent = await readPublishIntent(title) ?? false;
  const jobStep = safeStep(stepForStage(safeStage(stage))
    || step, 'downloading');
  const attemptNo = Math.max(1, parseInt(attempt) || 1);
  const insertJob = (step) => q(
    `INSERT INTO processing_jobs
       (title_id,episode_id,upload_id,step,progress_pct,provider,
        external_id,provider_instance_id,error,meta,attempt)
     VALUES ($1,$2,$3,$4,0,$5,$6,$7,NULL,$8,$9) RETURNING *`,
    [titleId, episodeId, uploadId, step, provider, externalId,
     providerInstanceId,
     JSON.stringify({ ...meta, prev_status: title.status,
       publish_on_ready: intent }), attemptNo]);
  // 'fetching'/'processing' steps arrive with the v1.0.23
  // migration; before it runs the old CHECK rejects them —
  // fall back to 'downloading' instead of failing the upload.
  const job = (await insertJob(jobStep).catch((err) => {
    if (err.code === '23514' && jobStep !== 'downloading')
      return insertJob('downloading');
    throw err;
  })).rows[0];
  const keepStatus = ['hidden', 'trash'].includes(title.status);
  const intentCol = await hasColumn('titles', 'publish_on_ready')
    ? ', publish_on_ready=$4' : '';
  const { rows } = await q(
    `UPDATE titles SET
       status=CASE WHEN $2 THEN status ELSE 'processing' END,
       published_at=CASE WHEN $2 THEN published_at ELSE NULL END,
       processing_status='processing', processing_progress=0,
       processing_note=$3, processing_updated_at=now()${intentCol}
     WHERE id=$1 RETURNING *`,
    intentCol ? [titleId, keepStatus, note, intent]
      : [titleId, keepStatus, note]);
  if (uploadId)
    await writeUploadStage(uploadId,
      { stage: safeStage(stage) || stageForStep(jobStep),
        progress: 0, downloadProgress: 0, encodingProgress: 0,
        error: null });
  if (episodeId)
    await q("UPDATE episodes SET status='processing' WHERE id=$1",
      [episodeId]).catch(() => {});
  return { job, title: rows[0], publish_on_ready: intent };
}

// Progress tick while processing (signal for the admin tab).
// stage/downloadProgress/encodingProgress feed the poll shape.
async function updateProcessing({ titleId, jobId = null, uploadId = null,
  progress, note = null, step = null, stage = null, externalId = null,
  downloadProgress = null, encodingProgress = null }) {
  const pct = clampProgress(progress
    ?? encodingProgress ?? downloadProgress);
  const jobStep = step ? safeStep(step, null)
    : stage ? stepForStage(safeStage(stage)) : null;
  if (jobId) {
    const tick = (step) => q(
      `UPDATE processing_jobs SET progress_pct=$1,
         step=COALESCE($2,step),
         external_id=COALESCE($3,external_id)
       WHERE id=$4 AND step NOT IN ('done','failed','cancelled')`,
      [pct, step, externalId, jobId]);
    // Pre-v1.0.23 CHECK has no 'fetching'/'processing' step:
    // retry with the nearest old step so progress still lands.
    await tick(jobStep).catch((err) => (err.code === '23514'
      ? tick(jobStep === 'processing' ? 'encoding' : 'downloading')
        .catch(() => {})
      : null));
  }
  if (uploadId) {
    await q(`UPDATE uploads SET progress_pct=$1,
               external_id=COALESCE($2,external_id)
             WHERE id=$3`, [pct, externalId, uploadId]).catch(() => {});
    await writeUploadStage(uploadId, {
      stage: safeStage(stage) || (jobStep ? stageForStep(jobStep) : null),
      downloadProgress: downloadProgress
        ?? (stage === 'downloading' ? pct
          : ['processing', 'encoding'].includes(stage) ? 100 : null),
      encodingProgress: encodingProgress
        ?? (['processing', 'encoding'].includes(stage) ? pct : null),
    });
  }
  const { rows } = await q(
    `UPDATE titles SET processing_status='processing',
       processing_progress=$2,
       processing_note=COALESCE($3,processing_note),
       processing_updated_at=now()
     WHERE id=$1 AND processing_status='processing'
     RETURNING *`, [titleId, pct, note]);
  if (rows[0]) return rows[0];
  const cur = await q('SELECT * FROM titles WHERE id=$1', [titleId])
    .catch(() => ({ rows: [] }));
  return cur.rows[0] || null;
}

// Finish: ready -> Published only with publish intent, else
// Draft (processing_status stays 'ready' so admin shows the
// upload finished); failed -> draft + reason. Returns title.
async function finishProcessing({ titleId, episodeId = null, jobId = null,
  uploadId = null, ok, note = null, publish = undefined,
  autoRetry = false }) {
  const title = (await q('SELECT * FROM titles WHERE id=$1', [titleId])).rows[0];
  if (!title) return null;
  const keepStatus = ['hidden', 'trash'].includes(title.status);
  // Legacy jobs (created before intent existed) keep the old
  // finish->publish behaviour; every new job records intent.
  const intent = publish !== undefined ? publish === true
    : await readPublishIntent(title, jobId) ?? true;
  let rows;
  if (ok) {
    const publishNow = intent && !keepStatus;
    ({ rows } = await q(
      `UPDATE titles SET
         status=CASE WHEN $2 THEN status
                     WHEN $4 THEN 'published' ELSE 'draft' END,
         published_at=CASE WHEN $2 THEN published_at
           WHEN $4 THEN COALESCE(published_at, now()) ELSE NULL END,
         processing_status='ready', processing_progress=100,
         processing_note=$3, processing_updated_at=now()
       WHERE id=$1 RETURNING *`,
      [titleId, keepStatus,
       note || (publishNow ? 'Ready — Published'
         : 'Ready — saved as Draft (publish was not pressed)'),
       publishNow]));
    if (episodeId)
      await q("UPDATE episodes SET status='ready' WHERE id=$1",
        [episodeId]).catch(() => {});
  } else if (autoRetry && jobId && uploadId && !keepStatus) {
    // Retryable failure with retries left: the job records the
    // failure (Logs), the title STAYS Processing and the caller
    // re-runs the work (auto_retry on the returned row). Only
    // when the 3rd retry also fails does it land in Failed.
    const job = (await q(
      'SELECT attempt FROM processing_jobs WHERE id=$1', [jobId])
      .catch(() => ({ rows: [] }))).rows[0];
    const decision = autoRetryDecision(job?.attempt);
    if (decision.retry) {
      await q(`UPDATE processing_jobs SET step='failed',
                 error=$1 WHERE id=$2`,
        [note || 'Processing failed', jobId]).catch(() => {});
      ({ rows } = await q(
        `UPDATE titles SET status='processing',
           processing_status='processing', processing_progress=0,
           processing_note=$2, processing_updated_at=now()
         WHERE id=$1 RETURNING *`,
        [titleId,
         `Auto-retry ${decision.retryNo}/${MAX_AUTO_RETRIES} — `
           + (note || 'Processing failed')]));
      if (uploadId)
        await q(`UPDATE uploads SET status='uploading',
                   progress_pct=0, error=$1 WHERE id=$2`,
          [note || 'Processing failed', uploadId]).catch(() => {});
      return { ...rows[0], auto_retry: decision };
    }
    ({ rows } = await q(
      `UPDATE titles SET status='draft', published_at=NULL,
         processing_status='failed',
         processing_note=$2, processing_updated_at=now()
       WHERE id=$1 RETURNING *`,
      [titleId, note || 'Processing failed']));
    if (episodeId)
      await q("UPDATE episodes SET status='no_source' WHERE id=$1",
        [episodeId]).catch(() => {});
  } else {
    ({ rows } = await q(
      `UPDATE titles SET
         status=CASE WHEN $2 THEN status ELSE 'draft' END,
         published_at=CASE WHEN $2 THEN published_at ELSE NULL END,
         processing_status='failed',
         processing_note=$3, processing_updated_at=now()
       WHERE id=$1 RETURNING *`,
      [titleId, keepStatus, note || 'Processing failed']));
    if (episodeId)
      await q("UPDATE episodes SET status='no_source' WHERE id=$1",
        [episodeId]).catch(() => {});
  }
  if (jobId)
    await q(`UPDATE processing_jobs SET step=$1, progress_pct=$2, error=$3
             WHERE id=$4`,
      [ok ? 'done' : 'failed', ok ? 100 : clampProgress(title.processing_progress),
       ok ? null : (note || 'Processing failed'), jobId]).catch(() => {});
  if (uploadId) {
    await q(`UPDATE uploads SET status=$1, progress_pct=$2, error=$3
             WHERE id=$4`,
      [ok ? 'uploaded' : 'failed', ok ? 100 : clampProgress(title.processing_progress),
       ok ? null : (note || 'Processing failed'), uploadId]).catch(() => {});
    await writeUploadStage(uploadId, {
      stage: ok ? 'ready' : 'failed',
      progress: ok ? 100 : null,
      downloadProgress: ok ? 100 : null,
      encodingProgress: ok ? 100 : null,
      error: ok ? null : (note || 'Processing failed') });
  }
  // Publish/fail side effects (never block the processing truth):
  // Ready+newly published -> public auto-post; Failed -> private
  // admin alert. Lazy require avoids a service cycle.
  try {
    const autoPost = require('./autopost/autoPost');
    if (ok && !keepStatus && intent && title.status !== 'published')
      await require('./catalog/publish').onTitlePublished(rows[0]);
    else if (!ok)
      await autoPost.sendAdminAlert('processing_failed',
        `🔴 Processing failed: ${rows[0].title} (${rows[0].sx_id}) — ${note || 'Processing failed'}`);
  } catch { /* logged inside autoPost */ }
  return rows[0];
}

// Shape admin reads: processing_status + progress + note, always.
const processingShape = (t) => ({
  processing_status: t?.processing_status || null,
  processing_progress: t?.processing_progress ?? null,
  processing_note: t?.processing_note || null,
  processing_updated_at: t?.processing_updated_at || null,
  publish_on_ready: typeof t?.publish_on_ready === 'boolean'
    ? t.publish_on_ready : null,
});

module.exports = { STEPS, STAGES, MAX_AUTO_RETRIES, autoRetryDecision,
  safeStep, safeStage, stageForStep,
  stepForStage, deriveStage, uploadStageShape, writeUploadStage,
  readPublishIntent, setPublishIntent,
  startProcessing, updateProcessing, finishProcessing,
  processingShape, clampProgress };
