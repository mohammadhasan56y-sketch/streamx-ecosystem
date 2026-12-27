'use strict';
// ONE title-status truth, shared by admin Library, dashboard, rows
// preview and the public catalog/detail. A title is only "ready"
// (playable) when it is published, RELEASED (release_date today or
// past / unknown) AND has a playable source row (non-empty URL,
// status ready/unchecked). An unreleased title is "upcoming" even
// when a playable source is already saved (owner v1.0.18): the
// source stays hidden from the public API until release day, and
// the title lives in the Upcoming row only. Published without a
// source is "no-source", or "broken" when its newest source is
// broken. Never Ready before release.
const playableSql = (a) => `EXISTS (SELECT 1 FROM sources s
  WHERE s.title_id=${a}.id AND s.url IS NOT NULL AND btrim(s.url) <> ''
    AND s.status IN ('ready','unchecked'))`;
const latestBrokenSql = (a) => `(SELECT s.status FROM sources s
  WHERE s.title_id=${a}.id ORDER BY s.created_at DESC LIMIT 1) = 'broken'`;
// ONE broken truth (v1.0.22): a title is broken when it has at
// least one real (non-empty URL) source, NONE of its URL sources
// is playable or still processing, and at least one is broken —
// i.e. every watchable link it has is broken. The old
// "newest source broken" rule let a title whose newest row was
// an empty unchecked placeholder (older link broken) show in
// public home/search with Play while admin counted it broken
// (16 broken sources visible publicly, filters inconsistent).
// Admin counts, public lists, search, detail and rows all use
// this same predicate now.
const allSourcesBrokenSql = (a) => `(EXISTS (SELECT 1 FROM sources s
    WHERE s.title_id=${a}.id AND s.url IS NOT NULL
      AND btrim(s.url) <> '' AND s.status='broken')
  AND NOT EXISTS (SELECT 1 FROM sources s
    WHERE s.title_id=${a}.id AND s.url IS NOT NULL
      AND btrim(s.url) <> ''
      AND s.status IN ('ready','unchecked','processing')))`;
// Source status as a column, so public decorate() can tell
// "broken" apart from "no-source" (broken must never read as
// Coming Soon in the public catalog/detail). 'broken' here is
// the same all-sources-broken truth, not just the newest row.
const sourceStatusSql = (a) => `(CASE WHEN ${allSourcesBrokenSql(a)}
    THEN 'broken'
    ELSE (SELECT s.status FROM sources s
      WHERE s.title_id=${a}.id ORDER BY s.created_at DESC LIMIT 1)
    END) AS source_status`;
// Nothing playable + every real source broken + released =
// broken title. Public lists exclude it; detail reports it
// honestly; it never carries Play.
const brokenTitleSql = (a) => `(NOT ${playableSql(a)}
  AND ${allSourcesBrokenSql(a)}
  AND NOT (${a}.release_date > (now() AT TIME ZONE 'Asia/Dhaka')::date))`;
// Released = no release date known, or the date has arrived.
// Every "ready/playable" list (rows, hero, sitemap, personal)
// ANDs this in so an unreleased title can never surface as
// playable outside the Upcoming row.
const releasedSql = (a) =>
  `(${a}.release_date IS NULL OR ${a}.release_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)`;
// Missing = an AIRED episode with no playable source of its
// own AND no title-level embed/direct source covering it. A
// series whose embed template lives on the title (episode_id
// NULL) has every aired episode ready — counting those as
// Missing was the false badge. Unaired episodes are Coming
// Soon, never Missing.
// Only a title-level EMBED template covers every episode; a
// direct file on the title does not (v1.0.42 missing check).
const titleLevelSourceSql = (a) => `EXISTS (SELECT 1 FROM sources s
  WHERE s.title_id=${a}.id AND s.episode_id IS NULL
    AND s.kind='embed'
    AND s.url IS NOT NULL AND btrim(s.url) <> ''
    AND s.status IN ('ready','unchecked'))`;
// Missing = aired episode with no playable source of its own,
// whatever its stored status says: a 'ready' episode whose
// source was deleted/broken is missing again (the old
// status='no_source' gate hid it). Upcoming/processing
// episodes are not missing yet.
const missingEpisodesSql = (a) => `EXISTS (SELECT 1 FROM episodes e
  WHERE e.title_id=${a}.id
    AND e.status NOT IN ('upcoming','processing')
    AND (e.air_date IS NULL OR e.air_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)
    AND NOT EXISTS (SELECT 1 FROM sources s
      WHERE s.episode_id=e.id AND s.url IS NOT NULL
        AND btrim(s.url) <> ''
        AND s.status IN ('ready','unchecked'))
    AND NOT ${titleLevelSourceSql(a)})`;

