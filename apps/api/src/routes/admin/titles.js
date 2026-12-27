'use strict';
// Admin titles CRUD + nested episodes/sources/tracks/download-links.
const express = require('express');
const { hasDb, q, hasColumn } = require('../../repositories/db');
const { wrap, notConnected, bad, noStore } = require('../../utils/http');
const { isUuid, slugify, isHttpUrl, isPublicHttpUrl,
  isSafeDisplayUrl, capStr, clampInt, escapeLike } =
  require('../../utils/validation');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, mergeSetting } = require('../../repositories/settings');
const { titleLinks } = require('../../services/catalog/links');
const { playableSql, missingEpisodesSql, effectiveStatus,
  brokenTitleSql, isFutureDate } =
  require('../../services/catalog/titleStatus');
const { fillEmbedTemplate, unresolvedPlaceholders, providerTemplate } =
  require('../../services/catalog/embedTemplate');
const { startBunnyRemoteUpload, latestUploadForTitle, uploadShape,
  RIGHTS_NOTE } = require('../../services/media/bunnyUploads');
const { startProcessing, processingShape, setPublishIntent,
  stageForStep } =
  require('../../services/processing');
const { deriveTitleType, animationKind, isAnimationType,
  tmdbMediaTypeOf } = require('../../services/catalog/titleType');
const { autoAttach, upsertDownloadLinks, normalizeQuality,
  sortDownloads } = require('../../services/catalog/autoAttach');
const { providerBestStatus } =
  require('../../services/media/providerInstances');
const { catalogCounts, TAB_WHERE } =
  require('../../services/catalog/catalogCounts');
const { assignTitleRows, autoRowRefs } =
  require('../../services/catalog/rowAssignment');
const meta = require('../../services/catalog/metadata');
const { loadEmbedAllowlist, validateEmbedUrl } =
  require('../../services/media/embedAllowlist');
const { checkSourceUrl, runSourceChecks, runBrokenCheckBatch,
  maybeAutoRunBrokenCheck } =
  require('../../services/media/brokenCheck');

const router = express.Router();

// Title mutations invalidate Discover's cached row feeds so a
// title added to / trashed from the Library leaves / re-enters
// Discover rows immediately (lazy require: no load cycle).
function invalidateDiscover() {
  try {
    require('./discover').invalidateDiscoverCache?.();
  } catch { /* discover cache is best-effort */ }
}

// Admin frontend reads camelCase; DB rows are snake_case. Add aliases so
// Library/Add Content actually show poster, SX ID, TMDB ID etc.
function partOf(t) {
  if (t.part != null && t.part !== '') return Number(t.part) || null;
  const fromCollection = (Array.isArray(t.collections) ? t.collections : [])
    .find((c) => c && typeof c === 'object' && c.part != null);
  if (fromCollection) return Number(fromCollection.part) || null;
  const m = String(t.title || '').match(/\bpart\s*(\d+)\b/i);
  return m ? parseInt(m[1], 10) : null;
}
function titleAlias(t) {
  if (!t) return t;
  return { ...t, part: partOf(t), sxId: t.sx_id, poster: t.poster_url, banner: t.banner_url,
    tmdbId: t.tmdb_id, imdbId: t.imdb_id, originalTitle: t.original_title,
    releaseDate: t.release_date, runtime: t.runtime_min,
    ageRating: t.age_rating, languages: t.languages || [],
    genres: t.genres || [], ott: t.ott_platforms || [],
    cast: t.cast_members || [], adult: !!t.adult, hero: !!t.hero,
    // Archive truth on every shape: the Library menu reads
    // archived/hidden to offer Archive vs Unarchive (it used to
    // read a `hidden` field nothing ever sent, so Unarchive
    // never appeared and an archived title looked un-archivable).
    hidden: t.status === 'hidden', archived: t.status === 'hidden',
    industry: meta.industryOf(t),
    year: t.release_date
      ? String(t.release_date instanceof Date
          ? t.release_date.toISOString() : t.release_date)
          .slice(0, 4) : null,
    language: (t.languages || [])[0] || null,
    // Animation two-type truth on every admin shape:
    // animation-movie (single) vs animation-series (episodes).
    animation_kind: animationKind(t.type),
    is_animation: isAnimationType(t.type),
    tmdb_media_type: t.tmdb_media_type || tmdbMediaTypeOf(t.type),
    publish_on_ready: typeof t.publish_on_ready === 'boolean'
      ? t.publish_on_ready : null,
    draft_key: t.draft_key || null,
    originalLanguage: t.original_language || null,
    original_language: t.original_language || null,
    downloadMode: t.download_mode || null,
    download_mode: t.download_mode || null,
    downloadQualities: t.download_qualities || [],
    download_qualities: t.download_qualities || [],
    manualRows: t.manual_rows || [],
    manual_rows: t.manual_rows || [],
    ...titleLinks(t) };
}

// Broken-source check schedule truth: last run + next due time
// from the saved repeat interval (hourly/daily/weekly or "6h").
function brokenCheckInfo(setting) {
  const v = setting || {};
  const repeat = String(v.repeat || 'daily').toLowerCase();
  const hours = repeat === 'hourly' ? 1 : repeat === 'weekly' ? 168
    : repeat === 'daily' ? 24
    : (parseInt(repeat, 10) || 24);
  const last = v.last_check || null;
  const next = last
    ? new Date(new Date(last).getTime() + hours * 3600000).toISOString()
    : null;
  return { last, next, repeat, interval_hours: hours,
    auto_check: v.auto_check === true,
    overdue: !!next && new Date(next) < new Date() };
}
const isUnaired = (airDate) => !!airDate
  && String(airDate instanceof Date ? airDate.toISOString() : airDate)
    .slice(0, 10) > new Date().toISOString().slice(0, 10);

// ---- Library search (v1.0.24): one q box finds a title by
// title/original/Bangla alias, SX ID, TMDB ID (numeric = exact),
// IMDb ID, slug, source provider name/kind/storage (incl. the
// friendly spellings Bunny/R2/Oracle/Embed/Direct/Remote), or a
// status keyword (draft/processing/broken/ready/upcoming/trash/
// failed/no source — the same badge truth the counts use).
// Everything parameterised; LIKE wildcards escaped; prefix match
// (index-friendly) for sx_id/slug/imdb_id, contains only where a
// substring search is the point (title/provider).
// Status keywords read the SAME partition WHERE as the tabs/
// counts (catalogCounts v1.0.25): q=draft finds exactly the
// Draft tab set, q=processing / q=failed theirs — never a
// second, drifting definition.
const STATUS_KEYWORD_WHERE = {
  draft: TAB_WHERE.draft,
  hidden: TAB_WHERE.draft,
  processing: TAB_WHERE.processing,
  broken: TAB_WHERE.broken,
  ready: TAB_WHERE.ready,
  upcoming: TAB_WHERE.upcoming,
  trash: TAB_WHERE.trash,
  failed: TAB_WHERE.failed,
  'no source': TAB_WHERE.no_source,
  nosource: TAB_WHERE.no_source,
};
const SOURCE_SYNONYMS = {
  bunny: ['storage', 'bunny'],
  r2: ['storage', 'r2_oracle'],
  oracle: ['storage', 'r2_oracle'],
  r2oracle: ['storage', 'r2_oracle'],
  embed: ['kind', 'embed'],
  direct: ['kind', 'direct_upload'],
  directupload: ['kind', 'direct_upload'],
  remote: ['kind', 'remote_link'],
  remotelink: ['kind', 'remote_link'],
};
function titleSearchWhere(rawQ, params, opts = {}) {
  const text = String(rawQ ?? '').trim().slice(0, 200);
  if (!text) return null;
  const esc = escapeLike(text);
  params.push(`%${esc}%`);
  const like = params.length;
  params.push(`${esc}%`);
  const prefix = params.length;
  const parts = [
    `titles.title ILIKE $${like} ESCAPE '\\'`,
    `titles.original_title ILIKE $${like} ESCAPE '\\'`,
    `titles.bangla_aliases ILIKE $${like} ESCAPE '\\'`,
    // SX ID: prefix (SX1004) or the bare number inside it (1004).
    `titles.sx_id ILIKE $${prefix} ESCAPE '\\'`,
    `titles.sx_id ILIKE $${like} ESCAPE '\\'`,
    `titles.slug ILIKE $${prefix} ESCAPE '\\'`,
    `titles.imdb_id ILIKE $${prefix} ESCAPE '\\'`,
  ];
  // Numeric q = exact TMDB ID (bigint cast: a >int4 number must
  // not overflow the parameter type and 500 the list).
  if (/^\d{1,18}$/.test(text)) {
    params.push(text);
    parts.push(`titles.tmdb_id = $${params.length}::bigint`);
  }
  // Source provider name / kind / storage, any source row.
  const syn = SOURCE_SYNONYMS[text.toLowerCase()
    .replace(/[\s_-]+/g, '')];
  let synSql = '';
  if (syn) {
    params.push(syn[1]);
    synSql = ` OR qs.${syn[0]} = $${params.length}`;
  }
  parts.push(`EXISTS (SELECT 1 FROM sources qs
    LEFT JOIN media_providers qmp ON qmp.id = qs.provider_id
    WHERE qs.title_id = titles.id
      AND (qmp.name ILIKE $${like} ESCAPE '\\'
        OR qs.kind ILIKE $${like} ESCAPE '\\'
        OR qs.storage ILIKE $${like} ESCAPE '\\'${synSql}))`);
  // A title still processing on Bunny/Oracle may have no source
  // row yet — its job/upload destination is the same truth, so
  // q=bunny / q=oracle finds it too. job.provider is a migration
  // column: only named when it exists (opts.hasJobProvider).
  const synStorage = syn && syn[0] === 'storage' ? syn[1] : null;
  let synDestSql = '';
  if (synStorage) {
    params.push(synStorage);
    synDestSql = ` OR qu.destination = $${params.length}`;
  }
  parts.push(`EXISTS (SELECT 1 FROM uploads qu
    WHERE qu.title_id = titles.id
      AND (qu.destination ILIKE $${like} ESCAPE '\\'${synDestSql}))`);
  if (opts.hasJobProvider) {
    let synJobSql = '';
    if (synStorage) {
      params.push(synStorage);
      synJobSql = ` OR qj.provider = $${params.length}`;
    }
    parts.push(`EXISTS (SELECT 1 FROM processing_jobs qj
      WHERE qj.title_id = titles.id
        AND (qj.provider ILIKE $${like} ESCAPE '\\'${synJobSql}))`);
  }
  const keyword = STATUS_KEYWORD_WHERE[text.toLowerCase()
    .replace(/[-_]+/g, ' ').replace(/\s+/g, ' ')];
  if (keyword) parts.push(keyword);
  return `(${parts.join(' OR ')})`;
}

// ---- Processing detail for a Library list item (v1.0.24):
// worker / stage_label / progress / last_upload_at / import_kind,
// derived from the newest processing job + its upload + the
// newest source. While processing/failed the job wins; once
// settled the current source wins (an old Bunny job must not
// label a title that now plays from an embed).
function workerLabel(raw, active) {
  const v = String(raw || '').toLowerCase();
  if (!v) return null;
  if (v.includes('bunny')) return 'Bunny';
  if (v === 'r2_oracle' || v.includes('r2_oracle'))
    return active ? 'Oracle' : 'R2';
  if (v.includes('oracle')) return 'Oracle';
  if (v === 'r2' || v.includes('cloudflare')) return 'R2';
  if (v === 'embed') return 'Embed';
  return null;
}
function processingDetail(t, effStatus) {
  const active = t.processing_status === 'processing'
    || t.processing_status === 'failed';
  const meta = (t.job_meta && typeof t.job_meta === 'object')
    ? t.job_meta : {};
  const importKind = meta.import_kind || meta.importKind
    || (t.upload_remote_url ? 'remote'
      : t.source_kind === 'remote_link' ? 'remote'
      : t.source_kind === 'direct_upload' ? 'direct'
      : t.source_kind === 'embed' ? 'embed'
      : t.processing_step === 'fetching' ? 'remote' : null);
  const jobWorker = workerLabel(t.job_provider, active)
    || workerLabel(t.upload_provider, active)
    || workerLabel(t.upload_destination, active);
  const sourceWorker = workerLabel(t.source_storage, active)
    || workerLabel(t.provider_name, active)
    || (t.source_kind === 'embed' ? 'Embed' : null);
  const worker = (active ? jobWorker || sourceWorker
    : sourceWorker || jobWorker) || '—';
  let stageLabel = null;
  if (t.processing_status === 'failed'
      || t.processing_step === 'failed'
      || t.processing_step === 'cancelled') stageLabel = 'Failed';
  else if (t.processing_status === 'ready'
      || effStatus === 'ready') stageLabel = 'Ready';
  else if (t.processing_status === 'processing' || t.processing_step) {
    const note = `${t.processing_note || ''} ${meta.stage || ''}`;
    stageLabel = /valid/i.test(note) ? 'Validation'
      : ({
        queued: 'Pending', paused: 'Paused',
        fetching: importKind === 'remote'
          ? 'Remote import' : 'Fetching',
        downloading: 'Downloading', uploading: 'Uploading',
        encoding: 'Encoding', processing: 'Encoding',
        audio_import: 'Encoding', done: 'Ready',
      }[t.processing_step] || 'Pending');
  }
  const progress = effStatus === 'ready'
      || t.processing_status === 'ready' ? 100
    : !t.processing_status ? null
    : Math.min(100, Math.max(0,
        Number(t.job_progress ?? t.processing_progress) || 0));
  const times = [t.job_updated_at, t.upload_updated_at,
    t.processing_updated_at]
    .map((v) => (v ? new Date(v).getTime() : NaN))
    .filter((v) => Number.isFinite(v));
  const lastUploadAt = times.length
    ? new Date(Math.max(...times)).toISOString() : null;
  return { worker, processing_worker: worker,
    worker_kind: t.job_provider || t.upload_provider
      || t.upload_destination || t.source_storage
      || t.source_kind || null,
    stage_label: stageLabel, stageLabel,
    progress, progress_pct: progress,
    last_upload_at: lastUploadAt, lastUploadAt,
    import_kind: importKind, importKind };
}

/* ------------------------------------------------------------------ titles */
const TITLE_FIELDS = ['type', 'title', 'original_title', 'story', 'release_date',
  'runtime_min', 'age_rating', 'country', 'languages', 'genres', 'dub_languages',
  'special_categories', 'collections', 'ott_platforms', 'qualities',
  'bangla_aliases', 'cast_members', 'screenshots', 'poster_url', 'banner_url',
  'trailer_url', 'tmdb_id', 'imdb_id', 'tmdb_rating', 'imdb_rating', 'status',
  'adult', 'hero', 'download_enabled', 'own_or_licensed',
  'skip_intro_start_sec', 'skip_intro_end_sec', 'recap_end_sec', 'part',
  // v1.0.23 columns (written only when the migration has run):
  'tmdb_media_type', 'is_animation', 'publish_on_ready', 'draft_key',
  'original_language', 'download_mode', 'download_qualities',
  'manual_rows'];
const GATED_TITLE_FIELDS = { part: 'part',
  tmdb_media_type: 'tmdb_media_type', is_animation: 'is_animation',
  publish_on_ready: 'publish_on_ready', draft_key: 'draft_key',
  original_language: 'original_language',
  download_mode: 'download_mode',
  download_qualities: 'download_qualities',
  manual_rows: 'manual_rows' };
const JSON_FIELDS = new Set(['languages', 'genres', 'dub_languages',
  'special_categories', 'collections', 'ott_platforms', 'qualities',
  'cast_members', 'screenshots', 'download_qualities', 'manual_rows']);

let partColumn = null; // cached information_schema check
async function hasPartColumn() {
  if (partColumn !== null) return partColumn;
  const { rows } = await q(
    `SELECT 1 FROM information_schema.columns
     WHERE table_name='titles' AND column_name='part'`)
    .catch(() => ({ rows: [] }));
  partColumn = !!rows[0];
  return partColumn;
}
// titles.trashed_at arrives with the v1.0.13 migration. Until that
// SQL runs, every write naming the column 500s (42703) — gate the
// stamp on the column actually existing, same pattern as `part`.
// (Cached: after running the migration, restart the API or the
// stamp stays off until the next deploy/restart.)
let trashedAtColumn = null;
async function hasTrashedAtColumn() {
  if (trashedAtColumn !== null) return trashedAtColumn;
  const { rows } = await q(
    `SELECT 1 FROM information_schema.columns
     WHERE table_name='titles' AND column_name='trashed_at'`)
    .catch(() => ({ rows: [] }));
  trashedAtColumn = !!rows[0];
  return trashedAtColumn;
}
const TITLE_TYPES = ['movie', 'series', 'animation_movie',
  'animation_series'];
const TITLE_STATUSES = ['draft', 'processing', 'published',
  'upcoming', 'hidden', 'trash'];
const validDate = (v) => {
  if (!v) return null;
  const d = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d)
    && !Number.isNaN(Date.parse(d)) ? d : null;
};
// Every title write passes here: enums, URL schemes (a stored
// javascript: poster/trailer/source is stored XSS in the web
// origin), numeric ranges, array shapes and length caps.
function sanitizeTitleBody(input) {
  const body = { ...input };
  if (body.type !== undefined && !TITLE_TYPES.includes(body.type))
    delete body.type;
  if (body.status !== undefined
      && !TITLE_STATUSES.includes(body.status)) delete body.status;
  if (body.title !== undefined)
    body.title = capStr(body.title, 300);
  if (body.original_title !== undefined)
    body.original_title = capStr(body.original_title, 300);
  if (body.story !== undefined) body.story = capStr(body.story, 20000);
  if (body.release_date !== undefined)
    body.release_date = validDate(body.release_date);
  if (body.runtime_min !== undefined)
    body.runtime_min = body.runtime_min == null
      ? null : clampInt(body.runtime_min, { min: 1, max: 10000 });
  if (body.age_rating !== undefined
      && !['7+', '13+', '16+', '18+'].includes(body.age_rating))
    body.age_rating = null;
  if (body.country !== undefined)
    body.country = capStr(body.country, 100);
  for (const f of JSON_FIELDS) {
    if (body[f] === undefined) continue;
    const cap = f === 'cast_members' ? 100
      : f === 'screenshots' ? 50 : 100;
    let arr = Array.isArray(body[f]) ? body[f].slice(0, cap) : [];
    if (f === 'screenshots')
      arr = arr.filter((u) => isSafeDisplayUrl(u));
    body[f] = arr;
  }
  if (body.bangla_aliases !== undefined)
    body.bangla_aliases = capStr(Array.isArray(body.bangla_aliases)
      ? body.bangla_aliases.join(', ') : body.bangla_aliases, 1000);
  for (const f of ['poster_url', 'banner_url'])
    if (body[f] !== undefined)
      body[f] = body[f] && isSafeDisplayUrl(body[f])
        ? String(body[f]) : null;
  if (body.trailer_url !== undefined)
    body.trailer_url = body.trailer_url && isHttpUrl(body.trailer_url)
      ? String(body.trailer_url) : null;
  if (body.tmdb_id !== undefined) {
    const n = Number(body.tmdb_id);
    body.tmdb_id = Number.isInteger(n) && n > 0 && n < 2 ** 53
      ? n : null;
  }
  if (body.imdb_id !== undefined)
    body.imdb_id = /^tt\d{5,12}$/.test(String(body.imdb_id || ''))
      ? String(body.imdb_id) : null;
  for (const f of ['tmdb_rating', 'imdb_rating'])
    if (body[f] !== undefined) body[f] = cleanRating(body[f]);
  for (const f of ['adult', 'hero', 'download_enabled',
      'own_or_licensed', 'is_animation', 'publish_on_ready'])
    if (body[f] !== undefined) body[f] = body[f] === true;
  // Adult titles are hidden publicly and can never be hero:
  // marking Adult forces hero off in the same save.
  if (body.adult === true) body.hero = false;
  if (body.tmdb_media_type !== undefined)
    body.tmdb_media_type = ['movie', 'tv'].includes(body.tmdb_media_type)
      ? body.tmdb_media_type : null;
  if (body.original_language !== undefined)
    body.original_language = capStr(body.original_language, 60);
  if (body.download_mode !== undefined)
    body.download_mode = ['off', 'auto', 'manual']
      .includes(body.download_mode) ? body.download_mode : null;
  if (body.draft_key !== undefined)
    body.draft_key = /^[A-Za-z0-9_-]{8,128}$/
      .test(String(body.draft_key || '')) ? String(body.draft_key) : null;
  for (const f of ['skip_intro_start_sec', 'skip_intro_end_sec',
      'recap_end_sec'])
    if (body[f] !== undefined)
      body[f] = body[f] == null ? null
        : clampInt(body[f], { min: 0, max: 86400 });
  if (body.skip_intro_start_sec != null
      && body.skip_intro_end_sec != null
      && body.skip_intro_end_sec < body.skip_intro_start_sec)
    body.skip_intro_end_sec = null;
  if (body.part !== undefined)
    body.part = body.part == null ? null
      : clampInt(body.part, { min: 0, max: 1000 });
  return body;
}
async function titleValues(input, partial) {
  const body = sanitizeTitleBody(input);
  const cols = [], vals = [];
  for (const f of TITLE_FIELDS) {
    if (body[f] === undefined) continue;
    if (GATED_TITLE_FIELDS[f]
        && !(await hasColumn('titles', GATED_TITLE_FIELDS[f])))
      continue;
    cols.push(f);
    vals.push(JSON_FIELDS.has(f) ? JSON.stringify(body[f] ?? []) : body[f]);
  }
  // Trash stamp travels with the status wherever it is set
  // (only when the v1.0.13 column exists — see hasTrashedAtColumn).
  if (body.status && !cols.includes('trashed_at')
      && await hasTrashedAtColumn()) {
    cols.push('trashed_at');
    vals.push(body.status === 'trash' ? new Date() : null);
  }
  if (!partial && !cols.includes('slug')) { /* slug added by caller */ }
  return { cols, vals };
}

