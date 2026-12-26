'use client';

// Top strip of the 4-phase Add Content flow — this IS the page
// head (no "Add Content" heading above it). Steps are clickable
// (live switch, no reload); the right side always says where the
// title will be filed (Draft / Processing / Published) plus the
// draft auto-save state; ✕ opens the close sheet that spells
// that filing out before leaving.
const PHASES = [
  [1, 'Content Details'],
  [2, 'Media & Watch Source'],
  [3, 'Processing'],
  [4, 'Preview'],
];

export function PhaseStepper({ phase, maxPhase, goPhase, dest,
  autosave, onClose }) {
  const destLabel = dest === 'published' ? 'Published ✓'
    : dest === 'processing' ? 'Processing'
    : dest === 'broken' ? 'Broken' : 'Draft — auto save';
  return (
    <div className="sxac-strip">
      <div className="sxac-steps" role="tablist" aria-label="Phase">
        {PHASES.map(([n, label], i) => (
          <span key={n} style={{ display: 'contents' }}>
            {i > 0 ? (
              <span className={`sxac-conn${phase > n - 1 ? ' done' : ''}`} />
            ) : null}
            <button type="button" role="tab" aria-selected={phase === n}
              className={`sxac-step${phase === n ? ' active'
                : n < phase || n <= maxPhase ? ' done' : ' todo'}`}
              onClick={() => goPhase(n)}>
              <span className="no">{n < phase ? '✓' : n}</span>
              <span><b>{label}</b></span>
            </button>
          </span>
        ))}
      </div>
      <span className={`sxac-stripstatus bn${dest === 'processing'
        ? ' proc' : dest === 'published' ? ' pub' : ''}`}>
        Status: <b>{destLabel}</b>
        {autosave ? <span className="sub">{autosave}</span> : null}
      </span>
      <button type="button" className="sxac-closebtn" onClick={onClose}
        aria-label="Close" title="Close">✕</button>
    </div>
  );
}

// Summary line for phases 2-4 (poster thumb + title + SX ID +
// live badge + filing status). Deliberately NOT a repeat of the
// phase-1 heading.
export function PhaseSummary({ f, typeLabel, dest, note }) {
  const year = f.releaseDate ? String(f.releaseDate).slice(0, 4) : '';
  const status = dest === 'published'
    ? <span className="badge b-green bn">Published ✓</span>
    : dest === 'processing'
      ? <span className="badge b-blue bn">Processing</span>
      : dest === 'broken'
        ? <span className="badge b-red bn">Broken</span>
        : <span className="badge b-amber bn">Draft</span>;
  return (
    <div className="sxac-summary">
      {f.poster && !String(f.poster).startsWith('blob:')
        ? <img className="thumb" src={f.poster} alt="" width={34} height={50} />
        : <span className="thumb" aria-hidden="true" />}
      <div style={{ minWidth: 0 }}>
        <h2>{f.title || 'Untitled'}</h2>
        <small>{note || [year, typeLabel].filter(Boolean).join(' · ')}</small>
      </div>
      {f.sxId ? <span className="sxid">{f.sxId}</span> : null}
      <span className="sxac-livebadge bn"
        title="Live updates, no reload">
        ● Live</span>
      <span style={{ marginLeft: 'auto' }}>{status}</span>
    </div>
  );
}
