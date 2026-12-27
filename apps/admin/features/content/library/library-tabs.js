// Library tabs + which title status belongs in which tab.
// Owner (v1.0.25): Draft, Processing and Failed are SEPARATE
// tabs. All / Movies / Series / Animation hold ONLY published
// Ready titles; Draft, Processing, Failed, Broken, Missing
// episodes, Upcoming and Trash each hold their own titles.
// The one allowed overlap is Missing episodes: a Ready series
// with missing episodes sits in All AND in Missing episodes.
export const TABS = [
  ['all', 'All'], ['movies', 'Movies'], ['series', 'Series'], ['animation', 'Animation'],
  ['draft', 'Draft'], ['processing', 'Processing'], ['failed', 'Failed'],
  ['broken', '⚠ Broken'], ['missing', '⚠ Missing episodes'],
  ['upcoming', 'Upcoming'], ['trash', 'Trash'],
];
export const EMPTY = { broken: 'No broken sources', trash: 'Trash is empty',
  draft: 'No drafts', processing: 'Nothing processing',
  failed: 'No failed uploads',
  missing: 'No missing episodes', upcoming: 'No upcoming titles',
  ready: 'No published / ready titles yet', all: 'No published / ready titles yet',
  movies: 'No movies yet', series: 'No series yet', animation: 'No animation yet' };

// Dedicated link per tab: /library/all, /library/movies, …
// /library/draft, /library/processing and /library/failed are
// three different tabs now (the old combined Draft / Processing
// slug is gone; a stale ?tab=draft_processing lands on Draft).
// "ready" is not a tab-bar tab — it is the Published / Ready
// count strip's own list (/library/ready).
const TAB_ALIAS = {
  movie: 'movies', draft_processing: 'draft',
  'draft-processing': 'draft', missing_episodes: 'missing',
  'missing-episodes': 'missing', published: 'ready',
};
const KNOWN_TABS = new Set([...TABS.map(([id]) => id), 'ready']);
export function normalizeTabId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  if (!id) return null;
  if (KNOWN_TABS.has(id)) return id;
  return TAB_ALIAS[id] || null;
}
export function tabSlug(id) { return id; }
export function tabHref(id) { return `/library/${tabSlug(id)}`; }
// The API tab value for a UI tab id — one to one now that
// Draft / Processing / Failed are separate tabs on both sides.
export function apiTabOf(id) { return id; }

