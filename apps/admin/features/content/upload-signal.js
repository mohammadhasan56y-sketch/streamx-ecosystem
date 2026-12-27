'use client';
import { apiSend } from '@/lib/api';

// Upload / processing signal — ONE language for every upload kind
// (Bunny remote upload, R2/Oracle processing, direct upload):
//   processing -> title sits in Library Draft / Processing tab
//   ready      -> upload finished, title can be Ready
//   failed     -> Failed badge + the server's reason
//   none       -> the server sent NO signal; UI says so honestly
//                 instead of guessing ("no signal received").
//
// Signal fields read from a title or an API response, whichever
// the API sends: processing_status / processingStatus /
// upload_status / status, processing_note / processingNote /
// failureReason / failure_reason / note / error,
// progress / processing_progress, step / processing_step.
const PROCESSING = ['processing', 'uploading', 'queued', 'queue',
  'pending', 'encoding', 'in_progress', 'in-progress', 'started',
  'fetching', 'transferring'];
const READY = ['ready', 'complete', 'completed', 'done', 'finished',
  'published', 'live'];
const FAILED = ['failed', 'error', 'rejected', 'cancelled', 'canceled'];

function signalState(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return 'none';
  if (PROCESSING.includes(s)) return 'processing';
  if (READY.includes(s)) return 'ready';
  if (FAILED.includes(s)) return 'failed';
  return 'none';
}

// Fine-grained stage for the Processing phase line:
// Pending -> Fetching (amber) -> Downloading % -> Encoding -> Ready.
// TODO(api-contract): the signal should carry an explicit
// stage/step field — one of pending|fetching|downloading|
// uploading|encoding|processing|ready|failed — beside progress
// (0-100). Until it does, the stage is read from the status word
// itself (fetching/queued/encoding…) or the note text; nothing
// is invented beyond that.
export function stageOfSignal(signal, kind) {
  if (!signal) return 'pending';
  if (signal.state === 'ready') return 'ready';
  if (signal.state === 'failed') return 'failed';
  const raw = String(signal.stage || '').toLowerCase();
  if (['pending', 'queued', 'queue'].includes(raw)) return 'pending';
  if (['fetching', 'transferring'].includes(raw)) return 'fetching';
  if (raw === 'downloading') return 'downloading';
  if (raw === 'uploading') return 'uploading';
  if (['encoding', 'processing', 'in_progress', 'in-progress']
    .includes(raw)) return 'encoding';
  const note = String(signal.note || '').toLowerCase();
  if (/fetch/.test(note)) return 'fetching';
  if (/download/.test(note)) return 'downloading';
  if (/upload/.test(note)) return 'uploading';
  if (/encod|process|convert|transcod/.test(note)) return 'encoding';
  if (/queue|pending|wait/.test(note)) return 'pending';
  if (signal.progress != null && signal.progress > 0)
    return kind === 'direct' ? 'uploading' : 'downloading';
  return signal.hasSignal ? 'pending' : 'pending';
}

