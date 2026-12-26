import { itemsOf } from '@/lib/api/items';

/* ---------- canonical links ----------
   Canonical detail route is type-based: /movie/<slug>-<sxid> for films
   (incl. animation movies), /series/<slug>-<sxid> for series (incl.
   animation series). The API's own canonicalPath still says /title/…,
   so the web app derives the canonical itself from slug/type/SX ID and
   never links to /title/… (that route only redirects here). */
// ONE slug rule everywhere (API save + canonical builder, admin
// preview/Library, here): lowercase, NFKD, every run of non
// [a-z0-9] becomes one '-', edges trimmed, capped at 160. This
// used to lowercase only, so a legacy slug with spaces/
// underscores/accents produced a web canonical that disagreed
// with the API/sitemap canonical for the same title.
export function slugifyTitle(s) {
  return String(s || '').toLowerCase().normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 160).replace(/-+$/g, '');
}
export function canonicalPathFor(t) {
  if (!t || typeof t !== 'object') return null;
  const type = String(t.type || t.kind || 'movie').toLowerCase();
  const prefix = type.includes('series') ? '/series' : '/movie';
  const sx = t.sx_id || t.sxId
    || (typeof t.id === 'string' && /^SX\d+$/i.test(t.id) ? t.id : null);
  let slug = slugifyTitle(t.slug || t.title || '');
  // A slug that already ends in the SX ID must not get it appended twice.
  if (slug && sx && slug.endsWith(`-${String(sx).toLowerCase()}`)) {
    slug = slug.slice(0, -(String(sx).length + 1));
  }
  if (!slug && sx) slug = 'title';
  if (slug && sx) return `${prefix}/${slug}-${String(sx).toLowerCase()}`;
  if (slug) return `${prefix}/${slug}`;
  if (sx) return `${prefix}/${String(sx).toLowerCase()}`;
  return t.id != null ? `${prefix}/${encodeURIComponent(t.id)}` : null;
}

/* Brand display is one form everywhere (owner v1.0.12): STREAMX.
   Server-sent text (row names, request notes, notifications) may
   still carry the mixed-case form — normalise at render only.
   Identifiers (URLs, handles, slugs, SX IDs) never pass through
   here and stay untouched. */
export const brandText = (v) => (typeof v === 'string'
  ? v.replace(/\bStreamX\b/g, 'STREAMX') : v);

/* Human title for a row slug ('korean-bangla-dub' -> 'Korean
   Bangla Dub') — Explore All page heading/metadata before the
   API row name lands. */
const ROW_WORD = { ott: 'OTT', tv: 'TV', sci: 'Sci', fi: 'Fi',
  '10': '10', hd: 'HD', '4k': '4K' };
export const prettySlug = (slug) => brandText(String(slug || '')
  .trim().toLowerCase()
  .replace(/-animation$/, ' Animation')
  .split(/[-_]+/).filter(Boolean)
  .map((w) => ROW_WORD[w] || w[0].toUpperCase() + w.slice(1))
  .join(' ').replace('Sci Fi', 'Sci-Fi') || 'Explore');
export const rowTitleGuess = prettySlug;
/* A row/genre label that arrived as a raw slug ('korean-bangla-dub')
   is shown as a human name; a real display name passes through. */
export const prettyLabel = (v) => {
  const s = String(v || '').trim();
  return /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(s) ? prettySlug(s) : s;
};

/* Word-boundary truncation with ellipsis — never cut mid-word. */
export function truncateWords(text, max = 180) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.5 ? cut.slice(0, at) : cut).replace(/[\s,;:—-]+$/, '')}…`;
}

/* Release label: a real date formatted for humans, never a raw ISO
   timestamp. Returns null when there is nothing honest to show. */
export function releaseLabel(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s; // already a human label
  const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 4);
  return d.toLocaleDateString('en-GB',
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function pickRating(t) {
  for (const v of [t.rating, t.tmdb_rating, t.tmdbRating, t.imdb_rating, t.imdbRating]) {
    const n = v == null || v === '' ? NaN : Number(v);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (n <= 10) return Math.round(n * 10) / 10;
    /* Percent-shaped rating (85) is 8.5/10, never shown raw. */
    if (n <= 100) return Math.round(n) / 10;
  }
  return null;
}

/* TMDB paths arrive relative ('/abc.jpg'); full URLs pass through.
   Protocol-relative and bare TMDB filenames are normalised too, and
   http:// is upgraded so the photo is never blocked as mixed
   content on the https site (a blocked photo silently fell back to
   initials — owner finding v1.0.10). */
function tmdbImg(url, size) {
  const raw = url && typeof url === 'object'
    ? (url.url || url.src || url.path || url.file_path || null) : url;
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  if (/^https:\/\//i.test(s)) return s;
  if (/^http:\/\//i.test(s)) return `https://${s.slice(7)}`;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `https://image.tmdb.org/t/p/${size}${s}`;
  if (/^[\w.-]+\.(?:jpe?g|png|webp)$/i.test(s)) {
    return `https://image.tmdb.org/t/p/${size}/${s}`;
  }
  return null;
}