function isFutureDate(d) {
  if (!d) return false;
  const day = String(d instanceof Date ? d.toISOString() : d).slice(0, 10);
  return day > new Date().toISOString().slice(0, 10);
}
// row: { status, release_date, has_source|playable, source_status }
function effectiveStatus(row) {
  if (!row) return null;
  const s = String(row.status || 'draft').toLowerCase();
  if (s !== 'published') return s;
  if (isFutureDate(row.release_date)) return 'upcoming';
  const playable = row.playable ?? row.has_source;
  if (playable) return 'ready';
  if (row.source_status === 'broken') return 'broken';
  return 'no-source';
}
// NOTE: no match_pct here. A % Match is only sent when real
// per-profile personalisation exists (services/catalog/match) —
// a rating dressed up as a match would be a fake number.
// Cast entries arrive in several shapes (Discover {photo}, TMDB
// profile_path, manual {photo_url}); normalize ONE shape with every
// alias the public detail reads. Relative TMDB paths become URLs.
function normalizeCast(cast) {
  let list = cast;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list.map((c) => {
    if (!c || typeof c !== 'object') return { name: String(c || ''),
      character: null, photo: null, photo_url: null, profile_url: null,
      profile_path: null, initials: initialsOf(String(c || '')) };
    // Every shape cast arrives in: Discover {photo}, TMDB raw
    // {profile_path:'/x.jpg'}, manual {photo_url}, camelCase
    // {profilePath/photoUrl}. A relative TMDB path becomes the
    // real image URL; initials are ONLY the no-photo fallback.
    let photo = c.photo || c.photo_url || c.photoUrl || c.profile_url
      || c.avatar_url || c.avatar || c.image || c.image_url || c.img
      || c.profile_path || c.profilePath || null;
    if (photo && !/^https?:\/\//i.test(String(photo)))
      photo = `https://image.tmdb.org/t/p/w185${String(photo).startsWith('/') ? '' : '/'}${photo}`;
    photo = photo || null;
    const name = c.name || c.original_name || '';
    return { ...c, name, character: c.character || null,
      photo, photo_url: photo, profile_path: photo,
      profile_url: photo, avatar_url: photo,
      initials: photo ? null : initialsOf(name) };
  });
}
function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}
function decorate(row) {
  if (!row) return row;
  const has = !!(row.playable ?? row.has_source);
  const eff = effectiveStatus({ ...row, has_source: has });
  const processing = row.status === 'processing'
    || row.processing_status === 'processing';
  const ratingRaw = row.tmdb_rating ?? row.imdb_rating ?? row.rating;
  const rating = ratingRaw == null ? null
    : Math.round(Number(ratingRaw) * 10) / 10;
  const { titleLinks } = require('./links');
  const { industryOf, normalizeGenres, normalizeOtt,
    normalizeLanguages } = require('./metadata');
  const upcoming = eff === 'upcoming';
  // Poster blank bug: a title with only a banner (or only a
  // poster) rendered an empty card. Each falls back to the
  // other real image; both null stays honestly null.
  const poster = row.poster_url || row.banner_url || null;
  const banner = row.banner_url || row.poster_url || null;
  return { ...row, ...titleLinks(row),
    industry: industryOf(row),
    // Metadata truth on every card: legacy genre spellings
    // (Sci-Fi & Fantasy, Mystery...) and OTT spellings
    // (Amazon Prime Video...) fold to the canonical names the
    // rows/admin use — never a raw/wrong label publicly.
    ...(row.genres != null
      ? { genres: normalizeGenres(row.genres) } : {}),
    ...(row.ott_platforms != null
      ? { ott_platforms: normalizeOtt(row.ott_platforms) } : {}),
    ...(row.languages != null
      ? { languages: normalizeLanguages(row.languages) } : {}),
    poster_url: poster, banner_url: banner,
    poster, banner, backdrop_url: banner,
    year: row.release_date
      ? String(row.release_date instanceof Date
          ? row.release_date.toISOString() : row.release_date)
          .slice(0, 4) : null,
    // Upcoming: NO rating and NO Play anywhere (owner rule) —
    // a future title's TMDB score must not dress it as released.
    rating: upcoming || Number.isNaN(rating) ? null : rating,
    ...(upcoming ? { tmdb_rating: null, imdb_rating: null } : {}),
    ...(row.cast_members != null
      ? { cast_members: normalizeCast(row.cast_members) } : {}),
    // Unreleased/broken: no public source, no Play — has_source
    // is the public truth cards read, so it is false here even
    // when a source row is already saved for release day.
    has_source: has && !upcoming && eff !== 'broken',
    playable: has && row.status === 'published' && !processing
      && !upcoming && eff !== 'broken',
    upcoming: eff === 'upcoming',
    unreleased: isFutureDate(row.release_date),
    effective_status: processing ? 'processing' : eff,
    broken: eff === 'broken',
    // Broken is NOT Coming Soon: a broken title is excluded from
    // public lists and reported as broken on detail, never dressed
    // up as an upcoming release.
    coming_soon: eff !== 'broken'
      && (processing || eff === 'upcoming' || eff === 'no-source') };
}
// SQL mirror of effectiveStatus for counts/filters (alias t).
const effSql = (a = 't') => `(CASE
  WHEN ${a}.status <> 'published' THEN ${a}.status
  WHEN ${a}.release_date > (now() AT TIME ZONE 'Asia/Dhaka')::date THEN 'upcoming'
  WHEN ${playableSql(a)} THEN 'ready'
  WHEN ${allSourcesBrokenSql(a)} THEN 'broken'
  ELSE 'no-source' END)`;

module.exports = { playableSql, latestBrokenSql, allSourcesBrokenSql,
  missingEpisodesSql,
  titleLevelSourceSql,
  sourceStatusSql, brokenTitleSql, releasedSql,
  isFutureDate, effectiveStatus, decorate, effSql, normalizeCast };