export function signalOf(obj) {
  if (!obj || typeof obj !== 'object') {
    return { state: 'none', stage: '', progress: null, note: '', hasSignal: false };
  }
  const item = obj.item && typeof obj.item === 'object' ? obj.item : obj;
  const rawStatus = item.processing_status ?? item.processingStatus
    ?? item.upload_status ?? item.uploadStatus
    ?? obj.processing_status ?? obj.processingStatus
    ?? obj.upload_status ?? obj.uploadStatus ?? null;
  // Only fall back to the title status when it is an upload state —
  // a plain draft/published status is not an upload signal.
  const fallback = ['processing', 'failed'].includes(
    String(item.status || '').toLowerCase()) ? item.status : null;
  const state = signalState(rawStatus ?? fallback);
  const progressRaw = item.progress ?? item.processing_progress
    ?? item.processingProgress ?? obj.progress
    ?? obj.processing_progress ?? null;
  const progress = progressRaw == null || Number.isNaN(Number(progressRaw))
    ? null : Math.max(0, Math.min(100, Math.round(Number(progressRaw))));
  const note = item.processing_note || item.processingNote
    || item.failureReason || item.failure_reason
    || item.step || item.processing_step
    || obj.processing_note || obj.processingNote
    || obj.note || obj.warning || '';
  const queueRaw = item.queue_position ?? item.queuePosition
    ?? obj.queue_position ?? obj.queuePosition ?? null;
  const stageRaw = item.stage ?? item.processing_stage
    ?? item.processingStage ?? item.step ?? item.processing_step
    ?? obj.stage ?? obj.processing_stage ?? rawStatus ?? '';
  return {
    state,
    stage: String(stageRaw || '').toLowerCase(),
    progress,
    queue: queueRaw == null || Number.isNaN(Number(queueRaw))
      ? null : Number(queueRaw),
    note: String(note || ''),
    hasSignal: rawStatus != null || fallback != null || progress != null
      || !!(item.processing_note || item.processingNote),
    id: item.id ?? obj.id ?? null,
    // Upload row id for the live status poll (stage + % +
    // Bunny re-read) — title GET alone never refreshes Bunny.
    uploadId: item.upload_id ?? item.uploadId
      ?? obj.upload_id ?? obj.uploadId
      ?? obj.bunny_upload?.upload_id
      ?? item.bunny_upload?.upload_id ?? null,
    titleStatus: obj.title_status ?? item.title_status ?? null,
  };
}

// Is this title an upload-type title (own storage / direct /
// remote), where a processing signal is expected?
export function isUploadTitle(t) {
  if (!t) return false;
  const storage = String(t.source_storage || t.storage || '').toLowerCase();
  const kind = String(t.sourceType || t.source_kind || '').toLowerCase();
  return ['bunny', 'r2', 'r2_oracle', 'oracle', 'mux',
    'cloudflare_stream', 's3'].includes(storage)
    || ['direct', 'direct_upload', 'remote', 'remote_link'].includes(kind)
    || t.processing_status != null || t.processingStatus != null;
}

// Bunny remote upload — the real API call. Contract (coordinator
// aligns the API side):
//   POST /v1/admin/titles
//   {action:'bunny-remote-upload', id?, title?, remoteUrl,
//    season?, episode?}
// Response may carry {item, processing_status, processing_note,
// progress} — whatever arrives is shown; nothing is invented.
// Returns {ok, signal, error}.
export async function sendBunnyRemoteUpload({ id, title, remoteUrl, rightsConfirmed, season, episode }) {
  const r = await apiSend('/admin/titles', 'POST', {
    action: 'bunny-remote-upload',
    id: id || undefined,
    title: title || undefined,
    remoteUrl,
    own_or_licensed: rightsConfirmed === true,
    season: season || undefined,
    episode: episode || undefined,
  });
  if (!r.ok) {
    return { ok: false, error: r.error,
      signal: { state: 'failed', progress: null, hasSignal: true,
        note: r.error || 'Bunny remote upload was not accepted' } };
  }
  const signal = signalOf(r.data || {});
  // Accepted by the API but no status field came back: that is
  // "sent, signal not received yet" — never claim Ready.
  if (signal.state === 'none') {
    return { ok: true, data: r.data,
      signal: { ...signal, state: 'processing', hasSignal: false,
        note: 'Sent to Bunny — no processing signal received from the server yet. Watch the Library Draft / Processing tab.' } };
  }
  return { ok: true, data: r.data, signal };
}

