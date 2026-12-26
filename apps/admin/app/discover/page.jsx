'use client';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { I, Empty, PosterSkeleton, Skeleton, toast, useResource, useUrlTab, invalidateResources } from '@/components/ui';
import { apiGetResult, apiSend, itemsOf } from '@/lib/api';
import { tmdbSized } from '@/lib/utils/art';
import './discover.css';

// Preview-2 Discover: TMDB and OMDb are separate tabs and each
// carries the same 12 groups as long lines (not poster rows).
// Clicking a group line opens that group's titles, 50 per page
// with Next/Prev. A title is imported to Draft one by one from
// its card; once added it disappears from the group (search
// still shows it with the In Library badge). Honest states:
// no key = a plain message + API Keys link, never fake titles.
const GROUPS = [
  ['trending-movies', 'Trending Movies', 'Movies'],
  ['trending-series', 'Trending Series', 'Series'],
  ['bollywood', 'Bollywood', 'Hindi Movies'],
  ['hollywood', 'Hollywood', 'English Movies'],
  ['bangla', 'Bangla', 'Bangla Movies'],
  ['urdu', 'Urdu', 'Urdu Series'],
  ['arabic', 'Arabic', 'Arabic Movies'],
  ['korean', 'Korean', 'Korean Movies & Drama'],
  ['anime', 'Anime', 'Anime Series'],
  ['tamil', 'Tamil', 'Tamil Movies'],
  ['telugu', 'Telugu', 'Telugu Movies'],
  ['turkish', 'Turkish', 'Turkish Series'],
];

