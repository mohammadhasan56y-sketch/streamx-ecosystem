'use strict';
// Admin processing queue.
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { wrap, notConnected, bad } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { processingShape, stageForStep } =
  require('../../services/processing');

const router = express.Router();

/* ------------------------------------------------------------------- misc */
// Processing queue (Library Draft/Processing tab + dashboard worker)
router.get('/v1/admin/processing', wrap(async (req, res) => {
  if (!hasDb()) return notConnected(res);
  const { rows } = await q(
    `SELECT j.*, t.title, t.sx_id, t.status AS title_status,
       t.processing_status, t.processing_progress, t.processing_note
     FROM processing_jobs j
     JOIN titles t ON t.id=j.title_id
     ORDER BY j.emergency DESC, j.queue_position, j.created_at LIMIT 100`);
  res.json({ connected: true, items: rows.map((j) => ({ ...j,
    // One truth: processing_status/progress/note on every job row.
    // stage = pollable remote-upload stage (v1.0.23).
    // Paused stays Processing; its stage reads 'paused'.
    stage: j.step === 'paused' ? 'paused' : stageForStep(j.step),
    publish_on_ready: typeof j.meta?.publish_on_ready === 'boolean'
      ? j.meta.publish_on_ready : null,
    progress: j.progress_pct,
    note: j.error || j.processing_note || null })) });
}));
router.put('/v1/admin/processing/:id', requireDb, wrap(async (req, res) => {
  const { action, queue_position } = req.body || {};
  const { isUuid, clampInt } = require('../../utils/validation');
  if (!isUuid(req.params.id)) return bad(res, 'Job id is not valid');
  const stepMap = { pause: 'paused', cancel: 'cancelled', retry: 'queued' };
  const existing = (await q(
    'SELECT * FROM processing_jobs WHERE id=$1', [req.params.id])).rows[0];
  if (!existing) return res.status(404).json({ error: 'Job not found' });
  // Same accuracy rules as the Library titles action (v1.0.30):
  // Trash rejects, Bunny/active work cannot pause, Retry only
  // re-queues a job a worker can really take (Oracle remote
  // link) — a Bunny retry goes through the titles action,
  // which re-fetches for real.
  const jobTitle = (await q(
    'SELECT status FROM titles WHERE id=$1',
    [existing.title_id])).rows[0];
  if (jobTitle?.status === 'trash')
    return res.status(409).json({ ok: false, code: 'in_trash',
      error: 'This title is in Trash — restore it first' });
  const jobUpload = existing.upload_id
    ? (await q('SELECT * FROM uploads WHERE id=$1',
        [existing.upload_id])).rows[0] : null;
  const isBunnyJob = existing.provider === 'bunny'
    || jobUpload?.provider === 'bunny'
    || jobUpload?.destination === 'bunny';
  if (action === 'pause' && isBunnyJob)
    return res.status(409).json({ ok: false,
      code: 'cannot_pause',
      error: 'Bunny Stream cannot be paused — let it finish, or Cancel it' });
  if (action === 'pause' && ['fetching', 'downloading',
      'processing', 'encoding', 'uploading', 'audio_import']
      .includes(existing.step))
    return res.status(409).json({ ok: false,
      code: 'cannot_pause',
      error: 'The worker is already working on this file and cannot pause mid-way' });
  if (action === 'retry' && isBunnyJob)
    return res.status(409).json({ ok: false,
      code: 'use_library_retry',
      error: 'Retry this Bunny upload from Library → Failed (it re-fetches the file for real)' });
  if (action === 'retry' && !jobUpload?.remote_url)
    return res.status(409).json({ ok: false,
      code: 'nothing_to_retry',
      error: 'Nothing to retry — no remote link is recorded for this job. Upload again in Add Content.' });
  // Terminal jobs cannot be paused/cancelled/reordered; retry
  // is the only way back, and only from failed/cancelled/paused.
  const terminal = ['done', 'failed', 'cancelled'].includes(existing.step);
  if (action === 'process_first') {
    if (terminal) return bad(res, `Job is already ${existing.step}`);
    // Front of queue; a paused job re-queues, an actively
    // encoding job keeps its step (never reset mid-encode).
    await q(`UPDATE processing_jobs SET emergency=true,queue_position=0,
               step=CASE WHEN step='paused' THEN 'queued' ELSE step END,
               error=CASE WHEN step='paused' THEN NULL ELSE error END
             WHERE id=$1`, [req.params.id]);
  } else if (stepMap[action]) {
    if (action === 'retry'
        && !['failed', 'cancelled', 'paused'].includes(existing.step))
      return bad(res, `Job is ${existing.step} — nothing to retry`);
    if (action !== 'retry' && terminal)
      return bad(res, `Job is already ${existing.step}`);
    // Retry clears the stored job error + progress (the old
    // failure must not label the new run); cancel records why.
    await q(`UPDATE processing_jobs SET step=$1,
               attempt=CASE WHEN $1='queued' THEN 1 ELSE attempt END,
               error=CASE WHEN $1='queued' THEN NULL
                          WHEN $1='cancelled'
                            THEN 'Processing cancelled by admin'
                          ELSE error END,
               progress_pct=CASE WHEN $1='queued' THEN 0
                                 ELSE progress_pct END
             WHERE id=$2`, [stepMap[action], req.params.id]);
  } else if (queue_position !== undefined) {
    if (terminal) return bad(res, `Job is already ${existing.step}`);
    await q('UPDATE processing_jobs SET queue_position=$1 WHERE id=$2',
      [clampInt(queue_position, { min: -1000, max: 100000 }),
       req.params.id]);
  } else return bad(res, 'Unknown processing action');
  const { rows } = await q('SELECT * FROM processing_jobs WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Job not found' });
  // Title processing truth moves with the job (v1.0.25
  // partition), same rules as the titles action endpoint.
  if (action === 'retry' || action === 'process_first')
    await q(`UPDATE titles SET status=CASE WHEN status IN ('hidden','trash')
               THEN status ELSE 'processing' END,
             processing_status='processing',
             processing_progress=CASE WHEN $2 THEN 0
               ELSE processing_progress END,
             processing_note=$3,
             processing_updated_at=now() WHERE id=$1`,
      [rows[0].title_id, action === 'retry',
       action === 'retry' ? 'Processing restarted…'
         : 'Processing — first in queue']);
  if (action === 'pause')
    await q(`UPDATE titles SET status=CASE WHEN status IN ('hidden','trash')
               THEN status ELSE 'processing' END,
             processing_status='processing',
             processing_note='Processing paused by admin',
             processing_updated_at=now() WHERE id=$1`, [rows[0].title_id]);
  if (action === 'cancel') {
    if (existing.upload_id)
      await q(`UPDATE uploads SET status='failed',
                 error='Processing cancelled by admin'
               WHERE id=$1`, [existing.upload_id]).catch(() => {});
    await q(`UPDATE sources SET status='broken',
               broken_reason='Processing cancelled by admin',
               last_checked_at=now()
             WHERE title_id=$1 AND status='processing'`,
      [existing.title_id]).catch(() => {});
    await q(`UPDATE titles SET status=CASE WHEN status='processing'
               THEN 'draft' ELSE status END,
             processing_status='failed',
             processing_note='Processing cancelled by admin',
             processing_updated_at=now() WHERE id=$1`, [rows[0].title_id]);
  }
  const t = (await q('SELECT * FROM titles WHERE id=$1',
    [rows[0].title_id])).rows[0];
  await audit(req, 'content', `Processing ${action || 'reorder'}`, req.params.id);
  res.json({ connected: true,
    item: { ...rows[0],
      stage: rows[0].step === 'paused' ? 'paused'
        : stageForStep(rows[0].step) },
    processing: processingShape(t) });
}));

