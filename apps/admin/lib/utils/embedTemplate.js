// Embed template auto-fill. Owner pastes a provider template link with
// placeholders in Media Server; clicking the provider in Add Content
// fills THIS title's IDs in — every occurrence, every placeholder form.
// Supported: {tmdb} {tmdb_id} {id} {imdb} {imdb_id} {season} {episode}
// (also {season_number}/{episode_number}). Unknown placeholders and
// missing values are left untouched so the owner can see what is missing.
export function fillEmbedTemplate(template, { tmdbId, imdbId, season, episode } = {}) {
  if (!template) return '';
  const values = {
    tmdb: tmdbId, tmdb_id: tmdbId, id: tmdbId,
    imdb: imdbId, imdb_id: imdbId,
    season, season_number: season,
    episode, episode_number: episode,
  };
  return String(template).replace(
    /\{(tmdb_id|tmdb|imdb_id|imdb|season_number|season|episode_number|episode|id)\}/gi,
    (whole, name) => {
      const v = values[name.toLowerCase()];
      return v === undefined || v === null || v === '' ? whole : String(v);
    });
}

// Pick the right template for the title kind: episode template for
// series, movie template otherwise (falling back to the other one).
export function providerTemplate(provider, isSeries) {
  if (!provider) return '';
  const movie = provider.movieTemplate || provider.template || provider.template_url || '';
  const episode = provider.episodeTemplate || '';
  return isSeries ? (episode || movie) : (movie || episode);
}

// ---- Template validation (Media Server edit/add) -----------------
// An invalid template saved silently = every title from that
// provider breaks later. Validation runs while typing AND on save;
// an existing broken template shows its error the moment Edit opens.
export const KNOWN_PLACEHOLDERS = ['tmdb', 'tmdb_id', 'id', 'imdb',
  'imdb_id', 'season', 'season_number', 'episode', 'episode_number'];

export function placeholdersIn(template) {
  return [...String(template || '').matchAll(/\{([^{}]*)\}/g)]
    .map(m => m[1].trim().toLowerCase());
}

// kind: 'movie' | 'episode' | 'path' | 'endpoint' | 'url' | 'host'
// Returns an error string, or null when valid. Empty is allowed
// here (optional fields); the caller decides what is required.
export function validateTemplate(value, kind = 'movie') {
  const v = String(value || '').trim();
  if (!v) return null;
  if (/\s/.test(v)) return 'No spaces allowed in a template link.';
  const opens = (v.match(/\{/g) || []).length;
  const closes = (v.match(/\}/g) || []).length;
  if (opens !== closes) return 'Unbalanced { } — every placeholder needs both braces, e.g. {tmdb}.';
  const ph = placeholdersIn(v);
  const unknown = ph.filter(x => !KNOWN_PLACEHOLDERS.includes(x));
  if (unknown.length) {
    return `Unknown placeholder {${unknown[0]}} — use {tmdb} {imdb} {season} {episode}.`;
  }
  const hasId = ph.some(x => ['tmdb', 'tmdb_id', 'id', 'imdb', 'imdb_id'].includes(x));
  const hasSeason = ph.some(x => x.startsWith('season'));
  const hasEpisode = ph.some(x => x.startsWith('episode'));
  if (kind === 'host') {
    if (/^https?:\/\//i.test(v) || v.includes('/')) {
      return 'Hostname only — no https:// and no path, e.g. vz-xxxx.b-cdn.net';
    }
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v)) return 'That does not look like a hostname.';
    return null;
  }
  if (kind === 'path') {
    if (!hasId) return 'Path needs {tmdb} or {imdb} so each title gets its own link.';
    return null;
  }
  // Full-link templates must be real http(s) links once filled.
  const filled = fillEmbedTemplate(v,
    { tmdbId: '123', imdbId: 'tt1234567', season: 1, episode: 1 });
  if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(filled)) {
    return 'Must be a full link starting with https:// (with the placeholders inside it).';
  }
  try { new URL(filled); } catch { return 'That link is not a valid URL once the placeholders are filled.'; }
  if (kind === 'movie' && !hasId) {
    return 'Movie template needs {tmdb} or {imdb} — without it every movie gets the same link.';
  }
  if (kind === 'episode') {
    if (!hasId) return 'Episode template needs {tmdb} or {imdb}.';
    if (!hasSeason || !hasEpisode) {
      return 'Episode template needs both {season} and {episode} — otherwise every episode plays the same one.';
    }
  }
  return null;
}
