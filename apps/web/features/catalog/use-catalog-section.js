'use client';
import { useEffect, useMemo, useState } from 'react';
import { fetchSectionTitles, groupRows, peekView, putView } from './catalog-data';

/* Shared data/state for the dedicated Movies / Series / Animation pages.
   Each page owns its view file, heading, filter and composition; this hook
   only fetches its catalog kind and tracks Serial/Rows
   mode and the Load More count (preview behaviour).
   Section data is module-cached: coming back to a section renders its
   titles immediately (no repeated loading screen); a stale entry
   refreshes quietly behind the already-visible page. */
export function useCatalogSection(kind, filterTitles, { animationOnly = false } = {}) {
  const cacheKey = `section:${kind}`;
  const [state, setState] = useState({ loaded: false, titles: [] });
  const [rowsMode, setRowsMode] = useState(false);
  const [count, setCount] = useState(24);
  useEffect(() => {
    const cached = peekView(cacheKey);
    if (cached?.value?.loaded) {
      setState(cached.value);
      if (cached.fresh) return undefined;
    }
    let live = true;
    (async () => {
      // Typed catalog first, local-filter fallback if it returns
      // empty; the section filter always runs client-side too
      // (Movies/Series never show animation, Animation only it).
      /* First catalog page paints the section; remaining pages
         fill in behind it (Movies skeleton was 15-20s while
         page 2-4 loaded). Partial never overwrites a fuller
         cached paint. */
      const { titles } =
        await fetchSectionTitles(kind, filterTitles, (part) => {
          if (!live) return;
          setState((s) => (s.loaded && s.titles.length >= part.titles.length
            ? s
            : { loaded: true, titles: part.titles }));
        });
      const next = { loaded: true, titles };
      putView(cacheKey, next);
      if (live) setState(next);
    })();
    return () => { live = false; };
  }, [kind, filterTitles, cacheKey]);

  const heroItems = useMemo(
    () => state.titles.filter((t) => t.playable),
    [state.titles],
  );
  const rows = useMemo(
    () => groupRows(state.titles, {
      animationOnly,
      page: kind === 'movie' ? 'movies' : kind,
    }),
    [state.titles, animationOnly, kind],
  );

  return {
    loaded: state.loaded,
    titles: state.titles,
    heroItems,
    rows,
    rowsMode,
    toggleRowsMode: () => setRowsMode(!rowsMode),
    count,
    loadMore: () => setCount(count + 50),
  };
}