// Oracle worker queue claim (v1.0.30 backend connection):
// the remote-link flow is link paste -> queued job -> THIS
// claim -> worker downloads -> FFmpeg encodes -> uploads to
// R2/cloud -> reports Ready with source_url on
// POST /v1/admin/uploads/:id/progress -> that source plays
// directly. Before this endpoint existed the API only ever
// QUEUED Oracle jobs — nothing could take them, so a remote
// link sat in Processing forever even with Oracle connected.
// Auth: x-worker-token (adminGuard). Claim is atomic: the
// oldest emergency/queued Oracle job flips to downloading in
// one UPDATE, so two workers never take the same job. Paused
// and cancelled jobs are never claimable. No job = {job:null}
// (worker polls again); the worker's own R2 credentials live
// on the worker — the API hands it the job + output prefix
// (by movie SX ID) + where to report, never storage secrets.
router.post('/v1/admin/worker/jobs/claim', requireDb,
  wrap(async (req, res) => {
    const { rows } = await q(
      `UPDATE processing_jobs j
       SET step='downloading', error=NULL
       WHERE j.id = (
         SELECT j2.id FROM processing_jobs j2
         JOIN uploads u ON u.id = j2.upload_id
         JOIN titles t ON t.id = j2.title_id
         WHERE j2.step IN ('queued','fetching')
           AND COALESCE(j2.provider,'r2_oracle')
               IN ('oracle','r2_oracle','r2')
           AND u.remote_url IS NOT NULL
           AND btrim(u.remote_url) <> ''
           AND u.status IN ('pending','uploading')
           AND t.status NOT IN ('trash','hidden')
           AND t.processing_status = 'processing'
         ORDER BY j2.emergency DESC, j2.queue_position,
                  j2.created_at
         LIMIT 1)
       RETURNING j.*`);
    const job = rows[0];
    if (!job) return res.json({ ok: true, connected: true,
      job: null, note: 'No queued Oracle job right now' });
    const [upload, title, episode] = await Promise.all([
      q('SELECT * FROM uploads WHERE id=$1', [job.upload_id]),
      q('SELECT id,sx_id,title,type,status,publish_on_ready FROM titles WHERE id=$1',
        [job.title_id]).catch(() =>
          q('SELECT id,sx_id,title,type,status FROM titles WHERE id=$1',
            [job.title_id])),
      job.episode_id
        ? q('SELECT id,season,episode FROM episodes WHERE id=$1',
            [job.episode_id])
        : Promise.resolve({ rows: [] }),
    ]);
    const u = upload.rows[0] || {};
    const t = title.rows[0] || {};
    await q(`UPDATE uploads SET status='uploading',
               stage='downloading', error=NULL WHERE id=$1`,
      [job.upload_id]).catch(() => {});
    await q(`UPDATE titles SET processing_status='processing',
               processing_note='Oracle worker is downloading the remote file…',
               processing_updated_at=now() WHERE id=$1`,
      [job.title_id]).catch(() => {});
    const ep = episode.rows[0] || null;
    const outputPrefix = `videos/${t.sx_id || job.title_id}/`
      + (ep ? `s${ep.season}e${ep.episode}/` : '');
    res.json({ ok: true, connected: true,
      job: { job_id: job.id, upload_id: job.upload_id,
        title_id: job.title_id, sx_id: t.sx_id || null,
        title: t.title || null, type: t.type || null,
        episode_id: job.episode_id || null,
        season: ep?.season ?? null, episode: ep?.episode ?? null,
        remote_url: u.remote_url || null,
        destination: u.destination || 'r2_oracle',
        provider: job.provider || 'r2_oracle',
        attempt: job.attempt,
        publish_on_ready: typeof t.publish_on_ready === 'boolean'
          ? t.publish_on_ready
          : (typeof job.meta?.publish_on_ready === 'boolean'
            ? job.meta.publish_on_ready : null),
        // Movie-ID output layout on R2/cloud storage; the
        // worker uploads HLS/MP4 under here and reports the
        // playable source_url back.
        output_prefix: outputPrefix,
        progress_url:
          `/v1/admin/uploads/${job.upload_id}/progress`,
        report: 'POST progress_url with x-worker-token: '
          + '{stage:downloading|encoding, download_progress_pct, '
          + 'encoding_progress_pct} then {stage:ready, '
          + 'source_url} or {stage:failed, error}' } });
  }));

module.exports = router;
