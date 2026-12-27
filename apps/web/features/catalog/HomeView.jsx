'use client';
import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '@/lib/api';
import { EmptyCatalog, Hero, Row } from '@/components/catalog';
import { CatalogSkeleton } from '@/components/ui';
import { normList, stripAdult } from '@/lib/utils/title';
import { buildPersonalRows, touchPersonal } from '@/lib/personal';
import {
  buildTop10, claimRevalidate, fetchCatalog, groupRows, peekView,
  poolFromHome, putView, rowsFromPayload, sameView, viewHasContent,
} from './catalog-data';

const EMPTY = { loaded: false, hero: [], rows: [], titles: [] };
const CACHE_KEY = 'home';

/* Home composition: hero -> browser personal rows (For You
   first after a few days of use, Continue Watching, Because
   You Watched mid-page; localStorage only, no account) ->
   system catalog rows, plus a client-built Top 10 from real
   BD view counts when the API row is missing/thin. Manual
   Adult titles are hidden everywhere. */
export default function HomeView() {
  const [state, setState] = useState(EMPTY);
  const [personal, setPersonal] = useState(null);

  useEffect(() => { setPersonal(touchPersonal()); }, []);
  useEffect(() => {
    /* Cache paints right after mount (hydration-safe), then the
       network refresh fills behind it. */
    const cached = peekView(CACHE_KEY);
    const hadContent = viewHasContent(cached?.value);
    if (cached?.value?.loaded && hadContent) setState(cached.value);
    /* v1.0.40: cached paint never skips the network — always
       revalidate in the background (throttled per key), so an
       admin delete/publish and a reload both show fresh data. */
    if (!claimRevalidate(CACHE_KEY)) return undefined;
    let live = true;
    let timer = null;
    const load = async (attempt) => {
      const data = await apiGet('/public/home', { force: true });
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
        const next = { loaded: true, hero, rows: rows || [], titles };
        /* Same catalog as the paint: keep the existing state
           object so rows/cards/posters do not re-render. */
        setState((s) => (sameView(s, next) ? s : next));
      }
      if (needFallback) {
        const fallback = await fetchCatalog(null, 50, null,
          { force: true });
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
        if (viewHasContent(next)) {
          putView(CACHE_KEY, next);
          if (live) setState((s) => (sameView(s, next) ? s : next));
          return;
        }
        /* Empty here means the home payload AND the catalog
           fallback both came back empty/failed. That is never
           cached (cache poisoning made "no catalogue" stick
           while the API had data): keep any previous good
           paint, retry once in the background, and only show
           the empty catalog when there is nothing to keep. */
        if (attempt === 0 && live) {
          timer = setTimeout(() => { if (live) load(1); }, 3000);
          if (!hadContent) setState({ ...EMPTY, loaded: true });
          return;
        }
        if (!hadContent && live) setState(next);
        return;
      }
      putView(CACHE_KEY, { loaded: true, hero, rows: rows || [], titles });
    };
    load(0);
    return () => { live = false; if (timer) clearTimeout(timer); };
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
    let rows = state.rows || [];
    if (!rows.some((r) => r.rank)) {
      const top10 = buildTop10(pool);
      if (top10) {
        const at = rows.findIndex((r) => /trending/i.test(r.title || ''));
        const insertAt = at >= 0 ? at + 1 : Math.min(1, rows.length);
        rows = [...rows.slice(0, insertAt), top10,
          ...rows.slice(insertAt)];
      }
    }
    /* Personal rows (browser taste): For You is the FIRST row,
       Continue Watching right after it, Because You Watched
       mid-page. For You/Because claim their cards — stripped
       from system rows below so scrolling never repeats a
       card; Continue Watching (resume) and Top 10 are exempt. */
    const p = buildPersonalRows(pool, personal);
    if (!p.forYou && !p.continueWatching && !p.because) return rows;
    const keyOf = (t) => String(t.sxId || t.id || t.slug || t.title)
      .toLowerCase();
    const claimed = new Set([
      ...(p.forYou?.items || []), ...(p.because?.items || []),
    ].map(keyOf));
    const system = rows
      .map((r) => (r.rank ? r : {
        ...r,
        items: r.items.filter((t) => !claimed.has(keyOf(t))),
      }))
      .filter((r) => r.items.length);
    const head = [p.forYou, p.continueWatching].filter(Boolean);
    if (!p.because) return [...head, ...system];
    const at = Math.min(4, system.length);
    return [...head, ...system.slice(0, at), p.because,
      ...system.slice(at)];
  }, [state.rows, pool, personal]);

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
