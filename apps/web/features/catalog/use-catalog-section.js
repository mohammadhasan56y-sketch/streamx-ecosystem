'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  claimRevalidate, fetchSectionTitles, groupRows, peekView, putView,
  sameView, viewHasContent,
} from './catalog-data';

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
  /* Rows are the default view (owner v1.0.43); the Serial/Rows
     switch stays — off shows the serial grid. */
  const [rowsMode, setRowsMode] = useState(true);
  const [count, setCount] = useState(24);
  useEffect(() => {
    const cached = peekView(cacheKey);
    const hadContent = viewHasContent(cached?.value);
    if (cached?.value?.loaded && hadContent) setState(cached.value);
    /* v1.0.40: always background-revalidate (throttled), never
       skip on a fresh/persisted cache — deletes must show. */
    if (!claimRevalidate(cacheKey)) return undefined;
    let live = true;
    let timer = null;
    const load = async (attempt) => {
      // Typed catalog first, local-filter fallback if it returns
      // empty; the section filter always runs client-side too
      // (Movies/Series never show animation, Animation only it).
      /* First catalog page paints the section; remaining pages
         fill in behind it (Movies skeleton was 15-20s while
         page 2-4 loaded). Partial never overwrites a fuller
         cached paint. */
      const { titles, ok } =
        await fetchSectionTitles(kind, filterTitles, (part) => {
          if (!live) return;
          setState((s) => (s.loaded && s.titles.length >= part.titles.length
            ? s
            : { loaded: true, titles: part.titles }));
        }, { force: true });
      if (!live) return;
      const next = { loaded: true, titles };
      if (titles.length) {
        putView(cacheKey, next);
        /* Identical revalidate keeps the paint (no card/poster
           re-render on scroll-back); a delete changes it. */
        setState((s) => (sameView(s, next) ? s : next));
        return;
      }
      /* Empty/fail is never cached and never overwrites a good
         paint (v1.0.40 cache poisoning). All sources failed:
         keep the paint, retry once behind it. Truly empty
         (ok) with nothing cached: honest empty section. */
      if (!ok && attempt === 0) {
        timer = setTimeout(() => { if (live) load(1); }, 3000);
        if (!hadContent) setState(next);
        return;
      }
      if (!hadContent) setState(next);
    };
    load(0);
    return () => { live = false; if (timer) clearTimeout(timer); };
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
