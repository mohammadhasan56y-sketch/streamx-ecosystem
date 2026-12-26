'use client';
import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '@/lib/api';
import { EmptyCatalog, Hero, Row } from '@/components/catalog';
import { CatalogSkeleton } from '@/components/ui';
import { normList, stripAdult } from '@/lib/utils/title';
import {
  buildTop10, fetchCatalog, groupRows, peekView, poolFromHome,
  putView, rowsFromPayload,
} from './catalog-data';

const EMPTY = { loaded: false, hero: [], rows: [], titles: [] };
const CACHE_KEY = 'home';

/* Home composition (v1.0.26): hero -> system catalog rows.
   No account, no history: no For You / Continue Watching /
   Because You Watched, no personalized hero, no announcement
   carousel, no Adult row — manual Adult titles are hidden
   everywhere. Rows come from the API catalog only, plus a
   client-built Top 10 from real BD view counts when the API
   row is missing/thin. */
export default function HomeView() {
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    /* Cache paints right after mount (hydration-safe), then the
       network refresh fills behind it. */
    const cached = peekView(CACHE_KEY);
    if (cached?.value?.loaded) {
      setState(cached.value);
      if (cached.fresh) return undefined;
    }
    let live = true;
    (async () => {
      const data = await apiGet('/public/home');
      if (!live) return;
      let hero = stripAdult(
        normList(data, ['hero', 'heroSlides', 'featured']) || [])
        .filter((t) => !t.isAnim);
      let rows = rowsFromPayload(data);
      const titles = stripAdult(normList(data, ['titles']) || [])
        .filter((t) => !t.isAnim);
      const needFallback = !rows || (!rows.length && !hero.length);
      /* Speed feel: paint hero+rows the moment the home payload
         lands; the catalog fallback fills in behind the painted
         page — it never holds the first paint hostage. */
      if (!needFallback && live) {
        setState({ loaded: true, hero, rows: rows || [], titles });
      }
      if (needFallback) {
        const fallback = await fetchCatalog(null, 50);
        if (!live) return;
        let pool = titles;
        if (!pool.length) {
          pool = stripAdult(fallback?.titles || [])
            .filter((t) => !t.isAnim);
        }
        if (pool.length) {
          if (!hero.length) hero = pool.filter((t) => t.playable);
          if (!rows || !rows.length) rows = groupRows(pool);
        }
        const next = { loaded: true, hero, rows: rows || [], titles: pool };
        putView(CACHE_KEY, next);
        if (live) setState(next);
        return;
      }
      putView(CACHE_KEY, { loaded: true, hero, rows: rows || [], titles });
    })();
    return () => { live = false; };
    // state.loaded read for the fresh-cache shortcut only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pool = useMemo(() => poolFromHome({
    hero: state.hero, rows: state.rows, titles: state.titles || [],
  }), [state.hero, state.rows, state.titles]);
  /* System rows as sent, plus Top 10 (real BD views only) at its
     slot when the API row is missing/thin. Top 10 neither claims
     nor loses titles, so later rows keep their cards. */
  const displayRows = useMemo(() => {
    const rows = state.rows || [];
    if (rows.some((r) => r.rank)) return rows;
    const top10 = buildTop10(pool);
    if (!top10) return rows;
    const at = rows.findIndex((r) => /trending/i.test(r.title || ''));
    const insertAt = at >= 0 ? at + 1 : Math.min(1, rows.length);
    return [...rows.slice(0, insertAt), top10, ...rows.slice(insertAt)];
  }, [state.rows, pool]);

  if (!state.loaded) return <CatalogSkeleton label="Loading STREAMX…" />;
  if (!state.hero.length && !displayRows.length) {
    return (
      <div className="page">
        <h1>Home</h1>
        <p className="sub">Movies, series, Bangla natok and animation in HD.</p>
        <EmptyCatalog />
      </div>
    );
  }
  return (
    <>
      <h1 className="sr-only">STREAMX — Watch Movies, Series &amp; Animation</h1>
      <Hero items={state.hero} />
      <div className="rows">
        {displayRows.map((r, i) => (
          /* Every API row renders, 1 card included. */
          <Row key={`${r.title}-${i}`} title={r.title} items={r.items} rank={r.rank}
            chip={r.chip} seeAll={r.seeAll} minItems={1} />
        ))}
      </div>
    </>
  );
}
