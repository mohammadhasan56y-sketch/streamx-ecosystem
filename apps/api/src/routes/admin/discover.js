'use strict';
// Admin Discover + Add Content lookup (TMDB/OMDb, key-gated, honest
// not_connected). One camelCase item contract for the admin frontend
// (tmdbId/poster/inLibrary/...), snake_case aliases kept for compatibility.
// Search box accepts: title name, TMDB ID, TMDB link, IMDb ID/link.
const express = require('express');
const { q } = require('../../repositories/db');
const { wrap, bad, noStore } = require('../../utils/http');
const { catalogCounts } = require('../../services/catalog/catalogCounts');
const { hasDb } = require('../../repositories/db');
// Same ONE count source as dashboard + library (no lagging copy).
const countsOrNull = async () => hasDb()
  ? catalogCounts().catch(() => null) : null;
const { parseDiscoverQuery } = require('../../services/catalog/detectQuery');
const { providerInstance } =
  require('../../services/media/providerInstances');
const { baseUrl: normalizeBase, omdbUrl, TMDB_DEFAULT_BASE } =
  require('../../services/media/providerCheck');
const meta = require('../../services/catalog/metadata');
const { deriveTitleType, animationKind, isAnimationType } =
  require('../../services/catalog/titleType');

const router = express.Router();

const LANG_NAMES = { bn: 'Bangla', en: 'English', hi: 'Hindi', ur: 'Urdu',
  ko: 'Korean', tr: 'Turkish', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam',
  kn: 'Kannada', mr: 'Marathi', pa: 'Punjabi', ar: 'Arabic', es: 'Spanish',
  fr: 'French', ja: 'Japanese', zh: 'Chinese', th: 'Thai', id: 'Indonesian',
  fa: 'Persian' };
const COUNTRY_NAMES = { BD: 'Bangladesh', IN: 'India', US: 'United States',
  GB: 'United Kingdom', KR: 'South Korea', TR: 'Turkey', PK: 'Pakistan',
  JP: 'Japan', CN: 'China', FR: 'France', ES: 'Spain' };

// Short in-memory caches: Discover was re-fetching 7 TMDB feeds + 7
// library queries on every page open (slow + Supabase egress). Rows and
// details now cache for minutes; the provider key for a minute.
const respCache = new Map(); // cacheKey -> {at, value}
const ROWS_TTL = 5 * 60 * 1000, DETAIL_TTL = 10 * 60 * 1000;
function cacheGet(map, k, ttl) {
  const hit = map.get(k);
  return hit && Date.now() - hit.at < ttl ? hit.value : undefined;
}
function cacheSet(map, k, value) {
  if (map.size > 200) map.clear();
  map.set(k, { at: Date.now(), value });
  return value;
}
// Called on every title / api-key mutation: a title just added to
// (or removed from) the Library must leave (or re-enter) the row
// feeds at once, never after the 5-minute row TTL.
function invalidateDiscoverCache() { respCache.clear(); }

// First READY saved instance wins (unlimited instances per provider);
// env key overrides. Returns { apiKey, baseUrl, id, label, status }.
async function providerKey(provider, envName, envBaseName) {
  if (process.env[envName])
    return { apiKey: process.env[envName],
      baseUrl: process.env[envBaseName] || null, id: 'env',
      label: 'Environment', status: 'ready', fields: {} };
  const inst = await providerInstance(provider);
  if (!inst || !inst.apiKey) return null;
  return inst;
}

async function tmdbFetch(inst, path) {
  const key = inst.apiKey;
  const base = normalizeBase({ base_url: inst.baseUrl }, TMDB_DEFAULT_BASE);
  const isBearer = key.split('.').length === 3 && key.length > 60;
  const sep = path.includes('?') ? '&' : '?';
  const url = isBearer
    ? `${base}${path}`
    : `${base}${path}${sep}api_key=${encodeURIComponent(key)}`;
  const r = await fetch(url, {
    headers: isBearer ? { Authorization: `Bearer ${key}` } : undefined,
    signal: AbortSignal.timeout(10000),
  });
  let data = null;
  try {
    data = typeof r.text === 'function'
      ? JSON.parse(String(await r.text()).slice(0, 2097152) || 'null')
      : await r.json();
  } catch { /* non-JSON */ }
  return { status: r.status, ok: r.ok, data };
}

