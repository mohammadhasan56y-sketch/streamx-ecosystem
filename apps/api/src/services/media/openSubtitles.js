'use strict';
// OpenSubtitles search + download (admin Track Manager).
// Real API only: no saved key = honest not_connected, a rejected
// key = failed with the provider's reason. Search results carry
// already_added when the subtitle is already a track on the
// title (matched by OpenSubtitles file id stored in
// tracks.origin as 'opensubtitles:<fileId>', or by URL), so the
// popup can tick/disable it instead of adding a duplicate.
const { q } = require('../../repositories/db');
const { providerInstance } = require('./providerInstances');

const API_BASE = 'https://api.opensubtitles.com/api/v1';
const USER_AGENT = 'STREAMX v1.0.14';
const LANG_NAMES = { bn: 'Bangla', en: 'English', hi: 'Hindi',
  ur: 'Urdu', ar: 'Arabic', es: 'Spanish', fr: 'French',
  de: 'German', pt: 'Portuguese', ru: 'Russian', ja: 'Japanese',
  ko: 'Korean', zh: 'Chinese', ta: 'Tamil', te: 'Telugu',
  tr: 'Turkish', ml: 'Malayalam', kn: 'Kannada', mr: 'Marathi',
  pa: 'Punjabi', id: 'Indonesian', th: 'Thai', fa: 'Persian' };
const NAME_TO_CODE = Object.fromEntries(
  Object.entries(LANG_NAMES).map(([c, n]) => [n.toLowerCase(), c]));
NAME_TO_CODE.bengali = 'bn';
NAME_TO_CODE['zh-cn'] = 'zh';

function langCode(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return null;
  if (LANG_NAMES[v]) return v;
  if (NAME_TO_CODE[v]) return NAME_TO_CODE[v];
  return /^[a-z]{2,3}$/.test(v) ? v : null;
}
const langName = (code) => LANG_NAMES[code] || code || null;

