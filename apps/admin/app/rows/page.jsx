'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import AdminShell from '@/components/shell/AdminShell';
import { Badge, Toggle, Modal, Skeleton, LoadError, useResource, useUrlState, saveTo, SaveBtn } from '@/components/ui';
import { plural } from '@/lib/utils/format';
import { tabFromParam } from '@/lib/utils/urlTab';

// No New on StreamX / New Animation row (owner v1.0.25).
const HOME_ROWS = ['Trending Now','Top 10 Bangladesh','OTT Platform','Upcoming','Bangla Cinema','Kolkata Bangla','Bangla Natok','Hollywood','Bollywood','Korean','Turkish','Pakistani Drama','Pakistani Movies','Korean Bangla Dub','Hollywood Bangla Dub','Turkish Bangla Dub','Hindi Dub','Action','Drama','Comedy','Crime','Romance','Family','Horror','Science Fiction','Adventure','Thriller','Fantasy','Documentary'];
const GROUPS = [
  ['Personal', ['For You', 'Continue Watching', 'Because You Watched']],
  ['Top', HOME_ROWS.slice(0, 4)],
  ['Country & Industry', HOME_ROWS.slice(4, 13)],
  ['Dub', HOME_ROWS.slice(13, 17)],
  ['Genre', HOME_ROWS.slice(17)],
];
const PAGES = ['Home', 'Movies', 'Series', 'Animation'];
// Animation is a fully separate section: its tab shows ONLY
// animation rows, never the Home rows.
const ANIMATION_ROWS = ['Animation Movies', 'Animation Series',
  'Bangla Dub Animation', 'Action Animation', 'Comedy Animation',
  'Family Animation', 'Thriller Animation', 'Fantasy Animation',
  'Documentary Animation'];

const PAGE_SLUGS = PAGES.map(p => p.toLowerCase());
const pageName = slug => PAGES[PAGE_SLUGS.indexOf(slug)] || 'Home';