function normCast(list) {
  if (!Array.isArray(list)) return [];
  return list.map((c) => {
    if (!c) return null;
    if (typeof c === 'string') return { name: c, role: null, photo: null };
    const name = c.name || c.actor || (c.person && c.person.name) || null;
    if (!name) return null;
    const person = c.person && typeof c.person === 'object' ? c.person : {};
    const profile = c.profile && typeof c.profile === 'object' ? c.profile : {};
    return {
      order: Number(c.order ?? c.billing_order ?? c.billingOrder
        ?? c.cast_order ?? c.position ?? person.order),
      name: String(name),
      role: c.role || c.character || person.character || null,
      photo: tmdbImg(
        c.photo || c.photo_url || c.photoUrl || c.profile_url || c.profileUrl
        || c.profile_path || c.profilePath || c.avatar_url || c.avatarUrl
        || c.avatar || c.image_url || c.imageUrl || c.image || c.img
        || c.thumbnail_url || c.headshot_url
        || person.profile_path || person.profile_url || person.photo_url
        || person.photo || profile.profile_path || profile.photo_url
        || profile.photo,
        'w185'),
    };
  }).filter(Boolean);
}

/* Detail payloads carry cast in two places (top-level `cast` and the
   title row's `cast_members`); one can be names-only while the other
   has the photos. Keep whichever list actually carries more photos
   (then the longer list) so a real photo is never dropped in favour
   of initials. */
function pickCast(t) {
  /* Merge both lists by person, keeping billing order: the old
     pick-the-list-with-more-photos swapped the whole order when
     the secondary list carried photos. Primary list order wins,
     photos/roles fill in from the other, explicit order fields
     sort first when present. */
  const a = normCast(t.cast);
  const b = normCast(t.cast_members);
  const byName = new Map();
  const out = [];
  for (const c of [...a, ...b]) {
    const k = c.name.trim().toLowerCase();
    const hit = byName.get(k);
    if (hit) {
      hit.photo = hit.photo || c.photo;
      hit.role = hit.role || c.role;
      if (!Number.isFinite(hit.order)) hit.order = c.order;
    } else { byName.set(k, c); out.push(c); }
  }
  if (out.some((c) => Number.isFinite(c.order))) {
    out.sort((x, y) => (Number.isFinite(x.order) ? x.order : 999)
      - (Number.isFinite(y.order) ? y.order : 999));
  }
  return out.map(({ order, ...c }) => c);
}
/* Episode display name: a real name beats a generic
   'Episode 3' placeholder in whichever field it rode in on. */
export function episodeName(ep, num) {
  const cands = [ep?.episode_name, ep?.name, ep?.title, ep?.episode_title]
    .map((v) => String(v || '').trim()).filter(Boolean);
  const real = cands.find((v) => !/^episode\s*\d+$/i.test(v));
  return real || cands[0] || `Episode ${num}`;
}

function normShots(list) {
  if (!Array.isArray(list)) return [];
  return list.map((s) => tmdbImg(
    typeof s === 'string' ? s : s && (s.url || s.file_path || s.src), 'w780'))
    .filter(Boolean);
}

/* Real match % only: shown when the API actually sends one
   (match_pct / match_percent / match, 0–100). Never derived from
   rating or views — a made-up match would be fake data. */
/* List fields (genres / OTT / languages / qualities) arrive as
   string arrays from the current API, but legacy rows and other
   payloads carry objects ({name} / {provider_name}), comma
   strings or JSON-stringified arrays. Rendering those raw showed
   "[object Object]" / blank metadata (owner v1.0.18) — normalise
   every list to deduped display strings, dropping empties. */
export function normStringList(value) {
  let list = value;
  if (typeof list === 'string') {
    const s = list.trim();
    if (s.startsWith('[')) {
      try { list = JSON.parse(s); } catch { list = s.split(','); }
    } else list = s ? s.split(',') : [];
  }
  if (!Array.isArray(list)) list = list == null ? [] : [list];
  const out = [];
  for (const item of list) {
    const raw = item && typeof item === 'object'
      ? (item.name || item.provider_name || item.label || item.title || '')
      : item;
    for (const part of String(raw ?? '').split(',')) {
      const v = part.trim();
      if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
    }
  }
  return out;
}

