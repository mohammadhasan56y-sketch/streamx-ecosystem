'use client';
import { useEffect, useRef, useState } from 'react';

// Multiple-select BOX (preview phase 1): one closed row showing
// the first 3 selected names + "+N more"; click opens the tick
// list (searchable — OTT 75 / genre 49 / audio 80+ stay one
// search away). Values metadata auto-selected carry an AUTO tag;
// a value outside the locked list stays visible as AUTO-FILLED —
// never silently dropped.
export function MultiSelect({ options, value, onChange, autoSet,
  placeholder = 'Select', ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const rootRef = useRef(null);
  const custom = value.filter(v => !options.includes(v));
  const all = [...custom, ...options];
  const shown = q
    ? all.filter(o => o.toLowerCase().includes(q.toLowerCase()))
    : all;
  const toggle = o => onChange(value.includes(o)
    ? value.filter(x => x !== o) : [...value, o]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false); setQ('');
      }
    };
    const onKey = e => { if (e.key === 'Escape') { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="sxac-ms" ref={rootRef}>
      <button type="button" className="sxac-ms-btn" aria-haspopup="true"
        aria-expanded={open} aria-label={ariaLabel}
        onClick={() => setOpen(!open)}>
        {value.length === 0
          ? <span className="sum empty bn">{placeholder}</span>
          : <span className="sum">{value.slice(0, 3).join(', ')}</span>}
        {value.length > 3
          ? <span className="more bn">+{value.length - 3} more</span> : null}
        <span className="chev" aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="sxac-ms-pop" role="listbox" aria-multiselectable="true"
          aria-label={ariaLabel}>
          <div className="sxac-ms-head">
            <span className="bn">{value.length} selected · {all.length} total</span>
            <span style={{ marginLeft: 'auto' }} />
            <button type="button" className="bn"
              onClick={() => onChange([])}>Clear all</button>
            <button type="button" className="bn"
              onClick={() => { setOpen(false); setQ(''); }}>Done</button>
          </div>
          <input className="sxac-ms-search" value={q} autoFocus
            placeholder="Search…" aria-label={`Search ${ariaLabel || ''}`}
            onChange={e => setQ(e.target.value)} />
          {shown.length === 0
            ? <div className="small muted" style={{ padding: '8px 9px' }}>No match</div>
            : shown.map(o => {
              const on = value.includes(o);
              const isAuto = custom.includes(o)
                || (autoSet && autoSet.includes(o));
              return (
                <label key={o} className="sxac-ms-opt">
                  <input type="checkbox" checked={on}
                    onChange={() => toggle(o)} />
                  <span>{String(o).replaceAll('StreamX', 'STREAMX')}</span>
                  {isAuto
                    ? <span className="au">{custom.includes(o) ? 'AUTO-FILLED' : 'AUTO'}</span>
                    : null}
                  {on ? <span className="tick">✓</span> : null}
                </label>
              );
            })}
        </div>
      ) : null}
    </div>
  );
}