export function statusOf(t) {
  // Trash wins over EVERYTHING: a trashed title whose source is
  // broken (or whose upload failed) is still in Trash — the old
  // order labelled it Broken/Failed, so it vanished from the
  // Trash list while the Trash count still included it.
  if (String(t.status || '').toLowerCase() === 'trash'
    || String(t.db_status || '').toLowerCase() === 'trash') return 'trash';
  // Upload signal wins for placement: a processing upload sits
  // in Processing, a failed one in Failed, until it is Ready
  // (any upload kind: Bunny remote, R2/Oracle, direct).
  const ps = String(t.processing_status || t.processingStatus
    || t.upload_status || t.uploadStatus || '').toLowerCase();
  if (String(t.status || '').toLowerCase() !== 'trash') {
    if (ps === 'paused') return 'paused';
    // API pause truth: processing_status stays 'processing'
    // (Processing tab) and the stage reads 'paused' — without
    // this the row could never show Resume.
    if (ps === 'processing'
      && [t.stage, t.processing_stage, t.stage_label, t.stageLabel]
        .some(v => String(v || '').toLowerCase() === 'paused'))
      return 'paused';
    if (['processing', 'uploading', 'queued', 'pending', 'encoding',
      'in_progress', 'started', 'fetching', 'downloading', 'validating',
      'validation', 'importing', 'remote_import', 'transferring',
      'transcoding'].includes(ps)) return 'processing';
    if (['failed', 'error', 'rejected'].includes(ps)) {
      const st = String(t.status || '').toLowerCase();
      if ((st === 'ready' || st === 'published')
          && (t.has_source || t.playable)) return 'ready';
      return 'failed';
    }
  }
  const s = String(t.status || '').toLowerCase();
  // Broken placement = the API effective status. A future
  // (Upcoming) or Draft title whose saved source row is broken
  // stays in Upcoming/Draft — the raw source state must not
  // drag it into Broken (counts/list/badge one truth).
  if (s === 'broken' || t.effective_status === 'broken'
    || t.effectiveStatus === 'broken' || t.broken === true
    || ((t.sourceStatus === 'broken' || t.source_status === 'broken')
      && !['upcoming', 'draft', 'no-source', 'hidden', 'ready',
        'published'].includes(s))) return 'broken';
  // "missing" is not a placement status: a playable series with
  // missing episodes is Ready (All + Missing overlap); without
  // a source it is a draft-side no-source title. The missing
  // flag itself is read by isMissingEpisodes below.
  if (s === 'missing') {
    return (t.has_source || t.playable || t.sourceType || t.sourceUrl)
      ? 'ready' : 'no-source';
  }
  if (s === 'published' || s === 'ready' || s === 'live') {
    return (t.has_source || t.playable || t.sourceType || t.sourceUrl)
      ? 'ready' : 'no-source';
  }
  if (!s) return (t.has_source || t.sourceUrl) ? 'ready' : 'no-source';
  return s;
}
function typeOf(t) { return String(t.type || '').toLowerCase(); }
// Missing-episodes flag, however the API spells it (boolean,
// count, or a raw status of "missing").
export function isMissingEpisodes(t) {
  return !!t.missingEpisodes || !!t.missing_episodes
    || String(t.status || '').toLowerCase() === 'missing'
    || String(t.effective_status || t.effectiveStatus || '')
      .toLowerCase() === 'missing';
}
export function typeLabel(t) {
  const ty = typeOf(t);
  if (ty === 'animation_series') return 'Animation Series';
  if (ty.startsWith('animation')) return 'Animation Movie';
  if (ty === 'series') return 'Series';
  if (ty === 'movie') return 'Movie';
  return t.type || '—';
}

// Own-storage / direct kinds play in the admin custom player popup;
// embed-provider sources open the public page in a new tab.
const STORAGE_LABEL = {
  r2: 'Cloudflare R2', bunny: 'Bunny Stream', oracle: 'Oracle',
  oracle_r2: 'Oracle + R2', mux: 'Mux',
  cloudflare_stream: 'Cloudflare Stream', cf_stream: 'Cloudflare Stream',
  s3: 'S3 storage',
};
function storageOf(t) {
  const raw = String(t.source_storage || t.storage || t.source?.dest
    || t.dest || '').toLowerCase();
  return STORAGE_LABEL[raw] ? raw : null;
}
export function sourceLabel(t) {
  const storage = storageOf(t);
  if (storage) return STORAGE_LABEL[storage];
  if (!t.sourceType && !t.source && !t.sourceUrl) return 'No source';
  const kind = t.sourceType === 'direct' ? 'Direct'
    : t.sourceType === 'remote' ? 'Remote link'
    : t.sourceType === 'embed' ? 'Embed' : null;
  // A named embed provider is the label; "Provider · Embed" only
  // truncates in the column.
  if (t.source && kind === 'Embed') return t.source;
  return [t.source, kind && t.source !== kind ? kind : null]
    .filter(Boolean).join(' · ') || kind || '—';
}

