// @streamx/ui — shared, framework-free helpers used by BOTH
// apps/web and apps/admin. No secrets, no app-specific UI logic,
// no React: pure functions only, so either app (or a test) can
// import them without pulling a component tree along.

/* Responsive TMDB artwork: only URLs in the canonical
   image.tmdb.org/t/p/<size>/<file> shape are rewritten (the size
   segment swaps w342/w500/w780/...); R2/Bunny/owner-uploaded
   URLs pass through untouched. */
const TMDB_RE = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/.+)$/;
function tmdbSized(url, width) {
  if (typeof url !== 'string') return url;
  const m = url.match(TMDB_RE);
  return m ? `${m[1]}w${width}${m[2]}` : url;
}
function tmdbSrcSet(url, widths = [342, 500, 780]) {
  if (typeof url !== 'string' || !TMDB_RE.test(url)) return undefined;
  return widths.map((w) => `${tmdbSized(url, w)} ${w}w`).join(', ');
}

/* CTA/link URLs from the API/admin config are rendered as hrefs:
   only http(s) and same-site relative paths may pass. A
   javascript:/data: value must never become a clickable script. */
function safeCtaUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const s = url.trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  return null;
}
const isExternalUrl = (url) => /^https?:\/\//i.test(String(url || ''));

/* Deterministic gradient placeholder art (no fake posters). */
function artStyle(seed) {
  let h = 0;
  const s = String(seed || 'streamx');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return { background: `linear-gradient(155deg,hsl(${h} 65% 32%),hsl(${(h + 55) % 360} 70% 16%) 70%)` };
}

module.exports = { tmdbSized, tmdbSrcSet, safeCtaUrl, isExternalUrl, artStyle };
