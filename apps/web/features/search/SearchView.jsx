'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiGet, peekApiCacheStale } from '@/lib/api/client';
import { openRequest } from '@/lib/utils/events';
import { Card } from '@/components/catalog';
import { EmptyState, Icon, SearchSkeleton } from '@/components/ui';
import { normList, stripAdult } from '@/lib/utils/title';

/* Manual Adult titles are hidden everywhere, search included —
   stripped client-side even if a payload carried them. */
function titlesOf(data) {
  const list = normList(data, ['titles', 'items']);
  return list === null ? null : stripAdult(list);
}

const TYPES = [
  ['all', 'All'], ['movie', 'Movies'], ['series', 'Series'], ['animation', 'Animation'],
];

export default function SearchView() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [genre, setGenre] = useState('All Genres');
  const [year, setYear] = useState('All Years');
  const [state, setState] = useState(
    { loaded: false, results: null, trending: [] });
  const [searching, setSearching] = useState(false);
  const inputRef = useRef(null);
  const timer = useRef(null);
  const seqRef = useRef(0);
  const poolRef = useRef(state.results || []);

  const run = useCallback(async (query, ty) => {
    const byType = (list) => (list || []).filter((t) => {
      if (ty === 'animation') return t.isAnim;
      if (ty === 'movie') return !t.isAnim && !t.isSeries;
      if (ty === 'series') return !t.isAnim && t.isSeries;
      return true;
    });
    const q = query.trim();
    if (!q) {
      // Search with no q returns nothing; browse/trending comes from catalog.
      const typeQs = ty === 'all' ? '' : `type=${ty}&`;
      const browse = titlesOf(
        await apiGet(`/public/catalog?${typeQs}limit=50`,
          { force: true }));
      return browse === null ? null : byType(browse);
    }
    // GET /v1/public/search?q= (no type param server-side — filter here).
    const results = titlesOf(
      await apiGet(
        `/public/search?q=${encodeURIComponent(q)}&limit=50`,
        { force: true }));
    if (results !== null) return byType(results);
    // Search unreachable: fall back to the catalog + local match.
    const typeQs = ty === 'all' ? '' : `type=${ty}&`;
    const all = titlesOf(
      await apiGet(`/public/catalog?${typeQs}limit=50`,
          { force: true }));
    if (all === null) return null;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return byType(all).filter((t) => {
      const hay = [t.title, t.sxId, t.genres.join(' '), t.ottPlatforms.join(' '),
        t.dub ? `${t.dub} dub` : '', t.type, t.year, t.language]
        .filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, []);

  /* Escape closes search (preview shell rule); a request popup
     opened over search-empty closes first, search stays. */
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.overlay-pop')) return;
      if (window.history.length > 1) router.back();
      else router.push('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('q');
    if (initial) setQ(initial);
    /* Refresh paints the last results from cache right after mount
       (hydration-safe); fresh data replaces them silently. */
    const path = initial && initial.trim()
      ? `/public/search?q=${encodeURIComponent(initial.trim())}&limit=50`
      : '/public/catalog?limit=50';
    const cached = peekApiCacheStale(path);
    const results = cached ? titlesOf(cached) : null;
    if (results) {
      poolRef.current = results;
      setState({
        loaded: true,
        results,
        trending: results.filter((t) => t.status === 'ready').slice(0, 12),
      });
    }
    inputRef.current?.focus();
  }, []);
  useEffect(() => {
    let live = true;
    const seq = seqRef.current += 1;
    clearTimeout(timer.current);
    /* Instant: filter the already-known catalog pool locally on
       the keystroke, then the server answer replaces it. A
       stale response for an older query never overwrites. */
    const query = q.trim().toLowerCase();
    if (query && poolRef.current.length) {
      const words = query.split(/\s+/).filter(Boolean);
      const local = poolRef.current.filter((t) => {
        if (type === 'animation' && !t.isAnim) return false;
        if (type === 'movie' && (t.isAnim || t.isSeries)) return false;
        if (type === 'series' && (t.isAnim || !t.isSeries)) return false;
        const hay = [t.title, t.sxId, t.genres.join(' '),
          t.ottPlatforms.join(' '), t.year, t.language]
          .filter(Boolean).join(' ').toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      if (local.length) {
        setState((s) => ({ ...s, loaded: true, results: local }));
      }
    }
    timer.current = setTimeout(async () => {
      setSearching(true);
      const results = await run(q, type);
      if (!live || seqRef.current !== seq) return;
      setSearching(false);
      if (results && results.length > poolRef.current.length) {
        poolRef.current = results;
      } else if (results && !q.trim()) poolRef.current = results;
      setState((s) => ({
        loaded: true,
        results,
        trending: s.trending.length ? s.trending
          : (results || []).filter((t) => t.status === 'ready').slice(0, 12),
      }));
    }, q ? 120 : 0);
    return () => { live = false; clearTimeout(timer.current); };
  }, [q, type, run]);

  const genres = useMemo(() => {
    const set = new Set((state.results || []).flatMap((t) => t.genres));
    return ['All Genres', ...[...set].sort()];
  }, [state.results]);
  const years = useMemo(() => {
    const set = new Set((state.results || []).map((t) => t.year).filter(Boolean).map(String));
    return ['All Years', ...[...set].sort().reverse()];
  }, [state.results]);

  /* A genre/year picked for one result set must not silently
     filter the next set to zero with its chip gone. */
  useEffect(() => {
    if (genre !== 'All Genres' && !genres.includes(genre)) setGenre('All Genres');
  }, [genres, genre]);
  useEffect(() => {
    if (year !== 'All Years' && !years.includes(year)) setYear('All Years');
  }, [years, year]);

  const filtered = (state.results || []).filter((t) =>
    (genre === 'All Genres' || t.genres.includes(genre))
    && (year === 'All Years' || String(t.year) === year));
  const active = q.trim() || type !== 'all' || genre !== 'All Genres' || year !== 'All Years';
  const clear = () => {
    setQ(''); setType('all'); setGenre('All Genres'); setYear('All Years');
    inputRef.current?.focus();
  };

  /* Preview search is a full-screen overlay with one centred box —
     not a page with a heading and an oversized box. The close cross
     returns to wherever the viewer came from. */
  return (
    <div id="searchView" role="dialog" aria-modal="true" aria-label="Search">
      <button type="button" className="close-x search-close" aria-label="Close search"
        onClick={() => (window.history.length > 1 ? router.back() : router.push('/'))}>
        <Icon name="x" />
      </button>
      <div className="search-box">
        <span style={{ color: 'var(--mut)', display: 'flex' }}><Icon name="search" /></span>
        <label className="sr-only" htmlFor="searchInput">Search titles</label>
        <input id="searchInput" name="q" ref={inputRef} type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Titles, genres, Bangla natok, OTT…" aria-label="Search titles" enterKeyHint="search" autoComplete="off" />
        {q && (
          <button type="button" className="nav-icon" aria-label="Clear search"
            style={{ width: 36, height: 36, minHeight: 36 }} onClick={() => setQ('')}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {!active && <p className="search-hint">Search by title, genre, language or STREAMX ID.</p>}

      <div className="search-filters">
        <div className="sf-row">
          <span className="sf-label">Type</span>
          <div className="sf-chips">
            {TYPES.map(([v, label]) => (
              <button key={v} type="button" aria-pressed={type === v}
                className={`sf-chip${type === v ? ' on' : ''}`}
                onClick={() => setType(v)}>{label}</button>
            ))}
          </div>
        </div>
        {genres.length > 1 && (
          <div className="sf-row">
            <span className="sf-label">Genre</span>
            <div className="sf-chips">
              {genres.map((g) => (
                <button key={g} type="button" aria-pressed={genre === g} className={`sf-chip${genre === g ? ' on' : ''}`}
                  onClick={() => setGenre(g)}>{g}</button>
              ))}
            </div>
          </div>
        )}
        {years.length > 1 && (
          <div className="sf-row">
            <span className="sf-label">Year</span>
            <div className="sf-chips">
              {years.map((y) => (
                <button key={y} type="button" aria-pressed={year === y} className={`sf-chip${year === y ? ' on' : ''}`}
                  onClick={() => setYear(y)}>{y}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="sf-bar">
        <span className="search-count" role="status" aria-live="polite">
          {!state.loaded
            ? 'Searching…'
            : searching
              ? <><b>{filtered.length}</b> result{filtered.length === 1 ? '' : 's'} · updating…</>
            : state.results === null
              ? 'Search is unavailable right now'
              : active
                ? <><b>{filtered.length}</b> result{filtered.length === 1 ? '' : 's'}{q.trim() ? <> for “{q.trim()}”</> : ''}</>
                : <><b>{state.results.length}</b> titles · trending searches</>}
        </span>
        <button type="button" className="sf-clear" disabled={!active} onClick={clear}>Clear Filters</button>
      </div>

      <div id="searchResults">
        {!state.loaded ? <SearchSkeleton label="Searching" />
          : state.results === null ? (
            <EmptyState title="Search is unavailable right now"
              body="We could not reach the catalog. Please try again in a moment, or browse from Home.">
              <Link className="btn btn-brand" href="/">Back to Home</Link>
            </EmptyState>
          ) : !active ? (
            state.trending.length ? (
              <>
                <h2 style={{ fontSize: 20, fontWeight: 800 }}>Trending Searches</h2>
                <div className="grid">
                  {state.trending.map((t, i) => <Card key={`${t.id}-${i}`} t={t} />)}
                </div>
              </>
            ) : (
              <EmptyState title="The catalog is being prepared"
                body="No titles are published yet. Request a title and our team will review it.">
                <button type="button" className="btn btn-brand" onClick={() => openRequest({})}>
                  Request Title
                </button>
              </EmptyState>
            )
          ) : filtered.length === 0 ? (
            q.trim() ? (
              <EmptyState title={`No results for “${q.trim()}”`}
                body="This title is not on STREAMX yet. Send a request and our team will review it.">
                <button type="button" className="btn btn-brand"
                  onClick={() => openRequest({
                    title: q.trim(),
                    type: type === 'movie' ? 'Movie' : type === 'series' ? 'Series'
                      : type === 'animation' ? 'Animation' : '',
                  })}>
                  Request Title
                </button>
                <button type="button" className="btn btn-ghost" onClick={clear}>Clear Filters</button>
              </EmptyState>
            ) : (
              <EmptyState title="No titles match these filters"
                body="Try a different year, genre or language — or clear the filters to see everything.">
                <button type="button" className="btn btn-ghost" onClick={clear}>Clear Filters</button>
              </EmptyState>
            )
          ) : (
            <div className="grid">
              {filtered.map((t, i) => <Card key={`${t.id}-${i}`} t={t} />)}
            </div>
          )}
      </div>
    </div>
  );
}