// Rows page (owner 2026-12-26): no row/home preview and no hero
// slide order UI here. Rows are fully automatic and the hero
// auto-fills on the site; this page only shows row state/counts,
// the per-page Hero On/Off, and page structure. The rows/hero API
// is unchanged — existing hero slides are passed through untouched
// when the Hero toggle saves, so nothing stored is wiped.
function Rows() {
  const { data, items, error, reload } = useResource('rows');
  // Dedicated links like Library: /rows?tab=animation — refresh/back
  // stay on the same page tab, never reset to Home. The Hero toggle
  // follows the page tab unless its own ?hero= says otherwise; both
  // patch in ONE navigation.
  const [params, updateUrl] = useUrlState();
  const pageTab = pageName(tabFromParam(params.get('tab'), PAGE_SLUGS, 'home'));
  const heroPage = pageName(tabFromParam(params.get('hero'),
    PAGE_SLUGS, pageTab.toLowerCase()));
  const setPageTab = p => updateUrl({
    tab: p.toLowerCase(), hero: p.toLowerCase() });
  const [heroOn, setHeroOn] = useState({});
  const [slots, setSlots] = useState({});
  const [rowState, setRowState] = useState({});
  const [rowPopup, setRowPopup] = useState(null);
  const [structure, setStructure] = useState({ serialList: true, searchFilters: true });
  const [dirtyStruct, setDirtyStruct] = useState(false);
  // Prototype drag-order (owner 2026-12-27): local sequence per
  // group, seeded from the API sort_order, saved with Save order.
  const [order, setOrder] = useState({});
  const [dirtyOrder, setDirtyOrder] = useState(false);
  const [dragName, setDragName] = useState(null);
  const [overName, setOverName] = useState(null);

  const rowData = useMemo(() => {
    const map = {};
    (items || []).forEach(r => { map[r.name] = r; });
    return map;
  }, [items]);
  // API keys hero by lowercase page ('home'); slides may be title ids
  // or slide objects. Normalise both — the slides themselves are
  // only carried through on a Hero toggle save (see above).
  const heroData = {};
  Object.entries((data && data.hero) || {}).forEach(([k, v]) => {
    const page = PAGES.find(p => p.toLowerCase() === String(k).toLowerCase());
    if (!page || !v) return;
    const slides = (Array.isArray(v.slides) ? v.slides : [])
      .map(s => String((s && typeof s === 'object') ? (s.title_id ?? s.titleId ?? s.id ?? '') : (s ?? '')));
    heroData[page] = { on: v.on !== false && v.enabled !== false,
      slides: [...slides, '', '', '', '', ''].slice(0, 5) };
  });

  useEffect(() => {
    if (!data) return;
    const on = {}, sl = {};
    PAGES.forEach(p => {
      on[p] = heroData[p] ? heroData[p].on !== false : true;
      sl[p] = (heroData[p] && heroData[p].slides) || ['', '', '', '', ''];
    });
    setHeroOn(on); setSlots(sl);
    const rs = {};
    [...GROUPS.flatMap(([, r]) => r), ...ANIMATION_ROWS,
      ...Object.keys(rowData)].forEach(name => {
      rs[name] = rowData[name] ? rowData[name].on !== false : true;
    });
    setRowState(rs);
    const ord = {};
    [...GROUPS, ['Animation rows', ANIMATION_ROWS]].forEach(([g, names]) => {
      ord[g] = [...names].sort((a, b) => {
        const sa = rowData[a]?.sort_order, sb = rowData[b]?.sort_order;
        if (sa == null && sb == null) return names.indexOf(a) - names.indexOf(b);
        if (sa == null) return 1;
        if (sb == null) return -1;
        return sa - sb;
      });
    });
    setOrder(ord); setDirtyOrder(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const isAnimTab = pageTab === 'Animation';
  const apiAnimRows = (items || [])
    .filter(r => (String(r.page || r.section || '').toLowerCase() === 'animation'
      || /animation/i.test(r.name || ''))
      // The removed New Animation row never comes back from the API.
      && !/^new( on streamx| animation)?$/i.test(String(r.name || '').trim()))
    .map(r => r.name);
  const animationRowNames = [...new Set([...ANIMATION_ROWS, ...apiAnimRows])];
  const curSlots = slots[heroPage] || ['', '', '', '', ''];
  const allRowNames = isAnimTab ? animationRowNames : GROUPS.flatMap(([, r]) => r);
  // Same row name can exist on several pages — the current tab's
  // page row wins, so Animation counts never read a Home row (or
  // fall back to 0) when the API sent the animation row.
  const rowOf = name => {
    const want = pageTab.toLowerCase();
    const list = (items || []).filter(r => r.name === name);
    // Strict page match: a Home row's count must never pose as
    // the Movies/Series/Animation count. A row with no page at
    // all belongs to Home (the default tab) only.
    return list.find(r => String(r.page || r.section || '').toLowerCase() === want)
      || (want === 'home'
        ? list.find(r => !(r.page || r.section)) : null)
      || {};
  };
  const placedOf = name => {
    const v = rowOf(name).placed_count ?? rowOf(name).placedCount;
    return v === undefined || v === null || Number.isNaN(Number(v))
      ? null : Number(v);
  };
  // The API count is the truth shown — never recomputed in the UI.
  const rowCountOf = name => {
    const row = rowOf(name);
    const n = row.count ?? row.title_count ?? row.titleCount
      ?? row.titles_count ?? row.total;
    return n === undefined || n === null || Number.isNaN(Number(n))
      ? null : Number(n);
  };
  const PERSONAL = ['For You', 'Continue Watching', 'Because You Watched'];
  // API contract (GET /v1/admin/rows, read from the API code):
  // each item carries count/title_count (visible titles after
  // one-card-one-row), placed_count (raw placements),
  // effective_min, min_titles, state (showing|waiting|off),
  // showing/waiting booleans, basis, and for Top 10 a top10 meta
  // + note. Page totals come as stats + stats_by_page. The UI
  // shows THAT truth — it used to recompute with its own min=6,
  // so rows the API/public site show (and Top 10, min 10) were
  // labelled Waiting here.
  const minOf = name => {
    // Top 10 needs a full 10 (locked rule) — a stale/smaller API
    // minimum must never label 7 titles as a showing Top 10.
    if (name === 'Top 10 Bangladesh') return 10;
    const row = rowOf(name);
    const m = row.effective_min ?? row.effectiveMin
      ?? row.min_titles ?? row.minTitles;
    return m === undefined || m === null || Number.isNaN(Number(m))
      ? (PERSONAL.includes(name) ? 1 : 6) : Number(m);
  };
  const stateOf = name => {
    // rowState is {} until the first answer lands: undefined is
    // "not loaded yet", NOT off — treating it as off labelled
    // every row Off on first paint.
    if (rowState[name] === false) return 'off';
    const row = rowOf(name);
    // API state wins while the local toggle matches the saved one;
    // after a local toggle flip, count vs effective minimum is
    // the same rule the API applies.
    if (row.state && (row.on !== false) === !!rowState[name]) {
      // …except a count below the minimum: 7 titles labelled
      // "showing" in Top 10 (or any row under its minimum) is
      // Waiting on the site, whatever the cached state says.
      const c0 = rowCountOf(name);
      if (row.state === 'showing' && c0 !== null && c0 < minOf(name)) {
        return 'waiting';
      }
      return row.state;
    }
    const c = rowCountOf(name);
    if (c === null) return 'unknown'; // API sent no count — say so
    return c >= minOf(name) && c > 0 ? 'showing' : 'waiting';
  };
  const isShowing = name => stateOf(name) === 'showing';
  const apiStats = (data && (data.stats_by_page || data.statsByPage)
    && (data.stats_by_page || data.statsByPage)[pageTab.toLowerCase()])
    || null;
  // API stats are truth only while the toggles on screen match the
  // saved state. The moment the owner flips one, stats recompute
  // from the same stateOf() each row shows — never stale numbers
  // sitting above rows that already changed.
  const togglesDirty = allRowNames.some(name => {
    const row = rowOf(name);
    return row && row.name && (row.on !== false) !== !!rowState[name];
  });
  const useApiStats = apiStats && !togglesDirty;
  const showing = useApiStats ? apiStats.showing
    : allRowNames.filter(isShowing).length;
  const waiting = useApiStats ? apiStats.waiting
    : allRowNames.filter(n => stateOf(n) === 'waiting').length;
  const off = useApiStats ? apiStats.off
    : allRowNames.filter(n => stateOf(n) === 'off').length;
  // Display-only brand: row names are API data keys and stay
  // untouched; only the rendered text is STREAMX.
  const rowLabel = name => String(name).replaceAll('StreamX', 'STREAMX');
  const orderedRows = (group, rows) => {
    const saved = (order[group] || []).filter(n => rows.includes(n));
    return [...saved, ...rows.filter(n => !saved.includes(n))];
  };
  const moveRow = (group, rows, name, dir) => {
    const list = orderedRows(group, rows);
    const i = list.indexOf(name); const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setOrder({ ...order, [group]: list }); setDirtyOrder(true);
  };
  const dropRow = (group, rows, target) => {
    if (!dragName || dragName === target) return;
    const list = orderedRows(group, rows).filter(n => n !== dragName);
    list.splice(list.indexOf(target), 0, dragName);
    setOrder({ ...order, [group]: list }); setDirtyOrder(true);
    setDragName(null); setOverName(null);
  };
  const postersOf = name => ((rowOf(name).titles || rowOf(name).preview || [])
    .map(t => t.poster || t.poster_url).filter(Boolean).slice(0, 4));

  return (
    <AdminShell active="rows" title="Rows">
      {/* One page switch only (owner v1.0.43): the old top Hero
          card duplicated Home/Movies/Series/Animation — its
          Hero On/Off now sits as a small button beside the
          page tabs below and follows the selected page. */}
      <div className="pagetabs">
        {PAGES.map(p => <button type="button" key={p} className={pageTab === p ? 'on' : ''}
          onClick={() => setPageTab(p)}>
          {p}{p === 'Home' ? ' 🔒' : ''}</button>)}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 12 }}>
          <b className="small">Hero</b>
          <Toggle on={heroOn[pageTab] !== false} label={`Hero ${pageTab}`} disabled={!data}
            onChange={async v => { setHeroOn({ ...heroOn, [pageTab]: v });
              await saveTo('rows', { action: 'hero', page: pageTab, on: v, slides: slots[pageTab] || curSlots }, 'Hero saved'); }} />
        </span>
      </div>

      <div className="sxproto-strip">
        {[['Showing', showing, 'Visible on the site'],
          ['Waiting', waiting, 'Needs more titles'],
          ['Off', off, 'Turned off']].map(([label, n, sub]) => (
          <div className="cell" key={label}><span className="lab">{label}</span>
            <span className="num" style={{ display: 'block' }}>{items === undefined ? '—' : n}</span>
            <span className="sub">{sub}</span></div>
        ))}
        <div className="cell" style={{ display: 'flex', alignItems: 'center' }}>
          <SaveBtn dirty={dirtyOrder} label="Save order" onSave={async () => {
            const groups = isAnimTab ? [['Animation rows', animationRowNames]] : GROUPS;
            const names = groups.flatMap(([g, rows]) => orderedRows(g, rows));
            if (await saveTo('rows', { action: 'row-order',
              page: pageTab.toLowerCase(), names }, 'Row order saved'))
              setDirtyOrder(false);
          }} />
        </div>
      </div>

      {(isAnimTab ? [['Animation rows', animationRowNames]] : GROUPS).map(([group, rows]) => (
        <div className="card mb" key={group}>
          <div className="chead"><h3>{group}</h3>
            <Badge>{items === undefined ? '—' : `${rows.filter(isShowing).length}/${rows.length} showing`}</Badge></div>
          {items === undefined && error
            ? <LoadError error={error} what="rows" onRetry={reload} />
            : items === undefined
            ? <Skeleton variant="list" rows={3} label={`Loading ${group} rows…`} />
            : orderedRows(group, rows).map((name, idx, list) => (
            <div className={`sxproto-drag${dragName === name ? ' dragging' : ''}${overName === name && dragName !== name ? ' dragover' : ''}`}
              key={name} draggable
              onDragStart={() => setDragName(name)}
              onDragEnd={() => { setDragName(null); setOverName(null); }}
              onDragOver={e => { e.preventDefault(); setOverName(name); }}
              onDrop={e => { e.preventDefault(); dropRow(group, rows, name); }}>
              <span className="sxproto-grip" title="Drag to reorder" aria-hidden="true">⠿</span>
              <span className="sxproto-move">
                <button type="button" aria-label={`Move ${name} up`} disabled={idx === 0}
                  onClick={() => moveRow(group, rows, name, -1)}>▲</button>
                <button type="button" aria-label={`Move ${name} down`} disabled={idx === list.length - 1}
                  onClick={() => moveRow(group, rows, name, 1)}>▼</button>
              </span>
              {postersOf(name).length ? (
                <span className="sxproto-posters" aria-hidden="true">
                  {postersOf(name).map((src, i) => (
                    <img key={i} src={src} alt="" loading="lazy" />))}
                </span>) : null}
              <button type="button" className="grow" style={{ textAlign: 'left', minWidth: 0 }}
                onClick={() => setRowPopup(name)}>
                <b>{rowLabel(name)}</b>
                <span className="small muted" style={{ display: 'block', marginTop: 2, lineHeight: 1.5 }}>
                  {(() => {
                    const count = rowCountOf(name);
                    const placed = placedOf(name);
                    const st = stateOf(name);
                    if (PERSONAL.includes(name))
                      return 'Browser personal — built per visitor from what they played, no account';
                    return (count === null ? 'Count not sent by API' : plural(count, 'title'))
                      + (placed !== null ? ` · ${placed} placed` : '')
                      + (st === 'waiting'
                        ? ` · Waiting — needs ${plural(minOf(name), 'title')} to show`
                        : '');
                  })()}</span>
              </button>
              <span className={`sxproto-state ${stateOf(name)}`}>
                {stateOf(name) === 'showing' ? 'Showing'
                  : stateOf(name) === 'waiting' ? 'Waiting'
                  : stateOf(name) === 'off' ? 'Off' : 'Unknown'}</span>
              {/* Prototype toggle (owner 2026-12-27): rows stay
                  system-detected, but the owner can turn a row
                  off/on — saved page-scoped through the API. */}
              <Toggle on={!!rowState[name]} label={name}
                onChange={async v => {
                  setRowState({ ...rowState, [name]: v });
                  const ok = await saveTo('rows', { action: 'row-toggle',
                    name, on: v, page: pageTab.toLowerCase() },
                    v ? 'Row on' : 'Row off');
                  if (!ok) setRowState(prev => ({ ...prev, [name]: !v }));
                }} />
            </div>
          ))}
        </div>
      ))}

      <div className="card">
        <div className="chead"><h3>Page structure</h3></div>
        <div className="rowline"><div className="grow"><b>Movies / Series serial list</b>
          <div className="small muted">50 + Load More · rows view off</div></div>
          <Toggle on={structure.serialList} label="Serial list"
            onChange={v => { setStructure({ ...structure, serialList: v }); setDirtyStruct(true); }} /></div>
        <div className="rowline"><div className="grow"><b>Search filters</b></div>
          <Toggle on={structure.searchFilters} label="Search filters"
            onChange={v => { setStructure({ ...structure, searchFilters: v }); setDirtyStruct(true); }} /></div>
        <div style={{ marginTop: 14 }}>
          <SaveBtn dirty={dirtyStruct} label="Save structure" onSave={async () => {
            if (await saveTo('rows', { action: 'structure', ...structure }, 'Structure saved')) setDirtyStruct(false);
          }} />
        </div>
      </div>

      {rowPopup ? (
        <Modal title={rowLabel(rowPopup)} onClose={() => setRowPopup(null)} foot={<>
          <button type="button" className="btn ghost" onClick={() => setRowPopup(null)}>Close</button></>}>
          <div className="field"><span>Minimum titles (automatic)</span>
            <input className="inp" style={{ maxWidth: 140 }} value={minOf(rowPopup)}
              readOnly aria-readonly="true" /></div>
          <div className="small muted">{rowCountOf(rowPopup) === null
            ? `Title count not sent by API · state ${stateOf(rowPopup)} (needs ${plural(minOf(rowPopup), 'title')} to show)`
            : `${plural(rowCountOf(rowPopup), 'title')} now${placedOf(rowPopup) !== null ? ` · ${placedOf(rowPopup)} placed` : ''} · ${stateOf(rowPopup)} (needs ${plural(minOf(rowPopup), 'title')} to show)`}</div>
        </Modal>
      ) : null}
    </AdminShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Skeleton variant="rows" rows={3} label="Loading rows…" />}><Rows /></Suspense>;
}
