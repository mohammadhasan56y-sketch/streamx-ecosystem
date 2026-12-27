'use client';
import { I, Badge } from '@/components/ui';

// Phase 1 top line: Movie / Series / Animation in ONE box, TMDB
// search in ONE box beside it. Animation splits into Animation
// Movie / Animation Series — picked here or auto-detected from
// the TMDB result the owner clicks.
export function SearchCard({ type, switchType, animKind, switchAnimKind,
  query, setQuery, year, setYear, runSearch, suggest, applyResult,
  detect }) {
  const kindLabel = r => {
    const animated = (r.genres || []).some(g =>
      String(g?.name || g).toLowerCase() === 'animation')
      || String(r.type || '').startsWith('animation');
    if (animated)
      return String(r.type || '').includes('series')
        ? 'Animation Series' : 'Animation Movie';
    return r.type === 'series' ? 'Series' : 'Movie';
  };
  return (
    <div className="card sxac-shotsearch" style={{ marginBottom: 14 }}>
      <div className="sxac-topbar">
        <div className="sxac-seg" role="tablist" aria-label="Content type">
          {['Movie', 'Series', 'Animation'].map(t => (
            <button type="button" key={t} role="tab"
              aria-selected={type === t} className={type === t ? 'on' : ''}
              onClick={() => switchType(t)}>{t}</button>
          ))}
        </div>
        {type === 'Animation' ? (
          <div className="sxac-seg sm" role="tablist"
            aria-label="Animation kind">
            {['Animation Movie', 'Animation Series'].map(k => (
              <button type="button" key={k} role="tab"
                aria-selected={animKind === k}
                className={animKind === k ? 'on' : ''}
                onClick={() => switchAnimKind(k)}>{k}</button>
            ))}
          </div>
        ) : null}
        <div className="sxac-tmdbsearch">
          <span className="sxac-tmdbmark">TMDB</span>
          <label className="sxac-search">{I.search}
            <input value={query} onChange={e => setQuery(e.target.value)}
              aria-label="Search by name, TMDB or IMDb"
              placeholder="Title, TMDB ID or link"
              onKeyDown={e => { if (e.key === 'Enter') runSearch(); }} />
          </label>
          <label className="sxac-year">Year
            <input value={year} inputMode="numeric" placeholder="2025"
              aria-label="Year"
              onChange={e => setYear(
                e.target.value.replace(/\D/g, '').slice(0, 4))} />
          </label>
          <button type="button" className="btn primary sm sxac-getdetails"
            onClick={runSearch}>Get details</button>
          {suggest !== null ? (
            <div className="sxac-suggest">
              {suggest.length === 0
                ? <div className="empty">No results</div>
                : suggest.map((r, i) => (
                  <button type="button" key={r.id ?? i} className="sres"
                    onClick={() => applyResult(r)}>
                    {r.poster
                      ? <img className="thumb" src={r.poster} alt=""
                          width={40} height={57} loading="lazy"
                          decoding="async" />
                      : <span className="thumb">{I.film}</span>}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b style={{ display: 'block' }}>{r.title}</b>
                      <span className="small muted">
                        {[r.year, kindLabel(r), r.language]
                          .filter(Boolean).join(' · ')}</span></span>
                    {r.rating ? <Badge tone="amber">★ {r.rating}</Badge> : null}
                    {r.inLibrary ? <Badge tone="green">In Library ✓</Badge> : null}
                  </button>
                ))}
            </div>
          ) : null}
        </div>
      </div>
      {detect ? (
        <div className="sxac-detect">
          <span className="small muted">{detect}</span></div>
      ) : null}
    </div>
  );
}