let lastTrashPurge = 0;
async function purgeOldTrash() {
  if (Date.now() - lastTrashPurge < 3600000) return;
  lastTrashPurge = Date.now();
  if (!(await hasTrashedAtColumn().catch(() => false))) return;
  await q(`DELETE FROM titles WHERE status='trash'
           AND trashed_at IS NOT NULL
           AND trashed_at < now() - interval '30 days'`)
    .catch(() => {});
}

// Stale Processing reconcile (owner v1.0.42): a title whose
// latest job already finished (done/failed/cancelled) must
// not sit in Processing forever because the finish callback
// was missed — settle it from the job truth before listing,
// so list + counts agree. Done + publish-on-ready publishes;
// done alone files Draft; failed/cancelled files Failed.
async function reconcileStaleProcessing() {
  const pubCol = await hasColumn('titles', 'publish_on_ready')
    .catch(() => false);
  await q(`UPDATE titles t SET
      processing_status = CASE WHEN j.step='done'
        THEN 'ready' ELSE 'failed' END,
      status = CASE WHEN t.status <> 'processing' THEN t.status
        WHEN j.step='done' AND ${pubCol ? 't.publish_on_ready' : 'false'}
          THEN 'published'
        ELSE 'draft' END,
      processing_note = CASE WHEN j.step='done'
        THEN 'Processing complete'
        ELSE COALESCE(t.processing_note,
          'Processing ' || j.step) END,
      processing_updated_at = now()
    FROM (SELECT DISTINCT ON (title_id) title_id, step
            FROM processing_jobs
           ORDER BY title_id, created_at DESC) j
    WHERE j.title_id = t.id AND t.status <> 'trash'
      AND t.processing_status = 'processing'
      -- Auto-retry waiting: job failed, re-run scheduled,
      -- title intentionally stays Processing (not stale).
      AND COALESCE(t.processing_note,'') NOT LIKE 'Auto-retry%'
      AND j.step IN ('done','failed','cancelled')`);
  // status stuck at 'processing' with no processing truth
  // left (ready/failed/null + no active job): file it where
  // it belongs instead of Processing forever.
  await q(`UPDATE titles t SET status =
      CASE WHEN t.processing_status='ready'
            AND ${pubCol ? 't.publish_on_ready' : 'false'}
        THEN 'published' ELSE 'draft' END
    WHERE t.status = 'processing'
      AND COALESCE(t.processing_status,'') <> 'processing'
      AND NOT EXISTS (SELECT 1 FROM processing_jobs j
        WHERE j.title_id=t.id AND j.step IN
          ('queued','fetching','downloading','processing',
           'encoding','uploading','audio_import','paused'))`);
}

router.get('/v1/admin/titles', wrap(async (req, res) => {
  if (hasDb()) {
    purgeOldTrash().catch(() => {});
    await reconcileStaleProcessing().catch(() => {});
  }
  noStore(res); // counts/badges are live — never a stale copy
  if (!hasDb()) return notConnected(res, { total: 0, page: 1, per_page: 50 });
  // Contract (v1.0.25): no tab = the Library page feed — EVERY
  // title incl. Trash (search included), so the client-side
  // tabs partition exactly what counts count. An explicit
  // tab=all is the All TAB: published Ready only
  // (= counts.all = counts.published_ready), never the whole
  // catalog; tab=movies/series/animation are Ready + type.
  // include_trash=1 only widens the no-tab feed (already
  // everything) — it never turns an explicit tab back into
  // the feed, or tab=all would lie about its badge again.
  const tabGiven = req.query.tab !== undefined;
  const tab = String(req.query.tab || 'all').toLowerCase();
  const includeTrash = !tabGiven;
  const page = Math.min(10000,
    Math.max(1, parseInt(req.query.page) || 1));
  const per = Math.min(100,
    Math.max(1, parseInt(req.query.per_page) || 50));
  const where = [], params = [];
  // Tab filter = same WHERE the counts use (catalogCounts
  // partition): All/Movies/Series/Animation Ready only, Draft
  // unpublished/no-source, Processing, Failed, Broken,
  // Upcoming, Missing, Trash — each title in its own tab.
  where.push(!tabGiven ? 'true' : (TAB_WHERE[tab] || TAB_WHERE.all));
  const hasJobProvider = await hasColumn('processing_jobs',
    'provider').catch(() => false);
  const searchSql = titleSearchWhere(req.query.q, params,
    { hasJobProvider });
  if (searchSql) where.push(searchSql);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // List columns, not titles.*: cast_members + screenshots are the
  // heavy JSON blobs and Library/Discover/Search never read them
  // from the list (Edit fetches the detail endpoint) — sending
  // them for 100 titles x every prefetched tab was pure Supabase
  // egress. Empty arrays keep the item shape; story is trimmed to
  // card length like the public card columns. part/trashed_at are
  // migration-gated columns, named only when they exist.
  // processing_jobs.provider/meta, uploads.provider/remote_url
  // and sources.broken_since are migration columns: named only
  // when they exist, NULL literal otherwise — the list must not
  // 500 (42703) on a DB where that SQL has not run yet.
  const [hasPart, hasTrashed, hasPublishIntent, hasDownloadMode,
    hasOriginalLanguage, hasJobMeta,
    hasUploadProvider, hasUploadRemoteUrl, hasBrokenSince] =
    await Promise.all(
    [hasPartColumn(), hasTrashedAtColumn(),
     hasColumn('titles', 'publish_on_ready'),
     hasColumn('titles', 'download_mode'),
     hasColumn('titles', 'original_language'),
     hasColumn('processing_jobs', 'meta'),
     hasColumn('uploads', 'provider'),
     hasColumn('uploads', 'remote_url'),
     hasColumn('sources', 'broken_since')]);
  const listCols = ['id', 'sx_id', 'type', 'title', 'original_title',
    'slug', 'release_date', 'runtime_min', 'age_rating', 'country',
    'languages', 'genres', 'dub_languages', 'special_categories',
    'collections', 'ott_platforms', 'qualities', 'bangla_aliases',
    'poster_url', 'banner_url', 'trailer_url', 'tmdb_id', 'imdb_id',
    'tmdb_rating', 'imdb_rating', 'status', 'adult', 'hero',
    'download_enabled', 'own_or_licensed', 'skip_intro_start_sec',
    'skip_intro_end_sec', 'recap_end_sec', 'processing_status',
    'processing_progress', 'processing_note', 'processing_updated_at',
    'published_at', 'created_at', 'updated_at',
    ...(hasPart ? ['part'] : []),
    ...(hasTrashed ? ['trashed_at'] : []),
    ...(hasPublishIntent ? ['publish_on_ready'] : []),
    ...(hasDownloadMode ? ['download_mode', 'download_qualities'] : []),
    ...(hasOriginalLanguage ? ['original_language'] : [])]
    .map((c) => `titles.${c}`).join(', ');
  // total + page + counts + broken-check setting are independent:
  // one round-trip wave instead of four sequential ones.
  const [totalRow, pageRows, counts, brokenSetting] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM titles ${whereSql}`, params),
    q(
    `SELECT ${listCols}, left(titles.story, 320) AS story,
       '[]'::jsonb AS cast_members, '[]'::jsonb AS screenshots,
       (SELECT count(*) FROM views v WHERE v.title_id=titles.id)::int AS plays,
       (SELECT count(*) FROM episodes e WHERE e.title_id=titles.id)::int AS episode_count,
       (SELECT count(*) FROM episodes e WHERE e.title_id=titles.id
          AND (e.air_date IS NULL OR e.air_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)
          AND (e.status='ready'
            OR EXISTS (SELECT 1 FROM sources s
              WHERE s.episode_id=e.id AND s.url IS NOT NULL
                AND btrim(s.url) <> ''
                AND s.status IN ('ready','unchecked'))
            -- title-level embed template covers every aired
            -- episode (ready count was 0 for embed series)
            OR EXISTS (SELECT 1 FROM sources s
              WHERE s.title_id=titles.id AND s.episode_id IS NULL
                AND s.kind='embed' AND s.url IS NOT NULL
                AND btrim(s.url) <> ''
                AND s.status IN ('ready','unchecked'))))::int
         AS episodes_ready_count,
       (SELECT count(*) FROM episodes e WHERE e.title_id=titles.id
          AND (e.status='upcoming'
            OR (e.air_date IS NOT NULL AND e.air_date > (now() AT TIME ZONE 'Asia/Dhaka')::date)))::int
         AS episodes_coming_soon_count,
       (SELECT count(*) FROM sources s WHERE s.title_id=titles.id)::int AS source_count,
       ${missingEpisodesSql('titles')} AS missing_episodes,
       ${playableSql('titles')} AS has_source,
       ${brokenTitleSql('titles')} AS is_broken_title,
       src.kind AS source_kind, src.url AS source_url,
       src.status AS source_status, src.quality AS source_quality,
       src.storage AS source_storage, mp.name AS provider_name,
       src.broken_reason AS source_broken_reason,
       src.last_checked_at AS source_last_checked_at,
       bsrc.broken_reason AS broken_source_reason,
       bsrc.last_checked_at AS broken_last_checked_at,
       bsrc.broken_since AS broken_since,
       job.step AS processing_step, job.upload_id AS upload_id,
       job.attempt AS job_attempt,
       job.provider AS job_provider,
       job.progress_pct AS job_progress,
       job.updated_at AS job_updated_at, job.meta AS job_meta,
       upl.provider AS upload_provider,
       upl.destination AS upload_destination,
       upl.remote_url AS upload_remote_url,
       upl.updated_at AS upload_updated_at
     FROM titles
     LEFT JOIN LATERAL (SELECT * FROM sources s WHERE s.title_id=titles.id
       ORDER BY s.created_at DESC LIMIT 1) src ON true
     -- Broken times come from the newest BROKEN source itself,
     -- not the newest row overall (a newer unchecked placeholder
     -- must not lend its last_checked_at to a broken title).
     LEFT JOIN LATERAL (SELECT s.broken_reason, s.last_checked_at,
         ${hasBrokenSince ? 's.broken_since'
           : 'NULL::timestamptz AS broken_since'}
       FROM sources s WHERE s.title_id=titles.id
         AND s.status='broken'
       ORDER BY s.created_at DESC LIMIT 1) bsrc ON true
     LEFT JOIN LATERAL (SELECT step, upload_id, progress_pct,
         attempt, updated_at,
         ${hasJobProvider ? 'provider' : 'NULL::text AS provider'},
         ${hasJobMeta ? 'meta' : `'{}'::jsonb AS meta`}
       FROM processing_jobs j
       WHERE j.title_id=titles.id
       ORDER BY j.created_at DESC LIMIT 1) job ON true
     LEFT JOIN LATERAL (SELECT destination, updated_at,
         ${hasUploadProvider ? 'provider'
           : 'NULL::text AS provider'},
         ${hasUploadRemoteUrl ? 'remote_url'
           : 'NULL::text AS remote_url'}
       FROM uploads u WHERE u.title_id=titles.id
       ORDER BY (u.id = job.upload_id) DESC NULLS LAST,
         u.created_at DESC LIMIT 1) upl ON true
     LEFT JOIN media_providers mp ON mp.id=src.provider_id
     ${whereSql} ORDER BY titles.updated_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, per, (page - 1) * per]),
    catalogCounts(),
    getSetting('broken_check', {}).catch(() => ({ value: {} })),
  ]);
  const total = totalRow.rows[0].n;
  const { rows } = pageRows;
  const brokenCheck = brokenCheckInfo(brokenSetting.value);
  // Automatic broken-source test: schedule due -> background
  // batch (never blocks this list; next load shows the truth).
  maybeAutoRunBrokenCheck(brokenSetting.value);
  res.json({ connected: true, items: rows.map((t) => {
      // One processing truth wins the badge: Processing while an
      // upload runs, Failed (+note) when it failed.
      // Trash wins over everything: a trashed title whose upload
      // was processing / whose source is broken is still Trash —
      // otherwise counts.trash and the Trash list disagree.
      // Broken badge = the counts' all-sources-broken truth
      // (is_broken_title), not only "newest row is broken": a
      // newer unchecked placeholder over a broken link is still
      // Broken in Library, exactly as counts.broken counts it.
      // Broken badge = the counts' all-sources-broken truth
      // ONLY (is_broken_title). The old "newest source broken"
      // fallback labelled a FUTURE title Broken while its tab
      // was Upcoming, and a draft with a processing source
      // Broken while its tab was Draft — badge/list/counts
      // must be one truth.
      const effStatus = t.status === 'trash' ? 'trash'
        : t.processing_status === 'processing' ? 'processing'
        // A failed RE-upload over a still-playable published
        // title is Ready (the old source plays), not Failed.
        : effectiveStatus(t) === 'ready' ? 'ready'
        : t.processing_status === 'failed' ? 'failed'
        : t.is_broken_title && !t.has_source
            && t.status !== 'hidden' ? 'broken'
        : effectiveStatus(t);
      // Next broken check: schedule truth (last run + interval);
      // before the first scheduled run exists, this title's own
      // last check + interval (or now + interval) — never null
      // for a broken title, so Library always shows when.
      const brokenLastChecked = t.broken_last_checked_at
        || t.source_last_checked_at || null;
      const nextCheckAt = effStatus !== 'broken' ? null
        : brokenCheck.next
          || new Date((brokenLastChecked
              ? new Date(brokenLastChecked).getTime()
              : Date.now())
            + brokenCheck.interval_hours * 3600000).toISOString();
      return { ...titleAlias(t),
      // status = badge truth (ready/no-source/broken/upcoming/...);
      // db_status keeps the raw column. No source => never ready.
      status: effStatus, db_status: t.status, effective_status: effStatus,
      has_source: !!t.has_source, playable: effStatus === 'ready',
      coming_soon: effStatus === 'upcoming' || effStatus === 'no-source',
      sourceType: !t.has_source && t.source_status !== 'broken' ? null
        : t.source_kind === 'direct_upload' ? 'direct'
        : t.source_kind === 'remote_link' ? 'remote' : t.source_kind,
      source: t.provider_name || (t.source_kind === 'embed' ? 'Embed'
        : t.source_kind === 'direct_upload' ? 'Direct'
        : t.source_kind === 'remote_link' ? 'Remote link' : null),
      sourceUrl: t.has_source || effStatus === 'broken'
        ? t.source_url : null,
      // Badge reads sourceStatus first: only claim broken when the
      // effective status is broken (an older playable source = ready).
      // Placement truth, not raw newest-source truth: a
      // future title whose saved source is broken is Upcoming
      // (source_status_raw keeps the raw row state).
      sourceStatus: effStatus === 'trash' ? 'trash'
        : effStatus === 'broken' ? 'broken'
        : t.has_source ? 'ready'
        : t.source_status === 'broken' ? null : t.source_status,
      trashed_at: t.trashed_at || null,
      deleted_at: t.trashed_at || null,
      restore_deadline: t.trashed_at
        ? new Date(new Date(t.trashed_at).getTime()
            + 30 * 86400000).toISOString() : null,
      source_status_raw: t.source_status,
      brokenReason: effStatus === 'broken'
        ? (t.broken_source_reason || t.source_broken_reason
          || 'Source check failed') : null,
      broken_reason: effStatus === 'broken'
        ? (t.broken_source_reason || t.source_broken_reason
          || 'Source check failed') : null,
      // Accurate broken times: last check = the broken source's
      // own stamp; broken_since only when that column exists in
      // the DB (null until a migration adds it — never invented).
      broken_since: effStatus === 'broken'
        ? (t.broken_since || null) : null,
      brokenSince: effStatus === 'broken'
        ? (t.broken_since || null) : null,
      lastChecked: effStatus === 'broken' ? brokenLastChecked
        : (t.source_last_checked_at || null),
      last_checked_at: effStatus === 'broken' ? brokenLastChecked
        : (t.source_last_checked_at || null),
      nextCheck: nextCheckAt,
      next_check_at: nextCheckAt,
      broken_check_overdue: effStatus === 'broken'
        && !!nextCheckAt && new Date(nextCheckAt) < new Date(),
      quality: t.source_quality, missingEpisodes: !!t.missing_episodes,
      ...processingShape(t),
      // v1.0.24 processing detail: worker, stage_label,
      // progress, last_upload_at, import_kind (+ camelCase).
      ...processingDetail(t, effStatus),
      // Pollable upload stage for the Processing phase line.
      // Paused keeps processing_status 'processing' (Processing
      // tab) but its stage reads 'paused', never 'pending'.
      stage: t.processing_status === 'ready' ? 'ready'
        : t.processing_status === 'failed' ? 'failed'
          : t.processing_status === 'processing'
            ? (t.processing_step === 'paused' ? 'paused'
              : stageForStep(t.processing_step)) : null,
      processing_stage: t.processing_status === 'ready' ? 'ready'
        : t.processing_status === 'failed' ? 'failed'
          : t.processing_status === 'processing'
            ? (t.processing_step === 'paused' ? 'paused'
              : stageForStep(t.processing_step)) : null,
      upload_id: t.upload_id || null,
      // Auto-retry truth for the Processing timeline: attempt 1
      // = first run, 2-4 = auto-retries 1-3 (max 3, then Failed).
      attempt: t.job_attempt ?? null,
      processingStatus: t.processing_status || null,
      processingProgress: t.processing_progress ?? null,
      processingNote: t.processing_note || null,
      // Series episode truth: ready/total (+ coming soon), so
      // Library shows "3/10 ready" instead of a bare total.
      episodes: t.episode_count || null,
      episodes_total: t.episode_count || 0,
      episodes_ready: t.episodes_ready_count || 0,
      episodes_coming_soon: t.episodes_coming_soon_count || 0,
      episode_total: t.episode_count || 0,
      episode_ready: t.episodes_ready_count || 0,
      episode_counts: { ready: t.episodes_ready_count || 0,
        total: t.episode_count || 0,
        coming_soon: t.episodes_coming_soon_count || 0 } }; }),
    total, page, tab, include_trash: includeTrash,
    per_page: per, counts,
    // Same views-count truth as Dashboard Total plays.
    total_plays: counts.total_plays, totalPlays: counts.total_plays,
    brokenCheck, broken_check: brokenCheck });
}));

const cleanRating = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 10
    ? Math.round(n * 10) / 10 : null;
};
// IMDb rating auto (owner v1.0.18): TMDB carries no IMDb
// score, so a save with an IMDb id but no IMDb rating fills
// it from a Ready OMDb instance. No OMDb key / no score =
// honestly null, and a failed lookup never blocks the save.
async function enrichImdbRating(body) {
  if (body.imdb_rating != null || !body.imdb_id) return body;
  try {
    const { providerInstance } =
      require('../../services/media/providerInstances');
    const inst = await providerInstance('omdb').catch(() => null);
    if (!inst?.apiKey || inst.status === 'failed') return body;
    const { omdbUrl } = require('../../services/media/providerCheck');
    const r = await fetch(omdbUrl({ base_url: inst.baseUrl },
      { apikey: inst.apiKey, i: body.imdb_id, r: 'json' }),
      { signal: AbortSignal.timeout(8000) });
    const data = await r.json().catch(() => null);
    const rating = cleanRating(data?.imdbRating);
    if (rating != null) body.imdb_rating = rating;
  } catch { /* rating stays null */ }
  return body;
}

