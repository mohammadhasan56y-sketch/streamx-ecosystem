'use client';
import { useEffect, useRef, useState } from 'react';
import { apiGet, itemsOf } from '@/lib/api';
import { I, Modal, Empty } from '@/components/ui';
import { tmdbSized } from '@/lib/utils/art';

// Ctrl-K title / SX-ID search popup (shell-level, used on every section).
// Lag rules: 400ms debounce, minimum 2 characters, one small page
// (per_page=20, tab=all so Trash never appears), a 60s result cache
// per query (backspacing/retyping the same text = no fetch), and a
// sequence guard so a slow older answer never overwrites a newer
// one. The API already matches title + SX ID, so no second
// client-side filter pass over the results.
const searchCache = new Map(); // needle -> {at, items}
export function SearchPopup({ onClose, router }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  const seqRef = useRef(0);
  useEffect(() => { inputRef.current && inputRef.current.focus(); }, []);
  useEffect(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) {
      seqRef.current += 1; // in-flight answer must not repopulate
      setResults(null); setSearching(false); return;
    }
    const hit = searchCache.get(needle);
    if (hit && Date.now() - hit.at < 60000) {
      setResults(hit.items); setSel(0); setSearching(false); return;
    }
    const seq = ++seqRef.current;
    setSearching(true);
    const id = setTimeout(async () => {
      const d = await apiGet(
        `/admin/titles?tab=all&per_page=20&q=${encodeURIComponent(q.trim())}`);
      if (seq !== seqRef.current) return; // a newer query won
      const items = (itemsOf(d) || []).slice(0, 20);
      if (searchCache.size > 40) searchCache.clear();
      searchCache.set(needle, { at: Date.now(), items });
      setResults(items);
      setSel(0);
      setSearching(false);
    }, 400);
    return () => clearTimeout(id);
  }, [q]);
  const go = t => { onClose(); router.push(`/add-content?edit=${encodeURIComponent(t.id ?? t.sxId ?? '')}`); };
  return (
    <Modal title="Search" onClose={onClose}>
      <div className="search">{I.search}
        <input ref={inputRef} value={q} type="search" autoComplete="off"
          placeholder="Title or SX ID…" aria-label="Search titles"
          role="combobox" aria-expanded={!!results?.length}
          aria-controls="admin-search-listbox"
          aria-activedescendant={results?.length ? `admin-search-opt-${sel}` : undefined}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (!results || !results.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
            if (e.key === 'Enter') go(results[sel]);
          }} />
      </div>
      <div style={{ marginTop: 12 }} role="listbox" id="admin-search-listbox"
        aria-label="Search results">
        {q.trim().length === 1 ? <Empty text="Type at least 2 characters" />
          : searching && results === null ? <Empty text="Searching…" />
          : results === null ? null : results.length === 0 ? <Empty text="No results" /> :
          results.map((t, i) => (
            <button type="button" key={t.id ?? i} id={`admin-search-opt-${i}`}
              role="option" aria-selected={i === sel}
              className={`sres${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)} onClick={() => go(t)}>
              {t.poster ? <img className="thumb" src={tmdbSized(t.poster, 185)} alt="" width={40} height={57} loading="lazy" decoding="async" /> : <span className="thumb">{I.film}</span>}
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title || 'Untitled'}</b>
                <span className="small muted">{[t.type, t.year, t.status].filter(Boolean).join(' · ')}</span>
              </span>
              {(t.sxId || t.sx_id) ? <span className="sxid">{t.sxId || t.sx_id}</span> : null}
            </button>
          ))}
      </div>
    </Modal>
  );
}
