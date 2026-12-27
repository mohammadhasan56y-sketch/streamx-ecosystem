export function Loading({ label = 'Loading…' }) {
  return <div className="loading" role="status" aria-busy="true">{label}</div>;
}

/* Skeleton loading in the preview's own shapes (hero frame, rows,
   poster cards, legal lines) — neutral shimmer only. Owner
   v1.0.15: every page's skeleton matches that page's real
   layout, heading stays put, never an empty state while data
   is still loading. */
function SkelCards({ n = 8 }) {
  return (
    <div className="skl-track" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="skl-card">
          <div className="skl skl-poster" />
          <div className="skl skl-line" />
        </div>
      ))}
    </div>
  );
}

function SkelGrid({ n = 12 }) {
  return (
    <div className="grid" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="skl-card skl-card-grid">
          <div className="skl skl-poster" />
          <div className="skl skl-line" />
        </div>
      ))}
    </div>
  );
}

export function CatalogSkeleton({ heading = null, label = 'Loading…', grid = false }) {
  return (
    <div className="catalog-skeleton" role="status" aria-busy="true" aria-label={label}>
      <div className="hero-zone" aria-hidden="true">
        <div className="hero-frame">
          <div className="hero skl-hero">
            <div className="hero-content">
              <div className="skl skl-kicker" />
              <div className="skl skl-title" />
              <div className="skl skl-meta" />
              <div className="skl-actions">
                <div className="skl skl-btn" />
                <div className="skl skl-btn skl-btn-wide" />
              </div>
            </div>
          </div>
        </div>
      </div>
      {heading && (
        <div className="page-tools catalog-bar">
          <h1>{heading}</h1>
          {grid && <div className="skl skl-toggle" aria-hidden="true" />}
        </div>
      )}
      {grid ? (
        <div className="page skl-page" aria-hidden="true">
          <SkelGrid n={18} />
        </div>
      ) : (
        <div className="rows" aria-hidden="true">
          {[0, 1].map((r) => (
            <section key={r} className="row">
              <div className="row-head"><div className="skl skl-rowhead" /></div>
              <SkelCards />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function GridSkeleton({ label = 'Loading…' }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <SkelGrid />
    </div>
  );
}

/* OTT page: platform tile track on top, title grid below. */
export function OttSkeleton({ label = 'Loading OTT platforms…' }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div className="ott-track" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skl skl-ott-tile" />
        ))}
      </div>
      <div className="skl skl-rowhead" aria-hidden="true"
        style={{ margin: '10px 0 18px' }} />
      <SkelGrid />
    </div>
  );
}

/* Search: filter chip rows above the results grid (the real
   search box stays live above this). */
export function SearchSkeleton({ label = 'Searching' }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div aria-hidden="true" className="skl-filters">
        {[0, 1].map((r) => (
          <div key={r} className="skl-filter-row">
            <div className="skl skl-filter-label" />
            {[0, 1, 2, 3, 4].map((c) => (
              <div key={c} className="skl skl-chip" />
            ))}
          </div>
        ))}
      </div>
      <SkelGrid />
    </div>
  );
}

/* Legal/help: heading + switch pills are real; body lines shimmer. */
export function LegalSkeleton({ label = 'Loading…' }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div aria-hidden="true">
        {[0, 1, 2].map((s) => (
          <div key={s} className="skl-legal-sec">
            <div className="skl skl-line skl-line-short" />
            <div className="skl skl-line skl-line-wide" />
            <div className="skl skl-line" />
            <div className="skl skl-line skl-line-wide" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* Small in-section skeleton: list rows in the shape of the rows
   that will replace them. */
export function RowsSkeleton({ label = 'Loading…', rows = 3 }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skl-row-item">
            <div className="skl skl-row-thumb" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="skl skl-line skl-line-wide" />
              <div className="skl skl-line skl-line-short" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Detail PAGE skeleton (owner v1.0.30 grid): same full-page shape
   as the real detail page — banner across the top, poster +
   Streaming panel left, story + info-grid cells right — so the
   first frame already looks like the page that replaces it.
   No overlay, no page spacer. */
export function DetailSkeleton({ label = 'Loading title…' }) {
  return (
    <article className="detail detail-page" role="status"
      aria-busy="true" aria-label={label}>
      {/* v1.0.36: clean backdrop skeleton — actions/title skeleton
          sits inside the group beside the poster, like the real page (v1.0.39) */}
      <div className="detail-hero skl-hero" aria-hidden="true" />
      <div className="detail-body" aria-hidden="true">
        <div className="detail-group">
        <div className="detail-main">
          <div className="detail-poster-col">
            <div className="detail-poster-box skl" />
            <div className="detail-streaming">
              <div className="skl skl-line skl-line-short" />
              <div className="skl skl-line" style={{ marginTop: 12 }} />
              <div className="skl skl-line" style={{ marginTop: 10 }} />
            </div>
          </div>
          <div className="detail-head skl-detail-content">
            <div className="skl-actions">
              <div className="skl skl-btn skl-btn-play" />
              <div className="skl skl-btn-circle" />
              <div className="skl skl-btn-circle" />
            </div>
            <div className="skl skl-title" />
            <div className="skl skl-meta" />
          </div>
          <div className="detail-info">
            <div className="skl skl-line skl-line-wide" />
            <div className="skl skl-line" />
            <div className="skl skl-line skl-line-short" />
            <div className="info-grid">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="info-cell">
                  <div className="skl skl-line skl-line-short" />
                  <div className="skl skl-line" style={{ marginTop: 10 }} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <section className="detail-sec">
          <div className="skl skl-rowhead" />
          <div className="cast-track">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="cast">
                <div className="face skl" /><b className="skl-line" />
              </div>
            ))}
          </div>
        </section>
        <section className="detail-sec">
          <div className="skl skl-rowhead" />
          <div className="shot-track">
            {[0, 1].map((i) => <div key={i} className="shot skl" />)}
          </div>
        </section>
        </div>
      </div>
    </article>
  );
}