/* Age rating display: stored values are 7+/13+/16+/18+, but raw
   certifications (PG-13, TV-MA, 15, N/A…) still ride along on
   legacy rows — bucket them like the API does, and never show
   a blank/N/A chip. */
const AGE_MAP = {
  g: '7+', pg: '7+', u: '7+', 'tv-y': '7+', 'tv-y7': '7+',
  'pg-13': '13+', 'tv-pg': '13+', 'tv-14': '13+', ua: '13+',
  r: '16+', 'tv-ma': '16+', a: '18+', nc: '18+', 'nc-17': '18+',
  x: '18+', xxx: '18+',
};
export function normAge(value, adult = false) {
  const raw = String(value ?? '').trim();
  if (!raw || /^(n\/?a|none|null|unknown|not rated|unrated|-)$/i.test(raw)) {
    return adult ? '18+' : null;
  }
  if (['7+', '13+', '16+', '18+'].includes(raw)) return raw;
  const hit = AGE_MAP[raw.toLowerCase()];
  if (hit) return hit;
  const num = raw.match(/(\d{1,2})/);
  if (num) {
    const n = Number(num[1]);
    if (n >= 18) return '18+';
    if (n >= 15) return '16+';
    if (n >= 12) return '13+';
    if (n > 0) return '7+';
  }
  return adult ? '18+' : null;
}

/* Future release date (owner v1.0.18): an unreleased title is
   Upcoming/Coming Soon and never playable, even when a source
   is already attached. Date-only compare, same as the API. */
export function isFutureRelease(value) {
  if (!value) return false;
  const day = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return day > new Date().toISOString().slice(0, 10);
}

/* ---------- title normalisation (API shapes vary; never invent data) ---------- */

/* Manual Adult titles are hidden everywhere in public (v1.0.26:
   no account, no user gate — hidden means hidden). Every list
   passes through stripAdult/normList; the detail view refuses an
   adult title outright. */
export const stripAdult = (titles) =>
  (titles || []).filter((t) => t && t.adult !== true);

/* Download links: only a title the owner flagged downloadable,
   only a real manual/R2 MP4 file link the API sent — an embed
   source is never downloadable, so embed_url / embed-typed
   entries are dropped here even if a payload carries them, and
   so is anything that is not an MP4 (MKV/HLS/playlist links are
   not a download option). Same MP4 rule the API applies:
   format says mp4, or the URL path itself ends in .mp4. */
