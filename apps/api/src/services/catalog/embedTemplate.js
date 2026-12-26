'use strict';
// API-side embed template fill (mirror of the admin util) so a watch
// source is never silently dropped or saved with raw placeholders:
// {tmdb} {tmdb_id} {tmdbId} {id} {imdb} {imdb_id} {imdbId}
// {season} {season_number}
// {episode} {episode_number} — every occurrence, case-insensitive.
const PLACEHOLDER = /\{(tmdb_id|tmdbId|tmdb|imdb_id|imdbId|imdb|season_number|season|episode_number|episode|id)\}/gi;
function fillEmbedTemplate(template, { tmdbId, imdbId, season, episode } = {}) {
  if (!template) return '';
  const values = { tmdb: tmdbId, tmdb_id: tmdbId, tmdbid: tmdbId,
    id: tmdbId, imdb: imdbId, imdb_id: imdbId, imdbid: imdbId, season, season_number: season,
    episode, episode_number: episode };
  return String(template).replace(PLACEHOLDER, (whole, name) => {
    const v = values[name.toLowerCase()];
    return v === undefined || v === null || v === '' ? whole : String(v);
  });
}
const unresolvedPlaceholders = (link) =>
  [...new Set([...String(link || '').matchAll(PLACEHOLDER)]
    .map((m) => m[0].toLowerCase()))];
function providerTemplate(provider, isSeries) {
  if (!provider) return '';
  const cfg = provider.config || {};
  const movie = cfg.movieTemplate || provider.template_url || cfg.template || '';
  const episode = cfg.episodeTemplate || '';
  return isSeries ? (episode || movie) : (movie || episode);
}
module.exports = { fillEmbedTemplate, unresolvedPlaceholders, providerTemplate };