// Login token cache per instance (OpenSubtitles tokens live ~24h;
// re-login only when missing/expired or rejected once).
const tokenCache = new Map(); // instanceId -> {token, at}
async function authToken(inst, fetchImpl) {
  const username = inst.fields.username;
  const password = inst.fields.password;
  if (!username || !password) return null;
  const hit = tokenCache.get(inst.id);
  if (hit && Date.now() - hit.at < 12 * 3600 * 1000) return hit.token;
  const r = await fetchImpl(`${API_BASE}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json',
      'Api-Key': inst.apiKey, 'User-Agent': USER_AGENT },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data?.token) return null;
  tokenCache.set(inst.id, { token: data.token, at: Date.now() });
  return data.token;
}

async function osFetch(inst, path, fetchImpl, options = {},
    retried = false) {
  const token = await authToken(inst, fetchImpl).catch(() => null);
  const r = await fetchImpl(`${API_BASE}${path}`, {
    ...options,
    headers: { 'Api-Key': inst.apiKey, 'User-Agent': USER_AGENT,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}) },
    signal: AbortSignal.timeout(15000),
  });
  // Stale cached login token (key rotated): clear + retry once.
  if (r.status === 401 && token && !retried) {
    tokenCache.delete(inst.id);
    return osFetch(inst, path, fetchImpl, options, true);
  }
  let data = null;
  try {
    data = typeof r.text === 'function'
      ? JSON.parse(String(await r.text()).slice(0, 1048576) || 'null')
      : await r.json();
  } catch { /* non-JSON */ }
  return { status: r.status, ok: r.ok, data };
}

const notConnected = () => ({
  ok: false, status: 501, code: 'not_connected', connected: false,
  error: 'OpenSubtitles is not connected — add its API key in '
    + 'API Keys (Subtitles > OpenSubtitles), then search again. '
    + 'You can still paste a subtitle link manually.',
});
// A saved instance whose key no longer decrypts (encryption-key
// rotation) is NOT "not connected" — say what actually happened
// so the owner re-saves instead of hunting a missing key.
const keyUnreadable = (inst) => ({
  ok: false, status: 501, code: 'key_unreadable', connected: false,
  saved: true, provider_status: inst.status,
  error: 'OpenSubtitles key is saved but could not be read '
    + '(the encryption key may have changed) — open API Keys > '
    + 'OpenSubtitles and save the key again, then search. '
    + 'You can still paste a subtitle link manually.',
});
// Search/add verdicts persist to the instance: a working saved
// key heals unchecked/failed to Ready, a rejected key becomes
// Failed with the reason — API Keys and search share one truth.
async function persistVerdict(inst, status, note) {
  try {
    const { q: qq } = require('../../repositories/db');
    await qq(`UPDATE api_keys SET status=$1,check_note=$2,
                last_checked_at=now() WHERE id=$3`,
      [status, note, inst.id]);
    require('./providerInstances')
      .invalidateProviderInstances('opensubtitles');
  } catch { /* verdict persistence never breaks search */ }
}
async function resolveInstance() {
  const inst = await providerInstance('opensubtitles')
    .catch(() => null);
  if (!inst) return { error: notConnected() };
  if (!inst.apiKey) return { error: keyUnreadable(inst) };
  return { inst };
}

// Resolve the title a search/add belongs to (for already_added):
// explicit title id, else TMDB/IMDb id match in the library.
async function resolveLibraryTitle({ titleId, tmdbId, imdbId }) {
  const { isUuid } = require('../../utils/validation');
  if (titleId && isUuid(titleId)) {
    const { rows } = await q(
      'SELECT id,title,tmdb_id,imdb_id FROM titles WHERE id=$1',
      [titleId]).catch(() => ({ rows: [] }));
    if (rows[0]) return rows[0];
  }
  const tmdbNum = Number(tmdbId);
  if (Number.isInteger(tmdbNum) && tmdbNum > 0) {
    const { rows } = await q(
      'SELECT id,title,tmdb_id,imdb_id FROM titles WHERE tmdb_id=$1',
      [tmdbNum]).catch(() => ({ rows: [] }));
    if (rows[0]) return rows[0];
  }
  if (imdbId) {
    const { rows } = await q(
      'SELECT id,title,tmdb_id,imdb_id FROM titles WHERE imdb_id=$1',
      [String(imdbId)]).catch(() => ({ rows: [] }));
    if (rows[0]) return rows[0];
  }
  return null;
}

async function addedTracks(titleId) {
  if (!titleId) return [];
  const { rows } = await q(
    `SELECT id,language,url,origin FROM tracks
     WHERE title_id=$1 AND kind='subtitle'`, [titleId])
    .catch(() => ({ rows: [] }));
  return rows;
}
const fileIdOfTrack = (t) => {
  const m = String(t.origin || '').match(/opensubtitles:(\d+)/i);
  return m ? m[1] : null;
};

// Search cache (quota/egress): same query+language+ids within
// 5 minutes answers from memory; already_added is recomputed
// fresh on every call so a just-added subtitle ticks at once.
const searchCache = new Map();
async function searchSubtitles(params, fetchImpl = fetch) {
  // A saved key searches even when its card still says
  // unchecked/failed — the search itself is the real check.
  const { inst, error } = await resolveInstance();
  if (error) return error;
  const query = String(params.q || params.title || '')
    .trim().slice(0, 200);
  const language = langCode(params.language || params.languages);
  const tmdbRaw = Number(params.tmdbId || params.tmdb_id);
  const tmdbId = Number.isInteger(tmdbRaw) && tmdbRaw > 0
    ? tmdbRaw : null;
  const imdbRaw = String(params.imdbId || params.imdb_id || '');
  const imdbId = /^tt\d{5,12}$/i.test(imdbRaw) ? imdbRaw : null;
  const intIn = (v, min, max) => {
    const n = parseInt(v, 10);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  params = { ...params,
    year: intIn(params.year, 1800, 2200),
    season: intIn(params.season, 0, 1000),
    episode: intIn(params.episode, 0, 100000) };
  if (!query && !tmdbId && !imdbId)
    return { ok: false, status: 400, code: 'query_required',
      error: 'Write the title first (or send tmdbId/imdbId)' };

  const title = await resolveLibraryTitle({
    titleId: params.titleId || params.title_id,
    tmdbId, imdbId });
  const tracks = await addedTracks(title?.id);
  const addedFileIds = new Set(tracks.map(fileIdOfTrack)
    .filter(Boolean));
  const addedUrls = new Set(tracks.map((t) => t.url).filter(Boolean));
  const addedLanguages = new Set(tracks.map(
    (t) => langCode(t.language) || String(t.language || '')
      .toLowerCase()));

  const cacheKey = [inst.id, query.toLowerCase(), language || '',
    tmdbId || '', imdbId || '', params.year || '',
    params.season || '', params.episode || ''].join('|');
  let raw = null, cached = false;
  const hit = searchCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
    raw = hit.value; cached = true;
  } else {
    const qs = new URLSearchParams();
    if (query) qs.set('query', query);
    if (language) qs.set('languages', language);
    if (tmdbId) qs.set('tmdb_id', String(tmdbId));
    if (imdbId) qs.set('imdb_id',
      String(imdbId).replace(/^tt/i, ''));
    if (params.year) qs.set('year', String(params.year));
    if (params.season) qs.set('season_number', String(params.season));
    if (params.episode)
      qs.set('episode_number', String(params.episode));
    if (params.type) qs.set('type',
      /series|tv/i.test(String(params.type)) ? 'episode' : 'movie');
    qs.set('order_by', 'download_count');
    qs.set('order_direction', 'desc');
    let r;
    try {
      r = await osFetch(inst, `/subtitles?${qs}`, fetchImpl);
    } catch {
      return { ok: false, status: 502, code: 'provider_unreachable',
        error: 'OpenSubtitles could not be reached — try again, '
          + 'or paste a subtitle link manually' };
    }
    if (r.status === 401 || r.status === 403) {
      await persistVerdict(inst, 'failed',
        'OpenSubtitles rejected the saved API key at search — '
        + 'check it in API Keys and save again');
      return { ok: false, status: 502, code: 'provider_rejected',
        connected: false, saved: true,
        error: 'OpenSubtitles rejected the saved API key — check '
          + 'it in API Keys and save again' };
    }
    if (!r.ok)
      return { ok: false, status: 502, code: 'provider_error',
        error: `OpenSubtitles search failed (HTTP ${r.status})` };
    raw = Array.isArray(r.data?.data) ? r.data.data : [];
    if (searchCache.size > 100) searchCache.clear();
    searchCache.set(cacheKey, { at: Date.now(), value: raw });
  }

  const items = raw.slice(0, 50).map((entry) => {
    const a = entry.attributes || {};
    const file = (a.files || [])[0] || {};
    const fileId = file.file_id ?? null;
    const code = langCode(a.language) || language;
    const already = !!((fileId != null
        && addedFileIds.has(String(fileId)))
      || (a.url && addedUrls.has(a.url)));
    return {
      id: fileId, fileId, file_id: fileId,
      subtitle_id: entry.id || null,
      language: langName(code), languageCode: code,
      language_code: code,
      release: a.release || file.file_name || a.feature_details?.title
        || null,
      name: file.file_name || a.release || null,
      file_name: file.file_name || null,
      format: a.format || (file.file_name || '').split('.').pop()
        || null,
      downloads: a.download_count ?? null,
      download_count: a.download_count ?? null,
      rating: a.ratings ?? null,
      fps: a.fps ?? null,
      hearing_impaired: !!a.hearing_impaired,
      uploader: a.uploader?.name || null,
      feature: a.feature_details ? {
        title: a.feature_details.title || null,
        year: a.feature_details.year || null,
        tmdb_id: a.feature_details.tmdb_id || null,
        imdb_id: a.feature_details.imdb_id
          ? `tt${a.feature_details.imdb_id}` : null,
        type: a.feature_details.feature_type || null,
      } : null,
      // No direct URL from search: POST /admin/subtitles/add
      // downloads it (WebVTT) through the API.
      url: null,
      already_added: already,
      alreadyAdded: already,
      language_already_added: code
        ? addedLanguages.has(code) : false,
      source: 'OpenSubtitles',
    };
  });
  if (inst.status !== 'ready')
    await persistVerdict(inst, 'ready',
      'OpenSubtitles accepted the saved API key (search verified)');
  return { ok: true, connected: true, cached,
    provider_status: 'ready',
    query, language, language_name: langName(language),
    title_id: title?.id || null,
    total: items.length, items, results: items };
}

// Download one subtitle file as WebVTT and (when the title is
// already in the library) save it as a track at once. The
// returned URL is OpenSubtitles' signed link; the track row
// remembers the file id so search can tick it as added.
async function addSubtitle(params, fetchImpl = fetch) {
  const { inst, error } = await resolveInstance();
  if (error) return error;
  const fileIdRaw = params.fileId ?? params.file_id ?? params.id;
  const fileId = /^\d{1,20}$/.test(String(fileIdRaw ?? ''))
    ? String(fileIdRaw) : null;
  if (!fileId)
    return { ok: false, status: 400, code: 'file_id_required',
      error: 'fileId is required (from the search result)' };
  const code = langCode(params.language) || 'bn';
  const language = langName(code) || String(params.language || 'Bangla');
  const title = await resolveLibraryTitle({
    titleId: params.titleId || params.title_id,
    tmdbId: params.tmdbId || params.tmdb_id,
    imdbId: params.imdbId || params.imdb_id });
  const tracks = await addedTracks(title?.id);
  const existing = tracks.find(
    (t) => fileIdOfTrack(t) === String(fileId));
  if (existing)
    return { ok: true, connected: true, already_added: true,
      item: { id: existing.id, language: existing.language,
        url: existing.url, source: 'OpenSubtitles',
        fileId, already_added: true } };

  let r;
  try {
    r = await osFetch(inst, '/download', fetchImpl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file_id: Number(fileId),
        sub_format: 'webvtt' }),
    });
  } catch {
    return { ok: false, status: 502, code: 'provider_unreachable',
      error: 'OpenSubtitles could not be reached — try again' };
  }
  if (r.status === 401 || r.status === 403)
    return { ok: false, status: 502, code: 'provider_rejected',
      error: 'OpenSubtitles rejected the download — the saved '
        + 'username/password may be needed for downloads; check '
        + 'API Keys > OpenSubtitles' };
  if (!r.ok || !r.data?.link)
    return { ok: false, status: 502, code: 'download_failed',
      error: `OpenSubtitles download failed (HTTP ${r.status})`
        + (r.data?.message ? ` — ${r.data.message}` : '') };

  const item = { language, languageCode: code, url: r.data.link,
    source: 'OpenSubtitles', fileId,
    file_name: r.data.file_name || null,
    remaining: r.data.remaining ?? null,
    already_added: false };
  if (title) {
    const { rows } = await q(
      `INSERT INTO tracks (title_id,kind,language,url,origin,storage)
       VALUES ($1,'subtitle',$2,$3,$4,'opensubtitles') RETURNING id`,
      [title.id, language, item.url, `opensubtitles:${fileId}`])
      .catch(() => ({ rows: [] }));
    item.id = rows[0]?.id || null;
    item.title_id = title.id;
    item.saved = !!rows[0];
  }
  return { ok: true, connected: true, item, url: item.url };
}

module.exports = { searchSubtitles, addSubtitle, langCode, langName,
  LANG_NAMES };