// Which action the row button offers:
//  'player' — Direct / Remote file / R2 / Oracle / Bunny / Mux /
//             Cloudflare Stream: custom player popup in admin.
//  'public' — Embed provider (or no direct link): Public view,
//             the real public page in a new tab.
//  'none'   — no source and no public URL yet.
// Public page URL, derived here — NEVER the raw sourceUrl (an
// embed provider's /watch/… page is not our public page and
// 404s/blocks in a new tab) and never an API canonicalUrl that
// still carries a legacy /watch/ or /title/ path. Canonical is
// /movie/<slug>-<sxid> or /series/<slug>-<sxid> (same rule as
// the web app + StreamxIdCard); origin comes from a sane API
// link when present, else the public site.
const slugifyTitle = s => String(s || '').toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .slice(0, 160).replace(/-+$/g, '');
export function publicUrlOf(t) {
  if (!t) return null;
  let origin = 'https://mystreamx.site';
  for (const v of [t.canonicalUrl, t.canonical_url, t.shortUrl, t.short_url]) {
    try {
      const u = new URL(String(v || ''));
      if (/^https?:$/.test(u.protocol)) { origin = u.origin; break; }
    } catch { /* not a URL — keep default origin */ }
  }
  const prefix = typeOf(t).includes('series') ? '/series' : '/movie';
  const sx = t.sxId || t.sx_id
    || (typeof t.id === 'string' && /^SX\d+$/i.test(t.id) ? t.id : null);
  let slug = slugifyTitle(t.slug || t.title || '');
  if (sx && slug.endsWith(`-${String(sx).toLowerCase()}`)) {
    slug = slug.slice(0, -(String(sx).length + 1));
  }
  if (slug && sx) return `${origin}${prefix}/${slug}-${String(sx).toLowerCase()}`;
  if (slug) return `${origin}${prefix}/${slug}`;
  if (sx) return `${origin}/s/${String(sx).toUpperCase()}`;
  return null;
}

