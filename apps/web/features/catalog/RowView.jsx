'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api/client';
import { EmptyState } from '@/components/ui';
import { TitleGrid } from '@/components/catalog';
import { brandText, normList, rowTitleGuess, stripAdult } from '@/lib/utils/title';
import { openRequest } from '@/lib/utils/events';
import {
  claimRevalidate, fetchCatalog, peekView, putView, slugifyRow,
  viewHasContent,
} from './catalog-data';

/* See All / Explore All page for one row (Netflix genre page,
   our design): NO hero here (owner v1.0.34 — hero belongs to
   Home/Movies/Series/Animation only; Explore All and OTT
   platform pages open straight on their heading, All /
   Trending / genre filters, then the grid), with the row's
   FULL eligible set — not the one-card-one-row slice Home
   showed. Top 10 Bangladesh keeps its ranked order under All;
   filters only narrow/reorder inside that collection. Data:
   GET /public/rows/<slug>?page=… (eligible titles, Adult-hidden
   + animation isolation enforced server-side and re-checked
   here). If that endpoint has no such row (a client-built
   genre/industry row with no server def, or an older API), the
   page falls back to filtering the catalog locally with the
   same section rules, so Explore All never dead-ends. */

const PAGE_BACK = {
  home: ['/', 'Home'], movies: ['/movies', 'Movies'],
  series: ['/series', 'Series'], animation: ['/animation', 'Animation'],
};
export function RowSkeleton({ title }) {
  return (
    <div role="status" aria-label={`Loading ${title}…`}>
      <div className="page row-page" aria-hidden="true">
        <div className="skl skl-rowhead skl-pagehead" />
        <div className="skl skl-line skl-line-short skl-pagesub" />
        <div className="row-filters" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skl skl-filter-chip" />
          ))}
        </div>
        <div className="grid">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="skl-card skl-card-grid">
              <div className="skl skl-poster" />
              <div className="skl skl-line skl-line-wide" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Local fallback filter for rows without a server def. Mirrors
   the row meanings (genre / industry / dub / computed) from the
   title fields the catalog already sends — never invents. */
function fallbackTitles(slug, pool) {
  const ready = pool.filter((t) => t.status === 'ready');
  const bySlug = (v) => slugifyRow(v) === slug;
  switch (slug) {
    case 'trending-now':
      return [...ready].sort((a, b) => (b.views || 0) - (a.views || 0));
    case 'top-10-bangladesh':
      return ready.filter((t) => t.views > 0)
        .sort((a, b) => b.views - a.views).slice(0, 10);
    case 'ott-platform':
      return ready.filter((t) => t.ottPlatforms.length);
    case 'upcoming':
    case 'upcoming-animation':
      return pool.filter((t) => t.status === 'upcoming'
        || t.status === 'processing');
    case 'animation-movies':
      return ready.filter((t) => t.isAnim && !t.isSeries);
    case 'animation-series':
      return ready.filter((t) => t.isAnim && t.isSeries);
    default:
      break;
  }
  if (slug.endsWith('-dub') || slug.endsWith('-dub-animation')) {
    const core = slug.replace(/-animation$/, '');
    const dubWord = core.split('-').slice(-2, -1)[0];
    const origin = core.split('-')[0];
    return ready.filter((t) => t.dubLanguages.some(
      (d) => slugifyRow(d) === dubWord)
      && (core.split('-').length < 3
        || slugifyRow(t.industry).includes(origin)
        || slugifyRow(t.language) === origin
        || slugifyRow(t.country).includes(origin)));
  }
  const genreSlug = slug.replace(/-animation$/, '');
  return ready.filter((t) => t.genres.some((g) => slugifyRow(g) === genreSlug)
    || bySlug(t.industry) || bySlug(t.language)
    || t.ottPlatforms.some(bySlug));
}

