'use strict';
// Detect what the owner pasted into the Add Content / Discover search box:
// a title name, a TMDB ID, a TMDB link, or an IMDb ID/link.
// Pure function — unit-tested, no network.
function parseDiscoverQuery(raw) {
  const q = String(raw || '').trim();
  if (!q) return { kind: 'empty' };

  // TMDB link: themoviedb.org/movie/123-title or /tv/123-title
  let m = q.match(/themoviedb\.org\/(movie|tv)\/(\d+)/i);
  if (m) return { kind: 'tmdb_id', id: Number(m[2]),
    mediaType: m[1].toLowerCase() === 'tv' ? 'series' : 'movie' };

  // IMDb link or bare IMDb ID: imdb.com/title/tt1234567 or tt1234567
  m = q.match(/(tt\d{5,})/i);
  if (m && (/imdb\.com/i.test(q) || /^tt\d+$/i.test(q)))
    return { kind: 'imdb_id', id: m[1].toLowerCase() };

  // OMDb-style link carrying an IMDb id: omdbapi.com/?i=tt1234567
  m = q.match(/[?&]i=(tt\d{5,})/i);
  if (m) return { kind: 'imdb_id', id: m[1].toLowerCase() };

  // Bare number = TMDB ID
  if (/^\d+$/.test(q)) return { kind: 'tmdb_id', id: Number(q), mediaType: null };

  return { kind: 'name', query: q };
}

module.exports = { parseDiscoverQuery };