function Discover() {
  const router = useRouter();
  // Dedicated tab link: /discover?tab=tmdb|omdb — refresh stays.
  const [phase, setPhase] = useUrlTab(['tmdb', 'omdb']);
  const keysRes = useResource('api-keys');
  // Library titles overlay: In Library badge must appear right
  // after an import even if the Discover API answer is cached.
  const titlesRes = useResource('titles', '?per_page=100');
  const typeFamily = t => (/series|tv/i.test(String(t || '')) ? 'series' : 'movie');
  const libraryMatch = t => {
    const list = titlesRes.items || [];
    return list.find(x =>
      // TMDB ids are per media type: a movie and a series can
      // share the number and are different titles.
      (t.tmdbId && String(x.tmdbId ?? x.tmdb_id ?? '') === String(t.tmdbId)
        && typeFamily(x.type) === typeFamily(t.type))
      || (t.imdbId && String(x.imdbId ?? x.imdb_id ?? '').toLowerCase()
        === String(t.imdbId).toLowerCase())
      // Title-only match needs year AND type to agree — same
      // name alone never earns the In Library badge.
      || (t.title && x.title && t.year && x.year
        && String(x.title).trim().toLowerCase() === String(t.title).trim().toLowerCase()
        && String(x.year) === String(t.year)
        && typeFamily(x.type) === typeFamily(t.type))) || null;
  };
  const titleKey = t => t.imdbId ? `imdb:${String(t.imdbId).toLowerCase()}`
    : t.tmdbId ? `tmdb:${typeFamily(t.type)}:${t.tmdbId}`
    : `name:${String(t.title || '').trim().toLowerCase()}|${t.year || ''}|${typeFamily(t.type)}`;
  const dedupe = (list, seen = new Set()) => (list || []).filter(t => {
    const k = titleKey(t);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
  // A future release is Upcoming, never Trending.
  const isFuture = t => {
    const d = String(t.releaseDate || t.release_date || '').slice(0, 10);
    if (d) return d > new Date().toLocaleDateString('en-CA');
    return !!t.year && Number(t.year) > new Date().getFullYear();
  };
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null); // null = groups view
  const [searchNote, setSearchNote] = useState('');
  const [searching, setSearching] = useState(false);
  const [group, setGroup] = useState(null); // [id, label, kind]
  const [groupPage, setGroupPage] = useState(1);
  const [groupItems, setGroupItems] = useState(undefined);
  const [groupMeta, setGroupMeta] = useState(null);
  const [groupNote, setGroupNote] = useState('');
  const [importing, setImporting] = useState('');
  const [imported, setImported] = useState(() => new Set());
  const isInLibrary = t => !!(t.inLibrary || t.in_library || libraryMatch(t));
  const searchSeq = useRef(0);
  const groupSeq = useRef(0);

  const keyItems = keysRes.items;
  // undefined = still loading (unknown); once loaded, no saved
  // instance of that provider = not connected.
  const connected = name => {
    if (keyItems === undefined) return null;
    const list = keyItems.filter(
      x => String(x.provider || '').toLowerCase() === name);
    if (!list.length) return false;
    return list.some(k => k.saved === true
      || !['not_connected', 'not-connected', 'disconnected']
        .includes(String(k.status || '').toLowerCase()));
  };
  const activePhase = phase === 'omdb' ? 'omdb' : 'tmdb';
  const phaseName = activePhase === 'omdb' ? 'OMDb' : 'TMDB';
  const sourceOk = connected(activePhase);

  const loadGroup = useCallback((g, page) => {
    if (!g) return;
    const seq = ++groupSeq.current;
    // Last page renders instantly from session cache; the API
    // revalidates in the background (server also caches 5 min).
    // A failed revalidate never wipes a good cached page.
    const cacheKey = `sx-discover-group-${activePhase}-${g[0]}-${page}`;
    try {
      const hit = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (hit && Date.now() - hit.at < 5 * 60 * 1000 && hit.items?.length) {
        setGroupItems(hit.items);
        setGroupMeta(hit.meta || null);
      } else setGroupItems(undefined);
    } catch { setGroupItems(undefined); }
    apiGetResult(`/admin/discover?source=${activePhase}&group=${encodeURIComponent(g[0])}&page=${page}`)
      .then(r => {
        if (seq !== groupSeq.current) return; // a newer page won
        if (!r.ok) {
          setGroupNote(r.error || `${phaseName} request failed`);
          setGroupItems(prev => (prev === undefined ? [] : prev));
          return;
        }
        const d = r.data || {};
        if (d.connected === false || d.status === 'not_connected') {
          setGroupNote(d.note || `${phaseName} key not connected — add it in API Keys`);
          setGroupItems(prev => (prev === undefined ? [] : prev));
          return;
        }
        const items = itemsOf(d) || [];
        const meta = { hasNext: !!(d.has_next ?? d.hasNext),
          total: d.total_results ?? d.totalResults ?? null,
          totalPages: d.total_pages ?? null };
        setGroupItems(items);
        setGroupMeta(meta);
        setGroupNote(d.note || (items.length ? ''
          : `No ${phaseName} titles in ${g[1]} on this page`));
        try {
          sessionStorage.setItem(cacheKey,
            JSON.stringify({ at: Date.now(), items, meta }));
        } catch { /* ignore */ }
      });
  }, [activePhase, phaseName]);

  const openGroup = (g, page = 1) => {
    setGroup(g);
    setGroupPage(page);
    setGroupNote('');
    setResults(null);
    setSearchNote('');
    loadGroup(g, page);
    window.scrollTo({ top: 0 });
  };
  const closeGroup = () => {
    groupSeq.current++;
    setGroup(null);
    setGroupItems(undefined);
    setGroupMeta(null);
    setGroupNote('');
  };

  // Returning to the tab / a title changed elsewhere: re-check
  // the open group page so added titles disappear at once.
  useEffect(() => {
    let last = 0;
    const again = () => {
      if (document.hidden || Date.now() - last < 15000 || !group) return;
      last = Date.now();
      loadGroup(group, groupPage);
    };
    const onInvalidated = e => {
      if (['titles', 'discover'].includes(e.detail?.prefix)) again();
    };
    window.addEventListener('sx-resource-invalidated', onInvalidated);
    window.addEventListener('focus', again);
    return () => {
      window.removeEventListener('sx-resource-invalidated', onInvalidated);
      window.removeEventListener('focus', again);
    };
  }, [loadGroup, group, groupPage]);

  const search = async () => {
    const term = q.trim();
    if (!term) {
      setSearchNote(`Type a title to search ${phaseName}`);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    setSearchNote('');
    const r = await apiGetResult(
      `/admin/discover?source=${activePhase}&q=${encodeURIComponent(term)}`);
    if (seq !== searchSeq.current) return; // a newer search won
    setSearching(false);
    if (!r.ok) {
      setResults([]);
      setSearchNote(r.error || `${phaseName} request failed`);
      return;
    }
    const d = r.data || {};
    const items = itemsOf(d) || [];
    setResults(items);
    if (!items.length) {
      setSearchNote(d.note || d.error
        || (d.connected === false
          ? `${phaseName} key not connected — add it in API Keys`
          : `No ${phaseName} results for “${term}”`));
    }
  };

  // Import one title to Draft: full detail first (runtime /
  // country / age / genres / episodes), then the same
  // draft-autosave contract Add Content uses — no source, so it
  // lands in Library > Draft (future date = Upcoming).
  const importToDraft = async t => {
    const k = titleKey(t);
    if (importing) return;
    setImporting(k);
    try {
      let detail = t;
      if (t.tmdbId) {
        const r = await apiGetResult(
          `/admin/discover/detail?tmdbId=${encodeURIComponent(t.tmdbId)}&type=${encodeURIComponent(typeFamily(t.type))}`);
        if (r.ok && r.data?.item) detail = { ...t, ...r.data.item };
      } else if (t.imdbId) {
        const r = await apiGetResult(
          `/admin/discover?source=omdb&q=${encodeURIComponent(t.imdbId)}`);
        const hit = r.ok ? (itemsOf(r.data) || [])[0] : null;
        if (hit) detail = { ...t, ...hit };
      }
      const { id, inLibrary, in_library, libraryId, library_id,
        sxId, sx_id, upcoming, release_status, ...fields } = detail;
      const r = await apiSend('/admin/titles', 'POST', {
        action: 'draft-autosave', publish: false, status: 'draft',
        ...fields, sourceType: 'none' });
      if (!r.ok) {
        toast(r.error || 'Import to Draft failed', true);
        return;
      }
      setImported(prev => new Set(prev).add(k));
      invalidateResources(['titles', 'discover', 'dashboard']);
      window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
      const item = r.data?.item || {};
      toast(`Imported to Draft ✓ ${t.title}${item.sxId || item.sx_id ? ` · ${item.sxId || item.sx_id}` : ''}`);
    } finally {
      setImporting('');
    }
  };

  const openAddContent = t => {
    try { sessionStorage.setItem('sx-discover-item', JSON.stringify(t)); } catch { /* ignore */ }
    router.push(t.tmdbId
      ? `/add-content?tmdbId=${encodeURIComponent(t.tmdbId)}&type=${encodeURIComponent(t.type || 'movie')}`
      : t.imdbId
        ? `/add-content?imdbId=${encodeURIComponent(t.imdbId)}&type=${encodeURIComponent(t.type || 'movie')}`
        : `/add-content?q=${encodeURIComponent(t.title || '')}`);
  };

  const poster = (raw, i) => {
    const match = libraryMatch(raw);
    const t = match && !raw.inLibrary
      ? { ...raw, inLibrary: true, libraryId: match.id ?? match.sxId }
      : raw;
    // Exactly ONE rating on the card: IMDb when the API sent it,
    // else TMDB — labelled, never both numbers at once.
    const imdbR = Number(t.imdbRating ?? t.imdb_rating);
    const tmdbR = Number(t.tmdbRating ?? t.rating);
    const rating = imdbR > 0 ? { v: imdbR, label: 'IMDb' }
      : tmdbR > 0 ? { v: tmdbR, label: 'TMDB' } : null;
    const busy = importing === titleKey(t);
    return (
    <div className="poster" key={`${titleKey(t)}-${i}`}>
      <div className="art">
        {t.poster ? <img className="fill-img" src={tmdbSized(t.poster, 342)} alt=""
          width={400} height={600} loading="lazy" decoding="async" /> : null}
        {rating
          ? <span className="rate" title={`${rating.label} rating`}>★ {rating.v.toFixed(1)}</span> : null}
        {!t.poster ? <span className="poster-blank" aria-hidden="true">{I.film}</span> : null}
        {t.inLibrary ? <span className="inlib">In Library ✓{(t.sxId || match?.sxId) ? ` · ${t.sxId || match.sxId}` : ''}</span> : null}
        {isFuture(t) ? <span className="inlib" style={{ top: t.inLibrary ? 34 : undefined }}>Upcoming</span> : null}
        <b>{t.title}</b>
        <span>{[t.year,
          t.type ? String(t.type).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : null,
          t.language || (Array.isArray(t.genres) ? t.genres[0] : null),
        ].filter(Boolean).join(' · ')}</span>
      </div>
      {t.inLibrary
        ? <button type="button" className="btn" onClick={() => router.push(`/add-content?edit=${encodeURIComponent(t.libraryId ?? '')}`)}>In Library · Edit</button>
        : <div className="dbtns">
            <button type="button" className="btn primary" disabled={busy}
              onClick={() => importToDraft(t)}>
              {busy ? <span className="spin" /> : null}Import to Draft</button>
            <button type="button" className="btn" disabled={busy}
              onClick={() => openAddContent(t)}>Add</button>
          </div>}
    </div>
    );
  };

  const noteCard = (text, action) => (
    <div className="card"><Empty text={text} action={action} /></div>
  );

  const pager = group && groupItems !== undefined ? (
    <div className="dpager">
      <button type="button" className="btn" disabled={groupPage <= 1}
        onClick={() => openGroup(group, groupPage - 1)}>← Previous</button>
      <span className="dpager-page">Page {groupPage}
        {groupMeta?.totalPages ? ` of ${groupMeta.totalPages}` : ''}
        {groupMeta?.total != null ? ` · ${groupMeta.total} titles` : ''}</span>
      <button type="button" className="btn" disabled={!groupMeta?.hasNext}
        onClick={() => openGroup(group, groupPage + 1)}>Next →</button>
    </div>
  ) : null;

  // Group titles: added titles disappear here (the API already
  // excludes them; the overlay + just-imported set cover the
  // cached page). Future releases never sit in Trending.
  const groupShown = group ? dedupe(groupItems || [])
    .filter(t => !isInLibrary(t) && !imported.has(titleKey(t)))
    .filter(t => !/^trending/.test(group[0]) || !isFuture(t)) : [];

  return (
    <AdminShell active="discover" title="Discover">
      <div className="pagetabs">
        {[['tmdb', 'Discover TMDB'], ['omdb', 'Discover OMDb']].map(([id, label]) => (
          <button type="button" key={id} className={activePhase === id ? 'on' : ''}
            onClick={() => { setPhase(id); setResults(null); setSearchNote(''); closeGroup(); }}>{label}</button>
        ))}
      </div>
      {sourceOk === false ? (
        noteCard(`${phaseName} key not connected — add it in API Keys to use Discover ${phaseName}`,
          <Link className="btn primary" href="/api-keys">Connect in API Keys</Link>)
      ) : <>
        <div className="card mb" style={{ padding: '15px 16px' }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="search" style={{ flex: 1, minWidth: 220, maxWidth: 'none' }}>{I.search}
              <input value={q} onChange={e => setQ(e.target.value)}
                placeholder={activePhase === 'tmdb' ? 'Search TMDB…' : 'Search OMDb…'}
                aria-label="Search discover" onKeyDown={e => { if (e.key === 'Enter') search(); }} />
            </div>
            <button type="button" className="btn primary" disabled={searching} onClick={search}>
              {searching ? <span className="spin" /> : I.search}
              {activePhase === 'tmdb' ? 'Search TMDB' : 'Search OMDb'}</button>
            <button type="button" className="btn" onClick={() => { setResults(null); setQ(''); setSearchNote(''); }}>
              Clear</button>
          </div>
        </div>

        {searching ? (
          <PosterSkeleton count={6} label={`Searching ${phaseName}…`} />
        ) : results !== null ? (
          results.length === 0
            ? noteCard(searchNote || 'No results',
                <button type="button" className="btn sm" onClick={() => { setResults(null); setQ(''); setSearchNote(''); }}>Clear</button>)
            : <div className="posters">{dedupe(results)
                .map(t => imported.has(titleKey(t))
                  ? { ...t, inLibrary: true } : t).map(poster)}</div>
        ) : searchNote ? (
          noteCard(searchNote)
        ) : group ? (
          <section>
            <div className="dhead-row">
              <button type="button" className="btn sm" onClick={closeGroup}>← All groups</button>
              <h3>{group[1]}</h3>
              <span className="small muted">{group[2]} · {phaseName}</span>
            </div>
            {groupNote ? <div className="small muted" style={{ margin: '6px 0 12px' }}>{groupNote}</div> : null}
            {groupItems === undefined ? (
              <PosterSkeleton count={12} label={`Loading ${group[1]}…`} />
            ) : groupShown.length === 0 ? (<>
              {pager}
              {noteCard(groupNote || `No ${phaseName} titles in ${group[1]} on this page — everything here may already be in your Library`,
                groupPage > 1
                  ? <button type="button" className="btn sm" onClick={() => openGroup(group, groupPage - 1)}>← Previous page</button>
                  : <button type="button" className="btn sm" onClick={closeGroup}>All groups</button>)}
            </>) : <>
              {pager}
              <div className="posters">{groupShown.map(poster)}</div>
              {pager}
            </>}
          </section>
        ) : (
          <div className="dgroups">
            {GROUPS.map(g => (
              <button type="button" key={g[0]} className="dgroup"
                onClick={() => openGroup(g)}>
                <span><b>{g[1]}</b>
                  <span className="dgroup-kind">{g[2]}</span></span>
                <span className="dgroup-chev" aria-hidden="true">{I.chevR}</span>
              </button>
            ))}
          </div>
        )}
      </>}
    </AdminShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Skeleton variant="cards" rows={4} label="Loading discover…" />}><Discover /></Suspense>;
}