export default function RowView({ slug, page = 'home' }) {
  const safePage = PAGE_BACK[page] ? page : 'home';
  const cacheKey = `row:${safePage}:${slug}`;
  const [state, setState] = useState(
    { loaded: false, titles: [], total: null, name: null, error: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState('all');
  useEffect(() => { setFilter('all'); }, [slug, safePage]);

  useEffect(() => {
    const cached = peekView(cacheKey);
    if (cached?.value?.loaded && viewHasContent(cached.value)) {
      setState(cached.value);
    } else {
      setState({ loaded: false, titles: [], total: null, name: null, error: false });
    }
    /* v1.0.40: always background-revalidate (throttled). */
    if (!claimRevalidate(cacheKey)) return undefined;
    let live = true;
    (async () => {
      const data = await apiGet(
        `/public/rows/${encodeURIComponent(slug)}?page=${safePage}&limit=50&offset=0`,
        { force: true });
      if (!live) return;
      let titles = data ? normList(data, ['titles', 'items']) : null;
      let total = data && data.total != null ? Number(data.total) : null;
      let name = data?.row?.name || data?.row?.title || null;
      if (!titles) {
        /* No server row (or older API): filter the catalog with
           the same section isolation the rows themselves use. */
        const kind = safePage === 'movies' ? 'movie'
          : safePage === 'series' ? 'series'
            : safePage === 'animation' ? 'animation' : null;
        const [cat, upcoming] = await Promise.all([
          fetchCatalog(kind, 200, null, { force: true }),
          slug.startsWith('upcoming')
            ? fetchCatalog(safePage === 'animation' ? 'animation' : 'upcoming',
              200, null, { force: true })
            : Promise.resolve(null),
        ]);
        if (!live) return;
        if (!cat && !upcoming) {
          setState((s) => ({ ...s, loaded: true, error: !s.titles.length }));
          return;
        }
        const seen = new Set();
        const pool = [...(cat?.titles || []), ...(upcoming?.titles || [])]
          .filter((t) => {
            const k = String(t.sxId || t.id || t.slug);
            if (seen.has(k)) return false;
            seen.add(k);
            return safePage === 'animation' ? t.isAnim : !t.isAnim;
          });
        titles = fallbackTitles(slug, stripAdult(pool));
        total = titles.length;
        name = name || rowTitleGuess(slug);
      } else {
        /* Defence in depth: animation isolation and Adult-hidden
           hold even if a payload disagrees. */
        titles = stripAdult(titles.filter(
          (t) => (safePage === 'animation' ? t.isAnim : !t.isAnim)));
      }
      const next = { loaded: true, titles, total, name, error: false,
        fetched: data ? (normList(data, ['titles', 'items']) || []).length : titles.length };
      putView(cacheKey, next);
      if (live) setState(next);
    })();
    return () => { live = false; };
    // state.loaded read for the fresh-cache shortcut only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, slug, safePage]);

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    // Offset counts RAW server rows fetched, never the filtered
    // visible list: client filtering (adult/animation) used to
    // rewind the offset, re-fetch seen titles and strand the
    // last titles behind a Load More that never finished.
    let fetched = state.fetched ?? state.titles.length;
    let total = state.total;
    const fresh = [];
    const seen = new Set(state.titles.map((t) => String(t.sxId || t.id)));
    for (let guard = 0; guard < 10; guard += 1) {
      const data = await apiGet(
        `/public/rows/${encodeURIComponent(slug)}?page=${safePage}`
        + `&limit=50&offset=${fetched}`, { force: true });
      const more = data ? normList(data, ['titles', 'items']) : null;
      if (!more?.length) { total = fetched; break; }
      fetched += more.length;
      if (data.total != null) total = Number(data.total);
      const kept = stripAdult(more)
        .filter((t) => (safePage === 'animation' ? t.isAnim : !t.isAnim));
      for (const t of kept) {
        const k = String(t.sxId || t.id);
        if (!seen.has(k)) { seen.add(k); fresh.push(t); }
      }
      if (fresh.length || (total != null && fetched >= total)) break;
    }
    setLoadingMore(false);
    setState((s) => {
      const next = { ...s, titles: [...s.titles, ...fresh],
        fetched, total: total ?? s.total };
      putView(cacheKey, next);
      return next;
    });
  };

  /* Explore filters (owner v1.0.34): All, Trending (real view
     counts from the row endpoint), then the genres this
     collection actually carries — Action/Thriller first when
     present, never an empty chip. Animation itself is not a
     filter: the Animation section is already animation-only,
     and OTT platforms never filter the Animation page. */
  const filters = useMemo(() => {
    const counts = new Map();
    for (const t of state.titles) {
      for (const g of t.genres || []) {
        const label = String(g).trim();
        if (!label || label.toLowerCase() === 'animation') continue;
        counts.set(label, (counts.get(label) || 0) + 1);
      }
    }
    const priority = ['Action', 'Thriller', 'Comedy', 'Drama',
      'Romance', 'Horror', 'Science Fiction', 'Crime', 'Adventure',
      'Fantasy', 'Mystery', 'Family'];
    const genres = [...counts.entries()]
      .sort((a, b) => {
        const pa = priority.indexOf(a[0]);
        const pb = priority.indexOf(b[0]);
        return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb)
          || b[1] - a[1] || a[0].localeCompare(b[0]);
      })
      .slice(0, 14)
      .map(([label, n]) => ({ value: `genre:${label.toLowerCase()}`,
        label, count: n }));
    return [
      { value: 'all', label: 'All', count: state.titles.length },
      { value: 'trending', label: 'Trending', count: state.titles.length },
      ...genres,
    ];
  }, [state.titles]);
  const visibleTitles = useMemo(() => {
    if (filter === 'trending') {
      const viewsOf = (t) => Number(t.raw?.views ?? t.views) || 0;
      return [...state.titles]
        .sort((a, b) => viewsOf(b) - viewsOf(a)
          || (b.rating || 0) - (a.rating || 0));
    }
    if (filter.startsWith('genre:')) {
      const genre = filter.slice('genre:'.length);
      return state.titles.filter((t) => (t.genres || [])
        .some((g) => String(g).trim().toLowerCase() === genre));
    }
    return state.titles;
  }, [state.titles, filter]);
  const activeFilter = filters.find((f) => f.value === filter);

  const title = state.name || rowTitleGuess(slug);
  const [backHref, backLabel] = PAGE_BACK[safePage];

  if (!state.loaded) return <RowSkeleton title={title} />;
  return (
    <>
      <div className="page row-page">
        <Link className="row-back" href={backHref}>‹ {backLabel}</Link>
        <h1>{brandText(title)}</h1>
        <p className="sub">
          {state.error
            ? 'This collection could not be loaded right now.'
            : state.titles.length
              ? filter === 'all'
                ? `${state.titles.length}${state.total != null && state.total > state.titles.length ? ` of ${state.total}` : ''} title${state.titles.length === 1 ? '' : 's'}`
                : `${visibleTitles.length} ${activeFilter?.label || ''} title${visibleTitles.length === 1 ? '' : 's'} in this collection`
              : 'Explore every title in this collection.'}
        </p>
        {state.titles.length ? (
          <>
          <div className="row-filters" role="group"
            aria-label={`Filter ${brandText(title)}`}>
            {filters.map((f) => (
              <button key={f.value} type="button"
                className={`row-filter${filter === f.value ? ' on' : ''}`}
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}>
                {f.label}
                <span>{f.count}</span>
              </button>
            ))}
          </div>
          {visibleTitles.length ? (
          <TitleGrid items={visibleTitles} count={visibleTitles.length}
            hasMore={state.total != null && (state.fetched ?? state.titles.length) < state.total}
            onLoadMore={loadMore}
            loadMoreLabel={loadingMore
              ? 'Loading…'
              : `Load More${state.total != null
                ? ` (${state.total - (state.fetched ?? state.titles.length)} more)` : ''}`} />
          ) : (
            <EmptyState title="Nothing in this filter yet"
              body="Load more titles or choose All to see the full collection.">
              <button type="button" className="btn btn-ghost"
                onClick={() => setFilter('all')}>
                Show All
              </button>
            </EmptyState>
          )}
          </>
        ) : (
          <EmptyState
            title={state.error ? 'Could not load this collection' : 'Nothing here yet'}
            body={state.error
              ? 'Please try again in a moment, or browse from Home.'
              : 'Titles added to this collection will appear here. Missing something? Request it and our team will review it.'}>
            <Link className="btn btn-brand" href={backHref}>Back to {backLabel}</Link>
            {!state.error && (
              <button type="button" className="btn btn-ghost"
                onClick={() => openRequest({})}>
                Request Title
              </button>
            )}
          </EmptyState>
        )}
      </div>
    </>
  );
}