// Remote link Start upload — either destination. The licence
// checkbox state rides as own_or_licensed; without it the API
// refuses and its message names the checkbox. Title must already
// exist (Add Content saves the draft first for a new title), so
// the Processing signal lands in Library immediately.
export async function sendRemoteUpload({ id, title, remoteUrl, dest,
  rightsConfirmed, season, episode }) {
  if (dest === 'bunny')
    return sendBunnyRemoteUpload({ id, title, remoteUrl,
      rightsConfirmed, season, episode });
  const r = await apiSend(`/admin/titles/${encodeURIComponent(id)}/uploads/start`,
    'POST', { destination: 'r2_oracle', remote_url: remoteUrl,
      season: season || undefined, episode: episode || undefined,
      own_or_licensed: rightsConfirmed === true });
  if (!r.ok)
    return { ok: false, error: r.error,
      signal: { state: 'failed', progress: null, hasSignal: true,
        note: r.error || 'Remote upload was not accepted' } };
  const signal = signalOf(r.data || {});
  return { ok: true, data: r.data,
    signal: signal.state === 'none'
      ? { ...signal, state: 'processing', hasSignal: true,
          note: r.data?.item?.note || 'Fetching — R2/Oracle download queued…' }
      : { ...signal, note: signal.note || r.data?.item?.note || '' } };
}

// Direct file upload: ask the API for the transport (Bunny TUS
// signed authorization / R2 presigned PUT), send the bytes from
// this browser with real progress, then let the server verify
// completion (Ready / still Processing / Failed + reason).
// onProgress(pct, note) drives the form signal.
export async function uploadDirectFile({ titleId, uploadId, file, dest,
  rightsConfirmed, onProgress, season, episode }) {
  const start = await apiSend(
    `/admin/titles/${encodeURIComponent(titleId)}/uploads/direct`, 'POST', {
      destination: dest === 'bunny' ? 'bunny' : 'r2',
      season: season || undefined, episode: episode || undefined,
      file_name: file.name, file_size: file.size,
      upload_id: uploadId || undefined,
      own_or_licensed: rightsConfirmed === true });
  if (!start.ok)
    return { ok: false, error: start.error,
      signal: { state: 'failed', progress: null, hasSignal: true,
        note: start.error } };
  const item = start.data?.item || {};
  const report = async (pct, note) => {
    onProgress?.(pct, note);
    // Throttled by the caller cadence below; server signal keeps
    // Library's progress honest while bytes move.
    await apiSend(`/admin/uploads/${encodeURIComponent(item.upload_id)}/progress`,
      'POST', { progress_pct: pct, status: 'processing', note })
      .catch(() => null);
  };
  try {
    if (item.transport === 'bunny-tus')
      await tusUpload(file, item.tus, report);
    else if (item.transport === 'r2-put')
      await putUpload(file, item.put_url, report);
    else throw new Error('Server did not return an upload transport');
  } catch (err) {
    const reason = dest === 'bunny'
      ? `Direct upload to Bunny Stream failed — ${err.message}. Check the connection and upload again.`
      : `Direct upload to Cloudflare R2 failed — ${err.message}. If this repeats, the R2 bucket CORS must allow PUT from this admin site (Cloudflare → R2 → bucket → Settings → CORS).`;
    await apiSend(`/admin/uploads/${encodeURIComponent(item.upload_id)}/progress`,
      'POST', { status: 'failed', error: reason }).catch(() => null);
    return { ok: false, error: reason,
      signal: { state: 'failed', progress: null, hasSignal: true, note: reason } };
  }
  const done = await apiSend(
    `/admin/uploads/${encodeURIComponent(item.upload_id)}/complete`, 'POST', {});
  if (!done.ok)
    return { ok: false, error: done.error,
      signal: { state: 'failed', progress: null, hasSignal: true,
        note: done.error } };
  const signal = signalOf(done.data || {});
  return { ok: true, data: done.data,
    signal: signal.state === 'none'
      ? { ...signal, state: 'processing', hasSignal: true,
          note: done.data?.item?.note
            || 'Uploaded — processing on the server…' }
      : { ...signal, note: signal.note || done.data?.item?.note || '' } };
}

