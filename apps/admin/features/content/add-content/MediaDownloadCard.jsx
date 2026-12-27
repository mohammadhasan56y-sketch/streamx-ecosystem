'use client';
import { useState } from 'react';
import { Badge } from '@/components/ui';
import { trailerEmbedUrl, safeTrailerLink } from './constants';

// Phase 2 right column: Media status. Subtitle comes from
// OpenSubtitles automatically, trailer auto-fills from TMDB.
// Poster / banner / trailer are EDITED in one place only —
// PosterCard in Content Details (single source of truth, audit
// fix); this card only reports their state. The download
// system is OFF for now (owner 2026-12-26) — no download UI;
// a saved title's old download setting stays untouched in the
// payload until the owner turns the system back on.
export function MediaDownloadCard({ f }) {
  const [showTrailer, setShowTrailer] = useState(false);
  const embedUrl = trailerEmbedUrl(f.trailer);
  const trailerLink = safeTrailerLink(f.trailer);
  return (
    <div className="card">
      <div className="chead"><h3>Media</h3></div>
      <div className="rowline" style={{ borderTop: 0 }}>
        <div className="grow"><b>Subtitle</b></div>
        <Badge tone="green">Auto ✓</Badge>
      </div>
      <div className="rowline">
        <div className="grow"><b>Trailer</b></div>
        {f.trailer ? <Badge tone="green">Set ✓</Badge>
          : <Badge tone="grey">Not set</Badge>}
      </div>
      {f.trailer && (embedUrl || trailerLink) ? (
        <div style={{ margin: '4px 0 10px' }}>
          {embedUrl ? (
            <button type="button" className="btn sm bn"
              aria-expanded={showTrailer}
              onClick={() => setShowTrailer(v => !v)}>
              {showTrailer ? 'Hide trailer' : '▶ Watch trailer'}</button>
          ) : null}
          {trailerLink ? (
            <a className="btn sm bn" style={{ marginLeft: 8 }}
              href={trailerLink} target="_blank" rel="noreferrer">
              Open trailer link ↗</a>
          ) : null}
          {showTrailer && embedUrl ? (
            <iframe title="Trailer preview" src={embedUrl}
              loading="lazy" allowFullScreen
              allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation"
              style={{ width: '100%', aspectRatio: '16/9', border: 0,
                borderRadius: 11, marginTop: 10, display: 'block',
                background: '#000' }} />
          ) : null}
        </div>
      ) : null}
      <div className="rowline">
        {f.poster && !String(f.poster).startsWith('blob:')
          ? <img src={f.poster} alt="" width={34} height={50}
              style={{ width: 34, height: 50, borderRadius: 6, flex: 'none', objectFit: 'cover' }} />
          : <span style={{ width: 34, height: 50, borderRadius: 6, flex: 'none', background: 'var(--raise)' }} />}
        <div className="grow"><b>Poster &amp; Banner</b>
          <small style={{ display: 'block', color: 'var(--faint)' }}>
            Edit in Content Details</small></div>
        {f.poster ? <Badge tone="green">Poster ✓</Badge>
          : <Badge tone="amber">Poster missing</Badge>}
        {f.banner ? <Badge tone="green">Banner ✓</Badge>
          : <Badge tone="grey">No banner</Badge>}
      </div>
    </div>
  );
}
