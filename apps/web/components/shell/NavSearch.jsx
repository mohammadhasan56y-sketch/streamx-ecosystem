'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiGet, peekApiCacheStale } from '@/lib/api/client';
import { Icon } from '@/components/ui';
import { normList, stripAdult, titleHref, typeLabel } from '@/lib/utils/title';
import { tmdbSized } from '@/lib/utils/art';
import { seedDetail } from '@/features/title/detail-cache';

/* PC inline search (Netflix logic, our design): the nav search
   icon expands into an input with live results underneath;
   Enter opens the full /search page with the query, a result
   click opens that title. Mobile keeps the icon -> /search
   page exactly as before (this renders only above 820px).
   Live typing passes record_miss=0 so half-typed queries never
   pollute the admin search-miss list — the full search page
   records a real miss. Manual Adult titles are hidden
   everywhere and always stripped. */
export default function NavSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false); // click locks; hover only expands
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null); // null = not searched
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const timerRef = useRef(null);
  const idleRef = useRef(null);
  const seqRef = useRef(0);

  const close = (clear = false) => {
    seqRef.current += 1; // in-flight answer must not reopen results
    clearTimeout(timerRef.current);
    clearTimeout(idleRef.current);
    setSearching(false);
    setLocked(false);
    setOpen(false);
    setActive(-1);
    if (clear) { setQ(''); setResults(null); }
  };
  /* Route change (result click, Enter, nav tap) collapses it. */
  useEffect(() => { close(true); }, [pathname]);
  useEffect(() => () => { clearTimeout(timerRef.current); clearTimeout(idleRef.current); }, []);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        close(!q.trim());
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q]);

  const onChange = (value) => {
    setQ(value);
    setActive(-1);
    clearTimeout(timerRef.current);
    const query = value.trim();
    if (!query) {
      seqRef.current += 1; // stale answer must not repopulate
      setResults(null); setSearching(false); return;
    }
    const seq = seqRef.current += 1;
    /* Instant local hits from the cached catalog while the
       server search runs — typing never waits on the network
       for titles already known. */
    try {
      const cached = peekApiCacheStale('/public/catalog?limit=50');
      const pool = cached ? normList(cached, ['titles', 'items']) : null;
      if (pool?.length) {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const local = stripAdult(pool)
          .filter((t) => words.every((w) => `${t.title} ${t.sxId || ''} ${t.genres.join(' ')}`.toLowerCase().includes(w)))
          .slice(0, 8);
        if (local.length) setResults(local);
      }
    } catch { /* cache only */ }
    setSearching(true);
    timerRef.current = setTimeout(async () => {
      const data = await apiGet(
        `/public/search?q=${encodeURIComponent(query)}`
        + '&limit=8&record_miss=0');
      if (seqRef.current !== seq) return; // stale keystroke
      setSearching(false);
      const list = data ? normList(data, ['titles', 'items']) : null;
      setResults(list === null ? [] : stripAdult(list));
    }, 120);
  };

  const submit = (e) => {
    e.preventDefault();
    const query = q.trim();
    if (active >= 0 && results?.[active]) {
      const t = results[active];
      seedDetail(t);
      close(true);
      router.push(titleHref(t));
      return;
    }
    if (!query) return;
    close(true);
    router.push(`/search?q=${encodeURIComponent(query)}`);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { close(true); inputRef.current?.blur(); }
    if (e.key === 'ArrowDown' && results?.length) {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    }
    if (e.key === 'ArrowUp' && results?.length) {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    }
  };

  /* Owner v1.0.32: hover expands, click locks for typing.
     Unlocked (hover-only) closes on mouse-leave, outside click,
     or after 5s idle; locked never closes on mouse-leave. */
  const hoverOpen = () => {
    if (locked) return;
    setOpen(true);
    clearTimeout(idleRef.current);
    idleRef.current = setTimeout(() => close(!q.trim()), 5000);
  };
  const hoverLeave = () => {
    if (locked) return;
    clearTimeout(idleRef.current);
    idleRef.current = setTimeout(() => close(!q.trim()), 350);
  };
  const lockOpen = () => {
    clearTimeout(idleRef.current);
    setLocked(true);
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const showDrop = open && q.trim().length > 0;
  return (
    <div ref={rootRef} className={`nav-search${open ? ' open' : ''}`}
      onMouseEnter={hoverOpen} onMouseLeave={hoverLeave}>
      {!open && (
        <button type="button" className="nav-icon" aria-label="Search"
          onClick={lockOpen}>
          <Icon name="search" />
        </button>
      )}
      <form className="nav-search-form" role="search" onSubmit={submit} onClick={lockOpen}
        aria-hidden={!open}>
        <Icon name="search" size={18} />
        <label className="sr-only" htmlFor="navSearchInput">Search titles</label>
        <input id="navSearchInput" name="q" ref={inputRef} type="search" value={q}
          tabIndex={open ? 0 : -1}
          placeholder="Titles, genres, STREAMX ID…" enterKeyHint="search" autoComplete="off"
          aria-label="Search titles"
          role="combobox" aria-autocomplete="list"
          aria-controls="nav-search-listbox"
          aria-activedescendant={active >= 0 ? `nav-search-opt-${active}` : undefined}
          aria-expanded={showDrop}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKey} />
        {q && (
          <button type="button" className="nav-search-x"
            tabIndex={open ? 0 : -1}
            aria-label="Clear search"
            onClick={() => {
              setQ(''); setResults(null); inputRef.current?.focus();
            }}>
            <Icon name="x" size={15} />
          </button>
        )}
      </form>
      {showDrop && (
        <div className="nav-search-drop" role="listbox" id="nav-search-listbox"
          aria-label="Search results">
          {searching && !results?.length
            ? <div className="nav-search-empty">Searching…</div>
            : results?.length
              ? results.map((t, i) => (
                <Link key={`${t.id}-${i}`} href={titleHref(t)}
                  id={`nav-search-opt-${i}`}
                  prefetch={false} role="option"
                  aria-selected={active === i}
                  className={`nav-search-item${active === i ? ' on' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => { seedDetail(t); close(true); }}>
                  {(t.backdrop || t.poster)
                    ? <img src={tmdbSized(t.backdrop || t.poster, 300)} alt="" width={96} height={54} loading="lazy" decoding="async" referrerPolicy="no-referrer"
                        onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                    : <span className="nav-search-thumb" aria-hidden="true" />}
                  <span className="nav-search-meta">
                    <b>{t.title}</b>
                    <span>
                      {[typeLabel(t), t.year,
                        t.rating ? `★ ${t.rating.toFixed(1)}` : null,
                        t.genres.slice(0, 2).join(' · ') || null]
                        .filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </Link>
              ))
              : (
                <div className="nav-search-empty">
                  No results for “{q.trim()}” yet.
                </div>
              )}
          <button type="button" className="nav-search-all"
            onClick={() => {
              const query = q.trim();
              if (!query) return;
              close(true);
              router.push(`/search?q=${encodeURIComponent(query)}`);
            }}>
            See all results for “{q.trim()}” ›
          </button>
        </div>
      )}
    </div>
  );
}