// Add Content (camelCase) + plain snake_case -> titles columns.
function normalizeTitleBody(b) {
  // Animation two types from TMDB media type + genre (id 16 /
  // "Animation") + episodes — one derivation for every shape
  // (services/catalog/titleType). Explicit animation_* wins.
  const num = (v) => (v === '' || v == null ? null : Number(v));
  // Series runtime: TMDB episode_run_time is often empty now —
  // last/next episode runtime and the form's own fields count.
  const runtime = b.runtime_min ?? num(b.runtime)
    ?? num(b.episodeRuntime) ?? num(b.episode_run_time)
    ?? (Array.isArray(b.episode_run_time)
      ? num(b.episode_run_time[0]) : null)
    ?? num(b.last_episode_to_air?.runtime)
    ?? num(b.next_episode_to_air?.runtime) ?? null;
  const rawRelease = b.release_date ?? b.releaseDate
    ?? b.first_air_date ?? b.firstAirDate
    ?? (/^\d{4}$/.test(String(b.year || ''))
      ? `${b.year}-01-01` : null);
  // DB rows carry Date objects (autosave merge) — ISO day only.
  const releaseDate = rawRelease instanceof Date
    ? rawRelease.toISOString().slice(0, 10) : rawRelease;
  const normType = deriveTitleType(b);
  const out = { ...b,
    type: normType,
    tmdb_media_type: tmdbMediaTypeOf(normType),
    is_animation: isAnimationType(normType),
    ...(b.publish !== undefined
      ? { publish_on_ready: b.publish === true } : {}),
    ...(b.draft_key || b.draftKey
      ? { draft_key: b.draft_key || b.draftKey } : {}),
    original_title: b.original_title ?? b.originalTitle ?? null,
    release_date: releaseDate || null,
    runtime_min: runtime && runtime > 0 ? Math.round(runtime) : null,
    // Any certification (PG-13/TV-MA/U/A 16+/15...) folds to
    // the 7+/13+/16+/18+ contract instead of being dropped.
    age_rating: meta.normalizeAgeRating(
      b.age_rating ?? b.ageRating ?? b.age ?? b.certification
      ?? b.rated, { adult: !!b.adult }),
    // Country auto-map: IT -> Italy, USA -> United States, any
    // ISO code/name; industry Other for the rest (metadata).
    country: meta.normalizeCountry(
      b.country ?? b.countryName ?? b.production_country
      ?? (Array.isArray(b.production_countries)
        ? (b.production_countries[0]?.name
          || b.production_countries[0]?.iso_3166_1) : null)
      ?? (Array.isArray(b.origin_country)
        ? b.origin_country[0] : null)),
    original_language: meta.normalizeLanguage(
      b.original_language ?? b.originalLanguage) || null,
    languages: meta.normalizeLanguages(
      b.languages ?? (b.language ? [b.language]
        : (b.originalLanguage || b.original_language)
          ? [b.originalLanguage || b.original_language] : [])),
    download_mode: ['off', 'auto', 'manual']
      .includes(String(b.download_mode || b.downloadMode || '')
        .toLowerCase())
      ? String(b.download_mode || b.downloadMode).toLowerCase()
      : undefined,
    download_qualities: Array.isArray(
      b.downloadQualities ?? b.download_qualities)
      ? (b.downloadQualities ?? b.download_qualities)
          .map((x) => normalizeQuality(x)).filter(Boolean)
      : undefined,
    manual_rows: Array.isArray(b.manualRows ?? b.manual_rows)
      ? (b.manualRows ?? b.manual_rows).slice(0, 100) : undefined,
    ...(b.downloadMode || b.download_mode
      ? { download_enabled:
          String(b.downloadMode || b.download_mode).toLowerCase()
            !== 'off' } : {}),
    genres: meta.normalizeGenres(b.genres ?? []),
    dub_languages: meta.normalizeLanguages(
      b.dub_languages ?? b.dubLanguages ?? b.dub ?? []),
    special_categories: b.special_categories ?? b.special ?? [],
    ott_platforms: meta.normalizeOtt(
      b.ott_platforms ?? b.ott ?? b.providers ?? []),
    bangla_aliases: b.bangla_aliases ?? b.aliases ?? null,
    cast_members: b.cast_members ?? b.cast ?? [],
    screenshots: b.screenshots ?? b.shots ?? [],
    poster_url: b.poster_url ?? b.poster ?? null,
    banner_url: b.banner_url ?? b.banner ?? null,
    trailer_url: b.trailer_url ?? b.trailer ?? null,
    tmdb_id: b.tmdb_id ?? num(b.tmdbId),
    imdb_id: b.imdb_id ?? (b.imdbId || null),
    // Ratings: real positive scores only, one decimal.
    // A generic Discover `rating` maps by its source
    // (OMDb rating = IMDb, TMDB rating = TMDB).
    tmdb_rating: cleanRating(b.tmdb_rating ?? b.tmdbRating
      ?? (b.source !== 'omdb' ? b.rating : null)),
    imdb_rating: cleanRating(b.imdb_rating ?? b.imdbRating
      ?? (b.source === 'omdb' ? b.rating : null)),
    ...(b.part !== undefined ? { part: b.part === '' || b.part == null
      ? null : (parseInt(b.part, 10) || null) } : {}),
    skip_intro_start_sec: num(b.skip?.introStart),
    skip_intro_end_sec: num(b.skip?.introEnd),
    recap_end_sec: num(b.skip?.recapEnd) };
  if (b.publish !== undefined && !b.status)
    out.status = b.publish ? 'published' : 'draft';
  return out;
}
async function titleByRef(b) {
  if (isUuid(b.id)) {
    const r = await q('SELECT * FROM titles WHERE id=$1', [b.id]);
    if (r.rows[0]) return r.rows[0];
  }
  const tmdb = Number(b.tmdbId ?? b.tmdb_id);
  if (Number.isInteger(tmdb) && tmdb > 0) {
    const r = await q('SELECT * FROM titles WHERE tmdb_id=$1', [tmdb]);
    if (r.rows[0]) return r.rows[0];
  }
  if (b.sxId || b.sx_id) {
    const r = await q('SELECT * FROM titles WHERE sx_id=$1', [b.sxId || b.sx_id]);
    if (r.rows[0]) return r.rows[0];
  }
  return null;
}

// ---- Watch source preparation: never silently drop a source ----
// Accepts every shape the admin form sends (source.link / link / url /
// sourceUrl, provider by name or id). Embed template placeholders are
// filled here too, and a provider with a template but no pasted link
// generates the link — so Publish always persists a usable source or
// reports exactly why it could not (warning), never a silent drop.
async function lookupProvider(b) {
  const src = (b.source && typeof b.source === 'object')
    ? b.source : {};
  const ref = b.provider ?? b.providerId ?? b.provider_id
    ?? src.provider ?? src.providerId ?? src.provider_id;
  if (!ref) return null;
  const r = isUuid(ref)
    ? await q('SELECT * FROM media_providers WHERE id=$1', [ref])
    : await q('SELECT * FROM media_providers WHERE name=$1 LIMIT 1', [String(ref)]);
  return r.rows[0] || null;
}
async function prepareSource(b, body) {
  const src = (b.source && typeof b.source === 'object')
    ? b.source : {};
  const rawLink = (typeof b.source === 'string' ? b.source
      : src.link || src.url || src.sourceUrl || src.source_url
        || src.embedUrl)
    || b.link || b.url || b.sourceUrl || b.source_url
    || b.embedUrl || b.embed_url || '';
  // Every spelling the edit form has sent for the source kind.
  const TYPE_ALIASES = { embed: 'embed', iframe: 'embed',
    provider: 'embed', direct: 'direct',
    direct_upload: 'direct', upload: 'direct', file: 'direct',
    remote: 'remote', remote_link: 'remote', link: 'remote',
    hls: 'remote', m3u8: 'remote', mp4: 'remote',
    bunny: 'remote', r2: 'remote', oracle: 'remote',
    none: 'none', '': '' };
  let sourceType = TYPE_ALIASES[String(
    b.sourceType || b.source_type || src.type || src.kind
    || b.kind || '').toLowerCase()] ?? 'embed';
  if (!sourceType && rawLink)
    sourceType = /\.(m3u8|mp4|mkv|webm)(\?|$)/i.test(rawLink) ? 'remote' : 'embed';
  if (!sourceType || sourceType === 'none')
    return { link: null, sourceType: sourceType || 'none', warning: null };
  const provider = await lookupProvider(b);
  const isSeries = /series/.test(body.type || '');
  const firstEp = Array.isArray(b.episodes) ? b.episodes[0] : null;
  const fill = { tmdbId: body.tmdb_id ?? b.tmdbId, imdbId: body.imdb_id ?? b.imdbId,
    season: b.season ?? b.source?.season ?? firstEp?.season ?? (isSeries ? 1 : undefined),
    episode: b.episode ?? b.source?.episode ?? firstEp?.episode ?? (isSeries ? 1 : undefined) };
  let link = rawLink ? fillEmbedTemplate(String(rawLink).trim(), fill) : '';
  if (!link && provider && sourceType === 'embed') {
    const template = providerTemplate(provider, isSeries);
    if (template) link = fillEmbedTemplate(template, fill);
  }
  const kindMap = { embed: 'embed', direct: 'direct_upload',
    remote: 'remote_link' };
  const dest = String(src.dest || src.destination || src.storage
    || b.dest || b.destination || b.storage || '').toLowerCase();
  const base = { sourceType, kind: kindMap[sourceType] || 'embed',
    providerId: provider?.id || null, providerName: provider?.name || null,
    storage: dest === 'bunny' ? 'bunny'
      : ['r2', 'oracle', 'r2_oracle'].includes(dest)
        ? 'r2_oracle' : null };
  if (!link && sourceType === 'direct' && base.storage)
    return { ...base, link: null, directFile: {
      fileName: capStr(src.fileName || src.file_name || rawLink, 255),
      fileSize: Number(src.fileSize || src.file_size) || null },
      warning: null };
  if (!link) return { ...base, link: null,
    warning: provider && sourceType === 'embed'
      ? `Provider "${provider.name}" has no embed template and no link was pasted — no watch source saved`
      : 'No watch source link was sent — no watch source saved' };
  const unresolved = unresolvedPlaceholders(link);
  if (unresolved.length) return { ...base, link: null,
    warning: `Watch source link still has unfilled placeholder(s) ${unresolved.join(', ')} — source not saved; add the TMDB/IMDb ID or paste the full link` };
  if (!isHttpUrl(link)) {
    if (sourceType === 'direct' && base.storage)
      return { ...base, link: null, directFile: {
        fileName: capStr(src.fileName || src.file_name || link, 255),
        fileSize: Number(src.fileSize || src.file_size) || null },
        warning: null };
    return { ...base, link: null,
      warning: 'Watch source link must be an http(s) link — source not saved' };
  }
  // Embed allowlist (server-side, exact host): an embed link may
  // only iframe a configured Embed provider's exact hostname
  // (https, public, never a StreamX host). Rejected here means
  // no source row is saved and the owner sees exactly why.
  if (sourceType === 'embed') {
    const embed = validateEmbedUrl(link,
      await loadEmbedAllowlist());
    if (!embed.ok)
      return { ...base, link: null, embed,
        warning: embed.reason };
    return { ...base, link, embed, warning: null };
  }
  return { ...base, link, warning: null };
}
// Publish truth: published only with a playable source. Without one
// the title honestly becomes Upcoming (future release) or Draft.
async function reconcilePublish(row, intended) {
  // ONE query for fresh row + playable truth (was 3 sequential
  // round trips on every publish).
  const fresh = (await q(
    `SELECT titles.*, ${playableSql('titles')} AS has_source
     FROM titles WHERE id=$1`, [row.id])).rows[0] || row;
  const has = !!fresh.has_source;
  if (fresh.processing_status === 'processing'
      || fresh.processing_status === 'failed') {
    // Publish pressed during Processing = intent only: the
    // title auto-publishes the moment processing completes.
    // Publish withdrawn (draft) = Ready lands in Draft.
    let intent = typeof fresh.publish_on_ready === 'boolean'
      ? fresh.publish_on_ready : null;
    if (intended === 'published' || intended === 'draft')
      intent = await setPublishIntent(fresh.id,
        intended === 'published');
    return { row: { ...fresh, publish_on_ready: intent },
      has_source: has, demoted: false, publish_on_ready: intent,
      status_note: fresh.processing_status === 'processing'
        ? (intent
          ? 'Processing — will auto-publish when processing completes'
          : 'Processing — will stay Draft when processing completes (publish was not pressed)')
        : fresh.processing_note || null };
  }
  if (intended !== 'published')
    return { row: fresh, has_source: has, demoted: false };
  const final = has ? 'published'
    : isFutureDate(fresh.release_date) ? 'upcoming' : 'draft';
  const wasPublished = fresh.status === 'published'
    && !!fresh.published_at;
  const { rows } = await q(
    `UPDATE titles SET status=$1,
       published_at=CASE WHEN $1='published'
         THEN COALESCE(published_at, now()) ELSE NULL END
     WHERE id=$2 RETURNING *`, [final, row.id]);
  let autoPost = null, publishFx = null;
  const errors = [];
  if (final === 'published' && !wasPublished) {
    publishFx = await require('../../services/catalog/publish')
      .onTitlePublished(rows[0])
      .catch((err) => {
        errors.push(`Publish side effects failed: ${err.message}`);
        return null;
      });
    autoPost = publishFx?.auto_post || null;
    if (publishFx?.errors?.length) errors.push(...publishFx.errors);
  }
  return { row: rows[0], has_source: has, auto_post: autoPost,
    publish: publishFx, errors,
    demoted: final !== 'published',
    status_note: final === 'published'
      ? (isFutureDate(fresh.release_date)
          ? 'Saved with source \u2014 Upcoming (Coming Soon) until release day; the source is not public before then'
          : null)
      : final === 'upcoming'
        ? 'No watch source yet — saved as Upcoming (Coming Soon), not Ready'
        : 'No watch source yet — saved as Draft / No source, not Ready' };
}
// Episode status truth after ANY source save: an aired episode
// with a playable source (its own, or a title-level source
// covering the series) is Ready; an unaired episode is Coming
// Soon; a Ready episode whose source is gone falls back to
// no_source. Processing episodes keep their status. Without
// this, adding a watch source left episodes (and the series)
// labelled Coming Soon from before the source existed.
async function syncEpisodeStatuses(titleId) {
  await q(
    `UPDATE episodes e SET status=CASE
       WHEN e.air_date IS NOT NULL
         AND e.air_date > (now() AT TIME ZONE 'Asia/Dhaka')::date
         THEN 'upcoming'
       WHEN EXISTS (SELECT 1 FROM sources s
         WHERE s.title_id=e.title_id
           AND (s.episode_id=e.id OR s.episode_id IS NULL)
           AND s.url IS NOT NULL AND btrim(s.url) <> ''
           AND s.status IN ('ready','unchecked'))
         THEN 'ready'
       WHEN e.status='ready' THEN 'no_source'
       ELSE e.status END
     WHERE e.title_id=$1`, [titleId]).catch(() => {});
}
// After a watch source is saved for an existing title: a title
// that was public as Upcoming/Coming Soon and now has a
// playable source (release day reached) goes live by itself —
// the owner added the source, no second Publish press may be
// needed. Draft/hidden/trash are never auto-published, and a
// future release stays Upcoming with the source held back.
async function afterSourceSave(title, opts = {}) {
  await syncEpisodeStatuses(title.id);
  const fresh = (await q(
    `SELECT titles.*, ${playableSql('titles')} AS has_source,
       EXISTS (SELECT 1 FROM sources s WHERE s.title_id=titles.id
         AND s.status='processing') AS has_processing_source
     FROM titles WHERE id=$1`, [title.id])).rows[0] || title;
  // A processing source is not a missing source: never demote a
  // published/coming-soon title to Draft while its upload runs.
  if (!fresh.has_source && fresh.has_processing_source)
    return { row: fresh, has_source: false,
      status_note: 'Source is Processing — the title goes live when processing finishes' };
  if (fresh.status === 'published'
      || (fresh.status === 'upcoming' && fresh.has_source
        && !isFutureDate(fresh.release_date)))
    return reconcilePublish(fresh, 'published');
  // Library Replace source (owner preview-2): a working embed/
  // direct link saved there goes Ready directly — Draft means
  // "content, no watch source", so a draft that just got a
  // playable source leaves Draft at once (future date stays
  // Upcoming via reconcile). Add Content save-source does NOT
  // pass this: an explicit Save Draft there stays Draft.
  if (opts.publishDraft && fresh.status === 'draft'
      && fresh.has_source)
    return reconcilePublish(fresh, 'published');
  return { row: fresh, has_source: !!fresh.has_source,
    status_note: fresh.status === 'upcoming' && fresh.has_source
      ? 'Saved with source \u2014 Upcoming (Coming Soon) until release day; the source is not public before then'
      : null };
}
function submitItem(row, prep, rec) {
  const eff = row.processing_status === 'processing' ? 'processing'
    : row.processing_status === 'failed' ? 'failed'
    : effectiveStatus({ ...row, has_source: rec.has_source });
  return { item: { ...titleAlias(row), has_source: rec.has_source,
      playable: eff === 'ready', effective_status: eff,
      ...processingShape(row),
      source_saved: !!(prep && prep.link) },
    ...(prep?.bunny_upload ? { bunny_upload: prep.bunny_upload } : {}),
    ...(prep?.upload ? { upload: prep.upload } : {}),
    ...(prep?.downloads ? { downloads: prep.downloads } : {}),
    ...(prep?.auto_attach ? { auto_attach: prep.auto_attach } : {}),
    publish_on_ready: rec.publish_on_ready
      ?? (typeof row.publish_on_ready === 'boolean'
        ? row.publish_on_ready : null),
    ...(prep?.row_assignment
      ? { row_assignment: prep.row_assignment } : {}),
    // Embed allowlist truth for the save that just ran (host +
    // whether exact-host enforcement is configured yet).
    ...(prep?.embed ? { embed: prep.embed } : {}),
    ...(prep?.source_check ? { source_check: prep.source_check } : {}),
    ...(rec.auto_post ? { auto_post: rec.auto_post } : {}),
    ...(rec.publish ? { publish: rec.publish,
      new_row: rec.publish.new_row,
      requests_fulfilled: rec.publish.requests_fulfilled } : {}),
    warning: (prep && prep.warning) || rec.status_note || null,
    status_note: rec.status_note || null,
    warnings: [...(prep?.warnings || []),
      ...(prep?.warning ? [prep.warning] : []),
      ...(rec.errors || []),
      ...(rec.status_note ? [rec.status_note] : [])],
    errors: rec.errors || [],
    status_note: rec.status_note || null,
    ...(prep?.bunny_upload || prep?.upload
      ? { rights_note: RIGHTS_NOTE } : {}) };
}


// Broken-source check truth lives in services/media/brokenCheck
// (fast, HEAD->GET fallback, timeout/5xx = unknown, processing
// sources never probed, automatic when the schedule is due).