function pickDownloadLinks(t) {
  if (!(t.downloadable === true || t.download_enabled === true)) return [];
  const raw = [];
  if (typeof t.download_url === 'string') raw.push({ url: t.download_url });
  if (typeof t.downloadUrl === 'string') raw.push({ url: t.downloadUrl });
  for (const d of (Array.isArray(t.downloads) ? t.downloads : [])) {
    if (typeof d === 'string') raw.push({ url: d });
    else if (d && typeof d === 'object') raw.push(d);
  }
  const seen = new Set();
  return raw.filter((d) => {
    const url = d.url || d.download_url || d.file_url || null;
    const kind = String(d.type || d.kind || d.source_type || '').toLowerCase();
    const fmt = String(d.format || '').toLowerCase();
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
    if (kind.includes('embed') || d.embed_url) return false;
    if (!(fmt === 'mp4' || (!fmt && /\.mp4(\?|#|$)/i.test(url)))) return false;
    if (seen.has(url)) return false;
    seen.add(url);
    d._url = url;
    return true;
  }).map((d) => ({
    url: d._url,
    label: d.label || d.quality || d.name || null,
    size: d.size_label || d.sizeLabel || null,
  }));
}

export function normTitle(t) {
  if (!t || typeof t !== 'object') return null;
  const genres = normStringList(t.genres ?? t.genre ?? []).map(prettyLabel);
  const type = String(t.type || t.kind || 'movie').toLowerCase();
  // Series detection must not depend on one exact string: admin/API
  // variants (series/tv/show/serial/natok) and real episode data all
  // mean series. A strict type==='series' check once emptied the
  // Series page while series existed in admin.
  const isSeries = /(series|tv|show|serial|natok)/.test(type)
    || (Array.isArray(t.episodes) && t.episodes.length > 0)
    || Number(t.episode_count || t.episodes_count || 0) > 0
    || (Array.isArray(t.seasons) && t.seasons.length > 0);
  // API (PUB_TITLE_COLS) shapes: status 'published'|'upcoming', story,
  // runtime_min, qualities[], languages[], dub_languages[], ott_platforms[],
  // cast_members[], banner_url. Map them onto the UI vocabulary here.
  const rawStatus = String(t.status || 'published').toLowerCase();
  /* Trash/deleted/draft never renders in public — catalog, search,
     rows, My List, history or detail. The API already allowlists
     published/upcoming/processing on every public route; this is
     the web-side defence so a stale cache or a foreign payload can
     never resurrect a removed title (normList drops the null). */
  if (rawStatus === 'trash' || rawStatus === 'deleted'
    || rawStatus === 'draft' || t.trashed_at || t.trashedAt) return null;
  /* The API's effective_status is the one status truth (published +
     broken source arrives as status 'published', effective_status
     'broken', has_source false). Broken must stay broken here:
     deriving 'ready + no source' from it labelled a broken title
     "Coming Soon" in public (owner finding v1.0.10). The API now
     excludes broken titles from public lists; this is the web-side
     defence if one still arrives — no Coming Soon label, not
     playable, and client-built rows drop it (status !== 'ready'). */
  const effStatus = String(t.effective_status || t.effectiveStatus || '')
    .toLowerCase();
  const broken = effStatus === 'broken' || rawStatus === 'broken'
    || String(t.source_status || t.sourceStatus || '').toLowerCase() === 'broken';
  const status = broken ? 'broken'
    : effStatus === 'upcoming' || effStatus === 'processing' ? effStatus
    : rawStatus === 'published' ? 'ready' : rawStatus;
  // Source honesty: true/false only when the API actually says so
  // (detail payload has_source); null = unknown (list payloads today).
  const hasSource = typeof t.has_source === 'boolean' ? t.has_source
    : typeof t.hasSource === 'boolean' ? t.hasSource
    : Array.isArray(t.sources) && t.sources.length ? true : null;
  const ottPlatforms = normStringList(
    t.ott_platforms ?? t.ott ?? t.platform ?? t.ott_platform
    ?? t.providers ?? []);
  const languages = normStringList(t.languages ?? t.language ?? []);
  const dubLanguages = normStringList(
    t.dub_languages ?? t.dub ?? t.dub_language ?? []);
  const qualities = normStringList(t.qualities ?? t.quality ?? []);
  const quality = qualities.length
    ? [...qualities].sort((a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0))[0]
    : null;
  /* New badge = the TITLE is at most 30 days old (owner
     v1.0.30 audit: every card showed New). The catalog was
     (re)published in one rebuild, so published_at is recent for
     old films too — it must never make an old title New. Age is
     judged by release_date; an explicit is_new flag cannot
     resurrect an old title, and created_at/published_at only
     count when the title carries no release date or year at
     all. Future releases are Upcoming, never New. */
  const publishedAt = t.published_at || t.publishedAt || null;
  const publishedAge = publishedAt
    ? Date.now() - new Date(publishedAt).getTime() : NaN;
  const releaseAge = t.release_date
    ? Date.now() - new Date(`${String(t.release_date).slice(0, 10)}T00:00:00Z`).getTime()
    : NaN;
  const DAY = 86400000;
  const isNew = status === 'ready' && t.is_new !== false && t.isNew !== false
    && (Number.isFinite(releaseAge)
      ? releaseAge >= 0 && releaseAge <= 30 * DAY
      : !(t.year || t.release_year)
        && publishedAge >= 0 && publishedAge <= 30 * DAY);
  const yearRaw = t.year || t.release_year
    || (t.release_date ? String(t.release_date).slice(0, 4) : null);
  const unreleased = !broken && isFutureRelease(t.release_date);
  return {
    raw: t,
    id: t.id ?? t.sx_id ?? t.sxId ?? t.slug,
    slug: t.slug || null,
    sxId: t.sx_id || t.sxId || (typeof t.id === 'string' && /^SX/i.test(t.id) ? t.id : null),
    title: t.title || t.name || 'Untitled',
    originalTitle: t.original_title || t.originalTitle || null,
    type,
    isSeries,
    // Animation is its own section: it must never leak into Home /
    // Movies / Series rows, so the client treats the type, the flag,
    // an Animation genre or an animation special-category all as
    // animation even if one of them was set inconsistently in admin.
    isAnim: type.includes('animation') || t.is_animation === true || t.isAnimation === true
      || genres.some((g) => String(g).trim().toLowerCase() === 'animation')
      || (Array.isArray(t.special_categories)
        && t.special_categories.some((s) => /animation/i.test(String(s)))),
    year: yearRaw && /^\d{4}$/.test(String(yearRaw)) ? String(yearRaw) : null,
    rating: pickRating(t),
    /* Separate real ratings for the detail info grid — shown
       only when the API actually sent that source's number. */
    tmdbRating: pickRating({ rating: t.tmdb_rating ?? t.tmdbRating }),
    imdbRating: pickRating({ rating: t.imdb_rating ?? t.imdbRating }),
    duration: t.duration || t.runtime_label
      || (t.runtime_min ? `${t.runtime_min}m` : t.runtime_minutes ? `${t.runtime_minutes}m` : null),
    quality,
    qualities,
    age: normAge(t.age_rating ?? t.age ?? t.certification ?? t.rated,
      t.adult === true),
    ott: ottPlatforms[0] || null,
    ottPlatforms,
    genres,
    industry: t.industry || t.language_group || null,
    language: languages[0] || null,
    languages,
    dub: dubLanguages[0] || null,
    dubLanguages,
    country: t.country || null,
    status,
    hasSource,
    // Unreleased/future title (owner v1.0.18): Upcoming, never
    // playable — a source attached early does not change that.
    unreleased,
    releaseDate: t.release_date || null,
    // Playable only when published, released and not source-less.
    playable: status === 'ready' && hasSource !== false && !unreleased,
    // Broken is never Coming Soon, whatever flag rode along.
    comingSoon: !broken && (unreleased || status === 'upcoming'
      || status === 'processing' || effStatus === 'no-source'
      || (status === 'ready' && hasSource === false)),
    release: releaseLabel(t.release_label || t.release_date || null),
    isNew,
    newEp: (t.new_episode === true || t.newEp === true)
      && !(t.new_episode_at || t.latest_episode_at)
      || (() => { const at = t.new_episode_at || t.latest_episode_at;
        const age = at ? Date.now() - new Date(at).getTime() : NaN;
        return age >= 0 && age < 30 * 86400000; })(),
    adult: t.adult === true,
    // Relative TMDB paths (/abc.jpg) become real URLs, http
    // upgrades to https — a raw path rendered as a broken image.
    poster: tmdbImg(t.poster_url || t.posterUrl || t.poster
      || t.poster_path || t.posterPath || t.image_url || t.image
      || t.thumbnail_url || t.thumbnail, 'w500'),
    backdrop: tmdbImg(
      t.backdrop_url || t.backdropUrl || t.backdrop
      || t.backdrop_path || t.backdropPath
      || t.banner_url || t.bannerUrl || t.banner, 'w780'),
    synopsis: t.story || t.synopsis || t.overview || t.description || '',
    audio: t.audio != null ? normStringList(t.audio) : languages,
    subtitles: normStringList(t.subtitles ?? t.subtitle_languages ?? []),
    cast: pickCast(t),
    episodes: Array.isArray(t.episodes) ? t.episodes : [],
    screenshots: normShots(t.screenshots),
    sources: Array.isArray(t.sources) ? t.sources : [],
    trailer: t.trailer_url || t.trailer || null,
    views: Number(t.bd_views ?? t.views_bd ?? t.views ?? t.view_count) || null,
    /* Add Content groupings the detail info grid shows when set:
       collections + special categories (Animation already drives
       isAnim above; the label itself still belongs in the grid). */
    collections: normStringList(t.collections ?? []).map(prettyLabel),
    specialCategories: normStringList(
      t.special_categories ?? t.specialCategories ?? []).map(prettyLabel),
    publishedAt: t.published_at || t.publishedAt || null,
    canonicalPath: canonicalPathFor(t),
    shortPath: t.shortPath || ((t.sx_id || t.sxId)
      ? `/s/${String(t.sx_id || t.sxId).toUpperCase()}` : null),
    downloadable: t.downloadable === true || t.download_enabled === true,
    downloadLinks: pickDownloadLinks(t),
    hue: typeof t.hue === 'number' ? t.hue : null,
  };
}
/* Public lists never carry a broken-source title, and never a
   manual Adult title (hidden everywhere, no user gate). */
export const normList = (data, keys) => {
  const items = itemsOf(data, keys);
  return items === null ? null
    : stripAdult(items.map(normTitle).filter(Boolean)
      .filter((t) => t.status !== 'broken'));
};
// Canonical link: /movie/<slug>-<sxid> or /series/<slug>-<sxid>.
export const titleHref = (t) => t.canonicalPath || canonicalPathFor(t) || '/';
export const typeLabel = (t) => t.isAnim
  ? (t.isSeries ? 'Animation Series' : 'Animation Movie')
  : (t.isSeries ? 'Series' : 'Film');
