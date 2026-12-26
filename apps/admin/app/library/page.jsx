'use client';
import './library.css';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { apiGet, apiSend } from '@/lib/api';
import { I, Badge, Confirm, Modal, Empty, Skeleton, LoadError, useResource, prefetchResource, saveTo, toast } from '@/components/ui';
import { dhakaDate, dhakaDateTime, plural, relTimeAgo } from '@/lib/utils/format';
import { tmdbSized } from '@/lib/utils/art';
import { TABS, EMPTY, statusOf, inTab, typeLabel, sourceLabel, playbackOf, publicUrlOf, brokenInfoOf, episodeBadgeOf, normalizeTabId, tabHref, apiTabOf, processingInfoOf, matchesSearch, menuActionsOf, copyLinkOf, processingActionsOf, timelineOf } from '@/features/content/library/library-tabs';
import { AdminPlayer } from '@/features/content/library/AdminPlayer';
import { signalOf, isUploadTitle, sendBunnyRemoteUpload } from '@/features/content/upload-signal';

// One fixed grid for header AND rows. The old template ended in
// 'auto auto': the header's empty auto cells were 0px while row
// buttons were ~110px, so every fr column shifted and Ready /
// Public view / Plays never sat under their headers. Status cell
// now holds badge + Player/Public view; Plays holds the count.
const LIB_GRID = 'minmax(0,2.4fr) .8fr 1.1fr 1.35fr .65fr 40px';
// Draft / Processing / Failed get their own columns: Title /
// Type / Stage (short) / Progress / Worker / Last upload /
// Action (Retry + Logs + ⋯ ride in Action; Edit is ⋯-only).
const PROC_GRID = 'minmax(0,2.2fr) .75fr 1fr 1.15fr .95fr 1.05fr 1.5fr';

