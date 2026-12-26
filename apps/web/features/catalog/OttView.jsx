'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { EmptyState, OttSkeleton } from '@/components/ui';
import { TitleGrid } from '@/components/catalog';
import { fetchCatalog, peekView, putView } from './catalog-data';
import { ottStyle } from '@/lib/utils/ott';


export default function OttView() {
  const [state, setState] = useState(
    { loaded: false, titles: [], platforms: [] });
  const [filter, setFilter] = useState('All OTT');
  const [count, setCount] = useState(24);
  useEffect(() => {
    const cached = peekView('ott');
    if (cached?.value?.loaded) {
      setState(cached.value);
      if (cached.fresh) return undefined;
    }
    let live = true;
    (async () => {
      // One call: catalog?type=ott returns OTT titles + platforms[] (strings).
      const ottData = await fetchCatalog('ott');
      let titles = (ottData?.titles || [])
        .filter((t) => t.adult !== true && t.ottPlatforms.length && t.status === 'ready' && !t.isAnim);
      let platforms = ottData?.platforms || [];
      if (!platforms.length) {
        const byName = new Map();
        titles.forEach((t) => t.ottPlatforms.forEach(
          (name) => byName.set(name, (byName.get(name) || 0) + 1)));
        platforms = [...byName.entries()].map(([name, n]) => ({ name, count: n }));
      } else {
        platforms = platforms
          .map((p) => (typeof p === 'string' ? { name: p } : { name: p.name || p.platform, count: p.count ?? p.title_count }))
          .filter((p) => p.name);
        // Only platforms that actually have titles in hand get a tile.
        if (titles.length) {
          const have = new Set(titles.flatMap((t) => t.ottPlatforms));
          platforms = platforms.filter((p) => have.has(p.name));
        }
      }
      const next = { loaded: true, titles, platforms };
      putView('ott', next);
      if (live) setState(next);
    })();
    return () => { live = false; };
  }, []);

  if (!state.loaded) {
    return (
      <div className="page">
        <h1>OTT Platforms</h1>
        <p className="sub">Every platform in one place. Pick a logo, or browse everything mixed together.</p>
        <OttSkeleton label="Loading OTT platforms…" />
      </div>
    );
  }
  const shown = filter === 'All OTT' ? state.titles
    : state.titles.filter((t) => t.ottPlatforms.includes(filter));
  return (
    <div className="page">
      <h1>OTT Platforms</h1>
      <p className="sub">Every platform in one place. Pick a logo, or browse everything mixed together.</p>
      {state.platforms.length === 0 && state.titles.length === 0 ? (
        <EmptyState title="No OTT titles yet"
          body="Titles from streaming platforms will appear here once they are added to the catalog.">
          <Link className="btn btn-ghost" href="/">Back to Home</Link>
        </EmptyState>
      ) : (
        <>
          <div className="ott-track" role="group" aria-label="OTT platforms">
            <button type="button" aria-pressed={filter === 'All OTT'}
              className={`ott-tile${filter === 'All OTT' ? ' sel' : ''}`}
              style={{ background: 'linear-gradient(135deg,#2b0a14,#57102a 55%,#12040a)' }}
              onClick={() => { setFilter('All OTT'); setCount(24); }}>
              <span className="ott-logo">All OTT</span>
              <span className="ott-count">{state.titles.length} title{state.titles.length === 1 ? '' : 's'} · everything mixed</span>
            </button>
            {state.platforms.map((p) => {
              const style = ottStyle(p.name);
              const n = p.count ?? state.titles.filter((t) => t.ottPlatforms.includes(p.name)).length;
              return (
                <button key={p.name} type="button" aria-pressed={filter === p.name}
                  className={`ott-tile${filter === p.name ? ' sel' : ''}`}
                  style={{ background: style ? style[2] : 'linear-gradient(135deg,#141419,#23232b 55%,#0b0b0e)' }}
                  onClick={() => { setFilter(p.name); setCount(24); }}>
                  <span className="ott-logo" style={style ? { color: style[1] } : undefined}>
                    {style ? style[0] : p.name}
                  </span>
                  <span className="ott-count">{n} title{n === 1 ? '' : 's'}</span>
                </button>
              );
            })}
          </div>
          <h2 style={{ fontSize: 21, fontWeight: 800, margin: '10px 0 18px' }}>
            {filter === 'All OTT' ? 'All OTT Titles'
              : String(filter).replace(/\bmax\b/i, 'MAX')}
          </h2>
          {shown.length === 0 ? (
            <EmptyState title="Nothing here yet" body="No published titles for this platform right now." />
          ) : (
            <TitleGrid items={shown} count={count}
              onLoadMore={() => setCount(count + 50)} loadMoreLabel="Load More" />
          )}
        </>
      )}
    </div>
  );
}