// Probe a source link: real HEAD, container from extension / content-type.
router.post('/v1/admin/titles/probe', requireDb, wrap(async (req, res) => {
  const link = String((req.body || {}).link || '');
  if (!isPublicHttpUrl(link))
    return bad(res, 'A valid public http(s) link is required');
  const ext = (link.split('?')[0].match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase();
  let reachable = false, status = null, contentType = null;
  try {
    const r = await fetch(link, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
    status = r.status; reachable = r.ok || r.status === 405;
    contentType = r.headers.get('content-type');
  } catch { reachable = false; }
  const container = ext === 'm3u8' ? 'HLS' : ext ? ext.toUpperCase()
    : contentType?.includes('mpegurl') ? 'HLS' : 'Unknown container';
  res.json({ ok: true, connected: true, reachable, status, container,
    note: reachable ? null : 'Link did not answer a HEAD request' });
}));

router.post('/v1/admin/titles', requireDb, wrap(async (req, res) => {
  const b = req.body || {};

  // ---- Library / Add Content action dispatch ----
  if (b.action) {
    if (b.action === 'check-now') {
      const schedule = {};
      if (['hourly', 'daily', 'weekly'].includes(
          String(b.repeat || '').toLowerCase()))
        schedule.repeat = String(b.repeat).toLowerCase();
      if (b.auto_check !== undefined)
        schedule.auto_check = b.auto_check === true;
      await mergeSetting('broken_check', schedule,
        { repeat: 'daily', auto_check: true });
      const { broken, okCount, unknown, checked, setting } =
        await runBrokenCheckBatch(50);
      await audit(req, 'content', 'Broken-source check run', `${okCount} ok, ${broken} broken`);
      return res.json({ ok: true, connected: true, checked,
        okCount, broken, unknown,
        brokenCheck: brokenCheckInfo(setting) });
    }
    if (b.action === 'delete-source-r2') {
      // Real R2 object delete for this title's R2 sources, then
      // the source rows. R2 not Ready = honest 501, nothing gone.
      const title = await titleByRef(b);
      if (!title)
        return res.status(409).json({ error: 'Title is not in the library yet — save the title first' });
      const { providerInstance } =
        require('../../services/media/providerInstances');
      const inst = await providerInstance('r2').catch(() => null);
      if (!inst || inst.status !== 'ready')
        return res.status(501).json({
          error: 'R2 is not connected/Ready — connect R2 in API Keys first; nothing was deleted',
          code: 'not_connected' });
      const srcs = (await q(
        `SELECT id,url FROM sources WHERE title_id=$1
           AND storage='r2_oracle'`, [title.id])).rows;
      if (!srcs.length)
        return res.json({ ok: true, connected: true, deleted: 0,
          note: 'This title has no R2 source to delete' });
      const { deleteR2Object } =
        require('../../services/media/r2Backup');
      const results = [];
      for (const s of srcs) {
        const out = await deleteR2Object(inst.fields, s.url);
        results.push({ source_id: s.id, ...out });
        if (out.deleted)
          await q('DELETE FROM sources WHERE id=$1', [s.id]);
      }
      await audit(req, 'content', 'R2 source deleted',
        `${title.title}: ${results.filter((x) => x.deleted).length}/${srcs.length}`);
      return res.json({ ok: results.every((x) => x.deleted),
        connected: true,
        deleted: results.filter((x) => x.deleted).length,
        results });
    }

    if (b.action === 'draft-autosave' || b.action === 'autosave')
      return handleDraftAutosave(req, res);
    // Trash bulk (owner preview-2 Library): select + Delete
    // selected, and one-click Empty All Trash. Only rows that
    // are actually in Trash are ever deleted — a stray id of a
    // live title in the list deletes nothing.
    if (b.action === 'empty-trash' || b.action === 'delete-selected') {
      let rows;
      if (b.action === 'empty-trash') {
        ({ rows } = await q(
          "DELETE FROM titles WHERE status='trash' RETURNING title"));
      } else {
        const ids = [...new Set((Array.isArray(b.ids) ? b.ids : [])
          .filter((v) => isUuid(v)))].slice(0, 500);
        if (!ids.length)
          return bad(res, 'No titles selected');
        ({ rows } = await q(
          `DELETE FROM titles WHERE status='trash'
             AND id = ANY($1::uuid[]) RETURNING title`, [ids]));
      }
      await audit(req, 'content',
        b.action === 'empty-trash' ? 'Trash emptied'
          : 'Selected trash titles deleted forever',
        `${rows.length} title(s)`);
      invalidateDiscover();
      return res.json({ ok: true, connected: true,
        deleted: rows.length, counts: await catalogCounts() });
    }
    const title = await titleByRef(b);
    if (!title)
      return res.status(409).json({ error: 'Title is not in the library yet — submit/save the title first, then save its source/tracks' });

    if (['process-first', 'pause', 'cancel', 'retry'].includes(b.action)) {
      // Processing actions must DO the real thing (v1.0.30):
      //  retry/process-first on a failed/cancelled/paused job
      //    re-runs the actual upload — Bunny re-fetch, or the
      //    Oracle job re-queued for the worker to claim. When
      //    nothing can re-run (direct file gone, no upload
      //    record) it honestly refuses and the title stays
      //    Failed — never a fake Processing nothing drives.
      //  pause only where a worker can really pause (queued
      //    Oracle job). Bunny fetching/encoding cannot pause.
      //  cancel lands Failed (+ upload/source truth), and a
      //    late Bunny/worker finish cannot resurrect it.
      //  Trash titles reject every processing action.
      if (title.status === 'trash')
        return res.status(409).json({ ok: false,
          code: 'in_trash',
          error: 'This title is in Trash — restore it first, then use processing actions' });
      let job = (await q(
        `SELECT * FROM processing_jobs WHERE title_id=$1
         ORDER BY created_at DESC LIMIT 1`, [title.id])).rows[0];
      const upload = job?.upload_id
        ? (await q('SELECT * FROM uploads WHERE id=$1',
            [job.upload_id])).rows[0]
        : (await q(`SELECT * FROM uploads WHERE title_id=$1
             ORDER BY created_at DESC LIMIT 1`,
            [title.id])).rows[0];
      const isBunny = upload?.provider === 'bunny'
        || upload?.destination === 'bunny'
        || job?.provider === 'bunny';
      const active = job && ['fetching', 'downloading',
        'processing', 'encoding', 'uploading', 'audio_import']
        .includes(job.step);
      const reply = async (note) => {
        const fresh = (await q('SELECT * FROM titles WHERE id=$1',
          [title.id])).rows[0];
        const freshJob = (await q(
          `SELECT * FROM processing_jobs WHERE title_id=$1
           ORDER BY created_at DESC LIMIT 1`,
          [title.id])).rows[0] || job;
        await audit(req, 'content', `Processing ${b.action}`,
          title.title);
        return res.json({ ok: true, connected: true,
          job: freshJob,
          stage: freshJob?.step === 'paused' ? 'paused'
            : stageForStep(freshJob?.step),
          note: note || fresh.processing_note || null,
          processing: processingShape(fresh),
          item: { ...titleAlias(fresh), db_status: fresh.status,
            status: fresh.processing_status === 'failed'
              ? 'failed' : fresh.processing_status === 'processing'
              ? 'processing' : fresh.status,
            ...processingShape(fresh) },
          counts: await catalogCounts().catch(() => null) });
      };
      const setTitleProcessing = (note, reset = true) => q(
        `UPDATE titles SET
           status=CASE WHEN status='hidden' THEN status
             ELSE 'processing' END,
           processing_status='processing',
           processing_progress=CASE WHEN $2 THEN 0
             ELSE processing_progress END,
           processing_note=$3, processing_updated_at=now()
         WHERE id=$1`, [title.id, reset, note]);

      if (b.action === 'pause') {
        if (!job)
          return bad(res, 'No processing job for this title — nothing to pause');
        if (job.step === 'paused')
          return bad(res, 'Processing is already paused');
        if (['done', 'failed', 'cancelled'].includes(job.step))
          return bad(res, `Job is already ${job.step} — nothing to pause`);
        if (isBunny)
          return res.status(409).json({ ok: false,
            code: 'cannot_pause',
            error: 'Bunny Stream is already fetching/encoding this file and cannot be paused — let it finish, or Cancel it' });
        if (active)
          return res.status(409).json({ ok: false,
            code: 'cannot_pause',
            error: 'The Oracle worker is already working on this file and cannot pause mid-way — Cancel it, or let it finish' });
        job = (await q(
          `UPDATE processing_jobs SET step='paused' WHERE id=$1
           RETURNING *`, [job.id])).rows[0];
        await setTitleProcessing('Processing paused by admin', false);
        return reply('Processing paused — Resume re-queues it for the Oracle worker');
      }

      if (b.action === 'cancel') {
        if (!job)
          return bad(res, 'No processing job for this title — nothing to cancel');
        if (job.step === 'done')
          return bad(res, 'Job is already done — nothing to cancel');
        if (job.step === 'cancelled')
          return bad(res, 'Processing is already cancelled');
        if (job.step === 'failed')
          return bad(res, 'Job already failed — Retry it from Failed');
        job = (await q(
          `UPDATE processing_jobs SET step='cancelled',
             error='Processing cancelled by admin'
           WHERE id=$1 RETURNING *`, [job.id])).rows[0];
        if (upload)
          await q(`UPDATE uploads SET status='failed',
                     error='Processing cancelled by admin'
                   WHERE id=$1`, [upload.id]).catch(() => {});
        await q(`UPDATE sources SET status='broken',
                   broken_reason='Processing cancelled by admin',
                   last_checked_at=now()
                 WHERE title_id=$1 AND status='processing'`,
          [title.id]).catch(() => {});
        await q(`UPDATE titles SET
                   status=CASE WHEN status='processing'
                     THEN 'draft' ELSE status END,
                   processing_status='failed',
                   processing_note='Processing cancelled by admin',
                   processing_updated_at=now()
                 WHERE id=$1`, [title.id]);
        return reply('Processing cancelled — moved to Failed');
      }

      // retry / process-first
      if (job && active && b.action === 'retry')
        return bad(res, `Job is ${job.step} — nothing to retry`);
      if (job && job.step === 'done')
        return bad(res, 'Job is already done — nothing to retry');
      if (job && active && b.action === 'process-first') {
        job = (await q(
          `UPDATE processing_jobs SET emergency=true,
             queue_position=-1 WHERE id=$1 RETURNING *`,
          [job.id])).rows[0];
        return reply('Already processing — marked first in queue');
      }
      if (job && job.step === 'queued'
          && b.action === 'process-first') {
        job = (await q(
          `UPDATE processing_jobs SET emergency=true,
             queue_position=-1 WHERE id=$1 RETURNING *`,
          [job.id])).rows[0];
        await setTitleProcessing(
          'Processing — first in queue for the Oracle worker', false);
        return reply('First in queue for the Oracle worker');
      }
      // Re-run for real: Bunny re-fetch or Oracle re-queue.
      if (isBunny && upload?.remote_url) {
        const { retryBunnyUpload } =
          require('../../services/media/bunnyUploads');
        const out = await retryBunnyUpload(upload, { attempt: 1 });
        if (!out.ok)
          return res.status(out.status || 502).json({
            ok: false, error: out.error,
            item: out.item || null });
        return reply('Retry started — Bunny Stream is fetching the file again');
      }
      if (upload?.remote_url
          && (upload.destination === 'r2_oracle'
            || upload.provider === 'r2_oracle' || !isBunny)) {
        await q(`UPDATE uploads SET status='pending',
                   stage='pending', progress_pct=0, error=NULL
                 WHERE id=$1`, [upload.id]).catch(() => {});
        if (job) {
          job = (await q(
            `UPDATE processing_jobs SET step='queued',
               emergency=CASE WHEN $2 THEN true ELSE emergency END,
               queue_position=CASE WHEN $2 THEN -1 ELSE queue_position END,
               attempt=CASE WHEN $3 THEN 1 ELSE attempt END,
               error=NULL, progress_pct=0,
               upload_id=COALESCE(upload_id,$4),
               provider=COALESCE(provider,'r2_oracle')
             WHERE id=$1 RETURNING *`,
            [job.id, b.action === 'process-first', true,
             upload.id])).rows[0];
        } else {
          job = (await q(
            `INSERT INTO processing_jobs
               (title_id,episode_id,upload_id,step,provider,
                emergency,queue_position,attempt)
             VALUES ($1,$2,$3,'queued','r2_oracle',$4,$5,1)
             RETURNING *`,
            [title.id, upload.episode_id, upload.id,
             b.action === 'process-first',
             b.action === 'process-first' ? -1 : 0])).rows[0];
        }
        // The watch source goes back to Processing truth.
        const updSrc = await q(
          `UPDATE sources SET status='processing',
             broken_reason=NULL
           WHERE title_id=$1 AND status='broken'
             AND storage='r2_oracle' RETURNING id`,
          [title.id]).catch(() => ({ rowCount: 0 }));
        if (!updSrc.rowCount)
          await q(`INSERT INTO sources
                     (title_id,episode_id,kind,url,storage,status)
                   VALUES ($1,$2,'direct_upload',$3,'r2_oracle',
                     'processing')`,
            [title.id, upload.episode_id, upload.remote_url])
            .catch(() => {});
        const oracle = await providerBestStatus('oracle')
          .catch(() => 'not_connected');
        const note = oracle === 'ready'
          ? 'Queued for the Oracle worker — download, encode, then upload to R2'
          : 'Queued for R2/Oracle — Oracle worker is not connected yet, so the download cannot start until it is connected (API Keys → Oracle Worker)';
        await setTitleProcessing(note);
        return reply(note);
      }
      // Nothing that can re-run: honest refusal, title unchanged.
      return res.status(409).json({ ok: false,
        code: 'nothing_to_retry',
        error: upload
          ? 'This upload was a direct file — there is no link to fetch again. Choose the file again in Add Content to upload it.'
          : 'Nothing to retry — no upload/link is recorded for this title. Add a watch source or upload again in Add Content.' });
    }
    if (b.action === 'recheck') {
      // Settled sources only: a processing source mid-upload
      // must never be flipped ready/broken by a probe.
      const srcs = await q(
        `SELECT id,url FROM sources WHERE title_id=$1
         AND url IS NOT NULL AND btrim(url) <> ''
         AND kind <> 'direct_upload'
         AND COALESCE(storage,'') <> 'bunny'
         AND status IN ('ready','unchecked','broken')`, [title.id]);
      const { broken, okCount, unknown } =
        await runSourceChecks(srcs.rows);
      await audit(req, 'content', 'Source rechecked', title.title);
      return res.json({ ok: true, connected: true, checked: srcs.rows.length,
        okCount, broken, unknown });
    }
    if (b.action === 'post-again') {
      // Real re-send to every connected public channel (force:
      // bypasses the already-sent guard). Honest per-channel
      // results; 501 only when no channel is connected at all.
      const { autoPostNewTitle, channelStatuses } =
        require('../../services/autopost/autoPost');
      const statuses = await channelStatuses();
      const connected = ['telegram', 'facebook', 'discord']
        .filter((c) => statuses[c].connected);
      if (!connected.length)
        return res.status(501).json({ error: 'No auto-post channel is connected yet — connect Telegram/Facebook/Discord in API Keys first',
          code: 'not_connected', channel_statuses: statuses });
      const results = await autoPostNewTitle(title, { force: true });
      await audit(req, 'content', 'Post again',
        `${title.title}: ${results.map((r) => `${r.channel}=${r.status}`).join(', ')}`);
      return res.json({ ok: results.some((r) => r.ok),
        connected: true, results,
        sent: results.filter((r) => r.ok).map((r) => r.channel),
        queued: results.filter((r) => r.ok).map((r) => r.channel) });
    }
    if (b.action === 'restore') {
      const stamp = await hasTrashedAtColumn() ? ',trashed_at=NULL' : '';
      const { rows } = await q(
        `UPDATE titles SET status='draft'${stamp}
         WHERE id=$1 AND status='trash' RETURNING *`, [title.id]);
      if (!rows[0]) return res.status(404).json({ error: 'Title not in Trash' });
      await audit(req, 'content', 'Title restored', title.title);
      invalidateDiscover();
      return res.json({ ok: true, connected: true,
        item: { ...titleAlias(rows[0]), status: rows[0].status,
          db_status: rows[0].status, deleted_at: null },
        counts: await catalogCounts() });
    }
    // Archive = hide (status 'hidden': off the public site,
    // kept in Library Draft, SX ID kept); Unarchive restores
    // published/draft by published_at. Old hide/unhide spellings
    // stay accepted for any older client.
    if (['hide', 'unhide', 'archive', 'unarchive'].includes(b.action)) {
      const archiving = b.action === 'hide' || b.action === 'archive';
      const next = archiving ? 'hidden'
        : title.published_at ? 'published' : 'draft';
      const { rows } = await q('UPDATE titles SET status=$1 WHERE id=$2 RETURNING *',
        [next, title.id]);
      // Unhide to published still needs a playable source to be Ready.
      const rec = next === 'published'
        ? await reconcilePublish(rows[0], 'published')
        : { row: rows[0], has_source: false, status_note: null };
      await audit(req, 'content', archiving ? 'Title archived' : 'Title unarchived', title.title);
      return res.json({ ok: true, connected: true,
        archived: archiving, hidden: archiving,
        item: { ...titleAlias(rec.row), db_status: rec.row.status },
        has_source: rec.has_source, status_note: rec.status_note,
        counts: await catalogCounts().catch(() => null) });
    }
    if (b.action === 'trash') {
      const stamp = await hasTrashedAtColumn() ? ',trashed_at=now()' : '';
      const { rows } = await q(
        `UPDATE titles SET status='trash'${stamp}
         WHERE id=$1 RETURNING *`, [title.id]);
      await audit(req, 'content', 'Title moved to Trash', title.title);
      invalidateDiscover();
      return res.json({ ok: true, connected: true, trashed: true,
        restore_within_days: 30,
        item: { ...titleAlias(rows[0]), status: 'trash',
          db_status: 'trash', deleted_at: rows[0].trashed_at },
        counts: await catalogCounts() });
    }
    if (b.action === 'delete-forever') {
      const { rows } = await q(
        "DELETE FROM titles WHERE id=$1 AND status='trash' RETURNING title", [title.id]);
      if (!rows[0])
        return res.status(404).json({ error: 'Title not in Trash — move it to Trash first' });
      await audit(req, 'content', 'Title deleted forever', title.title);
      invalidateDiscover();
      return res.json({ ok: true, connected: true,
        deleted_forever: true, counts: await catalogCounts() });
    }
    if (b.action === 'replace-source' || b.action === 'save-source') {
      const prep = await prepareSource(
        { ...b, sourceType: b.sourceType || 'embed' }, title);
      if (!prep.link)
        return res.status(400).json({ error: prep.warning
          || 'A usable source link or provider template is required',
          code: 'no_usable_source' });
      // A season/episode in the call means THIS EPISODE's
      // source (series fallback save): it must land in sources
      // with that episode_id, never as a title-level row, and a
      // replace must never rewrite another episode's source.
      // No season/episode = title-level source only.
      const seasonNo = parseInt(b.season, 10);
      const episodeNo = parseInt(b.episode, 10);
      let episodeId = isUuid(b.episode_id || b.episodeId)
        ? (b.episode_id || b.episodeId) : null;
      if (!episodeId && Number.isInteger(seasonNo)
          && Number.isInteger(episodeNo)
          && seasonNo >= 0 && seasonNo <= 1000
          && episodeNo >= 0 && episodeNo <= 100000) {
        episodeId = (await q(
          `INSERT INTO episodes (title_id,season,episode,status)
           VALUES ($1,$2,$3,'no_source')
           ON CONFLICT (title_id,season,episode)
           DO UPDATE SET title_id=EXCLUDED.title_id
           RETURNING id`, [title.id, seasonNo, episodeNo]))
          .rows[0]?.id || null;
      }
      if (episodeId) {
        const own = await q(
          'SELECT id FROM episodes WHERE id=$1 AND title_id=$2',
          [episodeId, title.id]);
        if (!own.rows[0])
          return bad(res, 'episode_id does not belong to this title');
      }
      let rows;
      if (b.action === 'replace-source') {
        ({ rows } = await q(
          `UPDATE sources SET url=$1,provider_id=$2,kind=$3,storage=$4,
             status='unchecked',broken_reason=NULL
           WHERE id=(SELECT id FROM sources WHERE title_id=$5
                     AND episode_id IS NOT DISTINCT FROM $6::uuid
                     ORDER BY created_at DESC LIMIT 1) RETURNING *`,
          [prep.link, prep.providerId, prep.kind, prep.storage,
           title.id, episodeId]));
      }
      if (!rows?.[0]) {
        const exists = await q(
          `SELECT * FROM sources WHERE title_id=$1 AND url=$2
             AND episode_id IS NOT DISTINCT FROM $3::uuid LIMIT 1`,
          [title.id, prep.link, episodeId]);
        if (exists.rows[0]) {
          ({ rows } = await q(
            `UPDATE sources SET provider_id=$1,kind=$2,storage=$3,
               status='unchecked',broken_reason=NULL
             WHERE id=$4 RETURNING *`,
            [prep.providerId, prep.kind, prep.storage, exists.rows[0].id]));
        } else {
          ({ rows } = await q(
            `INSERT INTO sources
               (title_id,episode_id,provider_id,kind,url,storage,status)
             VALUES ($1,$2,$3,$4,$5,$6,'unchecked') RETURNING *`,
            [title.id, episodeId, prep.providerId, prep.kind,
             prep.link, prep.storage]));
        }
      }
      // Add Content asks for the Ready/Broken truth at once:
      // check the link just saved before deciding live/Broken.
      let sourceCheck = null;
      if (b.check_source === true || b.check_embed === true) {
        const out = await runSourceChecks(
          [{ id: rows[0].id, url: prep.link }], 5000);
        sourceCheck = { checked: 1, ready: out.okCount,
          broken: out.broken, unknown: out.unknown,
          status: out.broken ? 'broken'
            : out.okCount ? 'ready' : 'unknown' };
        if (out.broken || out.okCount)
          rows[0] = { ...rows[0],
            status: out.broken ? 'broken' : 'ready' };
      }
      // Source added to a Coming Soon (upcoming) title makes it
      // live; episode status follows the source row. Library
      // Replace source on a Draft goes Ready directly.
      const rec = await afterSourceSave(title,
        { publishDraft: b.action === 'replace-source' });
      const eff = effectiveStatus(
        { ...rec.row, has_source: rec.has_source });
      await audit(req, 'content', `Source ${b.action}`, title.title);
      return res.json({ ok: true, connected: true, item: rows[0],
        source: rows[0], title_id: title.id, episode_id: episodeId,
        title_status: rec.row.status, effective_status: eff,
        playable: eff === 'ready', status_note: rec.status_note,
        has_source: rec.has_source, source_saved: true,
        ...(sourceCheck ? { source_check: sourceCheck } : {}),
        provider: prep.providerName
          ? { id: prep.providerId, name: prep.providerName } : null,
        kind: prep.kind, storage: prep.storage });
    }
    if (b.action === 'publish' || b.action === 'unpublish') {
      // Publish during Processing records intent only — Ready
      // auto-publishes. Unpublish during Processing withdraws
      // it — Ready stays Draft. Otherwise the normal truth:
      // publish needs a playable source (else Draft/Upcoming).
      if (title.processing_status === 'processing') {
        const intent = await setPublishIntent(title.id,
          b.action === 'publish');
        await audit(req, 'content',
          intent ? 'Publish on ready set' : 'Publish on ready withdrawn',
          title.title);
        return res.json({ ok: true, connected: true,
          item: { ...titleAlias(title), status: 'processing',
            publish_on_ready: intent, ...processingShape(title) },
          publish_on_ready: intent,
          status_note: intent
            ? 'Processing — will auto-publish when processing completes'
            : 'Processing — will stay Draft when processing completes' });
      }
      if (b.action === 'unpublish') {
        await setPublishIntent(title.id, false);
        const { rows } = await q(
          `UPDATE titles SET status=CASE
             WHEN status IN ('hidden','trash') THEN status
             ELSE 'draft' END, published_at=NULL
           WHERE id=$1 RETURNING *`, [title.id]);
        await audit(req, 'content', 'Title unpublished', title.title);
        invalidateDiscover();
        return res.json({ ok: true, connected: true,
          item: { ...titleAlias(rows[0]), publish_on_ready: false },
          publish_on_ready: false,
          status_note: 'Saved as Draft' });
      }
      const rec = await reconcilePublish(title, 'published');
      await audit(req, 'content', 'Title publish', title.title);
      invalidateDiscover();
      return res.json({ ok: true, connected: true,
        ...submitItem(rec.row, null, rec) });
    }
    if (b.action === 'bunny-remote-upload') {
      // Series: season/episode names the episode this upload
      // belongs to (Add Content target S·E), not title-level.
      let bunnyEpisodeId = b.episode_id || b.episodeId || null;
      const bSeason = parseInt(b.season, 10);
      const bEpisode = parseInt(b.episode, 10);
      if (!bunnyEpisodeId && Number.isInteger(bSeason)
          && Number.isInteger(bEpisode)
          && bSeason >= 0 && bSeason <= 1000
          && bEpisode >= 0 && bEpisode <= 100000)
        bunnyEpisodeId = (await q(
          `INSERT INTO episodes (title_id,season,episode,status)
           VALUES ($1,$2,$3,'no_source')
           ON CONFLICT (title_id,season,episode)
           DO UPDATE SET title_id=EXCLUDED.title_id RETURNING id`,
          [title.id, bSeason, bEpisode])).rows[0]?.id || null;
      // Licence tick is NOT mandatory (owner v1.0.23) — record
      // it when ticked, never block the upload for it.
      if (b.own_or_licensed === true || b.ownOrLicensed === true
          || b.rights_confirmed === true)
        await q('UPDATE titles SET own_or_licensed=true WHERE id=$1',
          [title.id]).catch(() => {});
      const out = await startBunnyRemoteUpload({ title,
        episodeId: bunnyEpisodeId,
        url: b.url || b.remote_url || b.remoteUrl || b.link,
        publish: b.publish !== undefined ? b.publish === true
          : b.status === 'published' ? true
            : b.status === 'draft' ? false : undefined,
        instanceId: b.instance_id || b.instanceId || null });
      await audit(req, 'content', 'Bunny remote upload',
        `${title.title}: ${out.ok ? out.item.bunny_video_id : out.error}`);
      if (!out.ok)
        return res.status(out.status || 502).json(
          { ok: false, error: out.error, item: out.item || null,
            rights_note: RIGHTS_NOTE });
      return res.status(202).json({ ok: true, connected: true,
        item: out.item, bunny_upload: out.item,
        processing: processingShape(out.title), rights_note: RIGHTS_NOTE });
    }
    if (b.action === 'save-episode-sources') {
      const out = await saveEpisodeSources(title, b);
      if (out.error)
        return res.status(out.status || 400).json(
          { error: out.error, code: out.code || 'save_episode_sources_failed' });
      await audit(req, 'content', 'Episode sources saved',
        `${title.title}: ${out.ready} ready, ${out.coming_soon} coming soon`);
      return res.json(out);
    }
    if (b.action === 'episode-auto-source' || b.action === 'auto-source') {
      const out = await autoEpisodeSources(title, b);
      if (out.error)
        return res.status(out.status || 400).json(
          { error: out.error, code: out.code || 'auto_source_failed' });
      await audit(req, 'content', 'Episode auto-source',
        `${title.title}: ${out.generated} generated, ${out.coming_soon} coming soon`);
      return res.json(out);
    }
    if (b.action === 'add-audio') {
      // Audio-track backend OFF for now (owner v1.0.30).
      return res.status(501).json({ ok: false, connected: true,
        code: 'audio_disabled',
        error: 'Audio track is off for now — it will be turned on later' });
    }
    if (b.action === 'add-subtitle') {
      if (!b.link || !isHttpUrl(b.link))
        return bad(res, 'An http(s) link is required');
      const kind = b.action === 'add-audio' ? 'audio' : 'subtitle';
      // OpenSubtitles add already saved this track (file id in
      // origin) and the popup then persists the same URL again —
      // dedupe by file id / URL instead of stacking duplicates.
      const fileIdRaw = b.fileId ?? b.file_id ?? null;
      const fileId = /^\d{1,20}$/.test(String(fileIdRaw ?? ''))
        ? String(fileIdRaw) : null;
      const origin = fileId ? `opensubtitles:${fileId}` : 'admin_link';
      const dup = await q(
        `SELECT * FROM tracks WHERE title_id=$1 AND kind=$2
           AND (url=$3 OR ($4::text IS NOT NULL AND origin=$4))
         LIMIT 1`,
        [title.id, kind, b.link, fileId ? origin : null])
        .catch(() => ({ rows: [] }));
      if (dup.rows[0])
        return res.json({ ok: true, connected: true,
          item: dup.rows[0], already_added: true,
          note: 'Already added — duplicate skipped' });
      const { rows } = await q(
        `INSERT INTO tracks (title_id,kind,language,url,origin)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [title.id, kind, capStr(b.language, 60) || 'Bangla', b.link, origin]);
      await audit(req, 'content', `${kind} track added`, title.title);
      return res.json({ ok: true, connected: true, item: rows[0],
        note: kind === 'audio'
          ? 'Track link saved; audio extraction runs in the Oracle worker when connected'
          : null });
    }
    if (b.action === 'skip-marker') {
      const num = (v) => (v === '' || v == null ? null
        : clampInt(v, { min: 0, max: 86400 }));
      const { rows } = await q(
        `UPDATE titles SET skip_intro_start_sec=$1,skip_intro_end_sec=$2,
           recap_end_sec=$3 WHERE id=$4 RETURNING *`,
        [num(b.skip?.introStart), num(b.skip?.introEnd), num(b.skip?.recapEnd),
         title.id]);
      await audit(req, 'content', 'Skip marker saved', title.title);
      return res.json({ ok: true, connected: true, item: rows[0] });
    }
    return bad(res, `Unknown titles action: ${b.action}`);
  }

  // ---- Create / Add Content submit ----
  const body = await enrichImdbRating(normalizeTitleBody(b));
  if (!body.title || !body.type) return bad(res, 'title and type are required');
  // Edit flow: Add Content sends the library id — update THAT title
  // (SX ID never changes), replace children, persist everything.
  if (!TITLE_TYPES.includes(body.type))
    return bad(res, 'Unknown title type');
  // Save without publish: future release date = Upcoming,
  // otherwise Draft (owner v1.0.23). Publish keeps its own
  // truth in reconcilePublish (future+source = published row,
  // effective Upcoming until release day).
  if (b.publish !== true && body.status !== 'published'
      && isFutureDate(body.release_date))
    body.status = 'upcoming';
  const prep = await prepareSource(b, body);
  if (isUuid(b.id) || isUuid(b.editId)) {
    const editId = isUuid(b.id) ? b.id : b.editId;
    const curRow = (await q('SELECT * FROM titles WHERE id=$1',
      [editId])).rows[0];
    mergeMissing(body, curRow);
    if (body.status === 'upcoming' && b.publish !== true) {
      const cur = curRow;
      if (cur && ['published', 'hidden', 'trash', 'processing']
          .includes(cur.status)) delete body.status;
    }
    const { cols, vals } = await titleValues(body, true);
    cols.push('slug'); vals.push(slugify(body.title));
    const { rows } = await q(
      `UPDATE titles SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')}
       WHERE id=$${cols.length + 1} RETURNING *`, [...vals, editId]);
    if (!rows[0]) return res.status(404).json({ error: 'Title not found' });
    await saveTitleChildren(req, rows[0], b, true, prep);
    const rec = await reconcilePublish(rows[0], body.status);
    invalidateDiscover();
    await audit(req, 'content', 'Title edited', `${rec.row.title} (${rec.row.sx_id})`);
    return res.json({ ok: true, connected: true, ...submitItem(rec.row, prep, rec) });
  }
  if (body.tmdb_id) {
    // TMDB ids are only unique PER MEDIA TYPE: movie 1429 (25th
    // Hour) and TV 1429 (Attack on Titan) are different titles.
    // Matching on tmdb_id alone merged them and kept the old slug
    // (live: /series/25th-hour-sx1066). Match within the type
    // family (movie/animation_movie vs series/animation_series).
    const fam = ['series', 'animation_series'].includes(body.type)
      ? ['series', 'animation_series'] : ['movie', 'animation_movie'];
    const dup = await q(
      'SELECT * FROM titles WHERE tmdb_id=$1 AND type = ANY($2)',
      [body.tmdb_id, fam]);
    if (dup.rows[0] && body.status === 'upcoming'
        && ['published', 'hidden', 'trash', 'processing']
          .includes(dup.rows[0].status)) delete body.status;
    if (dup.rows[0]) {
      // Already exists = fill its missing data on the SAME
      // title (owner v1.0.42), never a 409 dead end: empty
      // incoming fields keep stored values, new screenshot/
      // cast/etc. land, Save & Continue / Publish completes.
      mergeMissing(body, dup.rows[0]);
      const { cols, vals } = await titleValues(body, true);
      // Slug follows the title on every update path — this branch
      // missed it, so a corrected title kept the old slug.
      if (!cols.includes('slug')) { cols.push('slug'); vals.push(slugify(body.title)); }
      const sql = `UPDATE titles SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')}
        WHERE id=$${cols.length + 1} RETURNING *`;
      const { rows } = await q(sql, [...vals, dup.rows[0].id]);
      await saveTitleChildren(req, rows[0], b, false, prep);
      const rec = await reconcilePublish(rows[0], body.status);
      invalidateDiscover();
      await audit(req, 'content', 'Title updated', `${rec.row.title} (${rec.row.sx_id})`);
      return res.json({ ok: true, connected: true, ...submitItem(rec.row, prep, rec) });
    }
  }
  const { cols, vals } = await titleValues(body, false);
  cols.push('slug'); vals.push(slugify(body.title));
  const sql = `INSERT INTO titles (${cols.join(',')})
    VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`;
  const { rows } = await q(sql, vals);
  await saveTitleChildren(req, rows[0], b, false, prep);
  const rec = await reconcilePublish(rows[0], body.status);
  invalidateDiscover();
  await audit(req, 'content', 'Title added', `${rec.row.title} (${rec.row.sx_id})`);
  res.status(201).json({ ok: true, connected: true, ...submitItem(rec.row, prep, rec) });
}));

// Valid season/episode only, deduped last-wins (a duplicate
// season:episode in one upsert used to abort the whole save),
// capped, http(s) links only.
function cleanEpisodes(list, cap = 2000) {
  const byKey = new Map();
  for (const e of (Array.isArray(list) ? list : []).slice(0, cap)) {
    if (!e || typeof e !== 'object') continue;
    const season = parseInt(e.season, 10);
    const episode = parseInt(e.episode, 10);
    if (!Number.isInteger(season) || season < 0 || season > 1000
        || !Number.isInteger(episode) || episode < 0
        || episode > 100000) continue;
    byKey.set(`${season}:${episode}`, { ...e, season, episode });
  }
  return [...byKey.values()];
}

// Episodes / source / downloads sent with the Add Content submit.
async function saveTitleChildren(req, title, b, replace = false, prep = null) {
  if (prep && !prep.warnings) prep.warnings = [];
  if (Array.isArray(b.episodes) && b.episodes.length) {
    // Batch upsert: a 50-episode series was 100 sequential
    // round trips (episode + source each) — the main publish
    // delay on a remote DB. Now: 1 upsert + 1 source insert.
    const eps = [];
    // Episode links save as embed sources, so the embed
    // allowlist (exact host) applies to each one. A rejected
    // link saves no source for that episode and the reason is
    // reported once per host — never silently dropped.
    const embedAllowlist = await loadEmbedAllowlist();
    const embedWarned = new Set();
    for (const e of cleanEpisodes(b.episodes)) {
      const airDate = validDate(e.airDate || e.air_date
        || e.releaseDate || e.release_date);
      let link = e.link && isHttpUrl(e.link)
        && !isUnaired(airDate) ? String(e.link) : null;
      if (link) {
        const embed = validateEmbedUrl(link, embedAllowlist);
        if (!embed.ok) {
          link = null;
          const key = embed.host || embed.code;
          if (prep && !embedWarned.has(key)) {
            embedWarned.add(key);
            prep.warnings.push(
              `S${e.season}E${e.episode}: ${embed.reason}`);
          }
        }
      }
      // A real link on an aired episode IS Ready — a stale
      // 'coming-soon' form status must not override the source
      // being saved in this same submit.
      const st = isUnaired(airDate) ? 'upcoming'
        : link ? 'ready'
        : { ready: 'ready', processing: 'processing',
            upcoming: 'upcoming', 'coming-soon': 'upcoming',
            coming_soon: 'upcoming' }[e.status]
          || 'no_source';
      eps.push({ season: e.season, episode: e.episode,
        name: capStr(e.name, 300), airDate,
        runtime: (e.runtime_min ?? e.runtime) == null ? null
          : clampInt(e.runtime_min ?? e.runtime,
            { min: 1, max: 10000 }), st, link });
    }
    if (eps.length) {
      const values = eps.map((_, i) => {
        const o = 2 + i * 6;
        return `($1,$${o},$${o + 1},$${o + 2},$${o + 3},`
          + `$${o + 4},$${o + 5})`;
      }).join(',');
      const { rows: savedEps } = await q(
        `INSERT INTO episodes (title_id,season,episode,name,air_date,
           runtime_min,status) VALUES ${values}
         ON CONFLICT (title_id,season,episode)
         DO UPDATE SET name=COALESCE(EXCLUDED.name,episodes.name),
           air_date=COALESCE(EXCLUDED.air_date,episodes.air_date),
           runtime_min=COALESCE(EXCLUDED.runtime_min,episodes.runtime_min),
           status=EXCLUDED.status
         RETURNING id,season,episode`,
        [title.id, ...eps.flatMap((e) => [e.season, e.episode,
          e.name, e.airDate, e.runtime, e.st])]);
      const idByKey = new Map(savedEps.map((r) =>
        [`${r.season}:${r.episode}`, r.id]));
      const linked = eps.filter((e) => e.link
        && idByKey.has(`${e.season}:${e.episode}`));
      if (linked.length) {
        const existing = await q(
          `SELECT id,episode_id,url,status FROM sources
           WHERE title_id=$1 AND episode_id = ANY($2::uuid[])`,
          [title.id, linked.map((e) =>
            idByKey.get(`${e.season}:${e.episode}`))]);
        const have = new Set(existing.rows.map((r) =>
          `${r.episode_id}|${r.url}`));
        // Re-saving the same link after it was marked broken
        // revives it — otherwise the episode stays broken /
        // Coming Soon with the owner's link sitting right there.
        const revive = existing.rows.filter((r) =>
          r.status === 'broken' && linked.some((e) =>
            idByKey.get(`${e.season}:${e.episode}`) === r.episode_id
            && e.link === r.url));
        if (revive.length)
          await q(`UPDATE sources SET status='unchecked',
                     broken_reason=NULL
                   WHERE id = ANY($1::uuid[])`,
            [revive.map((r) => r.id)]);
        const fresh = linked.filter((e) => !have.has(
          `${idByKey.get(`${e.season}:${e.episode}`)}|${e.link}`));
        if (fresh.length) {
          const vals = fresh.map((_, i) =>
            `($1,$${i * 2 + 2},'embed',$${i * 2 + 3},'unchecked')`)
            .join(',');
          await q(`INSERT INTO sources
                     (title_id,episode_id,kind,url,status)
                   VALUES ${vals}`,
            [title.id, ...fresh.flatMap((e) =>
              [idByKey.get(`${e.season}:${e.episode}`), e.link])]);
        }
      }
    }
  }
  if (replace && prep && prep.sourceType === 'none')
    // Title-level only: a series submit whose form carried no
    // ready episode link (edit load, provider not re-picked)
    // must never wipe the saved per-episode watch sources.
    await q(`DELETE FROM sources
             WHERE title_id=$1 AND episode_id IS NULL`, [title.id]);
  // Upload destinations actually START an upload (the old bug: a
  // remote link with dest=bunny was only saved as a link — Bunny
  // never got any signal). Direct/remote start = Processing at
  // once; Ready auto-publishes only when publish was pressed,
  // otherwise it lands in Draft; failure -> Failed + reason.
  // Licence tick is NOT mandatory (owner v1.0.23): recorded
  // when ticked, never a gate.
  const rights = b.own_or_licensed === true || b.ownOrLicensed === true
    || b.rights_confirmed === true || b.rightsConfirmed === true
    || b.source?.own_or_licensed === true
    || b.source?.rightsConfirmed === true;
  if (rights && !title.own_or_licensed)
    await q('UPDATE titles SET own_or_licensed=true WHERE id=$1', [title.id])
      .catch(() => {});
  const publishIntent = b.publish !== undefined ? b.publish === true
    : b.status === 'published' ? true
      : b.status === 'draft' ? false : undefined;
  const isUpload = prep?.link && prep.storage
    && ['remote', 'direct'].includes(prep.sourceType);
  let uploadHandled = false;
  // Publish pressed while this same upload is already
  // Processing (or already Ready) must queue the publish,
  // never restart the fetch/upload (owner: processing-এ
  // Publish = complete হলে auto Published). Same link/file
  // already in flight or done = handled; a genuinely new
  // link still starts a new upload.
  if ((isUpload || (prep?.directFile && prep.storage))
      && title.processing_status !== 'failed') {
    const prior = await q(
      `SELECT remote_url,file_name,status,external_id FROM uploads
       WHERE title_id=$1 ORDER BY created_at DESC LIMIT 5`,
      [title.id]).catch(() => ({ rows: [] }));
    // A pending row that never reached Bunny (no external_id,
    // not uploaded) is NOT an in-flight upload — treating it as
    // one left the title Pending 0% forever and Bunny got no
    // signal at all (owner v1.0.47). Only a row Bunny actually
    // holds (external_id) or a finished one blocks a restart.
    const sameUpload = prior.rows.some((u) =>
      (u.external_id || u.status === 'uploaded')
      && ((prep.link && u.remote_url === prep.link)
        || (prep.directFile?.fileName
          && u.file_name === prep.directFile.fileName)));
    if (sameUpload
        && ['processing', 'ready'].includes(title.processing_status)) {
      uploadHandled = true;
      prep.warning = title.processing_status === 'ready'
        ? 'Upload already Ready — no re-upload started'
        : 'Already Processing — Publish is queued, it goes '
          + 'live when complete (upload not restarted)';
      if (publishIntent !== undefined)
        await setPublishIntent(title.id, publishIntent)
          .catch(() => {});
    }
  }
  if (!uploadHandled && isUpload && prep.storage === 'bunny') {
    const out = await startBunnyRemoteUpload({ title,
      episodeId: b.episode_id || b.episodeId || null, url: prep.link,
      publish: publishIntent,
      instanceId: b.instance_id || b.instanceId || null });
    prep.bunny_upload = out.item || null;
    prep.warning = out.ok
      ? 'Bunny Stream remote upload started — title is Processing until Bunny finishes'
      : out.error;
    uploadHandled = true;
  } else if (!uploadHandled && isUpload && prep.storage === 'r2_oracle') {
    const upload = (await q(
      `INSERT INTO uploads (title_id,episode_id,kind,destination,provider,
         remote_url,status,progress_pct)
       VALUES ($1,$2,'video','r2_oracle','r2_oracle',$3,'pending',0)
       RETURNING *`,
      [title.id, b.episode_id || b.episodeId || null, prep.link])).rows[0];
    const oracle = await providerBestStatus('oracle').catch(() => 'not_connected');
    const note = oracle === 'ready'
      ? 'Queued for the Oracle worker — download, encode, then upload to R2'
      : 'Queued for R2/Oracle — Oracle worker is not connected yet, so the download cannot start until it is connected (API Keys → Oracle Worker)';
    const started = await startProcessing({ titleId: title.id,
      episodeId: b.episode_id || b.episodeId || null,
      uploadId: upload.id, provider: 'r2_oracle', note,
      publish: publishIntent,
      stage: 'pending' });
    await q(`INSERT INTO sources (title_id,episode_id,kind,url,storage,status)
             VALUES ($1,$2,'direct_upload',$3,'r2_oracle','processing')`,
      [title.id, b.episode_id || b.episodeId || null, prep.link]);
    prep.upload = { upload_id: upload.id, job_id: started?.job?.id,
      stage: 'pending',
      publish_on_ready: started?.publish_on_ready ?? null,
      processing_status: 'processing', progress: 0, note };
    prep.warning = note;
    uploadHandled = true;
  }
  if (!uploadHandled && prep?.directFile && prep.storage) {
    const upload = (await q(
      `INSERT INTO uploads (title_id,episode_id,kind,file_name,file_size,
         destination,provider,status,progress_pct)
       VALUES ($1,$2,'video',$3,$4,$5,$6,'uploading',0) RETURNING *`,
      [title.id, b.episode_id || b.episodeId || null,
       prep.directFile.fileName, prep.directFile.fileSize,
       prep.storage, prep.storage === 'bunny' ? 'bunny' : 'r2_oracle']))
      .rows[0];
    const note = 'Direct upload: file selected — uploading…';
    const started = await startProcessing({ titleId: title.id,
      episodeId: b.episode_id || b.episodeId || null,
      uploadId: upload.id,
      provider: prep.storage === 'bunny' ? 'bunny' : 'r2_oracle',
      publish: publishIntent, stage: 'downloading',
      note, step: 'uploading' });
    await q(`INSERT INTO sources (title_id,episode_id,kind,url,storage,status)
             VALUES ($1,$2,'direct_upload',NULL,$3,'processing')`,
      [title.id, b.episode_id || b.episodeId || null, prep.storage]);
    prep.upload = { upload_id: upload.id, job_id: started?.job?.id,
      destination: prep.storage, stage: 'downloading',
      publish_on_ready: started?.publish_on_ready ?? null,
      processing_status: 'processing', progress: 0, note };
    prep.warning = note;
    uploadHandled = true;
  }
  if (prep && prep.link && !uploadHandled) {
    // Source insert errors must surface — never silently dropped.
    // Scoped to TITLE-LEVEL rows: for a series the submit link
    // is the first ready episode's link, already saved above
    // with its episode_id — matching it here must not turn it
    // into (or rewrite) a title-level/another episode's row.
    const exists = await q(
      `SELECT id,episode_id FROM sources
       WHERE title_id=$1 AND url=$2`, [title.id, prep.link]);
    const titleLevel = exists.rows.find((r) => !r.episode_id);
    const episodeRow = exists.rows.find((r) => r.episode_id);
    if (titleLevel) {
      await q(`UPDATE sources SET provider_id=$1,kind=$2,storage=$3,
                 status='unchecked',broken_reason=NULL WHERE id=$4`,
        [prep.providerId, prep.kind, prep.storage, titleLevel.id]);
    } else if (episodeRow && /series/.test(title.type || '')) {
      // Already saved as that episode's own source — done.
      await q(`UPDATE sources SET status='unchecked',
                 broken_reason=NULL
               WHERE id=$1 AND status='broken'`, [episodeRow.id]);
    } else if (replace) {
      // Edit changed the link: update the newest TITLE-LEVEL
      // source row in place (never an episode's row).
      const upd = await q(
        `UPDATE sources SET url=$1,provider_id=$2,kind=$3,storage=$4,
           status='unchecked',broken_reason=NULL
         WHERE id=(SELECT id FROM sources WHERE title_id=$5
                   AND episode_id IS NULL
                   ORDER BY created_at DESC LIMIT 1) RETURNING id`,
        [prep.link, prep.providerId, prep.kind, prep.storage, title.id]);
      if (!upd.rows[0])
        await q(`INSERT INTO sources (title_id,provider_id,kind,url,storage,status)
                 VALUES ($1,$2,$3,$4,$5,'unchecked')`,
          [title.id, prep.providerId, prep.kind, prep.link, prep.storage]);
    } else {
      await q(`INSERT INTO sources (title_id,provider_id,kind,url,storage,status)
               VALUES ($1,$2,$3,$4,$5,'unchecked')`,
        [title.id, prep.providerId, prep.kind, prep.link, prep.storage]);
    }
  }
  // Embed Ready/Broken truth (owner): when Add Content asks
  // (Add embed source / Publish sends check_source), the link
  // is checked NOW — working = Ready directly, definitely
  // broken (404/410/network; 401/403/405/429 = cannot tell,
  // never false-Broken) = source status 'broken', so the
  // title leaves All/Movie/Series/Animation and sits in
  // Broken, and Publish cannot dress it as live. Autosave /
  // draft saves do not send the flag, so typing never HEADs.
  if (prep && (b.check_source === true || b.check_embed === true)) {
    const rows = (await q(
      `SELECT id,url FROM sources WHERE title_id=$1
         AND kind='embed' AND url IS NOT NULL AND btrim(url) <> ''
         AND status IN ('unchecked','ready','broken')`,
      [title.id]).catch(() => ({ rows: [] }))).rows;
    if (rows.length) {
      const out = await runSourceChecks(rows, 5000);
      prep.source_check = { checked: rows.length,
        ready: out.okCount, broken: out.broken,
        unknown: out.unknown,
        status: out.broken && !out.okCount && !out.unknown
          ? 'broken' : out.okCount ? 'ready' : 'unknown' };
      if (out.broken)
        prep.warnings.push(
          `Embed link broken (${out.broken} of ${rows.length} `
          + 'checked) — title is in Library → Broken, not live. '
          + 'Fix the link/provider and publish again.');
    }
  }
  // Episode statuses follow the sources just saved/deleted.
  await syncEpisodeStatuses(title.id);
  if (Array.isArray(b.downloads) && b.downloads.length) {
    // Download backend OFF for now (owner v1.0.30): links in
    // the submit are not saved; the warning says so plainly.
    if (prep) {
      prep.downloads = [];
      prep.warnings.push(
        'Download is off for now — download links were not saved');
    }
  }
  // Auto-attach place: downloads/subtitles/trailer arriving
  // beside the source attach idempotently (never duplicates).
  const attachPayload = b.auto_attach || b.autoAttach
    || (Array.isArray(b.subtitles)
      ? { subtitles: b.subtitles } : null);
  if (attachPayload && typeof attachPayload === 'object') {
    const attached = await autoAttach(title.id, attachPayload,
      { episodeId: isUuid(b.episode_id || b.episodeId)
          ? (b.episode_id || b.episodeId) : null })
      .catch((err) => ({ warnings: [`Auto-attach failed: ${err.message}`] }));
    if (prep) {
      prep.auto_attach = attached;
      prep.warnings.push(...(attached.warnings || []));
    }
  }
  if (b.tracks && (Array.isArray(b.tracks.audio) || Array.isArray(b.tracks.subs))) {
    if (replace) await q('DELETE FROM tracks WHERE title_id=$1',
      [title.id]);
    const trackRows = [];
    if ((b.tracks.audio || []).length && prep)
      prep.warnings.push(
        'Audio track is off for now — audio tracks were not saved');
    for (const [kind, list] of [['subtitle', b.tracks.subs || []]]) {
      const seenTrack = new Set();
      for (const tr of (Array.isArray(list) ? list : []).slice(0, 100)) {
        const url = typeof tr === 'string' ? tr : tr?.url || tr?.link;
        if (!url || !isHttpUrl(url) || seenTrack.has(url)) continue;
        seenTrack.add(url);
        const fidRaw = tr?.fileId ?? tr?.file_id ?? null;
        const fid = /^\d{1,20}$/.test(String(fidRaw ?? ''))
          ? String(fidRaw) : null;
        trackRows.push([kind, capStr(tr?.language, 60) || 'Bangla',
          String(url), fid ? `opensubtitles:${fid}` : 'admin_link']);
      }
    }
    if (trackRows.length) {
      const vals = trackRows.map((_, i) =>
        `($1,$${i * 4 + 2},$${i * 4 + 3},$${i * 4 + 4},$${i * 4 + 5})`)
        .join(',');
      await q(`INSERT INTO tracks (title_id,kind,language,url,origin)
               VALUES ${vals}`,
        [title.id, ...trackRows.flat()]);
    }
  }
  const rowRefs = [...(Array.isArray(b.rows) ? b.rows : []),
    ...(Array.isArray(b.manualRows) ? b.manualRows : []),
    ...(Array.isArray(b.manual_rows) ? b.manual_rows : [])];
  if (rowRefs.length && (replace || rowRefs.length)) {
    // Animation isolation + one-card-one-row enforced server-side.
    try {
      const assignment = await assignTitleRows(title, rowRefs);
      if (prep) prep.row_assignment = assignment;
    } catch (err) {
      if (prep) prep.warnings.push(
        `Row assignment failed: ${err.message}`);
    }
  } else if (!replace) {
    // No row picks sent: auto-assign from metadata so the title
    // lands in its genre/country/dub/OTT row immediately.
    try {
      const assignment = await assignTitleRows(title,
        autoRowRefs({ ...title,
          languages: meta.normalizeLanguages(title.languages),
          genres: meta.normalizeGenres(title.genres),
          dub_languages: meta.normalizeLanguages(
            title.dub_languages) }));
      if (prep) prep.row_assignment = { ...assignment, auto: true };
    } catch (err) {
      if (prep) prep.warnings.push(
        `Row auto-assignment failed: ${err.message}`);
    }
  }
}


// ---- Draft auto-save (owner v1.0.23) -------------------------------
// Content Details বসালেই Draft auto-save: the admin form posts
// partial details here as the owner types; closing the form or
// the browser loses nothing — the title is already a Draft row
// (future release date = Upcoming). Autosave NEVER publishes and
// NEVER starts an upload: an embed source saved here stays
// Draft, a remote/direct link is stored but only starts
// Processing on the explicit Start/submit call.
// Contract: POST /v1/admin/titles/autosave
//   { id? | draft_key? | tmdbId?, title, type?/media_type?/
//     genres?/genre_ids?, releaseDate?, poster?, story?, ...,
//     source? (embed), episodes?, downloads?, subtitles?,
//     trailer? }
//   -> { ok, autosaved:true, item, status, effective_status,
//        draft_key, source_saved, warning }
// Reopen/resume: GET /v1/admin/titles/autosave/:draftKey
// (or the normal GET /v1/admin/titles/:id).
async function findAutosaveTitle(b, body) {
  if (isUuid(b.id) || isUuid(b.editId)) {
    const r = await q('SELECT * FROM titles WHERE id=$1',
      [isUuid(b.id) ? b.id : b.editId]);
    if (r.rows[0]) return r.rows[0];
  }
  const draftKey = b.draft_key || b.draftKey;
  if (draftKey && await hasColumn('titles', 'draft_key')) {
    const r = await q('SELECT * FROM titles WHERE draft_key=$1',
      [String(draftKey)]).catch(() => ({ rows: [] }));
    if (r.rows[0]) return r.rows[0];
  }
  if (body.tmdb_id) {
    const fam = ['series', 'animation_series'].includes(body.type)
      ? ['series', 'animation_series'] : ['movie', 'animation_movie'];
    const r = await q(
      'SELECT * FROM titles WHERE tmdb_id=$1 AND type = ANY($2)',
      [body.tmdb_id, fam]);
    if (r.rows[0]) return r.rows[0];
  }
  return null;
}
// Fill-missing merge (owner v1.0.42): re-adding a title that
// already exists never says "already exists" and never wipes
// saved data with an empty form value — empty incoming fields
// keep the stored value, incoming values fill what was
// missing (screenshot/cast/poster/story/...). Applies to
// draft autosave, edit submit and duplicate-TMDB submit.
const MERGE_ARRAY_FIELDS = ['cast_members', 'screenshots',
  'genres', 'languages', 'dub_languages', 'ott_platforms',
  'special_categories', 'collections', 'qualities',
  'manual_rows', 'download_qualities'];
const MERGE_SCALAR_FIELDS = ['original_title', 'story',
  'release_date', 'runtime_min', 'age_rating', 'country',
  'original_language', 'poster_url', 'banner_url',
  'trailer_url', 'imdb_id', 'tmdb_rating', 'imdb_rating',
  'bangla_aliases'];
function mergeMissing(body, existing) {
  if (!existing) return body;
  for (const f of MERGE_ARRAY_FIELDS)
    if ((!Array.isArray(body[f]) || !body[f].length)
        && Array.isArray(existing[f]) && existing[f].length)
      body[f] = existing[f];
  for (const f of MERGE_SCALAR_FIELDS)
    if ((body[f] === null || body[f] === undefined
        || body[f] === '') && existing[f] != null
        && existing[f] !== '')
      body[f] = existing[f];
  return body;
}
async function handleDraftAutosave(req, res) {
    const b = req.body || {};
    // Merge over the existing row so a partial autosave (only
    // the fields typed so far) never wipes saved details.
    const probe = normalizeTitleBody(b);
    const existing = await findAutosaveTitle(b, probe);
    const mergedInput = existing
      ? { ...existing, ...b,
          // Stored arrays/objects win unless the form sent new ones.
          ...(b.genres === undefined ? { genres: existing.genres } : {}),
          ...(b.languages === undefined
            ? { languages: existing.languages } : {}),
          type: b.type || existing.type,
          title: b.title || existing.title }
      : b;
    const body = mergeMissing(normalizeTitleBody(mergedInput), existing);
    if (!body.title)
      return res.status(400).json({
        error: 'title is required for auto-save — type the title first, then auto-save keeps every detail as Draft',
        code: 'title_required_for_autosave' });
    if (!TITLE_TYPES.includes(body.type))
      return bad(res, 'Unknown title type');
    const draftKey = /^[A-Za-z0-9_-]{8,128}$/
      .test(String(b.draft_key || b.draftKey || ''))
      ? String(b.draft_key || b.draftKey)
      : existing?.draft_key || null;
    if (draftKey) body.draft_key = draftKey;
    // Status truth: autosave = Draft, future date = Upcoming.
    // A published/hidden/trash/processing title keeps its status
    // (details-only update); publish intent may still be set.
    const keepStatus = existing && ['published', 'hidden', 'trash',
      'processing'].includes(existing.status);
    body.status = keepStatus ? existing.status
      : isFutureDate(body.release_date) ? 'upcoming' : 'draft';
    // Autosave never publishes and never withdraws publish
    // intent (the form payload always carries publish:false).
    if (existing && typeof existing.publish_on_ready === 'boolean')
      body.publish_on_ready = existing.publish_on_ready;
    else delete body.publish_on_ready;
    let row;
    if (existing) {
      const { cols, vals } = await titleValues(body, true);
      if (!cols.includes('slug')) {
        cols.push('slug'); vals.push(slugify(body.title));
      }
      row = (await q(
        `UPDATE titles SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')}
         WHERE id=$${cols.length + 1} RETURNING *`,
        [...vals, existing.id])).rows[0];
    } else {
      const { cols, vals } = await titleValues(body, false);
      cols.push('slug'); vals.push(slugify(body.title));
      row = (await q(
        `INSERT INTO titles (${cols.join(',')})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})
         RETURNING *`, vals)).rows[0];
    }
    // Episodes upsert (no upload start, no source wipe).
    const prep = { sourceType: 'none', warnings: [] };
    if (Array.isArray(b.episodes) && b.episodes.length)
      await saveTitleChildren(req, row,
        { episodes: b.episodes }, false, prep);
    // Embed source saved with the details = still Draft.
    // Remote/direct links are stored only; Processing starts
    // on the explicit Start upload / submit call.
    let sourceSaved = false, warning = null;
    const srcPrep = await prepareSource(b, body)
      .catch(() => null);
    if (srcPrep?.link && row.processing_status === 'processing') {
      // The upload already owns the source truth; an autosave
      // copy of the remote link as 'unchecked' would fake a
      // playable source mid-Processing.
      warning = 'Already Processing — source is with the upload, '
        + 'Publish queues and goes live when complete';
    } else if (srcPrep?.link) {
      const exists = await q(
        `SELECT id FROM sources WHERE title_id=$1 AND url=$2
           AND episode_id IS NULL LIMIT 1`, [row.id, srcPrep.link]);
      if (exists.rows[0])
        // Autosave while the upload runs must not downgrade
        // the processing source row to 'unchecked' — that
        // would fake a playable source mid-Processing.
        await q(`UPDATE sources SET provider_id=$1,kind=$2,storage=$3,
                   status=CASE WHEN status='processing'
                     THEN status ELSE 'unchecked' END,
                   broken_reason=CASE WHEN status='processing'
                     THEN broken_reason ELSE NULL END
                 WHERE id=$4`,
          [srcPrep.providerId, srcPrep.kind, srcPrep.storage,
           exists.rows[0].id]);
      else
        await q(`INSERT INTO sources
                   (title_id,provider_id,kind,url,storage,status)
                 VALUES ($1,$2,$3,$4,$5,'unchecked')`,
          [row.id, srcPrep.providerId, srcPrep.kind, srcPrep.link,
           srcPrep.storage]);
      sourceSaved = true;
      if (srcPrep.storage
          && ['remote', 'direct'].includes(srcPrep.sourceType))
        warning = 'Link auto-saved as Draft — press Start upload to begin Processing';
    } else if (srcPrep?.warning
        && (b.source || b.link || b.sourceType)) {
      warning = srcPrep.warning;
    }
    // Rows (auto ∪ manual) file the draft like a submit does.
    const rowRefs = [...(Array.isArray(b.rows) ? b.rows : []),
      ...(Array.isArray(b.manualRows) ? b.manualRows : [])];
    if (rowRefs.length)
      await assignTitleRows(row, rowRefs).catch((err) =>
        prep.warnings.push(`Row assignment failed: ${err.message}`));
    // Downloads / subtitles / trailer auto-attach place.
    // Manual download list is the full list: replace, so a
    // removed quality does not linger.
    if (String(b.downloadMode || b.download_mode || '')
        .toLowerCase() === 'manual' && Array.isArray(b.downloads))
      await q('DELETE FROM download_links WHERE title_id=$1',
        [row.id]).catch(() => {});
    let attached = null;
    if (Array.isArray(b.downloads) || Array.isArray(b.subtitles)
        || Array.isArray(b.tracks?.subs)
        || b.auto_attach || b.autoAttach) {
      attached = await autoAttach(row.id, {
        downloads: b.downloads || [],
        subtitles: b.subtitles || b.tracks?.subs || [],
        ...(b.auto_attach || b.autoAttach || {}),
        trailer_url: (b.auto_attach || b.autoAttach)?.trailer_url
          || (b.auto_attach || b.autoAttach)?.trailer || null,
      }).catch((err) => ({ warnings: [`Auto-attach failed: ${err.message}`] }));
    }
    const fresh = (await q(
      `SELECT titles.*, ${playableSql('titles')} AS has_source
       FROM titles WHERE id=$1`, [row.id])).rows[0] || row;
    const eff = fresh.processing_status === 'processing'
      ? 'processing'
      : effectiveStatus({ ...fresh, has_source: fresh.has_source });
    invalidateDiscover();
    await audit(req, 'content', 'Draft auto-saved',
      `${fresh.title} (${fresh.sx_id})`);
    res.status(existing ? 200 : 201).json({ ok: true,
      connected: true, autosaved: true,
      item: { ...titleAlias(fresh), has_source: !!fresh.has_source,
        playable: eff === 'ready', effective_status: eff,
        ...processingShape(fresh), source_saved: sourceSaved },
      status: fresh.status, effective_status: eff,
      draft_key: fresh.draft_key || draftKey,
      source_saved: sourceSaved,
      ...(attached ? { auto_attach: attached } : {}),
      warning: warning || (fresh.status === 'upcoming'
        ? 'Auto-saved as Upcoming (future release date)'
        : 'Auto-saved as Draft'),
      warnings: [...prep.warnings, ...(attached?.warnings || []),
        ...(warning ? [warning] : [])] });
}
router.post('/v1/admin/titles/autosave', requireDb,
  wrap(handleDraftAutosave));
router.get('/v1/admin/titles/autosave/:draftKey', wrap(async (req, res) => {
  if (!hasDb()) return notConnected(res, { item: null });
  if (!(await hasColumn('titles', 'draft_key')))
    return res.status(404).json({
      error: 'Draft auto-save resume needs the v1.0.23 migration (titles.draft_key) — run db/migrations/v1.0.23-api-db.sql',
      code: 'migration_required' });
  const { rows } = await q(
    'SELECT * FROM titles WHERE draft_key=$1', [req.params.draftKey])
    .catch(() => ({ rows: [] }));
  if (!rows[0])
    return res.status(404).json({ error: 'No auto-saved draft for this draft_key' });
  res.json({ connected: true, item: titleAlias(rows[0]),
    draft_key: rows[0].draft_key, status: rows[0].status });
}));

// ---- Title logs (v1.0.25) -------------------------------------------
// GET /v1/admin/titles/:id/logs  (:id = uuid OR SX id, e.g. SX1004)
//   -> { connected, title:{id,sx_id,title}, items:[{at, stage,
//        progress, worker, message, error, source}], total }
// One newest-first timeline from the three places that already
// record what happened: processing_jobs, uploads, and audit_log
// rows whose detail names this title (exact title, "Title: …"
// prefix, or its SX id). No remote_url / source URL / secret is
// ever selected, and any URL inside a stored error/detail is
// masked before it leaves. No DB = connected:false honestly;
// unknown title = 404.
const maskUrls = (v) => (v == null ? null
  : capStr(String(v).replace(/https?:\/\/\S+/gi, '[url hidden]'),
    500) || null);
router.get('/v1/admin/titles/:id/logs', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res, { items: [], total: 0 });
  const ref = String(req.params.id || '').trim();
  const title = (await q(
    isUuid(ref)
      ? 'SELECT id,sx_id,title,status,processing_status FROM titles WHERE id=$1'
      : 'SELECT id,sx_id,title,status,processing_status FROM titles WHERE upper(sx_id)=upper($1)',
    [ref])).rows[0];
  if (!title)
    return res.status(404).json({ error: 'Title not found' });
  const limit = Math.min(200,
    Math.max(1, parseInt(req.query.limit) || 100));
  const [hasJobProvider, hasJobMeta, hasUploadProvider,
    hasUploadError, hasUploadProgress, hasUploadStage] =
    await Promise.all([
      hasColumn('processing_jobs', 'provider'),
      hasColumn('processing_jobs', 'meta'),
      hasColumn('uploads', 'provider'),
      hasColumn('uploads', 'error'),
      hasColumn('uploads', 'progress_pct'),
      hasColumn('uploads', 'stage'),
    ]).catch(() => [false, false, false, false, false, false]);
  const likeTitle = `${escapeLike(title.title)}:%`;
  const [jobs, uploads, audits] = await Promise.all([
    q(`SELECT id, step, progress_pct, attempt, error, created_at,
         updated_at,
         ${hasJobProvider ? 'provider' : 'NULL::text AS provider'},
         ${hasJobMeta ? 'meta' : `'{}'::jsonb AS meta`}
       FROM processing_jobs WHERE title_id=$1
       ORDER BY updated_at DESC, created_at DESC LIMIT $2`,
      [title.id, limit]).catch(() => ({ rows: [] })),
    // remote_url is deliberately NOT selected.
    q(`SELECT id, kind, destination, status, created_at, updated_at,
         ${hasUploadProvider ? 'provider' : 'NULL::text AS provider'},
         ${hasUploadError ? 'error' : 'NULL::text AS error'},
         ${hasUploadProgress ? 'progress_pct' : 'NULL::int AS progress_pct'},
         ${hasUploadStage ? 'stage' : 'NULL::text AS stage'}
       FROM uploads WHERE title_id=$1
       ORDER BY updated_at DESC, created_at DESC LIMIT $2`,
      [title.id, limit]).catch(() => ({ rows: [] })),
    q(`SELECT action, detail, created_at FROM audit_log
       WHERE detail=$1 OR detail LIKE $2 ESCAPE '\\'
          OR ($3::text IS NOT NULL AND detail LIKE $4 ESCAPE '\\')
       ORDER BY created_at DESC LIMIT $5`,
      [title.title, likeTitle, title.sx_id,
       title.sx_id ? `%${escapeLike(title.sx_id)}%` : null, limit])
      .catch(() => ({ rows: [] })),
  ]);
  const items = [
    ...jobs.rows.map((j) => ({
      at: j.updated_at || j.created_at,
      stage: j.step === 'paused' ? 'paused' : stageForStep(j.step),
      step: j.step,
      progress: j.progress_pct ?? null,
      worker: workerLabel(j.provider, true),
      message: maskUrls(`Processing ${j.step}`
        + (j.attempt > 1 ? ` (attempt ${j.attempt})` : '')
        + (j.meta?.stage ? ` — ${j.meta.stage}` : '')),
      error: maskUrls(j.error),
      source: 'processing_job' })),
    ...uploads.rows.map((u) => ({
      at: u.updated_at || u.created_at,
      stage: u.stage || (u.status === 'uploaded' ? 'ready'
        : u.status === 'failed' ? 'failed' : u.status),
      step: u.status,
      progress: u.progress_pct ?? null,
      worker: workerLabel(u.provider || u.destination, true),
      message: maskUrls(`Upload ${u.status}`
        + (u.kind ? ` (${u.kind})` : '')),
      error: maskUrls(u.error),
      source: 'upload' })),
    ...audits.rows.map((a) => ({
      at: a.created_at,
      stage: null,
      step: null,
      progress: null,
      worker: null,
      message: maskUrls(a.detail
        ? `${a.action} — ${a.detail}` : a.action),
      error: null,
      source: 'audit' })),
  ].sort((x, y) => new Date(y.at) - new Date(x.at))
    .slice(0, limit);
  res.json({ connected: true,
    title: { id: title.id, sx_id: title.sx_id, title: title.title,
      status: title.status,
      processing_status: title.processing_status || null },
    items, total: items.length });
}));

// ---- Download qualities + auto-attach ------------------------------
// GET  /v1/admin/titles/:id/downloads
//   -> { items (480p..2160p sorted), qualities:[...] }
// POST /v1/admin/titles/:id/downloads
//   { downloads:[{quality,url,format?,size_label?,episode_id?}] }
//   or one { quality, url } — upsert per quality+episode.
// POST /v1/admin/titles/:id/auto-attach
//   { downloads?, subtitles?, trailer_url?, episode_id?,
//     force_trailer? } — idempotent attach beside the source.
router.get('/v1/admin/titles/:id/downloads', wrap(async (req, res) => {
  // Download backend OFF for now (owner v1.0.30): honest
  // disabled shape; saved rows stay in the DB untouched.
  res.json({ connected: hasDb(), disabled: true,
    code: 'download_disabled', items: [], qualities: [],
    note: 'Download is off for now' });
}));
router.post('/v1/admin/titles/:id/downloads', requireDb,
  wrap(async (req, res) => res.status(501).json({
    ok: false, connected: true, code: 'download_disabled',
    error: 'Download is off for now — it will be turned on later',
    items: [], attached: [] })));
router.post('/v1/admin/titles/:id/auto-attach', requireDb,
  wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
    const title = (await q('SELECT id,title FROM titles WHERE id=$1',
      [req.params.id])).rows[0];
    if (!title) return res.status(404).json({ error: 'Title not found' });
    const b = req.body || {};
    const attached = await autoAttach(title.id, b);
    await audit(req, 'content', 'Auto-attach',
      `${title.title}: ${attached.downloads.length} download(s), `
      + `${attached.subtitles.length} subtitle(s), `
      + `trailer ${attached.trailer_attached ? 'attached' : 'kept'}`);
    res.json({ ok: true, connected: true, ...attached,
      auto_attach: attached });
  }));

router.get('/v1/admin/titles/:id', wrap(async (req, res) => {
  if (!hasDb()) return notConnected(res, { item: null });
  if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
  const t = await q('SELECT * FROM titles WHERE id=$1', [req.params.id]);
  if (!t.rows[0]) return res.status(404).json({ error: 'Title not found' });
  const [eps, srcs, tracks, downloads, rowIds] = await Promise.all([
    // Each episode carries its OWN saved watch-source link, so
    // the edit form reopens with the links filled in. Without
    // this the form saw link='' for every episode, called the
    // series sourceless, and a re-submit could wipe/replace
    // the saved episode sources (owner: source add-এর পরও
    // Coming Soon). Newest playable source wins.
    q(`SELECT e.*,
         src.url AS source_url, src.provider_name,
         (src.id IS NOT NULL AND src.status IN ('ready','unchecked')
          OR EXISTS (SELECT 1 FROM sources ts
            WHERE ts.title_id=e.title_id AND ts.episode_id IS NULL
              AND ts.url IS NOT NULL AND btrim(ts.url) <> ''
              AND ts.status IN ('ready','unchecked')))
           AS has_playable_source
       FROM episodes e
       LEFT JOIN LATERAL (
         SELECT s.id,s.url,s.status,mp.name AS provider_name
         FROM sources s
         LEFT JOIN media_providers mp ON mp.id=s.provider_id
         WHERE s.episode_id=e.id AND s.url IS NOT NULL
           AND btrim(s.url) <> ''
         ORDER BY (s.status IN ('ready','unchecked')) DESC,
                  COALESCE(mp.plays_first,false) DESC,
                  s.created_at DESC LIMIT 1) src ON true
       WHERE e.title_id=$1 ORDER BY e.season,e.episode`,
      [req.params.id]),
    q(`SELECT s.*, mp.name AS provider_name, mp.template_url
       FROM sources s LEFT JOIN media_providers mp ON mp.id=s.provider_id
       WHERE s.title_id=$1 ORDER BY s.created_at`, [req.params.id]),
    q('SELECT * FROM tracks WHERE title_id=$1 ORDER BY kind,language', [req.params.id]),
    q('SELECT * FROM download_links WHERE title_id=$1 ORDER BY quality', [req.params.id]),
    q(`SELECT tr.row_id,tr.auto_selected,r.name FROM title_rows tr
       JOIN rows r ON r.id=tr.row_id WHERE tr.title_id=$1`, [req.params.id]),
  ]);
  const src = srcs.rows[srcs.rows.length - 1] || null;
  const bunnyUpload = await latestUploadForTitle(req.params.id)
    .catch(() => null);
  res.json({ connected: true,
    processing: processingShape(t.rows[0]),
    bunny_upload: bunnyUpload ? uploadShape(bunnyUpload) : null,
    item: { ...titleAlias(t.rows[0]),
      ...processingShape(t.rows[0]),
      bunny_upload: bunnyUpload ? uploadShape(bunnyUpload) : null,
      dubLanguages: t.rows[0].dub_languages || [],
      special: t.rows[0].special_categories || [],
      collections: t.rows[0].collections || [],
      qualities: t.rows[0].qualities || [],
      screenshots: t.rows[0].screenshots || [],
      trailer: t.rows[0].trailer_url,
      skip: { introStart: t.rows[0].skip_intro_start_sec ?? '',
        introEnd: t.rows[0].skip_intro_end_sec ?? '',
        recapEnd: t.rows[0].recap_end_sec ?? '' },
      sourceType: !src ? 'none' : src.kind === 'direct_upload' ? 'direct'
        : src.kind === 'remote_link' ? 'remote' : 'embed',
      provider: src?.provider_name || '',
      source: { link: src?.url || '',
        dest: src?.storage === 'bunny' ? 'bunny' : 'r2' },
      rows: rowIds.rows.map((r) => r.name),
      downloads: sortDownloads(downloads.rows),
      audioTracks: tracks.rows.filter((x) => x.kind === 'audio'),
      subtitles: tracks.rows.filter((x) => x.kind === 'subtitle'),
    },
    episodes: eps.rows.map((e) => {
      const unaired = isUnaired(e.air_date);
      const ready = !unaired && !!e.has_playable_source;
      return { ...e, airDate: e.air_date,
        link: e.source_url || '', sourceUrl: e.source_url || null,
        url: e.source_url || null, provider: e.provider_name || '',
        status: unaired ? 'upcoming' : ready ? 'ready'
          : e.status === 'ready' ? 'no_source' : e.status,
        coming_soon: !ready
          && (unaired || e.status === 'upcoming') };
    }),
    sources: srcs.rows, tracks: tracks.rows,
    download_links: sortDownloads(downloads.rows), rows: rowIds.rows });
}));

router.put('/v1/admin/titles/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
  const body = req.body || {};
  // Genre/media sent without a type: derive against the STORED
  // type (a series gaining the Animation genre becomes
  // animation_series, never animation_movie).
  let normInput = body;
  if (body.type === undefined
      && (body.genres !== undefined || body.genre_ids !== undefined
        || body.media_type !== undefined || body.mediaType !== undefined)) {
    const cur = (await q('SELECT type FROM titles WHERE id=$1',
      [req.params.id])).rows[0];
    if (cur) normInput = { ...body, type: cur.type };
  }
  const norm = normalizeTitleBody(normInput);
  // Partial update: fields the caller sent are stored
  // NORMALIZED (country IT->Italy, genres [{name}] -> names,
  // language/dub/OTT aliases folded); fields not sent stay
  // untouched. Storing the raw partial body left object/
  // scalar metadata shapes that poisoned row eligibility.
  const merged = { ...body };
  const sent = (...keys) => keys.some((k) => body[k] !== undefined);
  if (sent('type', 'genres', 'genre_ids', 'media_type', 'mediaType',
      'animKind'))
    merged.type = norm.type;
  if (merged.type) {
    merged.tmdb_media_type = norm.tmdb_media_type;
    merged.is_animation = norm.is_animation;
  }
  if (sent('country', 'countryName', 'production_country',
    'production_countries', 'origin_country'))
    merged.country = norm.country;
  if (sent('languages', 'language')) merged.languages = norm.languages;
  if (sent('genres')) merged.genres = norm.genres;
  if (sent('dub_languages', 'dubLanguages', 'dub'))
    merged.dub_languages = norm.dub_languages;
  if (sent('ott_platforms', 'ott', 'providers'))
    merged.ott_platforms = norm.ott_platforms;
  if (sent('age_rating', 'ageRating', 'age', 'certification',
    'rated')) merged.age_rating = norm.age_rating;
  if (sent('original_language', 'originalLanguage'))
    merged.original_language = norm.original_language;
  if (sent('download_mode', 'downloadMode')) {
    merged.download_mode = norm.download_mode;
    merged.download_enabled = norm.download_enabled;
  }
  if (sent('download_qualities', 'downloadQualities'))
    merged.download_qualities = norm.download_qualities;
  if (sent('manual_rows', 'manualRows'))
    merged.manual_rows = norm.manual_rows;
  if (sent('adult', 'hero')) {
    const cur = (await q('SELECT adult FROM titles WHERE id=$1',
      [req.params.id]).catch(() => ({ rows: [] }))).rows[0];
    const adultNow = sent('adult') ? merged.adult === true
      : !!cur?.adult;
    if (adultNow) { merged.adult = true; merged.hero = false; }
  }
  const { cols, vals } = await titleValues(
    body.publish !== undefined || body.sourceType || body.source
      ? norm : merged, true);
  if (body.title) { cols.push('slug'); vals.push(slugify(body.title)); }
  // trashed_at stamp: titleValues already added it when status is
  // set — pushing it again here made PG reject the UPDATE with
  // "multiple assignments to same column" on every status PUT.
  if (!cols.length && !body.source && !body.sourceType)
    return bad(res, 'Nothing to update');
  const sql = `UPDATE titles SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')}
    WHERE id=$${cols.length + 1} RETURNING *`;
  const { rows } = cols.length
    ? await q(sql, [...vals, req.params.id])
    : await q('SELECT * FROM titles WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Title not found' });
  if (rows[0].adult)
    await q('DELETE FROM hero_slides WHERE title_id=$1',
      [rows[0].id]).catch(() => {});
  let prep = null;
  if (body.source || body.sourceType || body.link || body.provider) {
    prep = await prepareSource(body, { ...rows[0], ...norm });
    await saveTitleChildren(req, rows[0], body, true, prep);
  }
  // A source arriving by PUT on a Coming Soon title goes live
  // the same way as every other source-save path.
  const rec = prep?.link && rows[0].status === 'upcoming'
    ? await afterSourceSave(rows[0])
    : await reconcilePublish(rows[0],
      norm.status === 'published' ? 'published'
        : body.publish === false || norm.status === 'draft'
          ? 'draft' : rows[0].status);
  if (Array.isArray(body.row_ids))
    await assignTitleRows(rows[0], body.row_ids.filter(isUuid));
  invalidateDiscover();
  await audit(req, 'content', 'Title updated', `${rec.row.title} (${rec.row.sx_id})`);
  res.json({ connected: true, ...submitItem(rec.row, prep, rec) });
}));

// DELETE = move to Trash (30-day restore). ?forever=1 = permanent (Trash only).
router.delete('/v1/admin/titles/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
  if (req.query.forever === '1') {
    const { rows } = await q(
      "DELETE FROM titles WHERE id=$1 AND status='trash' RETURNING title,sx_id", [req.params.id]);
    if (!rows[0]) return res.status(404).json(
      { error: 'Title not in Trash — move it to Trash first' });
    await audit(req, 'content', 'Title deleted forever', `${rows[0].title} (${rows[0].sx_id})`);
    invalidateDiscover();
    return res.json({ ok: true, deleted_forever: true,
      counts: await catalogCounts() });
  }
  const stamp = await hasTrashedAtColumn() ? ',trashed_at=now()' : '';
  const { rows } = await q(
    `UPDATE titles SET status='trash'${stamp} WHERE id=$1 RETURNING title,sx_id`,
    [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Title not found' });
  await audit(req, 'content', 'Title moved to Trash', `${rows[0].title} (${rows[0].sx_id})`);
  invalidateDiscover();
  res.json({ ok: true, trashed: true, restore_within_days: 30,
    counts: await catalogCounts() });
}));
router.post('/v1/admin/titles/:id/restore', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
  const stamp = await hasTrashedAtColumn() ? ',trashed_at=NULL' : '';
  const { rows } = await q(
    `UPDATE titles SET status='draft'${stamp}
     WHERE id=$1 AND status='trash' RETURNING *`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Title not in Trash' });
  await audit(req, 'content', 'Title restored',
    `${rows[0].title} (${rows[0].sx_id})`);
  invalidateDiscover();
  res.json({ ok: true, connected: true,
    item: { ...titleAlias(rows[0]), status: rows[0].status,
      db_status: rows[0].status, deleted_at: null },
    counts: await catalogCounts() });
}));


// ---- Save episode sources (provider pick auto-save): one call
// upserts every episode + its source link. Unaired episodes stay
// Coming Soon with NO source saved, whatever link was sent.
// Contract: POST /v1/admin/titles { action:'save-episode-sources',
//   id, provider?, sourceType?, episodes:[{season,episode,name,
//   link,status,airDate}] }
async function saveEpisodeSources(title, b) {
  if (!Array.isArray(b.episodes) || !b.episodes.length)
    return { error: 'episodes[] is required', status: 400 };
  const provider = await lookupProvider(b);
  // Embed allowlist (exact host) for every episode link below.
  const embedAllowlist = await loadEmbedAllowlist();
  const embedWarnings = [];
  const embedWarned = new Set();
  // Batch: 1 episode upsert + 1 source lookup + 1 source
  // insert/update set (was 3 sequential queries per episode).
  const eps = [];
  for (const e of cleanEpisodes(b.episodes)) {
    const airDate = validDate(e.airDate || e.air_date
      || e.releaseDate);
    const unaired = isUnaired(airDate);
    let link = unaired ? '' : String(e.link || e.url
      || e.source_url || e.sourceUrl || e.embedUrl || '').trim();
    // Provider chosen but no per-episode link pasted: fill the
    // episode template for THIS season/episode (edit flow).
    if (!unaired && !link && provider) {
      const cfg = provider.config || {};
      let template = cfg.episodeTemplate || '';
      if (!template) {
        const fallback = providerTemplate(provider, true);
        if (fallback && /\{episode/i.test(fallback))
          template = fallback;
      }
      if (template) {
        const filled = fillEmbedTemplate(template, {
          tmdbId: title.tmdb_id, imdbId: title.imdb_id,
          season: parseInt(e.season),
          episode: parseInt(e.episode) });
        if (!unresolvedPlaceholders(filled).length) link = filled;
      }
    }
    if (link && !isHttpUrl(link)) link = '';
    if (link) {
      const embed = validateEmbedUrl(link, embedAllowlist);
      if (!embed.ok) {
        link = '';
        const key = embed.host || embed.code;
        if (!embedWarned.has(key)) {
          embedWarned.add(key);
          embedWarnings.push(
            `S${e.season}E${e.episode}: ${embed.reason}`);
        }
      }
    }
    const status = unaired ? 'upcoming'
      : link ? 'ready'
      : ['coming-soon', 'coming_soon', 'upcoming'].includes(e.status)
        ? 'upcoming' : 'no_source';
    eps.push({ season: e.season, episode: e.episode,
      name: capStr(e.name, 300), airDate, status, link });
  }
  if (!eps.length)
    return { error: 'episodes[] is required', status: 400 };
  const values = eps.map((_, i) => {
    const o = i * 5;
    return `($1,$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6})`;
  }).join(',');
  const { rows: saved } = await q(
    `INSERT INTO episodes (title_id,season,episode,name,air_date,status)
     VALUES ${values}
     ON CONFLICT (title_id,season,episode)
     DO UPDATE SET name=COALESCE(EXCLUDED.name,episodes.name),
       air_date=COALESCE(EXCLUDED.air_date,episodes.air_date),
       status=EXCLUDED.status
     RETURNING id,season,episode,air_date`,
    [title.id, ...eps.flatMap((e) => [e.season, e.episode,
      e.name, e.airDate, e.status])]);
  const idByKey = new Map(saved.map((r) =>
    [`${r.season}:${r.episode}`, r]));
  const linked = eps.filter((e) => e.link);
  if (linked.length) {
    const existing = await q(
      `SELECT id,episode_id FROM sources WHERE title_id=$1
         AND episode_id = ANY($2::uuid[])
         AND provider_id IS NOT DISTINCT FROM $3`,
      [title.id,
       linked.map((e) => idByKey.get(`${e.season}:${e.episode}`).id),
       provider?.id || null]);
    const srcByEp = new Map(existing.rows.map((r) =>
      [r.episode_id, r.id]));
    const toInsert = [], toUpdate = [];
    for (const e of linked) {
      const epId = idByKey.get(`${e.season}:${e.episode}`).id;
      if (srcByEp.has(epId)) toUpdate.push([srcByEp.get(epId), e.link]);
      else toInsert.push([epId, e.link]);
    }
    if (toInsert.length) {
      const vals = toInsert.map((_, i) =>
        `($1,$${i * 2 + 3},$2,'embed',$${i * 2 + 4},'unchecked')`)
        .join(',');
      await q(`INSERT INTO sources
                 (title_id,episode_id,provider_id,kind,url,status)
               VALUES ${vals}`,
        [title.id, provider?.id || null,
         ...toInsert.flat()]);
    }
    for (let i = 0; i < toUpdate.length; i += 20)
      await Promise.all(toUpdate.slice(i, i + 20).map(
        ([srcId, link]) => q(
          `UPDATE sources SET url=$1,kind='embed',
             status='unchecked',broken_reason=NULL WHERE id=$2`,
          [link, srcId])));
  }
  // Season provider auto / manual episode (Add Content sends
  // check_source): check the links just saved NOW — working
  // episodes Ready, definitely broken ones Broken (episode
  // falls back to no_source, title to Broken when nothing
  // playable remains). 401/403/405/429 = cannot tell.
  let sourceCheck = null;
  if ((b.check_source === true || b.check_embed === true)
      && linked.length) {
    const rows = (await q(
      `SELECT id,url FROM sources WHERE title_id=$1
         AND episode_id = ANY($2::uuid[]) AND kind='embed'
         AND url IS NOT NULL AND btrim(url) <> ''`,
      [title.id,
       linked.map((e) => idByKey.get(`${e.season}:${e.episode}`).id)]))
      .rows;
    if (rows.length) {
      const out = await runSourceChecks(rows, 5000);
      sourceCheck = { checked: rows.length, ready: out.okCount,
        broken: out.broken, unknown: out.unknown,
        status: out.broken && !out.okCount && !out.unknown
          ? 'broken' : out.okCount ? 'ready' : 'unknown' };
      if (out.broken)
        embedWarnings.push(
          `${out.broken} episode link(s) broken — those `
          + 'episodes are not Ready; fix the provider/link.');
    }
  }
  // Truth from the tables, not the request: an episode sent
  // without a link may already hold a playable source from
  // another provider (stays Ready), and a Coming Soon title
  // whose source just landed goes live in this same call.
  const rec = await afterSourceSave(title);
  const dbEps = (await q(
    `SELECT e.id,e.status,
       (SELECT s.url FROM sources s WHERE s.episode_id=e.id
          AND s.url IS NOT NULL AND btrim(s.url) <> ''
          AND s.status IN ('ready','unchecked')
        ORDER BY s.created_at DESC LIMIT 1) AS source_url,
       (SELECT s.status FROM sources s WHERE s.episode_id=e.id
          AND s.url IS NOT NULL AND btrim(s.url) <> ''
        ORDER BY s.created_at DESC LIMIT 1) AS source_status
     FROM episodes e WHERE e.id = ANY($1::uuid[])`,
    [saved.map((r) => r.id)])).rows;
  const dbById = new Map(dbEps.map((r) => [r.id, r]));
  const out = eps.map((e) => {
    const row = idByKey.get(`${e.season}:${e.episode}`);
    const db = dbById.get(row.id);
    const status = db?.status || e.status;
    return { id: row.id, season: e.season, episode: e.episode,
      name: e.name, airDate: row.air_date, air_date: row.air_date,
      status, coming_soon: status === 'upcoming',
      source_status: db?.source_status || null,
      broken: db?.source_status === 'broken',
      source_url: db?.source_url || e.link || null };
  });
  const ready = out.filter((e) => e.status === 'ready').length;
  const eff = effectiveStatus({ ...rec.row, has_source: rec.has_source });
  return { ok: true, connected: true, title_id: title.id,
    provider: provider ? { id: provider.id, name: provider.name } : null,
    total: out.length, ready, generated: ready,
    coming_soon: out.length - ready, episodes: out,
    warnings: embedWarnings,
    ...(sourceCheck ? { source_check: sourceCheck,
      broken: sourceCheck.broken } : {}),
    embed_allowlist_configured: embedAllowlist.configured,
    title_status: rec.row.status, effective_status: eff,
    playable: eff === 'ready', has_source: rec.has_source,
    status_note: rec.status_note };
}

// ---- Episode auto-source: one call generates + saves a watch
// source for EVERY episode (all seasons) from a provider template.
// Episodes whose link cannot be filled (missing TMDB/IMDb ID etc.)
// become Coming Soon ('upcoming') instead of getting a fake link —
// unless they already have a playable source from elsewhere.
// Contract: POST /v1/admin/titles/:id/episodes/auto-source
//   { provider_id | provider (name), template? (override),
//     season? (limit to one season), episodes? (upsert first),
//     publish? (reconcile publish after) }
// Also: POST /v1/admin/titles { action:'episode-auto-source', id, ... }
// Response: { ok, total, generated, coming_soon, skipped:[{season,
//   episode, reason}], episodes:[{id,season,episode,status,source_url}] }
async function autoEpisodeSources(title, b) {
  if (!/series/.test(title.type || ''))
    return { error: 'Episode auto-source is for Series / Animation Series titles',
      status: 400 };
  const provider = await lookupProvider(b);
  let template = capStr(b.template || b.episodeTemplate
    || b.episode_template, 2048) || '';
  if (!template && provider) {
    const cfg = provider.config || {};
    template = cfg.episodeTemplate || '';
    if (!template) {
      const fallback = providerTemplate(provider, true);
      // A movie template without {episode} would save the SAME link
      // for every episode — refuse honestly instead.
      if (fallback && /\{episode/i.test(fallback)) template = fallback;
    }
  }
  if (!template)
    return { error: provider
        ? `Provider "${provider.name}" has no episode template — add an episode template (with {season}/{episode}) in Media Server, or send template in this call`
        : 'A provider (provider_id/provider) with an episode template, or a template, is required',
      status: 400, code: 'no_episode_template' };
  if (Array.isArray(b.episodes) && b.episodes.length) {
    const incoming = cleanEpisodes(b.episodes);
    if (incoming.length) {
      const values = incoming.map((_, i) => {
        const o = i * 5;
        return `($1,$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6})`;
      }).join(',');
      await q(`INSERT INTO episodes
                 (title_id,season,episode,name,air_date,status)
               VALUES ${values}
               ON CONFLICT (title_id,season,episode)
               DO UPDATE SET name=COALESCE(EXCLUDED.name,episodes.name),
                 air_date=COALESCE(EXCLUDED.air_date,episodes.air_date)`,
        [title.id, ...incoming.flatMap((e) => {
          const airDate = validDate(e.airDate || e.air_date);
          return [e.season, e.episode, capStr(e.name, 300), airDate,
            isUnaired(airDate) ? 'upcoming' : 'no_source'];
        })]);
    }
  }
  const seasonRaw = parseInt(b.season, 10);
  const seasonFilter = b.season != null && b.season !== ''
      && Number.isInteger(seasonRaw) && seasonRaw >= 0
      && seasonRaw <= 1000 ? seasonRaw : null;
  const eps = (await q(
    `SELECT * FROM episodes WHERE title_id=$1
       AND ($2::int IS NULL OR season=$2) ORDER BY season,episode`,
    [title.id, seasonFilter])).rows;
  if (!eps.length)
    return { error: 'This title has no episodes yet — add episodes first (TMDB Auto Add), then run auto-source',
      status: 409, code: 'no_episodes' };
  const warnings = [];
  // Embed allowlist (exact host): a template override pointing
  // at a non-allowlisted host generates nothing.
  const embedAllowlist = await loadEmbedAllowlist();
  if (!/\{episode/i.test(template))
    warnings.push('Template has no {episode} placeholder — every episode gets the same link');
  let generated = 0, comingSoon = 0;
  const skipped = [], out = [];
  for (const ep of eps) {
    if (isUnaired(ep.air_date)) {
      // Unaired: Coming Soon only — no source is generated yet.
      await q("UPDATE episodes SET status='upcoming' WHERE id=$1", [ep.id]);
      comingSoon++;
      skipped.push({ season: ep.season, episode: ep.episode,
        reason: `Air date ${String(ep.air_date).slice(0, 10)} is in the future — Coming Soon` });
      out.push({ id: ep.id, season: ep.season, episode: ep.episode,
        airDate: ep.air_date, status: 'upcoming', source_url: null });
      continue;
    }
    const link = fillEmbedTemplate(template, {
      tmdbId: title.tmdb_id, imdbId: title.imdb_id,
      season: ep.season, episode: ep.episode });
    const unresolved = unresolvedPlaceholders(link);
    const embed = link && !unresolved.length
      ? validateEmbedUrl(link, embedAllowlist) : null;
    if (!link || unresolved.length || !isHttpUrl(link)
        || (embed && !embed.ok)) {
      const hasPlayable = (await q(
        `SELECT 1 FROM sources WHERE title_id=$1 AND episode_id=$2
           AND url IS NOT NULL AND btrim(url) <> ''
           AND status IN ('ready','unchecked') LIMIT 1`,
        [title.id, ep.id])).rows[0];
      if (!hasPlayable)
        await q("UPDATE episodes SET status='upcoming' WHERE id=$1", [ep.id]);
      comingSoon++;
      skipped.push({ season: ep.season, episode: ep.episode,
        reason: unresolved.length
          ? `Template placeholder(s) ${unresolved.join(', ')} could not be filled (missing ID?) — Coming Soon`
          : embed && !embed.ok ? embed.reason
          : 'Template produced no link — Coming Soon' });
      out.push({ id: ep.id, season: ep.season, episode: ep.episode,
        status: hasPlayable ? ep.status : 'upcoming', source_url: null });
      continue;
    }
    const existing = (await q(
      `SELECT id FROM sources WHERE title_id=$1 AND episode_id=$2
         AND provider_id IS NOT DISTINCT FROM $3 LIMIT 1`,
      [title.id, ep.id, provider?.id || null])).rows[0];
    if (existing)
      await q(`UPDATE sources SET url=$1,kind='embed',status='unchecked',
                 broken_reason=NULL WHERE id=$2`, [link, existing.id]);
    else
      await q(`INSERT INTO sources (title_id,episode_id,provider_id,kind,url,status)
               VALUES ($1,$2,$3,'embed',$4,'unchecked')`,
        [title.id, ep.id, provider?.id || null, link]);
    await q("UPDATE episodes SET status='ready' WHERE id=$1", [ep.id]);
    generated++;
    out.push({ id: ep.id, season: ep.season, episode: ep.episode,
      status: 'ready', source_url: link });
  }
  // Explicit publish reconciles as before; otherwise a Coming
  // Soon title that just got playable episodes goes live too.
  const rec = b.publish
    ? await reconcilePublish(title, 'published')
    : await afterSourceSave(title);
  const eff = effectiveStatus({ ...rec.row, has_source: rec.has_source });
  return { ok: true, connected: true, title_id: title.id,
    provider: provider ? { id: provider.id, name: provider.name } : null,
    total: eps.length, generated, coming_soon: comingSoon,
    skipped, episodes: out, warnings,
    title_status: rec.row.status, effective_status: eff,
    playable: eff === 'ready', has_source: rec.has_source,
    status_note: rec.status_note };
}

// Episodes / sources / tracks / download links (nested CRUD)
router.post('/v1/admin/titles/:id/episodes/auto-source', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
  const title = (await q('SELECT * FROM titles WHERE id=$1',
    [req.params.id])).rows[0];
  if (!title) return res.status(404).json({ error: 'Title not found' });
  const out = await autoEpisodeSources(title, req.body || {});
  if (out.error)
    return res.status(out.status || 400).json(
      { error: out.error, code: out.code || 'auto_source_failed' });
  await audit(req, 'content', 'Episode auto-source',
    `${title.title}: ${out.generated} generated, ${out.coming_soon} coming soon`);
  res.json(out);
}));
router.post('/v1/admin/titles/:id/auto-source', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
  const title = (await q('SELECT * FROM titles WHERE id=$1',
    [req.params.id])).rows[0];
  if (!title) return res.status(404).json({ error: 'Title not found' });
  const out = await autoEpisodeSources(title, req.body || {});
  if (out.error)
    return res.status(out.status || 400).json(
      { error: out.error, code: out.code || 'auto_source_failed' });
  await audit(req, 'content', 'Episode auto-source',
    `${title.title}: ${out.generated} generated, ${out.coming_soon} coming soon`);
  res.json(out);
}));

// Nested rows: enums/URL schemes/ranges validated, episode and
// source references must belong to THIS title.
async function cleanNested(table, body, titleId, subId = null) {
  const out = { ...body };
  const enums = {
    episodes: { status: ['ready', 'processing', 'no_source', 'upcoming'] },
    sources: { kind: ['embed', 'direct_upload', 'remote_link'],
      storage: ['r2_oracle', 'bunny'],
      status: ['ready', 'broken', 'processing', 'unchecked'] },
    tracks: { kind: ['audio', 'subtitle'] },
  }[table] || {};
  for (const [f, allowed] of Object.entries(enums))
    if (out[f] !== undefined && out[f] !== null
        && !allowed.includes(out[f])) return { error: `${f} is not valid` };
  if (out.url !== undefined && out.url !== null && out.url !== ''
      && !isHttpUrl(out.url))
    return { error: 'url must be an http(s) link' };
  // Embed allowlist (exact host) on nested source writes —
  // including a PUT that only flips kind to embed or only
  // changes the URL of an existing embed row.
  if (table === 'sources') {
    let kind = out.kind, url = out.url;
    if ((kind === undefined || url === undefined) && subId
        && isUuid(subId)) {
      const existing = (await q(
        'SELECT kind,url FROM sources WHERE id=$1 AND title_id=$2',
        [subId, titleId]).catch(() => ({ rows: [] }))).rows[0];
      if (existing) {
        if (kind === undefined) kind = existing.kind;
        if (url === undefined) url = existing.url;
      }
    }
    if (kind === 'embed' && url) {
      const embed = validateEmbedUrl(url,
        await loadEmbedAllowlist());
      if (!embed.ok) return { error: embed.reason, code: embed.code };
    }
  }
  for (const f of ['name', 'quality', 'container', 'broken_reason',
      'language', 'codec', 'channels', 'origin', 'storage',
      'size_label', 'format'])
    if (out[f] !== undefined) out[f] = capStr(out[f], 300);
  if (table === 'episodes') {
    for (const [f, max] of [['season', 1000], ['episode', 100000]])
      if (out[f] !== undefined) {
        const n = parseInt(out[f], 10);
        if (!Number.isInteger(n) || n < 0 || n > max)
          return { error: `${f} is not valid` };
        out[f] = n;
      }
    if (out.air_date !== undefined) out.air_date = validDate(out.air_date);
    if (out.runtime_min !== undefined)
      out.runtime_min = out.runtime_min == null ? null
        : clampInt(out.runtime_min, { min: 1, max: 10000 });
  }
  for (const f of ['is_default', 'auto_filled'])
    if (out[f] !== undefined) out[f] = out[f] === true;
  if (table === 'download_links' && out.quality !== undefined)
    out.quality = normalizeQuality(out.quality) || out.quality;
  if (out.episode_id) {
    if (!isUuid(out.episode_id)) return { error: 'episode_id is not valid' };
    const hit = await q(
      'SELECT 1 FROM episodes WHERE id=$1 AND title_id=$2',
      [out.episode_id, titleId]);
    if (!hit.rows[0])
      return { error: 'episode_id does not belong to this title' };
  }
  if (out.source_id) {
    if (!isUuid(out.source_id)) return { error: 'source_id is not valid' };
    const hit = await q(
      'SELECT 1 FROM sources WHERE id=$1 AND title_id=$2',
      [out.source_id, titleId]);
    if (!hit.rows[0])
      return { error: 'source_id does not belong to this title' };
  }
  if (out.provider_id && !isUuid(out.provider_id))
    return { error: 'provider_id is not valid' };
  return { body: out };
}

function nested(resource, table, fields, required) {
  const base = `/v1/admin/titles/:id/${resource}`;
  router.get(base, wrap(async (req, res) => {
    if (!hasDb()) return notConnected(res);
    if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
    const { rows } = await q(`SELECT * FROM ${table} WHERE title_id=$1 ORDER BY created_at LIMIT 2000`,
      [req.params.id]);
    res.json({ connected: true, items: rows });
  }));
  router.post(base, requireDb, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return bad(res, 'Invalid title id');
    // Download / audio-track backend OFF for now (v1.0.30).
    if (table === 'download_links')
      return res.status(501).json({ ok: false, connected: true,
        code: 'download_disabled',
        error: 'Download is off for now — it will be turned on later' });
    if (table === 'tracks'
        && String(req.body?.kind || '').toLowerCase() === 'audio')
      return res.status(501).json({ ok: false, connected: true,
        code: 'audio_disabled',
        error: 'Audio track is off for now — it will be turned on later' });
    const cleaned = await cleanNested(table, req.body || {}, req.params.id);
    if (cleaned.error) return bad(res, cleaned.error);
    const body = cleaned.body;
    for (const f of required) if (body[f] === undefined || body[f] === '')
      return bad(res, `${f} is required`);
    // Download links: one row per quality+episode — posting
    // the same quality again updates its link, never duplicates.
    if (table === 'download_links') {
      const dl = await upsertDownloadLinks(req.params.id, [body],
        { episodeId: body.episode_id || null,
          autoFilled: body.auto_filled === true });
      await audit(req, 'content', `${resource} added`, req.params.id);
      return res.status(201).json({ connected: true,
        item: dl.attached[0] || null, warnings: dl.warnings });
    }
    const cols = ['title_id', ...fields.filter((f) => body[f] !== undefined)];
    const vals = [req.params.id, ...cols.slice(1).map((f) => body[f])];
    const { rows } = await q(`INSERT INTO ${table} (${cols.join(',')})
      VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
    await audit(req, 'content', `${resource} added`, req.params.id);
    let statusNote = null;
    if (table === 'sources') {
      const t = (await q('SELECT * FROM titles WHERE id=$1',
        [req.params.id])).rows[0];
      if (t) statusNote = (await afterSourceSave(t)).status_note;
    }
    res.status(201).json({ connected: true, item: rows[0],
      status_note: statusNote });
  }));
  router.put(`${base}/:subId`, requireDb, wrap(async (req, res) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.subId))
      return bad(res, 'Invalid id');
    if (table === 'download_links')
      return res.status(501).json({ ok: false, connected: true,
        code: 'download_disabled',
        error: 'Download is off for now — it will be turned on later' });
    if (table === 'tracks'
        && String(req.body?.kind || '').toLowerCase() === 'audio')
      return res.status(501).json({ ok: false, connected: true,
        code: 'audio_disabled',
        error: 'Audio track is off for now — it will be turned on later' });
    const cleaned = await cleanNested(table, req.body || {},
      req.params.id, req.params.subId);
    if (cleaned.error) return bad(res, cleaned.error);
    const body = cleaned.body;
    const cols = fields.filter((f) => body[f] !== undefined);
    if (!cols.length) return bad(res, 'Nothing to update');
    const { rows } = await q(`UPDATE ${table}
      SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')}
      WHERE id=$${cols.length + 1} AND title_id=$${cols.length + 2} RETURNING *`,
      [...cols.map((c) => body[c]), req.params.subId, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    let statusNote = null;
    if (table === 'sources') {
      const t = (await q('SELECT * FROM titles WHERE id=$1',
        [req.params.id])).rows[0];
      if (t) statusNote = (await afterSourceSave(t)).status_note;
    }
    res.json({ connected: true, item: rows[0],
      status_note: statusNote });
  }));
  router.delete(`${base}/:subId`, requireDb, wrap(async (req, res) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.subId))
      return bad(res, 'Invalid id');
    const { rows } = await q(
      `DELETE FROM ${table} WHERE id=$1 AND title_id=$2 RETURNING id`,
      [req.params.subId, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    let statusNote = null;
    if (table === 'sources') {
      const t = (await q('SELECT * FROM titles WHERE id=$1',
        [req.params.id])).rows[0];
      if (t) statusNote = (await afterSourceSave(t)).status_note;
    }
    res.json({ ok: true, status_note: statusNote });
  }));
}
nested('episodes', 'episodes',
  ['season', 'episode', 'name', 'air_date', 'runtime_min', 'status'], ['season', 'episode']);
nested('sources', 'sources',
  ['episode_id', 'provider_id', 'kind', 'url', 'storage', 'quality', 'container',
   'status', 'broken_reason'], ['kind']);
nested('tracks', 'tracks',
  ['episode_id', 'source_id', 'kind', 'language', 'is_default', 'codec',
   'channels', 'origin', 'storage', 'url'], ['kind', 'language']);
nested('download-links', 'download_links',
  ['episode_id', 'quality', 'url', 'size_label', 'format', 'auto_filled'],
  ['quality', 'url']);

router.checkSourceUrl = checkSourceUrl;
router.titleSearchWhere = titleSearchWhere;
router.processingDetail = processingDetail;
module.exports = router;