function Library({ routeTab }) {
  const params = useSearchParams();
  const router = useRouter();
  // Every tab has a dedicated link (/library/all, /library/movies,
  // /library/series, /library/animation, /library/draft,
  // /library/processing, /library/failed, /library/broken,
  // /library/missing, /library/upcoming, /library/trash — plus
  // /library/ready for the Published / Ready count). Draft,
  // Processing and Failed are separate tabs; All and the type
  // tabs hold published Ready titles only. The route segment is
  // the tab's source of truth, so refresh and back/forward stay
  // on the same tab; the old ?tab= form still works on plain
  // /library.
  const tab = normalizeTabId(routeTab)
    || normalizeTabId(params.get('tab')) || 'all';
  const goTab = useCallback(id => {
    router.push(tabHref(id), { scroll: false });
  }, [router]);
  const [q, setQ] = useState('');
  // Search goes to the API as q, debounced — typing never fires
  // a request per keystroke; the loaded rows also filter locally
  // (matchesSearch) so the list reacts instantly meanwhile.
  const [debouncedQ, setDebouncedQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 350);
    return () => clearTimeout(id);
  }, [q]);

  const [page, setPage] = useState(1);
  const [menu, setMenu] = useState(null); // title whose ⋯ menu is open
  const [menuPos, setMenuPos] = useState(null); // {top,right} anchor
  const [player, setPlayer] = useState(null);
  const [confirm, setConfirm] = useState(null); // delete-forever target
  const [restore, setRestore] = useState(null); // restore target
  const [deleteTarget, setDeleteTarget] = useState(null); // Delete -> Trash confirm
  const [cancelTarget, setCancelTarget] = useState(null); // Cancel processing confirm
  // Trash selection (preview-2): tick titles, Delete selected,
  // or Empty All Trash in one action.
  const [trashSel, setTrashSel] = useState(() => new Set());
  const [emptyTrash, setEmptyTrash] = useState(false);
  const [deleteSelected, setDeleteSelected] = useState(false);
  useEffect(() => { setTrashSel(new Set()); }, [tab]);
  const menuAnchor = useRef(null); // the ⋯ button the menu hangs from
  const [replaceSrc, setReplaceSrc] = useState(null); // {title, link}
  // Logs popup (Draft / Processing / Failed): the failure reason
  // and stage history live HERE, never as a note in the row.
  const [logsTitle, setLogsTitle] = useState(null);
  const [logsState, setLogsState] = useState(null); // {loading,error,items}
  const logsReq = useRef(0);
  const openLogs = useCallback(async t => {
    setMenu(null);
    setLogsTitle(t);
    setLogsState({ loading: true, error: null, items: null });
    const req = ++logsReq.current;
    // GET /v1/admin/titles/:id/logs — apiGet adds the /v1 prefix
    // and returns null on any failure (honest error state below).
    const d = await apiGet(`/admin/titles/${encodeURIComponent(t.id ?? t.sxId ?? '')}/logs`);
    if (logsReq.current !== req) return; // a newer popup won
    if (!d) {
      setLogsState({ loading: false, items: null,
        error: 'History could not be loaded — check the API deployment, then try again.' });
      return;
    }
    // Defensive shape: {items:[{at,stage,progress,worker,
    // message,error}]} expected; logs/data/array spellings too.
    const items = Array.isArray(d) ? d
      : Array.isArray(d.items) ? d.items
      : Array.isArray(d.logs) ? d.logs
      : Array.isArray(d.data?.items) ? d.data.items
      : Array.isArray(d.data) ? d.data : [];
    setLogsState({ loading: false, error: null, items });
  }, []);
  // Fetch the ACTIVE tab from the API (same WHERE as its count).
  // The old single '?per_page=100' fetch was tab=all, which
  // excludes Trash by definition — so the Trash badge showed a
  // count whose titles could never appear in the list. The
  // debounced search rides along as q (title / SX / TMDB / IMDb
  // ID / provider / status keyword — the API matches the same
  // fields matchesSearch covers locally).
  const qParam = debouncedQ ? `&q=${encodeURIComponent(debouncedQ)}` : '';
  const { data, items, error, reload } = useResource('titles',
    `?tab=${apiTabOf(tab)}&per_page=100${qParam}`);
  // Failed is its own tab now — no merging failed uploads into
  // Draft (that was the old combined Draft / Processing tab).
  // Tab switch never sits on a skeleton when any titles are
  // already in hand: the previous tab's cached list, filtered to
  // this tab, renders instantly while this tab's own data loads
  // (useResource cache + sessionStorage make repeat tabs instant).
  const prevItems = useRef(null);
  useEffect(() => { if (items) prevItems.current = items; }, [items]);
  const shownItems = items ?? (prevItems.current
    ? prevItems.current.filter(t => inTab(t, tab)) : undefined);
  const tabLoading = items === undefined && shownItems !== undefined;
  useEffect(() => {
    if (!items) return undefined;
    // Every tab gets its own cached payload so a tab click is
    // instant. Draft / Processing / Failed / Broken warm FIRST
    // and fast — they were the ones clicked into a cold cache;
    // the rest follow staggered (egress). Hover/focus on a tab
    // button also prefetches that tab immediately below.
    const priority = ['draft', 'processing', 'failed', 'broken'];
    const rest = [...priority,
      ...[...TABS.map(([id]) => id), 'ready']
        .filter(id => !priority.includes(id))]
      .filter(id => id !== tab);
    let i = 0; let timer = null;
    const step = () => {
      if (i >= rest.length) return;
      if (!document.hidden) {
        prefetchResource('titles', `?tab=${rest[i]}&per_page=100`);
      }
      i += 1; timer = setTimeout(step, 350);
    };
    timer = setTimeout(step, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!items]);
  const all = useMemo(() => shownItems || [], [shownItems]);
  // Badge truth = the API counts object, kept across tab switches:
  // switching to Missing/Trash must not flash a locally-guessed
  // count (computed from the previous tab's list) while it loads.
  const lastCounts = useRef({});
  const counts = useMemo(() => {
    const api = (data && data.counts) || null;
    if (api) {
      const next = { ...lastCounts.current };
      // API counts (v1.0.25): all = the published Ready count
      // (the All tab holds Ready only), plus draft / processing
      // / failed / broken; counts.total is the whole catalog
      // total, kept separate for the All content card.
      for (const id of ['draft',
        'processing', 'failed', 'broken', 'missing', 'upcoming',
        'trash']) {
        if (api[id] != null) next[id] = api[id];
      }
      // Type tabs list Ready only: their totals are library_*,
      // NOT api.movies/series/animation (catalog totals — the
      // pager said "of N" with draft/processing titles counted).
      for (const [id, key] of [['movies', 'library_movies'],
        ['series', 'library_series'],
        ['animation', 'library_animation']]) {
        if (api[key] != null) next[id] = api[key];
      }
      const ready = api.ready ?? api.published_ready ?? api.published
        ?? api.all;
      if (ready != null) { next.ready = ready; next.all = ready; }
      if (api.total != null) next.total = api.total;
      lastCounts.current = next;
      return next;
    }
    if (Object.keys(lastCounts.current).length) return lastCounts.current;
    // No API counts seen yet at all: local count of what is on
    // screen is the only honest number available.
    const local = Object.fromEntries(
      [...TABS.map(([id]) => id), 'ready']
        .map(id => [id, all.filter(t => inTab(t, id)).length]));
    local.total = all.length;
    return local;
  }, [all, data]);
  // Search is in-memory (no fetch to debounce), but filtering +
  // re-rendering 50 rows on every keystroke is the typing lag:
  // the input stays instant, the list follows the deferred value,
  // and the filter only recomputes when its inputs change.
  const deferredQ = useDeferredValue(q);
  const filtered = useMemo(() => all.filter(t => inTab(t, tab)
    && matchesSearch(t, deferredQ)), [all, tab, deferredQ]);
  // Showing X–Y of Z: Z is the API total for this tab (the list
  // fetch is capped at 100, so filtered.length alone understates
  // a big library); while searching, Z is the match count. Z is
  // never BELOW the rows actually loaded (a stale total must not
  // contradict the list), and the page count derives from the
  // same Z the pager prints.
  const totalForTab = deferredQ.trim() ? filtered.length
    : Math.max(data?.total ?? 0, counts[tab] ?? 0, filtered.length);
  const pages = Math.max(1, Math.ceil(Math.min(totalForTab, filtered.length || totalForTab) / 50));
  const safePage = Math.min(page, pages);
  const pageItems = filtered.slice((safePage - 1) * 50, safePage * 50);
  const showingFrom = filtered.length ? (safePage - 1) * 50 + 1 : 0;
  const showingTo = (safePage - 1) * 50 + pageItems.length;
  // Broken auto-check schedule for the one small line under the
  // tabs. Kept across tab/search switches so the line never
  // flickers to "not checked yet" while the next tab loads.
  const lastMeta = useRef({});
  const meta = useMemo(() => {
    const m = (data && (data.brokenCheck || data.broken_check)) || null;
    if (m && (m.last || m.next || m.last_checked_at || m.next_check_at)) {
      lastMeta.current = m;
    }
    return lastMeta.current;
  }, [data]);
  const metaLast = meta.last || meta.last_checked_at || meta.lastCheck || meta.last_check;
  const metaNext = meta.next || meta.next_check_at || meta.nextCheck || meta.next_check;
  const metaAuto = meta.auto_check ?? meta.auto ?? true;

  // Upload signal poll: light, ONLY while something is Processing
  // (any upload kind). 15s, hidden tab skipped. Ready/Failed stops
  // it automatically because the processing count drops to zero.
  const processingCount = (data && data.counts && data.counts.processing != null)
    ? data.counts.processing
    : all.filter(t => statusOf(t) === 'processing').length;
  useEffect(() => {
    if (!processingCount) return;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      reload();
    }, 15000);
    return () => clearInterval(id);
  }, [processingCount, reload]);

  const listRef = useRef(null);
  const goPage = n => {
    setMenu(null);
    setPage(Math.min(Math.max(1, n), pages));
    // Scroll AFTER the new page renders: list head at the top of
    // the viewport, clear of the sticky topbar.
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    });
  };
  useEffect(() => { setPage(1); setMenu(null); }, [tab]);
  useEffect(() => { setPage(1); }, [debouncedQ]);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  // Realtime badges: while Library is open and visible, counts and
  // the list refresh every 30s (hidden tab = no requests, egress
  // safe), and immediately when the owner returns to the tab.
  // Mutations already reload instantly via act()/saveTo.
  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) reload();
    }, 30000);
    const onVisible = () => { if (!document.hidden) reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [reload]);

  const sendToBunny = async t => {
    setMenu(null);
    const remoteUrl = t.sourceUrl || t.source_url || '';
    if (!/^https?:\/\//i.test(remoteUrl)) {
      toast('No remote file link on this title — add one in Edit → Remote link first', true);
      return;
    }
    // No licence tick anymore — pressing Start upload here is
    // the confirmation (own_or_licensed rides true below).
    toast('Sending to Bunny…');
    const r = await sendBunnyRemoteUpload({ id: t.id, title: t.title, remoteUrl, rightsConfirmed: true });
    if (!r.ok) toast(`Bunny remote upload failed — ${r.error}`, true);
    else if (r.signal.state === 'ready') toast('Bunny upload Ready ✓');
    else if (r.signal.state === 'failed') toast(`Bunny upload Failed — ${r.signal.note}`, true);
    else toast('Sent to Bunny — Processing. This title stays in Processing until Ready.');
    goTab('processing');
    reload();
  };

  // ⋯ menu lifetime. Root cause of "menu disappears on click"
  // (worst on Broken/Missing, whose tall rows sit near the fold):
  // the old code closed the menu on ANY captured scroll — the
  // focus scroll-into-view after the click, scrolling inside the
  // menu itself, or a small page shift all killed it instantly —
  // and a full-screen scrim closed it on mousedown, which races
  // the opening tap/click. Now: outside pointerdown closes
  // (pointerdown on the menu or any ⋯ button does not), scroll /
  // resize REPOSITIONS the menu under its button instead of
  // closing it, Escape closes. The menu stays until the owner
  // picks something or clicks away.
  // Exact placement: the menu's right edge aligns with the ⋯
  // button's right edge, clamped inside the viewport on BOTH axes
  // using the menu's real measured height (items vary by tab) —
  // never half off-screen, never floating away from its button.
  const posFrom = (el, menuH = 380) => {
    const r = el.getBoundingClientRect();
    // The menu is position:fixed (portalled to <body>), so its
    // coordinates live in the LAYOUT viewport: innerWidth/Height.
    // visualViewport offsets were added on top of that and pushed
    // the menu half off-screen on phones (pinch/keyboard chrome).
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Width/height shrink with the viewport (CSS mirrors this);
    // both axes are clamped with an 8px margin whichever side of
    // the ⋯ button the menu opens — it can never clip off-screen.
    const menuW = Math.min(248, Math.max(160, vw - 16));
    const h = Math.min(menuH, Math.max(120, vh - 16));
    const left = Math.min(Math.max(8, r.right - menuW),
      Math.max(8, vw - menuW - 8));
    const spaceBelow = vh - r.bottom - 14;
    const spaceAbove = r.top - 14;
    if (spaceBelow >= h || spaceBelow >= spaceAbove) {
      return { left, width: menuW, maxHeight: h,
        top: Math.max(8, Math.min(r.bottom + 6, vh - h - 8)) };
    }
    return { left, width: menuW, maxHeight: h,
      top: Math.max(8, Math.min(r.top - 6 - h, vh - h - 8)) };
  };
  const menuRef = useRef(null);
  // After the menu renders, measure it and re-place precisely.
  useLayoutEffect(() => {
    if (!menu || !menuRef.current || !menuAnchor.current) return;
    const h = menuRef.current.getBoundingClientRect().height;
    setMenuPos(prev => {
      const next = posFrom(menuAnchor.current, h);
      return prev && prev.left === next.left && prev.top === next.top
        && prev.width === next.width ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu]);
  useEffect(() => {
    if (!menu) return undefined;
    const onPointer = e => {
      if (e.target.closest && e.target.closest('.rowmenu,.dots')) return;
      setMenu(null);
    };
    const onScroll = e => {
      if (e.target && e.target.closest && e.target.closest('.rowmenu')) return;
      const el = menuAnchor.current;
      if (!el || !el.isConnected) { setMenu(null); return; }
      // Anchor scrolled out of the viewport: close instead of
      // leaving a clamped menu floating away from its button.
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) { setMenu(null); return; }
      const h = menuRef.current?.getBoundingClientRect().height || 380;
      setMenuPos(posFrom(el, h));
    };
    const onKey = e => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu]);

  const act = async (action, t, okMsg) => {
    setMenu(null);
    if (await saveTo('titles', { action, id: t.id, sxId: t.sxId }, okMsg)) reload();
  };

  // Publish/Unpublish with the API's own status_note as the
  // toast: publish without a source stays Draft, publish during
  // Processing/Failed records publish-on-ready — the owner must
  // hear that truth, not a generic "Published".
  const publishAct = async (action, t) => {
    setMenu(null);
    const r = await apiSend('/admin/titles', 'POST',
      { action, id: t.id, sxId: t.sxId });
    if (!r.ok) { toast(`Not saved — ${r.error}`, true); return; }
    const note = r.data?.status_note || r.data?.warning;
    toast(note || (action === 'publish' ? 'Published' : 'Unpublished — saved as Draft'));
    reload();
  };
  // Copy link: canonical slug+SX URL (short link fallback).
  // Clipboard API needs a secure context — textarea fallback so
  // it also works on a plain-http preview; no link = honest error,
  // never an empty-string "copied".
  const copyLink = async t => {
    setMenu(null);
    const url = copyLinkOf(t);
    if (!url) { toast('No public link yet — save the title first', true); return; }
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else {
        const ta = document.createElement('textarea');
        ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove();
      }
      toast(`Link copied — ${url}`);
    } catch { toast(`Copy failed — link is ${url}`, true); }
  };

  // Instant Edit: stash the basics already on screen so Add
  // Content shows the title/form at once while the full detail
  // loads behind it. Display basics only — never source.
  const editTitle = t => {
    setMenu(null);
    try {
      sessionStorage.setItem('sx-edit-item', JSON.stringify({
        id: t.id ?? null, sxId: t.sxId ?? null,
        title: t.title || '', type: t.type || '',
        poster: t.poster || '', year: t.year || '',
      }));
    } catch { /* storage unavailable — detail fetch still runs */ }
    router.push(`/add-content?edit=${encodeURIComponent(t.id ?? t.sxId ?? '')}`);
  };

  const dotsButton = t => (
    <button type="button" className="dots" aria-label={`Actions for ${t.title || 'title'}`} aria-haspopup="menu"
      aria-expanded={!!menu && (menu.id ?? menu.sxId) === (t.id ?? t.sxId)}
      onClick={e => {
        if (menu && (menu.id ?? menu.sxId) === (t.id ?? t.sxId)) { setMenu(null); return; }
        menuAnchor.current = e.currentTarget;
        setMenuPos(posFrom(e.currentTarget));
        setMenu(t);
      }}>⋯</button>
  );

  const titleCell = t => {
    const epBadge = episodeBadgeOf(t);
    return (
      <div className="tt">
        {t.poster ? <img className="thumb" src={tmdbSized(t.poster, 185)} alt="" width={40} height={57} loading="lazy" decoding="async" /> : <span className="thumb">{I.film}</span>}
        <div style={{ minWidth: 0 }}>
          <b>{t.title || 'Untitled'} {t.sxId ? <span className="sxid">{t.sxId}</span> : null}</b>
          <span>
            {epBadge ? <Badge tone="blue">{epBadge}</Badge> : null}
            {t.missingEpisodes ? <Badge tone="amber">⚠ Missing episode</Badge> : null}
            {t.adult ? <Badge tone="red">18+ Adult · Hidden</Badge> : null}
            {[t.year, t.language, t.seasons ? `${t.seasons} seasons` : null,
              !epBadge && typeof t.episodes === 'number' && t.episodes
                ? `${t.episodes} episodes` : null].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>
    );
  };

  // Count strip (preview-2): All Content / Published-Ready /
  // Processing / Broken Source. All Content is the catalog
  // total (counts.total, trash excluded) — it was showing the
  // Ready count, same number as the next card. It has no list
  // of its own (the All tab is Published/Ready only), so it is
  // a plain card; the other three link to their lists.
  const countCards = [
    { id: 'total', label: 'All Content', num: counts.total,
      tone: '', href: null },
    { id: 'ready', label: 'Published / Ready', num: counts.ready,
      tone: ' tone-green', href: tabHref('ready') },
    { id: 'processing', label: 'Processing',
      num: counts.processing, tone: ' tone-blue',
      href: tabHref('processing') },
    { id: 'broken', label: 'Broken Source', num: counts.broken,
      tone: counts.broken > 0 ? ' tone-red' : '',
      href: tabHref('broken') },
  ];
  const isProcTab = ['draft', 'processing', 'failed'].includes(tab);

  return (
    <AdminShell active="library" title="Library" wide
      headRight={<Link className="btn primary" href="/add-content">{I.plus}Add Content</Link>}>
      <div className="lib-page">
      <div className="lib-counts" aria-label="Library counts">
        {countCards.map(c => {
          const inner = <>
            <span className="lib-count-label">{c.label}</span>
            <span className="lib-count-num">{c.num != null ? Number(c.num).toLocaleString('en-US') : '—'}</span>
          </>;
          return c.href ? (
            <Link key={c.id} href={c.href} scroll={false}
              className={`lib-count${c.tone}${tab === c.id ? ' on' : ''}`}
              aria-current={tab === c.id ? 'page' : undefined}
              onMouseEnter={() => prefetchResource('titles', `?tab=${apiTabOf(c.id)}&per_page=100`)}
              onFocus={() => prefetchResource('titles', `?tab=${apiTabOf(c.id)}&per_page=100`)}>
              {inner}
            </Link>
          ) : (
            <div key={c.id} className={`lib-count${c.tone}`}>{inner}</div>
          );
        })}
      </div>

      <div id="sec-library" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <nav className="tabs lib-tabs" aria-label="Library">
          {TABS.map(([id, label]) => (
            <Link key={id} href={tabHref(id)} scroll={false}
              className={tab === id ? 'on' : ''}
              aria-current={tab === id ? 'page' : undefined}
              onMouseEnter={() => prefetchResource('titles', `?tab=${apiTabOf(id)}&per_page=100`)}
              onFocus={() => prefetchResource('titles', `?tab=${apiTabOf(id)}&per_page=100`)}>
              {label}
              {['draft', 'processing', 'failed', 'broken', 'missing', 'trash'].includes(id) && counts[id] > 0
                ? <span className={`tabn${['failed', 'broken', 'missing'].includes(id) ? ' red' : ' blue'}`}>{counts[id]}</span> : null}
            </Link>
          ))}
        </nav>
        <div className="search" style={{ marginLeft: 'auto', flex: '1 1 240px', maxWidth: 360 }}>{I.search}
          <input value={q} onChange={e => { setQ(e.target.value); setPage(1); }}
            placeholder="Title, SX / TMDB / IMDb ID, provider, status…"
            aria-label="Search library by title, SX ID, TMDB ID, IMDb ID, provider or status" />
          {q ? <button type="button" className="lib-search-clear" aria-label="Clear search"
            onClick={() => setQ('')}>×</button> : null}
        </div>
      </div>

      {/* Broken sources are checked automatically — no card, no
          button; just when it last ran and when it runs next
          (Dhaka time). */}
      <p className="lib-brokenline">
        <span className={`lib-dot${metaAuto && metaNext ? '' : ' off'}`} aria-hidden="true" />
        <span><b>Broken source auto-check</b>{metaAuto ? '' : ' (off)'}</span>
        <span>Last check: <b>{metaLast ? dhakaDateTime(metaLast) : 'not checked yet'}</b></span>
        <span>Next check: <b>{metaNext ? dhakaDateTime(metaNext) : 'not scheduled'}</b>
          {meta.overdue && metaNext ? <span className="lib-overdue"> · overdue</span> : null}
          {' '}(Dhaka time)</span>
      </p>

      {processingCount > 0 && tab !== 'processing' ? (
        <p className="lib-procnote">
          <span className="spin" />
          <span><b>{processingCount} title{processingCount === 1 ? '' : 's'} Processing</b> — refreshes
            automatically every 15 seconds.</span>
          <Link href={tabHref('processing')} scroll={false}>Open Processing</Link>
        </p>
      ) : null}

      {tab === 'trash' && (counts.trash > 0 || pageItems.length > 0) ? (
        <div className="lib-trashbar">
          <label className="lib-check">
            <input type="checkbox"
              checked={pageItems.length > 0
                && pageItems.every(t => trashSel.has(t.id))}
              onChange={e => setTrashSel(e.target.checked
                ? new Set(pageItems.map(t => t.id)) : new Set())} />
            Select all
          </label>
          <span className="small muted">
            {trashSel.size ? `${trashSel.size} selected` : ''}</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn sm danger"
            disabled={!trashSel.size}
            onClick={() => setDeleteSelected(true)}>
            Delete selected</button>
          <button type="button" className="btn sm danger"
            onClick={() => setEmptyTrash(true)}>
            Empty All Trash</button>
        </div>
      ) : null}

      <div className="card" id="librows" ref={listRef}>
        {isProcTab ? (
          <div className="lib-proc-head" style={{ gridTemplateColumns: PROC_GRID }}>
            <span>Title</span><span>Type</span><span>Stage</span><span>Progress</span>
            <span>Worker</span><span>Last upload</span><span>Action</span>
          </div>
        ) : (
          <div className="tblhead" style={{ gridTemplateColumns: LIB_GRID }}>
            <span>Title</span><span className="lib-h">Type</span><span className="lib-h">Source</span><span className="lib-h">Status</span><span className="lib-h lib-h-plays">Plays</span><span />
          </div>
        )}
        {shownItems === undefined && error ? <LoadError error={error} what="the library" onRetry={reload} />
          : shownItems === undefined ? <Skeleton variant="table" rows={6} label="Loading library…" /> : pageItems.length === 0 ? (
          <Empty text={q.trim() ? 'No titles match' : (EMPTY[tab] || 'No titles yet')}
            action={q.trim() ? <button type="button" className="btn sm" onClick={() => setQ('')}>Clear</button> : null} />
        ) : pageItems.map(t => {
          const s = statusOf(t);
          const playback = playbackOf(t);
          const sig = signalOf(t);
          const uploadTitle = isUploadTitle(t);
          const broken = s === 'broken' ? brokenInfoOf(t, meta) : null;
          if (isProcTab) {
            // Draft / Processing / Failed columns: Title / Type /
            // Stage (short) / Progress / Worker / Last upload /
            // Action. No reason/note text in the row — a Failed
            // row shows the Failed badge only; the reason and the
            // stage history are in the Logs popup.
            const info = processingInfoOf(t);
            const stageTone = s === 'failed' ? 'red'
              : s === 'processing' ? 'blue'
              : s === 'paused' ? 'amber'
              : s === 'ready' ? 'green' : 'amber';
            return (
              <div key={t.id ?? t.sxId}>
              <div className="lib-proc-row"
                style={{ gridTemplateColumns: PROC_GRID }}>
                <div className="lib-proc-title">{titleCell(t)}</div>
                <span className="lib-proc-type">{typeLabel(t)}</span>
                <span className="lib-stage">
                  <Badge tone={stageTone}>
                    {s === 'processing'
                      ? <span className="spin" style={{ width: 11, height: 11, marginRight: 5 }} /> : null}
                    {info.stage}{info.queue != null && s === 'processing'
                      ? ` · queue #${info.queue}` : ''}
                  </Badge>
                </span>
                <span className="lib-progress">
                  <span className="lib-progress-num">
                    {info.progress != null ? `${info.progress}%`
                      : s === 'ready' ? '100%' : '—'}
                  </span>
                  <span className="jobbar"><i
                    className={s === 'failed' ? 'r' : s === 'paused' ? 'a' : ''}
                    style={{ width: `${info.progress ?? (s === 'ready' ? 100 : 0)}%` }} /></span>
                </span>
                <span className="lib-worker" title={info.worker}>{info.worker}</span>
                <span className="lib-lastup">
                  {info.lastUpload ? dhakaDateTime(info.lastUpload) : '—'}
                  {info.lastUpload
                    ? <span className="lib-lastup-rel">{relTimeAgo(info.lastUpload)}</span>
                    : null}
                </span>
                <span className="lib-actions">
                  {/* Pause / Resume / Cancel / Retry / Logs —
                      only what this state really accepts. */}
                  {processingActionsOf(t).map(a => (
                    a === 'pause'
                      ? <button key={a} type="button" className="btn sm" onClick={() => act('pause', t, 'Paused')}>Pause</button>
                      : a === 'resume'
                        ? <button key={a} type="button" className="btn primary sm" onClick={() => act('retry', t, 'Resumed')}>Resume</button>
                        : a === 'cancel'
                          ? <button key={a} type="button" className="btn sm danger" onClick={() => setCancelTarget(t)}>Cancel</button>
                          : a === 'retry'
                            ? <button key={a} type="button" className="btn primary sm" onClick={() => act('retry', t, 'Retry started')}>Retry</button>
                            : <button key={a} type="button" className="btn sm" onClick={() => openLogs(t)}>Logs</button>
                  ))}
                  {/* Edit lives in the ⋯ menu only — no Edit
                      button in the row. */}
                  {dotsButton(t)}
                </span>
              </div>
              {tab === 'processing' || tab === 'failed' ? (
                <div className="lib-timeline" aria-label={`Stage timeline for ${t.title || 'title'}`}>
                  {timelineOf(t).map(step => (
                    <span key={step.label} className={`lib-tl-step ${step.state}`}>
                      <i aria-hidden="true" />{step.label}
                    </span>
                  ))}
                  {t.attempt > 1 && s !== 'failed' ? (
                    <span className="lib-tl-attempt">
                      Auto-retry {Math.min(t.attempt - 1, 3)}/3</span>
                  ) : null}
                </div>
              ) : null}
              </div>
            );
          }
          return (
            <div className={`trow${tab === 'trash' ? ' lib-trash-row' : ''}`} key={t.id ?? t.sxId} style={{ gridTemplateColumns: LIB_GRID }}>
              {tab === 'trash' ? (
                <div className="lib-trash-title">
                  <input type="checkbox" className="lib-trash-check"
                    aria-label={`Select ${t.title || 'title'}`}
                    checked={trashSel.has(t.id)}
                    onChange={e => setTrashSel(prev => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      return next;
                    })} />
                  {titleCell(t)}
                </div>
              ) : titleCell(t)}
              <span className="lib-type">{typeLabel(t)}</span>
              <span className="lib-source small muted" title={sourceLabel(t)}>{sourceLabel(t)}{t.quality ? ` · ${t.quality}` : ''}</span>
              <span className="stcell">
                {s === 'processing' ? <>
                  <Badge tone="blue"><span className="spin" style={{ width: 11, height: 11, marginRight: 5 }} />Processing{sig.progress != null ? ` ${sig.progress}%` : ''}{sig.queue != null ? ` · queue #${sig.queue}` : ''}</Badge>
                  <span className="jobbar"><i style={{ width: `${sig.progress ?? 15}%` }} /></span>
                </> : s === 'broken' ? <>
                    <Badge tone="red">Broken</Badge>
                    <span className="small faint">{broken.reason
                      || 'Broken source — fix or replace it'}</span>
                    {broken.last ? (
                      <span className="small faint">Last check {dhakaDateTime(broken.last)}</span>
                    ) : null}
                    {broken.next ? (
                      <span className="small faint">Next check {dhakaDateTime(broken.next)}</span>
                    ) : null}
                  </>
                  : s === 'hidden' ? <><Badge>Archived</Badge><span className="small faint">Off the public site — Unarchive from ⋯</span></>
                  : s === 'upcoming' ? <Badge tone="violet">Upcoming</Badge>
                  : s === 'failed' ? <Badge tone="red">Failed</Badge>
                  : s === 'paused' ? <Badge tone="amber">Paused</Badge>
                  : s === 'draft' || s === 'no-source' ? <>
                      <Badge tone="amber">{s === 'draft' ? 'Draft' : 'No source'}</Badge>
                      {uploadTitle && sig.state === 'ready'
                        ? <span className="small faint">Upload Ready ✓ — publish to go live</span>
                        : null}
                    </>
                  : s === 'trash' ? <>
                      <Badge>Trash</Badge>
                      {t.trashed_at || t.trashedAt ? (
                        <span className="small faint">
                          Deleted {dhakaDate(t.trashed_at || t.trashedAt)}
                          {(() => {
                            const left = 30 - Math.floor((Date.now()
                              - new Date(t.trashed_at || t.trashedAt).getTime()) / 86400000);
                            return left >= 0 ? ` · auto-deletes in ${left} day${left === 1 ? '' : 's'}` : '';
                          })()}
                        </span>) : null}
                    </>
                  : <Badge tone="green">Ready</Badge>}
                <span style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {tab === 'trash' ? <>
                    <button type="button" className="btn sm primary" onClick={() => setRestore(t)}>Restore</button>
                    <button type="button" className="btn sm danger" onClick={() => setConfirm(t)}>Delete forever</button>
                  </> : playback === 'player'
                    ? <button type="button" className="btn sm" onClick={() => setPlayer({ ...t, sourceLabel: sourceLabel(t) })}>Player</button>
                    : playback === 'public'
                      ? <a className="btn sm" href={publicUrlOf(t)} target="_blank"
                          rel="noreferrer" style={{ textDecoration: 'none' }}>Public view</a>
                      : <button type="button" className="btn sm" disabled title="No source yet">No source</button>}
                </span>
              </span>
              <span className="lib-plays" title={t.plays != null ? `${t.plays} total plays` : 'No play data yet'}>
                <b>{t.plays != null ? Number(t.plays).toLocaleString('en-US') : '—'}</b>
                {t.playsToday != null ? <span className="small muted" style={{ display: 'block' }}>+{t.playsToday} today</span> : null}
              </span>
              {dotsButton(t)}
            </div>
          );
        })}
        <div className="pager">
          <span className="small muted">{shownItems === undefined ? 'Loading…'
            : tabLoading ? 'Updating…'
            : filtered.length === 0 ? 'Showing 0 titles'
            : `Showing ${showingFrom}–${showingTo} of ${plural(totalForTab, 'title')}${!deferredQ.trim() && totalForTab > filtered.length ? ` (${filtered.length} loaded)` : ''}`}</span>
          <span style={{ flex: 1 }} />
          {pages > 1 ? <>
            <span className="small muted">Page {safePage} of {pages}</span>
            <button type="button" className="btn sm" disabled={safePage <= 1} onClick={() => goPage(safePage - 1)}>Prev</button>
            {Array.from({ length: pages }, (_, i) => i + 1)
              .filter(n => n === 1 || n === pages || Math.abs(n - safePage) <= 2)
              .map(n => (
                <button type="button" key={n} className={`btn sm${n === safePage ? ' primary' : ''}`} aria-current={n === safePage ? 'page' : undefined} onClick={() => goPage(n)}>{n}</button>
              ))}
            <button type="button" className="btn sm" disabled={safePage >= pages} onClick={() => goPage(safePage + 1)}>Next</button>
          </> : null}
        </div>
      </div>

      {menu ? createPortal(
        <div className="rowmenu" role="menu" ref={menuRef} aria-label={`Actions for ${menu.title || 'title'}`}
          style={{ top: menuPos?.top, left: menuPos?.left,
            maxHeight: menuPos?.maxHeight,
            width: menuPos?.width || 'min(248px, calc(100dvw - 16px))' }}>
          <div className="rowmenu-head"><b>{menu.title || 'Title'}</b>
            {menu.sxId ? <span className="sxid">{menu.sxId}</span> : null}</div>
          {statusOf(menu) === 'broken' ? (() => {
            const b = brokenInfoOf(menu, meta);
            return (
              <div className="small muted" style={{ padding: '2px 10px 8px', lineHeight: 1.55 }}>
                <Badge tone="red">Broken</Badge>{' '}
                {b.reason || 'Broken source — fix or replace it'}
                {b.last ? <div>Last check {dhakaDateTime(b.last)}</div> : null}
                {b.next ? <div>Next check {dhakaDateTime(b.next)}</div> : null}
              </div>
            );
          })() : null}
          {episodeBadgeOf(menu) ? (
            <div className="small muted" style={{ padding: '0 10px 8px' }}>
              <Badge tone="blue">{episodeBadgeOf(menu)}</Badge>
            </div>
          ) : null}
          {/* View / Edit / Copy link / Open / Publish / Retry /
              History / Archive / Delete — visibility per title
              state from menuActionsOf, so no item is a dead end. */}
          {menuActionsOf(menu, tab).map(a => {
            if (a === 'view') return (
              <a key={a} className="sres" href={publicUrlOf(menu)} target="_blank" rel="noreferrer"
                style={{ textDecoration: 'none' }} onClick={() => setMenu(null)}>View</a>);
            if (a === 'edit') return (
              <button key={a} type="button" className="sres" onClick={() => editTitle(menu)}>Edit</button>);
            if (a === 'copy-link') return (
              <button key={a} type="button" className="sres" onClick={() => copyLink(menu)}>
                Copy link{menu.sxId ? ` (${menu.sxId})` : ''}</button>);
            if (a === 'open') return playbackOf(menu) === 'player' ? (
              <button key={a} type="button" className="sres"
                onClick={() => { setPlayer({ ...menu, sourceLabel: sourceLabel(menu) }); setMenu(null); }}>Open player</button>
            ) : (
              <a key={a} className="sres" href={publicUrlOf(menu)} target="_blank" rel="noreferrer"
                style={{ textDecoration: 'none' }} onClick={() => setMenu(null)}>Open</a>);
            if (a === 'publish') return (
              <button key={a} type="button" className="sres" onClick={() => publishAct('publish', menu)}>
                Publish{['processing', 'failed', 'paused'].includes(statusOf(menu)) ? ' when ready' : ''}</button>);
            if (a === 'unpublish') return (
              <button key={a} type="button" className="sres" onClick={() => publishAct('unpublish', menu)}>
                Unpublish{['processing', 'failed', 'paused'].includes(statusOf(menu)) ? ' when ready' : ''}</button>);
            if (a === 'retry') return (
              <button key={a} type="button" className="sres" onClick={() => act('retry', menu, 'Retry started')}>Retry</button>);
            if (a === 'history') return (
              <button key={a} type="button" className="sres" onClick={() => openLogs(menu)}>History</button>);
            if (a === 'archive') return (
              <button key={a} type="button" className="sres" onClick={() => act('archive', menu, 'Archived — off the public site, kept in Draft')}>Archive</button>);
            if (a === 'unarchive') return (
              <button key={a} type="button" className="sres" onClick={() => act('unarchive', menu, 'Unarchived')}>Unarchive</button>);
            if (a === 'delete') return (
              <button key={a} type="button" className="sres" style={{ color: 'var(--danger-text)' }}
                onClick={() => { setDeleteTarget(menu); setMenu(null); }}>Delete</button>);
            if (a === 'restore') return (
              <button key={a} type="button" className="sres" onClick={() => { setRestore(menu); setMenu(null); }}>Restore</button>);
            if (a === 'delete-forever') return (
              <button key={a} type="button" className="sres" style={{ color: 'var(--danger-text)' }}
                onClick={() => { setConfirm(menu); setMenu(null); }}>Delete forever</button>);
            return null;
          })}
          {tab !== 'trash' ? <>
          {(isUploadTitle(menu) || menu.sourceType === 'remote') && /^https?:\/\//i.test(menu.sourceUrl || '')
            ? <button type="button" className="sres" onClick={() => sendToBunny(menu)}>
                Send to Bunny (remote upload){signalOf(menu).state === 'processing' ? ' — Processing…' : ''}</button>
            : null}
          <button type="button" className="sres" onClick={() => act('recheck', menu, 'Source rechecked')}>Recheck source</button>
          {['ready', 'upcoming'].includes(statusOf(menu))
            ? <button type="button" className="sres" onClick={() => act('post-again', menu, 'Post queued')}>Post again</button> : null}
          <button type="button" className="sres" onClick={() => { setReplaceSrc({ ...menu, link: '' }); setMenu(null); }}>Replace source</button>
          </> : null}
        </div>, document.body) : null}

      {logsTitle ? (
        <Modal title={`History — ${logsTitle.title || 'Title'}`}
          sub={logsTitle.sxId || undefined}
          onClose={() => { logsReq.current += 1; setLogsTitle(null); setLogsState(null); }}
          foot={<button type="button" className="btn btn-ghost"
            onClick={() => { logsReq.current += 1; setLogsTitle(null); setLogsState(null); }}>Close</button>}>
          {logsState?.loading ? (
            <p className="lib-logs-state"><span className="spin" /> Loading history…</p>
          ) : logsState?.error ? (
            <div className="lib-logs-state">
              <p>{logsState.error}</p>
              <button type="button" className="btn sm primary"
                onClick={() => openLogs(logsTitle)}>Try again</button>
            </div>
          ) : !logsState?.items?.length ? (
            <div className="lib-logs-state">
              <p>No history yet for this title.</p>
              {(() => {
                const reason = logsTitle.failureReason || logsTitle.failure_reason
                  || logsTitle.processing_note || logsTitle.processingNote
                  || signalOf(logsTitle).note || '';
                return reason
                  ? <p className="lib-log-error">{String(reason)}</p> : null;
              })()}
            </div>
          ) : (
            <div className="lib-logs">
              {logsState.items.map((it, i) => {
                const o = (it && typeof it === 'object') ? it : { message: String(it ?? '') };
                const at = o.at || o.time || o.created_at || o.createdAt || o.timestamp;
                const stage = o.stage || o.stage_label || o.status;
                const msg = o.message || o.note || o.detail || o.text;
                const err = o.error || o.failureReason || o.failure_reason;
                return (
                  <div className="lib-log" key={o.id ?? i}>
                    <div className="lib-log-head">
                      {stage ? <Badge tone={err || String(stage).toLowerCase() === 'failed' ? 'red' : 'blue'}>{String(stage)}</Badge> : null}
                      {o.progress != null && !Number.isNaN(Number(o.progress))
                        ? <span className="lib-log-prog">{Math.round(Number(o.progress))}%</span> : null}
                      {o.worker ? <span className="lib-log-worker">{String(o.worker)}</span> : null}
                      <span style={{ flex: 1 }} />
                      {at ? <time className="lib-log-time">{dhakaDateTime(at)} (Dhaka)</time> : null}
                    </div>
                    {msg ? <p className="lib-log-msg">{String(msg)}</p> : null}
                    {err ? <p className="lib-log-error">{String(err)}</p> : null}
                  </div>
                );
              })}
            </div>
          )}
        </Modal>
      ) : null}

      {player ? <AdminPlayer title={player} onClose={() => setPlayer(null)} /> : null}

      {replaceSrc ? (
        <Modal title="Replace source" sub={replaceSrc.title} onClose={() => setReplaceSrc(null)}
          foot={<>
            <button type="button" className="btn btn-ghost" onClick={() => setReplaceSrc(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={!replaceSrc.link.trim()} onClick={async () => {
              const { id, link } = replaceSrc; setReplaceSrc(null);
              if (await saveTo('titles', { action: 'replace-source', id, link: link.trim() }, 'Source replaced')) reload();
            }}>Save source</button>
          </>}>
          <div className="field"><span>New source link</span>
            <input className="inp" autoFocus placeholder="https://…" value={replaceSrc.link}
              onChange={e => setReplaceSrc({ ...replaceSrc, link: e.target.value })} /></div>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <Confirm title="Delete title" confirmLabel="Delete"
          body={`“${deleteTarget.title}” will move to Trash and leave the public site. Restore it from Library → Trash within 30 days; after that it is deleted forever.`}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => { const t = deleteTarget; setDeleteTarget(null); await act('trash', t, 'Moved to Trash'); }} />
      ) : null}

      {cancelTarget ? (
        <Confirm title="Cancel processing" confirmLabel="Cancel processing"
          body={`Processing for “${cancelTarget.title}” will stop and the title will move to Failed. Retry it from Library → Failed.`}
          onCancel={() => setCancelTarget(null)}
          onConfirm={async () => { const t = cancelTarget; setCancelTarget(null); await act('cancel', t, 'Processing cancelled — moved to Failed'); }} />
      ) : null}

      {deleteSelected ? (
        <Confirm title="Delete selected" confirmLabel="Delete forever"
          body={`${trashSel.size} selected title${trashSel.size === 1 ? '' : 's'} will be permanently deleted. This cannot be undone.`}
          onCancel={() => setDeleteSelected(false)}
          onConfirm={async () => {
            const ids = [...trashSel];
            setDeleteSelected(false); setTrashSel(new Set());
            if (await saveTo('titles',
              { action: 'delete-selected', ids },
              'Selected titles deleted')) reload();
          }} />
      ) : null}

      {emptyTrash ? (
        <Confirm title="Empty All Trash" confirmLabel="Empty All Trash"
          body={`All ${counts.trash ?? ''} titles in Trash will be permanently deleted. This cannot be undone.`}
          onCancel={() => setEmptyTrash(false)}
          onConfirm={async () => {
            setEmptyTrash(false); setTrashSel(new Set());
            if (await saveTo('titles', { action: 'empty-trash' },
              'Trash emptied')) reload();
          }} />
      ) : null}

      {restore ? (
        <Confirm title="Restore title" confirmLabel="Restore" tone="primary"
          body={`“${restore.title}” will leave Trash and come back as a Draft with its SX ID${restore.sxId ? ` (${restore.sxId})` : ''} kept. Publish it again from Edit when ready.`}
          onCancel={() => setRestore(null)}
          onConfirm={async () => { const t = restore; setRestore(null); await act('restore', t, 'Restored'); }} />
      ) : null}

      {confirm ? (
        <Confirm title="Delete forever" confirmLabel="Delete forever"
          body={`“${confirm.title}” and its files will be permanently deleted. This cannot be undone.`}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => { setConfirm(null); await act('delete-forever', confirm, 'Deleted'); }} />
      ) : null}
      </div>
    </AdminShell>
  );
}

export default function Page({ routeTab } = {}) {
  return <Suspense fallback={<Skeleton variant="table" rows={6} label="Loading library…" />}><Library routeTab={routeTab} /></Suspense>;
}