function putUpload(file, url, report) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let lastReport = 0;
    xhr.open('PUT', url);
    xhr.upload.onprogress = e => {
      if (!e.lengthComputable) return;
      const pct = Math.min(99, Math.round((e.loaded / e.total) * 100));
      if (pct - lastReport >= 5 || pct >= 99) {
        lastReport = pct;
        report(pct, `Direct upload: uploading to Cloudflare R2… ${pct}%`);
      }
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new Error(`R2 answered HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('network/CORS blocked the upload'));
    xhr.send(file);
  });
}

// Minimal TUS 1.0 client for Bunny: create, then PATCH in chunks,
// resuming from the server offset on a retryable failure.
async function tusUpload(file, tus, report) {
  if (!tus?.endpoint || !tus?.headers)
    throw new Error('Bunny TUS authorization missing');
  const meta = `filetype ${btoa(file.type || 'video/mp4')},`
    + `title ${btoa(unescape(encodeURIComponent(file.name)))}`;
  const create = await fetch(tus.endpoint, { method: 'POST',
    headers: { ...tus.headers, 'Tus-Resumable': '1.0.0',
      'Upload-Length': String(file.size), 'Upload-Metadata': meta } });
  if (!create.ok)
    throw new Error(`Bunny TUS create answered HTTP ${create.status}`);
  const rawLocation = create.headers.get('Location');
  if (!rawLocation) throw new Error('Bunny TUS gave no upload location');
  const location = new URL(rawLocation, tus.endpoint).toString();
  const CHUNK = 8 * 1024 * 1024;
  let offset = 0, lastReport = 0, failures = 0;
  while (offset < file.size) {
    const chunk = file.slice(offset, Math.min(file.size, offset + CHUNK));
    try {
      const r = await fetch(location, { method: 'PATCH',
        headers: { ...tus.headers, 'Tus-Resumable': '1.0.0',
          'Upload-Offset': String(offset),
          'Content-Type': 'application/offset+octet-stream' },
        body: chunk });
      if (!r.ok) throw new Error(`Bunny TUS answered HTTP ${r.status}`);
      offset = Number(r.headers.get('Upload-Offset'))
        || (offset + chunk.size);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (failures > 3) throw err;
      // Resume from the offset Bunny actually holds.
      const head = await fetch(location, { method: 'HEAD',
        headers: { ...tus.headers, 'Tus-Resumable': '1.0.0' } })
        .catch(() => null);
      const held = Number(head?.headers.get('Upload-Offset'));
      if (Number.isFinite(held) && held >= 0) offset = held;
      await new Promise(res => setTimeout(res, 1500 * failures));
      continue;
    }
    const pct = Math.min(99, Math.round((offset / file.size) * 100));
    if (pct - lastReport >= 5 || pct >= 99) {
      lastReport = pct;
      await report(pct, `Direct upload: uploading to Bunny Stream… ${pct}%`);
    }
  }
  // Verify Bunny really holds every byte before /complete —
  // declaring complete early made admin show Failed while Bunny
  // was still uploading (owner v1.0.47). Resume any shortfall.
  for (let guard = 0; guard < 5; guard += 1) {
    const head = await fetch(location, { method: 'HEAD',
      headers: { ...tus.headers, 'Tus-Resumable': '1.0.0' } })
      .catch(() => null);
    const held = Number(head?.headers.get('Upload-Offset'));
    if (!Number.isFinite(held) || held >= file.size) return;
    let off = held;
    while (off < file.size) {
      const chunk = file.slice(off, Math.min(file.size, off + CHUNK));
      const r = await fetch(location, { method: 'PATCH',
        headers: { ...tus.headers, 'Tus-Resumable': '1.0.0',
          'Upload-Offset': String(off),
          'Content-Type': 'application/offset+octet-stream' },
        body: chunk });
      if (!r.ok) throw new Error(`Bunny TUS answered HTTP ${r.status}`);
      off = Number(r.headers.get('Upload-Offset')) || (off + chunk.size);
    }
  }
}