export function playbackOf(t) {
  const url = t.sourceUrl || t.source_url || '';
  const kind = String(t.sourceType || t.source_kind || '').toLowerCase();
  const playableFile = /\.(m3u8|mp4|webm|mov)(\?|#|$)/i.test(url);
  const ownStorage = !!storageOf(t)
    || ['direct', 'direct_upload', 'remote', 'remote_link', 'hls',
      'r2', 'bunny', 'oracle', 'mux', 'cloudflare_stream'].includes(kind);
  if (url && kind !== 'embed' && (ownStorage || playableFile)) return 'player';
  if (publicUrlOf(t)) return 'public';
  if (url && kind === 'embed') return 'public';
  return 'none';
}

// Broken-source detail, read defensively: the API sends
// brokenReason/broken_reason + lastChecked/last_checked_at +
// nextCheck/next_check_at today; older/other shapes nest them
// under broken{}/source{} or use reason/last_check/next_check.
// `meta` is the schedule-level brokenCheck {last,next} fallback.
const firstVal = (...vals) => {
  for (const v of vals) {
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return null;
};
export function brokenInfoOf(t, meta = {}) {
  const b = (t && typeof t.broken === 'object' && t.broken) || {};
  const src = (t && typeof t.source === 'object' && t.source) || {};
  const chk = (t && (t.sourceCheck || t.source_check || t.check)) || {};
  return {
    reason: firstVal(t?.brokenReason, t?.broken_reason, t?.reason,
      t?.source_broken_reason, t?.sourceError, t?.checkNote,
      b.reason, b.broken_reason, src.broken_reason, src.reason,
      chk.reason, chk.note),
    last: firstVal(t?.lastChecked, t?.last_checked_at, t?.lastCheck,
      t?.last_check_at, t?.last_check, t?.source_last_checked_at,
      b.last_checked_at, b.lastChecked, src.last_checked_at,
      chk.last_checked_at, chk.last,
      meta.last, meta.last_checked_at, meta.lastCheck, meta.last_check),
    next: firstVal(t?.nextCheck, t?.next_check_at, t?.next_check,
      b.next_check_at, b.nextCheck, src.next_check_at,
      chk.next_check_at, chk.next,
      meta.next, meta.next_check_at, meta.nextCheck, meta.next_check),
  };
}

// Series episode badge: "3/12 episodes ready" when the API sends
// both counts, otherwise whichever real count it sends — never a
// made-up ready number. Defensive across field spellings and an
// episodes array (ready = playable / has source / status ready).
export function episodeBadgeOf(t) {
  const ty = typeOf(t);
  const isSeries = ty === 'series' || ty === 'animation_series'
    || ty.endsWith('_series');
  if (!isSeries) return null;
  const list = Array.isArray(t.episodes) ? t.episodes
    : Array.isArray(t.episodeList) ? t.episodeList : null;
  const num = v => (v === undefined || v === null || v === ''
    || Number.isNaN(Number(v)) ? null : Number(v));
  const total = num(firstVal(t.episodes_total, t.totalEpisodes,
    t.episode_count, t.episodesCount, t.total_episodes,
    typeof t.episodes === 'number' ? t.episodes : null,
    list ? list.length : null));
  let ready = num(firstVal(t.episodes_ready, t.readyEpisodes,
    t.ready_episode_count, t.episodesReady, t.playableEpisodes,
    t.ready_episodes, t.episode_ready_count));
  if (ready === null && list) {
    ready = list.filter(e => e && (e.playable || e.has_source
      || e.hasSource || e.sourceUrl || e.source_url
      || ['ready', 'published', 'live'].includes(
        String(e.status || '').toLowerCase()))).length;
  }
  if (ready !== null && total !== null) {
    return `${Math.min(ready, total)}/${total} episodes ready`;
  }
  if (total !== null) return `${total} episode${total === 1 ? '' : 's'}`;
  if (ready !== null) return `${ready} episodes ready`;
  return null;
}

export function inTab(t, tab) {
  const s = statusOf(t);
  const ty = typeOf(t);
  switch (tab) {
    // All and the type tabs: published Ready ONLY. Draft /
    // Processing / Failed / Broken / Upcoming / Trash titles
    // live in their own tabs and never leak in here.
    case 'all': return s === 'ready';
    // DB type values are lowercase movie/series/animation_*.
    case 'movies': return ty === 'movie' && s === 'ready';
    case 'series': return ty === 'series' && s === 'ready';
    case 'animation': return ty.startsWith('animation') && s === 'ready';
    // Archived (hidden) titles live in Draft — the API draft
    // tab includes them, so the client filter must too, or an
    // archived title vanishes from its own list.
    case 'draft': return ['draft', 'no-source', 'hidden'].includes(s);
    case 'processing': return ['processing', 'paused'].includes(s);
    case 'failed': return s === 'failed';
    case 'ready': return s === 'ready'; // Published / Ready count list
    case 'broken': return s === 'broken';
    // Missing episodes may overlap Ready (a published series
    // still missing episodes) — the one allowed overlap.
    case 'missing': return s === 'ready' && isMissingEpisodes(t);
    case 'upcoming': return s === 'upcoming';
    case 'trash': return s === 'trash';
    default: return true;
  }
}

// ---- Draft / Processing / Failed columns ----------------------------
// One derivation for Stage / Progress / Worker / Last upload.
// The API may send worker, stage_label/stage, progress,
// last_upload_at/processing_updated_at and import_kind
// (remote import / validation / fetching / downloading /
// encoding); every field falls back to what the title already
// carries (processing status/note, source storage, updated_at)
// instead of inventing a value — unknown stays '—'.
const STAGE_LABEL = {
  remote_import: 'Remote import', remote: 'Remote import',
  importing: 'Remote import', validation: 'Validation',
  validating: 'Validation', verify: 'Validation',
  verifying: 'Validation', fetching: 'Fetching', fetch: 'Fetching',
  downloading: 'Downloading', download: 'Downloading',
  encoding: 'Encoding', transcoding: 'Encoding',
  uploading: 'Uploading', upload: 'Uploading',
  direct_upload: 'Uploading', processing: 'Processing',
  in_progress: 'Processing', started: 'Processing',
  queued: 'Queued', queue: 'Queued', pending: 'Queued',
  paused: 'Paused', failed: 'Failed', error: 'Failed',
  rejected: 'Failed', ready: 'Ready', complete: 'Ready',
  completed: 'Ready', draft: 'Draft', 'no-source': 'No source',
  no_source: 'No source', upcoming: 'Upcoming', broken: 'Broken',
  hidden: 'Archived', archived: 'Archived',
};
function stageLabelOfWord(word) {
  const w = String(word || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!w) return null;
  if (STAGE_LABEL[w]) return STAGE_LABEL[w];
  // Compound kinds ("bunny_remote_import", "oracle_encoding"):
  // the stage word inside still names the stage.
  for (const key of ['remote_import', 'validation', 'validating',
    'fetching', 'downloading', 'encoding', 'transcoding',
    'uploading', 'queued', 'paused', 'failed']) {
    if (w.includes(key)) return STAGE_LABEL[key];
  }
  return null;
}
export function processingInfoOf(t) {
  const s = statusOf(t);
  const note = firstVal(t.processing_note, t.processingNote,
    t.failureReason, t.failure_reason, t.note);
  // Stage: SHORT label only ("Remote import", "Encoding", …) —
  // never a long note like "Bunny remote upload is processing
  // the file…". An explicit label is first mapped through the
  // short-label table; a raw label is used only when it is
  // already short. Then stage/step/import_kind, the note's own
  // word, and finally the plain status.
  const rawLabel = firstVal(t.stage_label, t.stageLabel);
  let stage = stageLabelOfWord(rawLabel)
    || (rawLabel && String(rawLabel).trim().length <= 24
      && String(rawLabel).trim().split(/\s+/).length <= 3
      ? String(rawLabel).trim() : null)
    || stageLabelOfWord(t.stage) || stageLabelOfWord(t.processing_stage)
    || stageLabelOfWord(t.processingStage)
    || stageLabelOfWord(t.processing_step) || stageLabelOfWord(t.step)
    || stageLabelOfWord(t.import_kind) || stageLabelOfWord(t.importKind)
    || stageLabelOfWord(t.processing_status)
    || stageLabelOfWord(t.processingStatus);
  if (!stage && note) {
    const n = String(note).toLowerCase();
    stage = /valid|verif/.test(n) ? 'Validation'
      : /fetch/.test(n) ? 'Fetching'
      : /download/.test(n) ? 'Downloading'
      : /encod|transcod|convert/.test(n) ? 'Encoding'
      : /upload/.test(n) ? 'Uploading'
      : /queue|pending|wait/.test(n) ? 'Queued' : null;
  }
  if (!stage) stage = STAGE_LABEL[s] || 'Draft';
  // A draft/failed/paused/ready title never shows a live stage
  // word: Failed rows show the Failed badge only (the reason
  // lives in the Logs popup, not in the row).
  if (s === 'failed') stage = 'Failed';
  else if (s === 'paused') stage = 'Paused';
  else if (s === 'ready') stage = 'Ready';
  else if (s === 'draft') stage = 'Draft';
  else if (s === 'no-source') stage = 'No source';
  const progressRaw = t.progress ?? t.processing_progress
    ?? t.processingProgress ?? t.upload_progress ?? null;
  const progress = progressRaw == null || Number.isNaN(Number(progressRaw))
    ? null : Math.max(0, Math.min(100, Math.round(Number(progressRaw))));
  const queueRaw = t.queue_position ?? t.queuePosition ?? t.queue ?? null;
  const queue = queueRaw == null || Number.isNaN(Number(queueRaw))
    ? null : Number(queueRaw);
  // Worker: the API's worker name when sent; otherwise the
  // storage/provider actually doing the work (Bunny Stream,
  // Cloudflare R2, …) — never a made-up worker id.
  const worker = firstVal(t.worker, t.worker_name, t.workerName,
    t.processing_worker, t.processingWorker, t.job_worker,
    t.worker_id, t.workerId)
    || (sourceLabel(t) !== 'No source' ? sourceLabel(t) : null);
  const lastUpload = firstVal(t.last_upload_at, t.lastUploadAt,
    t.processing_updated_at, t.processingUpdatedAt,
    t.uploaded_at, t.uploadedAt, t.updated_at, t.updatedAt,
    t.created_at, t.createdAt);
  return { status: s, stage, progress, queue,
    worker: worker ? String(worker) : '—',
    lastUpload: lastUpload || null, note: note ? String(note) : '' };
}

// ---- Library search --------------------------------------------------
// Client-side match over the loaded rows (the same q also goes
// to the API, debounced, so matches beyond the loaded 100 still
// arrive). Covers title / SX ID / TMDB ID / IMDb ID / source
// provider / storage and status keywords (draft, broken, bunny,
// r2, embed, ready, upcoming, trash, missing…). Every word of
// the query must match, so "bunny broken" narrows, not widens.
function searchHaystack(t) {
  const info = processingInfoOf(t);
  return [
    t.title, t.original_title, t.originalTitle, t.slug,
    t.sxId, t.sx_id, t.tmdb_id, t.tmdbId, t.imdb_id, t.imdbId,
    t.source, t.provider_name, t.providerName, sourceLabel(t),
    t.source_storage, t.storage, t.sourceType, t.source_kind,
    t.quality, t.year, t.language, typeLabel(t), t.type,
    statusOf(t), t.status, t.db_status, t.effective_status,
    t.effectiveStatus, t.processing_status, t.processingStatus,
    t.stage, t.stage_label, t.import_kind, info.stage, info.worker,
    t.missingEpisodes ? 'missing episodes' : '',
    t.adult ? 'adult 18+' : '',
  ].filter(v => v !== undefined && v !== null && v !== '')
    .join(' ').toLowerCase();
}
function keywordMatches(t, word) {
  const s = statusOf(t);
  switch (word) {
    // draft = draft / no-source ONLY (a processing or failed
    // title whose DB row still says draft is not a draft hit).
    // Archived (hidden) titles live in Draft — the API draft
    // tab includes them, so the client filter must too, or an
    // draft search also finds archived (hidden) titles.
    case 'draft': return ['draft', 'no-source', 'hidden'].includes(s);
    case 'archived': case 'hidden': return s === 'hidden';
    case 'processing': return ['processing', 'paused'].includes(s);
    case 'paused': return s === 'paused';
    case 'failed': return s === 'failed';
    case 'broken': return s === 'broken';
    case 'ready': case 'published': case 'live': return s === 'ready';
    case 'upcoming': case 'coming': return s === 'upcoming';
    case 'trash': case 'deleted': return s === 'trash';
    case 'missing': return s === 'ready' && isMissingEpisodes(t);
    case 'no-source': case 'nosource': return s === 'no-source';
    default: return false;
  }
}
// Status keywords are judged ONLY by keywordMatches: the
// haystack carries raw status spellings (db_status "draft" on a
// processing title, stage words, …), so a plain substring hit
// would put processing/failed titles under a "draft" search.
const STATUS_KEYWORDS = new Set(['draft', 'archived', 'hidden', 'processing', 'paused',
  'failed', 'broken', 'ready', 'published', 'live', 'upcoming',
  'coming', 'trash', 'deleted', 'missing', 'no-source', 'nosource']);
export function matchesSearch(t, query) {
  const words = String(query || '').trim().toLowerCase().split(/\s+/)
    .filter(Boolean);
  if (!words.length) return true;
  const hay = searchHaystack(t);
  return words.every(w => STATUS_KEYWORDS.has(w)
    ? keywordMatches(t, w) : hay.includes(w));
}

// ---- Library 3-dot menu (owner 2026-12-26) --------------------------
// View / Edit / Copy link / Open / Publish / Retry / History /
// Archive / Delete — every item shown must DO the real thing for
// THIS title's state, so visibility is decided here in one place:
//  view     public page, only when it is actually public
//           (Ready/Upcoming; a draft's public URL would 404)
//  open     admin player popup for own/direct sources, else the
//           public page for embed titles that are public
//  publish  anything not already live (incl. Processing/Failed:
//           the API records publish-on-ready intent and says so);
//           live titles get Unpublish instead
//  retry    Failed/Paused only — the API rejects retry on a job
//           that is actively processing, so it is not offered
//  history  every title (audit + uploads + processing jobs)
//  archive  status 'hidden' (off public, kept in Draft);
//           archived titles get Unarchive
//  delete   move to Trash (confirm first); Trash titles get
//           Restore + Delete forever instead
export function isArchived(t) {
  return !!t && (t.archived === true || t.hidden === true
    || String(t.db_status || '').toLowerCase() === 'hidden'
    || String(t.status || '').toLowerCase() === 'hidden');
}
// The link Copy link puts on the clipboard: canonical
// slug+SX-ID URL first, short /s/SX… link as fallback, null
// when neither exists (never copy an empty string as "success").
export function copyLinkOf(t) {
  return publicUrlOf(t) || t?.shortUrl || t?.short_url || null;
}
export function menuActionsOf(t, tab) {
  if (!t) return [];
  const s = statusOf(t);
  const trash = tab === 'trash' || s === 'trash';
  const archived = isArchived(t);
  const isPublic = ['ready', 'upcoming'].includes(s);
  const out = [];
  if (trash) return ['restore', 'delete-forever'];
  if (isPublic && publicUrlOf(t)) out.push('view');
  out.push('edit');
  if (copyLinkOf(t)) out.push('copy-link');
  if (playbackOf(t) === 'player' || (isPublic && publicUrlOf(t))) out.push('open');
  // Broken: neither — fix/replace the source first (Recheck /
  // Replace source in the menu extras), publish would only
  // demote it to Draft. Processing/Failed with publish-on-ready
  // already set get Unpublish (withdraws the intent).
  if (isPublic || (['processing', 'failed', 'paused'].includes(s)
      && t.publish_on_ready === true)) out.push('unpublish');
  else if (s !== 'broken') out.push('publish');
  if (['failed', 'paused'].includes(s)) out.push('retry');
  // 3-dot clean (owner v1.0.42): View/Edit/Copy/Open/
  // Publish/Unpublish/Retry/Delete (+ Replace source in the
  // page extras). No History, no Archive, no Send-to-Bunny.
  if (archived) out.push('unarchive');
  out.push('delete');
  return out;
}

// ---- Processing row actions + timeline (preview-2 Library) --
// Pause / Resume / Cancel / Retry / Logs, shown only when the
// API will really accept them for this state: Retry on an
// actively-processing job is rejected by the API, so it is
// never offered there; Resume is the retry action on a paused
// job; Cancel lands in Failed (reason in Logs).
export function processingActionsOf(t) {
  const s = statusOf(t);
  // Auto-retry waiting (job already failed, re-run scheduled):
  // Retry now is real (API accepts it from the failed job) and
  // is the recovery if the API restarted inside the backoff.
  if (s === 'processing'
    && /^auto-retry/i.test(String(t.processing_note
      || t.processingNote || '')))
    return ['retry', 'cancel', 'logs'];
  if (s === 'processing') return ['pause', 'cancel', 'logs'];
  if (s === 'paused') return ['resume', 'cancel', 'logs'];
  if (s === 'failed') return ['retry', 'logs'];
  // Draft: Edit, never Logs (owner v1.0.42).
  if (s === 'draft' || s === 'no-source' || s === 'hidden')
    return ['edit'];
  return ['logs'];
}
// Inbuilt stage timeline: Pending → Fetching → Downloading →
// Encoding → Ready. Index from the real stage label; Paused
// freezes on its stage, Failed marks the end as Failed (the
// reason itself lives in the Logs popup, never in the row).
export const TIMELINE_STAGES = ['Pending', 'Fetching',
  'Downloading', 'Encoding', 'Ready'];
export function timelineOf(t) {
  const s = statusOf(t);
  const info = processingInfoOf(t);
  const stageIdx = {
    Queued: 0, Pending: 0, 'Remote import': 1, Fetching: 1,
    Validation: 1, Downloading: 2, Uploading: 2, Encoding: 3,
    Processing: 3, Ready: 4,
  }[info.stage];
  const current = s === 'ready' ? 4
    : stageIdx != null ? stageIdx
    : s === 'failed' ? 4 : 0;
  return TIMELINE_STAGES.map((label, i) => ({
    label: s === 'failed' && i === TIMELINE_STAGES.length - 1
      ? 'Failed' : label,
    state: s === 'failed' && i === TIMELINE_STAGES.length - 1
      ? 'failed'
      : i < current || s === 'ready' ? 'done'
      : i === current ? (s === 'paused' ? 'paused' : 'now')
      : 'todo',
  }));
}
