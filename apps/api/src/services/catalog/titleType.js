'use strict';
// ONE title-type truth (v1.0.23): Animation is TWO types —
//   animation_movie  (single, owner spelling "animation-movie")
//   animation_series (episodes, owner spelling "animation-series")
// beside plain movie / series. The DB stores the underscore form
// in titles.type (+ tmdb_media_type / is_animation from the
// v1.0.23 migration); every spelling a client sends folds here.
//
// Derivation, in order (explicit owner pick wins over inference):
//   1. An explicit canonical type (animation_movie /
//      animation-movie / "Animation Series" / animKind) is kept.
//   2. Animation genre (TMDB genre id 16, or genre name
//      "Animation") + TMDB media type decides the pair:
//      media_type movie -> animation_movie,
//      media_type tv    -> animation_series.
//      With no media type, episodes/seasons present means series,
//      otherwise a single movie.
//   3. No animation signal: media_type tv / type series ->
//      series, everything else -> movie.
// A plain movie/series type sent WITH the Animation genre is
// upgraded to its animation pair (the genre is the owner's
// signal); an explicit animation_* type is never downgraded by
// a missing genre.

const TYPES = ['movie', 'series', 'animation_movie', 'animation_series'];
const ANIMATION_GENRE_ID = 16; // TMDB genre id, movie + TV alike

const normKey = (v) => String(v || '').trim().toLowerCase()
  .replace(/[\s-]+/g, '_');

function explicitType(input = {}) {
  const raw = normKey(input.type);
  if (TYPES.includes(raw)) return raw;
  if (raw === 'animation') {
    const kind = normKey(input.animKind || input.anim_kind
      || input.animation_kind || input.animationKind);
    if (kind.includes('series')) return 'animation_series';
    if (kind.includes('movie')) return 'animation_movie';
    return 'animation'; // needs media-type/episode inference below
  }
  if (raw === 'tv' || raw === 'show') return 'series';
  return null;
}

function genreList(input = {}) {
  const out = [];
  const push = (g) => {
    if (g == null) return;
    if (typeof g === 'object') {
      if (g.id != null) out.push(Number(g.id));
      if (g.name) out.push(String(g.name).trim().toLowerCase());
    } else if (/^\d+$/.test(String(g).trim())) out.push(Number(g));
    else out.push(String(g).trim().toLowerCase());
  };
  for (const g of [].concat(input.genres || [])) push(g);
  for (const id of [].concat(input.genre_ids || input.genreIds || []))
    push(id);
  return out;
}
const hasAnimationGenre = (input) => genreList(input)
  .some((g) => g === ANIMATION_GENRE_ID || g === 'animation');

function mediaTypeOf(input = {}) {
  const raw = normKey(input.media_type || input.mediaType
    || input.tmdb_media_type || input.tmdbMediaType);
  if (raw === 'tv' || raw === 'series' || raw === 'show') return 'tv';
  if (raw === 'movie' || raw === 'film') return 'movie';
  return null;
}
const hasEpisodes = (input = {}) =>
  (Array.isArray(input.episodes) && input.episodes.length > 0)
  || (Array.isArray(input.seasons) && input.seasons.length > 0)
  || Number(input.number_of_episodes) > 0
  || Number(input.episode_count) > 0;

// input: any client/TMDB shape. Returns a canonical TYPES value.
function deriveTitleType(input = {}) {
  const explicit = explicitType(input);
  if (explicit && explicit.startsWith('animation_')) return explicit;
  const media = mediaTypeOf(input);
  const animated = explicit === 'animation' || hasAnimationGenre(input);
  const seriesLike = media === 'tv' || explicit === 'series'
    || (!media && explicit !== 'movie' && hasEpisodes(input));
  if (animated)
    return seriesLike ? 'animation_series' : 'animation_movie';
  return seriesLike ? 'series' : 'movie';
}

const isAnimationType = (type) =>
  String(type || '').startsWith('animation');
// Owner spelling for API consumers: animation-movie / -series.
const animationKind = (type) => type === 'animation_movie'
  ? 'animation-movie'
  : type === 'animation_series' ? 'animation-series' : null;
// TMDB media type the type belongs to (stored in
// titles.tmdb_media_type; TMDB ids are unique per media type).
const tmdbMediaTypeOf = (type) =>
  ['series', 'animation_series'].includes(type) ? 'tv' : 'movie';
const typeFamily = (type) => tmdbMediaTypeOf(type);

module.exports = { TYPES, ANIMATION_GENRE_ID, deriveTitleType,
  explicitType, hasAnimationGenre, mediaTypeOf, hasEpisodes,
  isAnimationType, animationKind, tmdbMediaTypeOf, typeFamily };
