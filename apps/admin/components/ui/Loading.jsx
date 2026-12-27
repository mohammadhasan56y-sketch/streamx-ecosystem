'use client';

export function Loading() { return <div className="empty"><span className="spin" /></div>; }

// Skeleton shown while a resource is still loading, so a page never
// flashes a black/blank area or a false "nothing here yet" empty state
// before the API answer arrives. Loading is NEVER a red banner.
// `variant` mirrors the FINAL layout (locked preview: skeletons
// match layout) so content does not jump when it lands:
//   table — Library rows: thumb + title + status columns
//   cards — API Keys / Media provider card grid
//   form  — Add Content details: label + input blocks
//   rows  — Rows preview: row head + poster rail
//   list  — plain lines (default)
export function Skeleton({ rows = 4, label = 'Loading…', variant = 'list' }) {
  const body = (() => {
    if (variant === 'stats') {
      return (
        <div className="skel-stats" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <div className="skel-stat" key={i}>
              <span className="skel" style={{ width: '46%', height: 10 }} />
              <span className="skel" style={{ width: '58%', height: 26 }} />
              <span className="skel" style={{ width: '72%', height: 10 }} />
            </div>
          ))}
        </div>
      );
    }
    if (variant === 'cards') {
      return (
        <div className="skel-cards" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <div className="skel-card" key={i}>
              <span className="skel skel-logo" />
              <span className="skel" style={{ width: '62%' }} />
              <span className="skel" style={{ width: '84%' }} />
              <span className="skel" style={{ width: '38%' }} />
            </div>
          ))}
        </div>
      );
    }
    if (variant === 'form') {
      return (
        <div className="skel-form" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <div className="skel-field" key={i}>
              <span className="skel" style={{ width: `${34 + (i % 3) * 10}%`, height: 10 }} />
              <span className="skel skel-input" />
            </div>
          ))}
        </div>
      );
    }
    if (variant === 'rows') {
      return (
        <div aria-hidden="true">
          {Array.from({ length: Math.min(rows, 3) }, (_, i) => (
            <div key={i} style={{ marginBottom: 18 }}>
              <span className="skel" style={{ width: 150, marginBottom: 10 }} />
              <div className="skel-rail">
                {Array.from({ length: 6 }, (_, j) => (
                  <span className="skel skel-poster" key={j} />
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }
    // table + list share the row shape; table adds column blocks.
    return Array.from({ length: rows }, (_, i) => (
      <div className="skelrow" key={i} aria-hidden="true">
        <span className="skel skel-thumb" />
        <span className="skel-lines">
          <span className="skel" style={{ width: `${62 - (i % 3) * 14}%` }} />
          <span className="skel" style={{ width: `${38 - (i % 3) * 8}%` }} />
        </span>
        {variant === 'table' ? <>
          <span className="skel skel-col" />
          <span className="skel skel-col" />
          <span className="skel skel-pill" />
        </> : null}
      </div>
    ));
  })();
  return (
    <div className="skelwrap" role="status" aria-busy="true" aria-label={label}>
      {body}
      <span className="small muted">{label}</span>
    </div>
  );
}

// Poster-grid skeleton (Discover rows / search).
export function PosterSkeleton({ count = 6, label = 'Loading…' }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div className="posters">
        {Array.from({ length: count }, (_, i) => (
          <div className="poster" key={i} aria-hidden="true">
            <div className="art skel" style={{ height: 'auto' }} />
            <span className="skel" style={{ width: '70%', marginTop: 8 }} />
          </div>
        ))}
      </div>
      <span className="small muted">{label}</span>
    </div>
  );
}

// Honest load failure — shown ONLY when a fetch really failed and
// there is no cached data to show. Never during loading.
export function LoadError({ error, onRetry, what = 'this data' }) {
  return (
    <div className="empty" role="alert">
      <b style={{ display: 'block', color: 'var(--text)', marginBottom: 4 }}>
        Could not load {what}
      </b>
      <span>{error || 'API unreachable'}</span>
      {onRetry ? (
        <div><button type="button" className="btn sm" onClick={onRetry}>Retry</button></div>
      ) : null}
    </div>
  );
}