// Library truth for Discover: a title counts as In Library only
// while it is really in the Library (status <> 'trash' — a trashed
// title is discoverable again). TMDB ids are per-media-type, so a
// movie and a series sharing a numeric TMDB id are different
// titles; IMDb ids match case-insensitively.
const typeFamily = (t) => (/series/.test(String(t || '')) ? 'series' : 'movie');
const normTitle = (t) => String(t || '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
async function markInLibrary(items) {
  if (!hasDb() || !items.length)
    return items.map((i) => ({ ...i, inLibrary: false,
      in_library: false, libraryId: null, library_id: null }));
  const tmdbIds = items.map((i) => i.tmdbId).filter(Boolean);
  const imdbIds = items.map((i) => i.imdbId).filter(Boolean);
  // Title fallback: a title added manually (no TMDB/IMDb id
  // saved) is still In Library — match normalized title +
  // year + movie/series family, the same truth the admin
  // page used to guess client-side. Year must agree when
  // both sides know it, so a remake never hides the original.
  const titles = [...new Set(items.map((i) => normTitle(i.title))
    .filter(Boolean))];
  const { rows } = await q(
    `SELECT id,sx_id,tmdb_id,imdb_id,type,title,release_date
     FROM titles
     WHERE status <> 'trash'
       AND (tmdb_id = ANY($1::bigint[])
         OR lower(imdb_id) = ANY($2::text[])
         OR trim(lower(regexp_replace(title,'[^a-zA-Z0-9]+',' ','g')))
              = ANY($3::text[]))`,
    [tmdbIds.length ? tmdbIds : [0],
     imdbIds.length ? imdbIds.map((x) => String(x).toLowerCase()) : [''],
     titles.length ? titles : ['']])
    .catch(async () => q(
      `SELECT id,sx_id,tmdb_id,imdb_id,type,title,release_date
       FROM titles WHERE status <> 'trash'
         AND (tmdb_id = ANY($1::bigint[])
           OR lower(imdb_id) = ANY($2::text[]))`,
      [tmdbIds.length ? tmdbIds : [0],
       imdbIds.length ? imdbIds.map((x) => String(x).toLowerCase()) : ['']]));
  const yearOfRow = (r) => r.release_date
    ? Number(String(r.release_date instanceof Date
        ? r.release_date.toISOString() : r.release_date).slice(0, 4)) || null
    : null;
  return items.map((i) => {
    const hit = rows.find((r) =>
      (i.tmdbId && String(r.tmdb_id) === String(i.tmdbId)
        && typeFamily(r.type) === typeFamily(i.type))
      || (i.imdbId && r.imdb_id
        && String(r.imdb_id).toLowerCase() === String(i.imdbId).toLowerCase()))
      || rows.find((r) => normTitle(r.title) === normTitle(i.title)
        && typeFamily(r.type) === typeFamily(i.type)
        && (!i.year || !yearOfRow(r)
          || Number(i.year) === yearOfRow(r)));
    const inLibrary = !!hit;
    return { ...i, inLibrary, in_library: inLibrary,
      libraryId: hit?.id || null, library_id: hit?.id || null,
      sxId: hit?.sx_id || null, sx_id: hit?.sx_id || null };
  });
}
// Row feeds (trending/popular/every Discover row) never show a
// title already in the Library — only an explicit search may,
// with the In Library badge. Filtering happens on EVERY response
// after a fresh markInLibrary, and the cache stores the RAW feed,
// so add/trash/restore is reflected immediately in both directions.
const excludeInLibrary = (items) => items.filter((i) => !i.inLibrary);
// Unreleased = release date in the future. Trending rows never
// carry one (owner v1.0.18); other rows/search flag it
// upcoming so the card can badge Coming Soon.
const isFutureItem = (i) => !!i.releaseDate
  && String(i.releaseDate).slice(0, 10)
    > new Date().toISOString().slice(0, 10);
const flagUpcoming = (items) => items.map((i) => ({
  ...i, upcoming: isFutureItem(i),
  release_status: isFutureItem(i) ? 'upcoming' : 'released' }));
// One title once: dedupe by TMDB/IMDb id + type family, then
// normalized title+year (TMDB multi/search can repeat a title
// across feeds and inside one feed).
function dedupeItems(items) {
  const seen = new Set(), out = [];
  for (const i of items || []) {
    const keys = [
      i.tmdbId ? `tmdb:${typeFamily(i.type)}:${i.tmdbId}` : null,
      i.imdbId ? `imdb:${String(i.imdbId).toLowerCase()}` : null,
      `t:${typeFamily(i.type)}:${normTitle(i.title)}:${i.year || ''}`,
    ].filter(Boolean);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(i);
  }
  return out;
}

const img = (path, size = 'w500') =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;

// Canonical admin item shape (camelCase) + snake_case aliases.
function tmdbItem(r, type) {
  // Animation two types (v1.0.23): TMDB genre 16 + media type
  // movie -> animation_movie (single), tv -> animation_series
  // (episodes). Search rows carry genre_ids, detail rows genres.
  const mediaType = deriveTitleType({
    type: type || r.media_type,
    media_type: r.media_type
      || (type === 'series' ? 'tv' : type === 'movie' ? 'movie' : null),
    genres: r.genres, genre_ids: r.genre_ids,
    seasons: r.seasons, number_of_episodes: r.number_of_episodes });
  const releaseDate = r.release_date || r.first_air_date || null;
  return {
    id: r.id, tmdbId: r.id, tmdb_id: r.id,
    imdbId: r.imdb_id || r.external_ids?.imdb_id || null,
    imdb_id: r.imdb_id || r.external_ids?.imdb_id || null,
    title: r.title || r.name,
    originalTitle: r.original_title || r.original_name || null,
    year: releaseDate ? releaseDate.slice(0, 4) : null,
    releaseDate,
    type: mediaType,
    animation_kind: animationKind(mediaType),
    is_animation: isAnimationType(mediaType),
    tmdb_media_type: ['series', 'animation_series']
      .includes(mediaType) ? 'tv' : 'movie',
    media_type: ['series', 'animation_series']
      .includes(mediaType) ? 'tv' : 'movie',
    language: meta.normalizeLanguage(r.original_language),
    languages: meta.normalizeLanguages(
      [r.original_language].filter(Boolean)),
    rating: r.vote_average == null ? null
      : Math.round(r.vote_average * 10) / 10,
    imdbRating: null, imdb_rating: null,
    tmdbRating: r.vote_average == null ? null
      : Math.round(r.vote_average * 10) / 10,
    poster: img(r.poster_path), poster_url: img(r.poster_path),
    banner: img(r.backdrop_path, 'w1280'), backdrop: img(r.backdrop_path, 'w1280'),
    story: r.overview || null,
    genres: meta.normalizeGenres(r.genres || []),
  };
}

const mediaTypeOf = (t) => (t === 'series' ? 'series' : 'movie');
function detailItem(r, type) {
  const base = tmdbItem(r, type);
  const cast = (r.credits?.cast || []).slice(0, 24).map((c) => ({
    name: c.name, character: c.character || null,
    photo: img(c.profile_path, 'w185'),
  }));
  const screenshots = (r.images?.backdrops || []).slice(0, 12)
    .map((b) => img(b.file_path, 'w780')).filter(Boolean);
  const trailer = (r.videos?.results || [])
    .find((v) => v.site === 'YouTube' && v.type === 'Trailer')
    || (r.videos?.results || []).find((v) => v.site === 'YouTube');
  const providers = r['watch/providers']?.results || {};
  // OTT auto: flatrate + free + ads across the regions the
  // audience actually uses, names folded to one spelling.
  const ott = meta.normalizeOtt(['BD', 'IN', 'US', 'GB'].flatMap(
    (cc) => ['flatrate', 'free', 'ads'].flatMap((kind) =>
      (providers[cc]?.[kind] || [])
        .map((p) => p.provider_name))));
  // Country: TMDB sends the canonical name itself
  // (production_countries[].name — Italy, not 'IT'); origin
  // codes map through the full ISO table as fallback.
  const country = meta.normalizeCountry(
    (r.production_countries || [])[0]?.name
    || (r.production_countries || [])[0]?.iso_3166_1
    || (r.origin_country || [])[0] || null);
  const countryCode = meta.countryCodeOf(country)
    || (r.production_countries || [])[0]?.iso_3166_1
    || (r.origin_country || [])[0] || null;
  // Age rating: every country's certification, folded to
  // 7+/13+/16+/18+ (PG-13, TV-MA, U/A 16+, 15, R15+...).
  const certOf = (cc) => {
    const rel = (r.release_dates?.results || [])
      .find((x) => x.iso_3166_1 === cc);
    const fromRelease = rel && (rel.release_dates || [])
      .map((d) => d.certification).find(Boolean);
    if (fromRelease) return fromRelease;
    const cr = (r.content_ratings?.results || [])
      .find((x) => x.iso_3166_1 === cc);
    return cr?.rating || null;
  };
  let certification = null, ageRating = null;
  const certCountries = ['US', 'BD', 'IN', 'GB', 'CA', 'AU',
    'KR', 'DE', 'FR', countryCode,
    ...(r.release_dates?.results || []).map((x) => x.iso_3166_1),
    ...(r.content_ratings?.results || []).map((x) => x.iso_3166_1)];
  for (const cc of [...new Set(certCountries.filter(Boolean))]) {
    const cert = certOf(cc);
    if (!cert) continue;
    const mapped = meta.normalizeAgeRating(cert);
    if (mapped) {
      certification = cert; ageRating = mapped; break;
    }
    if (!certification) certification = cert;
  }
  if (!ageRating && r.adult) ageRating = '18+';
  // Series runtime: episode_run_time is often [] on TMDB now;
  // last/next episode runtime is the real per-episode length.
  const runtime = r.runtime
    || (r.episode_run_time || []).find((v) => v > 0)
    || r.last_episode_to_air?.runtime
    || r.next_episode_to_air?.runtime || null;
  const languages = meta.normalizeLanguages([
    r.original_language,
    ...(r.spoken_languages || []).map((l) =>
      l.english_name || l.iso_639_1),
  ].filter(Boolean));
  return { ...base,
    runtime, country, countryCode,
    industry: meta.industryOf({ country, languages,
      type: mediaTypeOf(type) }),
    languages,
    language: languages[0] || base.language,
    ageRating, certification, cast, screenshots, ott,
    trailer: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
    episodes: ['series', 'animation_series'].includes(base.type)
      && Array.isArray(r.seasons)
      ? r.seasons.filter((s) => s.season_number > 0
            && s.season_number <= 1000).flatMap((s) =>
          Array.from({ length: Math.min(1000,
              Math.max(0, parseInt(s.episode_count, 10) || 0)) },
            (_, i) => ({
              season: s.season_number, episode: i + 1,
              status: 'no-source', autoAdd: true }))).slice(0, 2000)
      : undefined,
  };
}

async function tmdbDetail(inst, mediaType, id) {
  const ck = `detail:${inst.id}:${mediaType}:${id}`;
  const cached = cacheGet(respCache, ck, DETAIL_TTL);
  if (cached !== undefined) return cached;
  const kind = mediaType === 'series' ? 'tv' : 'movie';
  const append = 'credits,images,videos,external_ids,watch/providers,'
    + (kind === 'movie' ? 'release_dates' : 'content_ratings');
  const r = await tmdbFetch(inst, `/${kind}/${id}?append_to_response=${append}`);
  if (!r.ok || !r.data) return null;
  return cacheSet(respCache, ck, detailItem(r.data, mediaType));
}

// OMDb item in the SAME shape as a TMDB item (poster / rating /
// year / genres / story), so the admin poster grid renders both
// sources identically. OMDb search (s=) returns no rating/plot/
// genre — those live only on the detail record (i=) — so search
// results are enriched per imdbID below.
const omdbNum = (v) => (v == null || v === 'N/A' || v === ''
  ? null : Math.round(Number(v) * 10) / 10);
const omdbText = (v) => (v && v !== 'N/A' ? v : null);
function omdbItem(m, detail) {
  const d = detail && detail.Response !== 'False' ? detail : {};
  const rating = omdbNum(d.imdbRating ?? m.imdbRating);
  const released = omdbText(d.Released);
  const relDate = released && !Number.isNaN(Date.parse(released))
    ? new Date(released).toISOString().slice(0, 10) : null;
  const runtime = parseInt(d.Runtime, 10) || null;
  const languages = omdbText(d.Language)
    ? meta.normalizeLanguages(d.Language.split(',')) : [];
  const poster = omdbText(m.Poster) || omdbText(d.Poster);
  return {
    id: m.imdbID, tmdbId: null, tmdb_id: null,
    imdbId: m.imdbID, imdb_id: m.imdbID,
    title: m.Title, originalTitle: null,
    year: String(m.Year || d.Year || '').slice(0, 4) || null,
    releaseDate: relDate,
    type: deriveTitleType({
      type: (m.Type || d.Type) === 'series'
        || (m.Type || d.Type) === 'episode' ? 'series' : 'movie',
      genres: omdbText(d.Genre) ? d.Genre.split(',') : [] }),
    language: languages[0] || null, languages,
    rating, imdbRating: rating, tmdbRating: null,
    poster, poster_url: poster,
    banner: null, backdrop: null,
    story: omdbText(d.Plot) || omdbText(m.Plot),
    genres: omdbText(d.Genre)
      ? meta.normalizeGenres(d.Genre.split(',')) : [],
    runtime,
    country: meta.normalizeCountry(
      omdbText(d.Country)?.split(',')[0]),
    // OMDb 'PG-13'/'TV-MA' folds to 13+/18+ (was dropped on
    // save because the form contract is 7+/13+/16+/18+).
    ageRating: meta.normalizeAgeRating(omdbText(d.Rated)),
    certification: omdbText(d.Rated),
    cast: omdbText(d.Actors)
      ? d.Actors.split(',').map((name) => ({ name: name.trim(),
          character: null, photo: null })) : [],
    director: omdbText(d.Director),
    source: 'omdb',
  };
}
async function omdbFetch(inst, params) {
  const r = await fetch(omdbUrl({ base_url: inst.baseUrl },
    { apikey: inst.apiKey, r: 'json', ...params }),
    { signal: AbortSignal.timeout(10000) });
  let data = null;
  try {
    data = typeof r.text === 'function'
      ? JSON.parse(String(await r.text()).slice(0, 1048576) || 'null')
      : await r.json();
  } catch { /* non-JSON */ }
  return { status: r.status, ok: r.ok, data };
}

const ROW_FEEDS = [
  ['Trending Movies', '/trending/movie/week', 'movie'],
  ['Trending Series', '/trending/tv/week', 'series'],
  ['Animation', '/discover/movie?with_genres=16', 'movie'],
  ['Animation Series', '/discover/tv?with_genres=16', 'series'],
  ['Bangla', '/discover/movie?with_original_language=bn', 'movie'],
  ['Hindi', '/discover/movie?with_original_language=hi', 'movie'],
  ['Pakistani Drama', '/discover/tv?with_original_language=ur', 'series'],
  ['Korean', '/discover/movie?with_original_language=ko', 'movie'],
];

// Preview-2 Discover groups: TMDB and OMDb are separate tabs and
// each carries the same ~12 groups as long lines (not poster
// rows). Clicking a group line opens that group's titles, 50 per
// page with Next/Prev. TMDB groups are real discover/trending
// feeds by original language / genre. OMDb has NO category
// browse at all (title search only), so an OMDb group is an
// honest title search for a word common in that cinema — the
// response note says so, never claimed as a real category feed.
const GROUPS = [
  { id: 'trending-movies', label: 'Trending Movies', kind: 'Movies',
    tmdb: ['/trending/movie/week', 'movie'], omdb: ['Avengers', 'movie'] },
  { id: 'trending-series', label: 'Trending Series', kind: 'Series',
    tmdb: ['/trending/tv/week', 'series'], omdb: ['Game', 'series'] },
  { id: 'bollywood', label: 'Bollywood', kind: 'Hindi Movies',
    tmdb: ['/discover/movie?with_original_language=hi&with_origin_country=IN&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Dil', 'movie'] },
  { id: 'hollywood', label: 'Hollywood', kind: 'English Movies',
    tmdb: ['/discover/movie?with_original_language=en&with_origin_country=US&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Mission', 'movie'] },
  { id: 'bangla', label: 'Bangla', kind: 'Bangla Movies',
    tmdb: ['/discover/movie?with_original_language=bn&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Prem', 'movie'] },
  { id: 'urdu', label: 'Urdu', kind: 'Urdu Series',
    tmdb: ['/discover/tv?with_original_language=ur&sort_by=popularity.desc&include_adult=false', 'series'],
    omdb: ['Mohabbat', 'series'] },
  { id: 'arabic', label: 'Arabic', kind: 'Arabic Movies',
    tmdb: ['/discover/movie?with_original_language=ar&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Arabian', 'movie'] },
  { id: 'korean', label: 'Korean', kind: 'Korean Movies & Drama',
    tmdb: ['/discover/movie?with_original_language=ko&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Love', 'series'] },
  { id: 'anime', label: 'Anime', kind: 'Anime Series',
    tmdb: ['/discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc&include_adult=false', 'series'],
    omdb: ['Dragon', 'series'] },
  { id: 'tamil', label: 'Tamil', kind: 'Tamil Movies',
    tmdb: ['/discover/movie?with_original_language=ta&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Kadhal', 'movie'] },
  { id: 'telugu', label: 'Telugu', kind: 'Telugu Movies',
    tmdb: ['/discover/movie?with_original_language=te&sort_by=popularity.desc&include_adult=false', 'movie'],
    omdb: ['Prema', 'movie'] },
  { id: 'turkish', label: 'Turkish', kind: 'Turkish Series',
    tmdb: ['/discover/tv?with_original_language=tr&sort_by=popularity.desc&include_adult=false', 'series'],
    omdb: ['Ask', 'series'] },
];
const GROUP_LIST = GROUPS.map(({ id, label, kind }) => ({ id, label, kind }));
const GROUP_PER_PAGE = 50;

router.get('/v1/admin/discover', wrap(async (req, res) => {
  noStore(res);
  // Frontend sends phase=, API originally read source= — accept both.
  const source = (req.query.source || req.query.phase) === 'omdb' ? 'omdb' : 'tmdb';
  const inst = source === 'tmdb'
    ? await providerKey('tmdb', 'TMDB_API_KEY', 'TMDB_BASE_URL')
    : await providerKey('omdb', 'OMDB_API_KEY', 'OMDB_BASE_URL');
  if (!inst) return res.json({ connected: false, status: 'not_connected', source,
    items: [], rows: {}, groups: GROUP_LIST, note: `${source.toUpperCase()} key not connected — add it in API Keys` });
  const key = inst; // instance object (apiKey + baseUrl)
  try {
    // ---- Group page: ?group=<id>&page=N — 50 titles per page,
    // Next/Prev. RAW provider pages are cached 5 min; the
    // In Library mark/exclusion is re-done on every response, so
    // a title just imported to Draft disappears at once and a
    // trashed title re-enters at once.
    if (req.query.group) {
      const group = GROUPS.find((g) => g.id
        === String(req.query.group).toLowerCase());
      if (!group) return bad(res, `Unknown Discover group: ${req.query.group}`);
      const page = Math.min(500, Math.max(1,
        parseInt(req.query.page) || 1));
      const shapeGroup = async (rawItems) => {
        let list = excludeInLibrary(
          await markInLibrary(dedupeItems(rawItems)));
        if (/^trending/.test(group.id))
          list = list.filter((i) => !isFutureItem(i));
        return flagUpcoming(list).slice(0, GROUP_PER_PAGE);
      };
      const groupPayload = (extra) => ({
        connected: true, source, groups: GROUP_LIST,
        group: { id: group.id, label: group.label, kind: group.kind },
        page, per_page: GROUP_PER_PAGE, perPage: GROUP_PER_PAGE,
        has_prev: page > 1, hasPrev: page > 1, ...extra });
      if (source === 'tmdb') {
        // TMDB serves 20/page: one Discover page = 3 TMDB pages
        // fetched in parallel (60 raw, 50 shown after dedupe /
        // In Library exclusion).
        const ck = `group:tmdb:${inst.id}:${group.id}:${page}`;
        let raw = cacheGet(respCache, ck, ROWS_TTL);
        if (!raw) {
          const [path, type] = group.tmdb;
          const sep = path.includes('?') ? '&' : '?';
          const pages = [page * 3 - 2, page * 3 - 1, page * 3];
          const fetched = await Promise.all(pages.map((p) =>
            tmdbFetch(key, `${path}${sep}page=${p}`)
              .catch(() => ({ ok: false, status: 0, data: null }))));
          if (!fetched[0].ok) return res.status(502).json({
            connected: true, source, items: [],
            error: `TMDB request failed (HTTP ${fetched[0].status}) — check the TMDB key in API Keys` });
          raw = {
            items: fetched.flatMap((r) => r.ok
              ? (r.data?.results || []).map((x) => tmdbItem(x, type))
              : []),
            totalResults: fetched[0].data?.total_results ?? null,
            totalPages: fetched[0].data?.total_pages ?? null };
          cacheSet(respCache, ck, raw);
        }
        const items = await shapeGroup(raw.items);
        const hasNext = raw.totalPages != null
          ? raw.totalPages > page * 3 : items.length >= GROUP_PER_PAGE;
        return res.json(groupPayload({ items,
          total_results: raw.totalResults,
          totalResults: raw.totalResults,
          total_pages: raw.totalResults != null
            ? Math.ceil(raw.totalResults / GROUP_PER_PAGE) : null,
          has_next: hasNext, hasNext,
          counts: await countsOrNull() }));
      }
      // OMDb serves 10/search page: one Discover page = 5 OMDb
      // pages in parallel. No per-title detail enrichment here
      // (50 extra calls would be slow and burn the daily quota);
      // poster/year/type come from the search record and the
      // full detail is fetched when the title is imported.
      const [term, omdbType] = group.omdb;
      const ck = `group:omdb:${inst.id}:${group.id}:${page}`;
      let raw = cacheGet(respCache, ck, ROWS_TTL);
      if (!raw) {
        const pages = [page * 5 - 4, page * 5 - 3, page * 5 - 2,
          page * 5 - 1, page * 5];
        const fetched = await Promise.all(pages.map((p) =>
          omdbFetch(inst, { s: term, type: omdbType, page: p })
            .catch(() => ({ ok: false, status: 0, data: null }))));
        const first = fetched[0].data;
        if (!first || first.Response === 'False') {
          const errText = first?.Error
            || `OMDb request failed (HTTP ${fetched[0].status})`;
          const invalidKey = fetched[0].status === 401
            || /invalid api key/i.test(errText);
          return res.json(groupPayload({ items: [],
            total_results: 0, totalResults: 0, total_pages: 0,
            has_next: false, hasNext: false,
            status: invalidKey ? 'failed' : 'ok',
            error: invalidKey
              ? `OMDb rejected the API key (${errText}) — check the key in API Keys`
              : errText,
            note: invalidKey
              ? `OMDb rejected the API key (${errText}) — check the key in API Keys`
              : `No OMDb titles found for the ${group.label} group (${errText}) — search by title above` }));
        }
        raw = {
          items: fetched.flatMap((r) => (r.data?.Search || [])
            .map((m) => omdbItem(m, null))),
          totalResults: parseInt(first.totalResults) || 0 };
        cacheSet(respCache, ck, raw);
      }
      const items = await shapeGroup(raw.items);
      const hasNext = raw.totalResults > page * GROUP_PER_PAGE;
      return res.json(groupPayload({ items,
        total_results: raw.totalResults,
        totalResults: raw.totalResults,
        total_pages: Math.ceil(raw.totalResults / GROUP_PER_PAGE),
        has_next: hasNext, hasNext,
        note: `OMDb has no category browse — the ${group.label} group searches OMDb titles for “${term}”. Search by title above for anything else.`,
        counts: await countsOrNull() }));
    }
    if (source === 'omdb') {
      // OMDb is search-only (no trending feed in the PRD). With no
      // query we run one popular default search so the page is not
      // empty, labelled honestly — never claimed as trending.
      const DEFAULT_TERM = 'Avengers';
      const rawTerm = String(req.query.q || '').trim().slice(0, 200);
      const term = rawTerm || DEFAULT_TERM;
      const parsed = parseDiscoverQuery(term);
      const typeRaw = String(req.query.type || '').toLowerCase();
      const omdbType = ['movie', 'series', 'episode'].includes(typeRaw)
        ? typeRaw : null;
      const page = Math.min(100, Math.max(1, parseInt(req.query.page) || 1));
      const year = /^\d{4}$/.test(String(req.query.year || ''))
        ? String(req.query.year) : null;
      const ck = `omdb:${inst.id}:${term}:${omdbType}:${page}:${year}`;
      // No query = row-feed behaviour: In Library titles are
      // excluded. An explicit search keeps them, badge and all.
      const shapeOmdb = async (rawItems) => {
        const marked = flagUpcoming(
          await markInLibrary(dedupeItems(rawItems)));
        return rawTerm ? marked : excludeInLibrary(marked);
      };
      const cached = cacheGet(respCache, ck, ROWS_TTL);
      if (cached) {
        const items = await shapeOmdb(cached.items || []);
        return res.json({ ...cached, cached: true, items,
          rows: rawTerm ? {} : { 'Popular on OMDb': items },
          counts: await countsOrNull() });
      }
      const params = parsed.kind === 'imdb_id'
        ? { i: parsed.id, plot: 'short' }
        : { s: term, type: omdbType, page, y: year };
      const r = await omdbFetch(inst, params);
      const data = r.data;
      if (!data || data.Response === 'False') {
        const errText = data?.Error || `OMDb request failed (HTTP ${r.status})`;
        const invalidKey = r.status === 401 || /invalid api key/i.test(errText);
        return res.json({ connected: true, source, items: [], rows: {},
          status: invalidKey ? 'failed' : 'ok',
          instance: { id: inst.id, label: inst.label },
          error: invalidKey
            ? `OMDb rejected the API key (${errText}) — check the key in API Keys`
            : errText,
          note: invalidKey
            ? `OMDb rejected the API key (${errText}) — check the key in API Keys`
            : errText });
      }
      const list = data.Search || [data];
      // Enrich search hits with their detail record (rating /
      // plot / genre / runtime live only there). One bounded
      // page (<=10) in parallel; a failed detail keeps the
      // search row as-is instead of dropping the title.
      const rawItems = await Promise.all(list.map(async (m) => {
        if (!data.Search || !m.imdbID) return omdbItem(m, m);
        const d = await omdbFetch(inst, { i: m.imdbID, plot: 'short' })
          .catch(() => null);
        return omdbItem(m, d?.data);
      }));
      let items = await shapeOmdb(rawItems);
      let usedTerm = term;
      if (!rawTerm && !items.length && !parsed.kind?.includes('id')) {
        for (const alt of ['Batman', 'Spider-Man', 'Harry Potter',
            'Inception', 'Interstellar']) {
          const altR = await omdbFetch(inst,
            { s: alt, type: omdbType, page: 1, y: year })
            .catch(() => null);
          const altList = altR?.data?.Search || [];
          if (!altList.length) continue;
          const altRaw = await Promise.all(altList.map(async (m) => {
            const d = m.imdbID
              ? await omdbFetch(inst, { i: m.imdbID, plot: 'short' })
                  .catch(() => null) : null;
            return omdbItem(m, d?.data);
          }));
          const altItems = await shapeOmdb(altRaw);
          if (altItems.length) {
            items = altItems; usedTerm = alt; break;
          }
        }
      }
      const total = parseInt(data.totalResults) || rawItems.length;
      const payload = { connected: true, source, page,
        total_results: total, totalResults: total,
        instance: { id: inst.id, label: inst.label },
        ...(rawTerm ? {} : { default_term: usedTerm,
          note: 'OMDb has no trending feed — showing a popular search. Type a title to search OMDb.' }) };
      // Cache the RAW (unfiltered, unmarked) items; every
      // response re-marks + re-filters against the live Library.
      cacheSet(respCache, ck, { ...payload, items: rawItems });
      return res.json({ ...payload, items,
        rows: rawTerm ? {} : { 'Popular on OMDb': items },
        counts: await countsOrNull() });
    }

    const term = String(req.query.q || '').trim().slice(0, 200);
    if (term) {
      const parsed = parseDiscoverQuery(term);
      const wantedType = ['Movie', 'movie'].includes(req.query.type) ? 'movie'
        : ['Series', 'series'].includes(req.query.type) ? 'series' : null;
      let items = [];
      if (parsed.kind === 'tmdb_id') {
        const types = parsed.mediaType ? [parsed.mediaType]
          : wantedType ? [wantedType] : ['movie', 'series'];
        for (const t of types) {
          const d = await tmdbDetail(key, t, parsed.id);
          if (d) items.push(d);
        }
      } else if (parsed.kind === 'imdb_id') {
        const r = await tmdbFetch(key,
          `/find/${encodeURIComponent(parsed.id)}?external_source=imdb_id`);
        const found = [
          ...(r.data?.movie_results || []).map((x) => tmdbItem(x, 'movie')),
          ...(r.data?.tv_results || []).map((x) => tmdbItem(x, 'series')),
        ];
        items = found;
      } else {
        const year = /^\d{4}$/.test(String(req.query.year || ''))
          ? String(req.query.year) : null;
        let path;
        if (wantedType === 'movie')
          path = `/search/movie?query=${encodeURIComponent(term)}`
            + (year ? `&primary_release_year=${year}` : '');
        else if (wantedType === 'series')
          path = `/search/tv?query=${encodeURIComponent(term)}`
            + (year ? `&first_air_date_year=${year}` : '');
        else path = `/search/multi?query=${encodeURIComponent(term)}`;
        const r = await tmdbFetch(key, path);
        if (!r.ok) return res.status(502).json({ connected: true, source,
          items: [], error: `TMDB request failed (HTTP ${r.status}) — check the TMDB key in API Keys` });
        items = (r.data?.results || [])
          .filter((x) => x.media_type !== 'person')
          .map((x) => tmdbItem(x, wantedType || undefined));
        if (year && !wantedType)
          items = items.filter((i) => !i.year || i.year === year);
      }
      return res.json({ connected: true, source,
        items: flagUpcoming(await markInLibrary(dedupeItems(items))),
        counts: await countsOrNull() });
    }

    // Row feeds: RAW feed cached, In Library titles excluded on
    // every response after a fresh library mark (one query for
    // all rows). A title added a minute ago leaves the rows at
    // once; a trashed/removed title re-enters at once; the next
    // non-library titles fill the row (filter before the 18 cap).
    const shapeRows = async (rawRows) => {
      const labels = Object.keys(rawRows);
      const marked = await markInLibrary(
        labels.flatMap((label) => rawRows[label]));
      const rowsOut = {}; let off = 0;
      // Cross-row dedupe: a title already shown in an earlier
      // row (Trending first) does not repeat in later rows.
      const shown = new Set();
      for (const label of labels) {
        const slice = marked.slice(off, off + rawRows[label].length);
        off += rawRows[label].length;
        let list = excludeInLibrary(dedupeItems(slice));
        if (/^trending/i.test(label))
          list = list.filter((i) => !isFutureItem(i));
        list = list.filter((i) => {
          const k = i.tmdbId
            ? `tmdb:${typeFamily(i.type)}:${i.tmdbId}`
            : `t:${typeFamily(i.type)}:${normTitle(i.title)}:${i.year || ''}`;
          if (shown.has(k)) return false;
          shown.add(k);
          return true;
        });
        rowsOut[label] = flagUpcoming(list).slice(0, 18);
      }
      return rowsOut;
    };
    const cachedRows = cacheGet(respCache, `rows:tmdb:${inst.id}`, ROWS_TTL);
    if (cachedRows) {
      return res.json({ connected: true, source, items: [],
        rows: await shapeRows(cachedRows), cached: true,
        counts: await countsOrNull() });
    }
    const fetched = await Promise.all(ROW_FEEDS.map(async ([label, path, type]) => {
      const r = await tmdbFetch(key, path);
      return [label, r.ok
        ? (r.data?.results || []).map((x) => tmdbItem(x, type))
        : []];
    }));
    const rawRows = Object.fromEntries(fetched);
    cacheSet(respCache, `rows:tmdb:${inst.id}`, rawRows);
    res.json({ connected: true, source, items: [],
      rows: await shapeRows(rawRows),
      counts: await countsOrNull() });
  } catch (err) {
    res.status(502).json({ connected: true, source, items: [],
      error: `${source.toUpperCase()} request failed: ${err.message}` });
  }
}));

// Full prefill for Add Content: /discover/detail?tmdbId=123&type=movie|series
// (or ?imdbId=tt1234567). Returns the detail item or an honest error.
router.get('/v1/admin/discover/detail', wrap(async (req, res) => {
  const key = await providerKey('tmdb', 'TMDB_API_KEY', 'TMDB_BASE_URL');
  if (!key) return res.json({ connected: false, status: 'not_connected',
    item: null, note: 'TMDB key not connected — add it in API Keys' });
  const tmdbRaw = Number(req.query.tmdbId || req.query.tmdb_id);
  let tmdbId = Number.isInteger(tmdbRaw) && tmdbRaw > 0
    ? tmdbRaw : null;
  let type = ['series', 'tv'].includes(String(req.query.type || '').toLowerCase())
    ? 'series' : 'movie';
  const imdbRaw = String(req.query.imdbId || req.query.imdb_id || '').trim();
  const imdbId = /^tt\d{5,12}$/i.test(imdbRaw) ? imdbRaw : '';
  try {
    if (!tmdbId && imdbId) {
      const r = await tmdbFetch(key,
        `/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`);
      const movie = (r.data?.movie_results || [])[0];
      const tv = (r.data?.tv_results || [])[0];
      const hit = type === 'series' ? (tv || movie) : (movie || tv);
      if (!hit) return res.json({ connected: true, item: null,
        note: 'No TMDB title found for that IMDb ID' });
      tmdbId = hit.id;
      type = hit === tv ? 'series' : 'movie';
    }
    if (!tmdbId) return bad(res, 'tmdbId or imdbId is required');
    let cachedItem = await tmdbDetail(key, type, tmdbId);
    if (!cachedItem) cachedItem = await tmdbDetail(key,
      type === 'series' ? 'movie' : 'series', tmdbId);
    // Clone: rating fill must not mutate the cached detail.
    const item = cachedItem ? { ...cachedItem } : null;
    if (!item) return res.json({ connected: true, item: null,
      note: 'TMDB title not found — check the ID' });
    // IMDb rating auto: TMDB has no IMDb score — fill it from
    // a Ready OMDb instance by IMDb id when one is connected
    // (never invented; no OMDb key = honestly null).
    if (item.imdbRating == null && item.imdbId) {
      const omdb = await providerKey('omdb', 'OMDB_API_KEY',
        'OMDB_BASE_URL').catch(() => null);
      if (omdb) {
        const d = await omdbFetch(omdb,
          { i: item.imdbId, plot: 'short' }).catch(() => null);
        const rating = omdbNum(d?.data?.imdbRating);
        if (rating != null) {
          item.imdbRating = rating;
          item.imdb_rating = rating;
        }
      }
    }
    const [marked] = await markInLibrary([item]);
    res.json({ connected: true, item: flagUpcoming([marked])[0] });
  } catch (err) {
    res.status(502).json({ connected: true, item: null,
      error: `TMDB request failed: ${err.message}` });
  }
}));

module.exports = router;
module.exports.invalidateDiscoverCache = invalidateDiscoverCache;
module.exports.GROUPS = GROUPS;
