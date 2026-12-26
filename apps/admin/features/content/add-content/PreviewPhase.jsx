'use client';
import { useState } from 'react';
import { Badge } from '@/components/ui';
import { trailerEmbedUrl, safeTrailerLink } from './constants';

// Phase 4 · Preview — the last step in the stepper. Shows the
// title the way the public site will (banner, poster, meta,
// Play / Coming Soon, story, cast slide strip) beside a
// publish checklist, so publish is a seen decision.
export function PreviewPhase({ f, typeLabel, isSeries, episodes,
  langs, genres, ott, dubs, cast, rows, sourceReady, comingSoon,
  dest, missingLabels }) {
  const [showTrailer, setShowTrailer] = useState(false);
  const embedUrl = trailerEmbedUrl(f.trailer);
  const trailerLink = safeTrailerLink(f.trailer);
  const year = f.releaseDate ? String(f.releaseDate).slice(0, 4) : '';
  const readyEps = episodes.filter(e => e.status === 'ready').length;
  const meta = [year, f.runtime ? `${f.runtime} min` : '', f.age,
    typeLabel].filter(Boolean);
  const chips = [...genres, ...langs,
    ...dubs.map(d => `${d} Dub`), ...ott];
  return (
    <div className="sxac-grid sxac-g-wide">
      <div className="sxac-col">
        <div className="card sxac-pvcard">
          <div className="sxac-pv-banner">
            {f.banner && !String(f.banner).startsWith('blob:')
              ? <img src={f.banner} alt="" /> : null}
            <span className="pv-s">S</span>
          </div>
          <div className="sxac-pv-body">
            <div className="sxac-pv-head">
              <div className="sxac-pv-poster">
                {f.poster && !String(f.poster).startsWith('blob:')
                  ? <img src={f.poster} alt="" />
                  : <b>{f.title || 'No poster'}</b>}
              </div>
              <div style={{ minWidth: 0 }}>
                <h2>{f.title || 'Untitled'}</h2>
                <div className="sxac-pv-meta">
                  {f.tmdbRating
                    ? <><span className="star">★ {Number(f.tmdbRating).toFixed(1)}</span>{' · '}</>
                    : null}
                  {f.imdbRating
                    ? <>IMDb ★ {Number(f.imdbRating).toFixed(1)}{' · '}</> : null}
                  {meta.join(' · ')}
                </div>
              </div>
            </div>
            <div className="sxac-pv-acts">
              {sourceReady
                ? <span className="sxac-pv-play">▶ Play</span>
                : <span className="sxac-pv-play off bn">
                    {comingSoon ? 'Coming Soon' : 'No source'}</span>}
              {f.trailer && embedUrl ? (
                <button type="button" className="btn sm bn"
                  aria-expanded={showTrailer}
                  onClick={() => setShowTrailer(v => !v)}>
                  {showTrailer ? 'Hide trailer'
                    : '▶ Watch trailer'}</button>
              ) : f.trailer && trailerLink ? (
                <a className="btn sm bn" href={trailerLink}
                  target="_blank" rel="noreferrer">
                  Open trailer link ↗</a>
              ) : f.trailer ? <Badge tone="green">Trailer ✓</Badge> : null}
              {isSeries ? (
                <Badge tone={readyEps ? 'green' : 'violet'}>
                  {readyEps}/{episodes.length} episodes Ready</Badge>
              ) : null}
            </div>
            {showTrailer && embedUrl ? (
              <iframe title="Trailer preview" src={embedUrl}
                loading="lazy" allowFullScreen
                allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation"
                style={{ width: '100%', aspectRatio: '16/9', border: 0,
                  borderRadius: 11, marginTop: 12, display: 'block',
                  background: '#000' }} />
            ) : null}
            {f.story ? <p className="sxac-pv-story">{f.story}</p> : null}
            {chips.length ? (
              <div className="sxac-pv-sec">
                <div className="sxac-rowtags" style={{ marginTop: 0 }}>
                  {chips.map((c, i) => (
                    <span key={`${c}-${i}`} className="sxac-rowtag">{c}</span>
                  ))}
                </div>
              </div>
            ) : null}
            {cast.length ? (
              <div className="sxac-pv-sec">
                <h4>Cast &amp; Director</h4>
                <div className="sxac-caststrip sm">
                  {cast.map((c, i) => {
                    const isDir = !!c.isDirector
                      || /director/i.test(c.job || c.role || '');
                    return (
                      <div className="sxac-castcard" key={i}>
                        <div className="sxac-castphoto">
                          {c.photo ? <img src={c.photo} alt="" loading="lazy" />
                            : (c.name || '?')[0]}
                          {isDir ? <span className="dirtag">Director</span> : null}
                        </div>
                        <b>{c.name}</b>
                        <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>
                          {isDir ? 'Director'
                            : (c.character || c.role || c.job || '')}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <p className="small faint bn" style={{ marginTop: 14 }}>
              This is how it will look on the website.
            </p>
          </div>
        </div>
      </div>
      <div className="sxac-col sxac-fixedcol">
        <div className="card">
          <div className="chead"><h3>Before publish</h3></div>
          <div className="sxac-kv" style={{ borderTop: 0, paddingTop: 0 }}>
            <span>Status</span>
            <b className="bn">{dest === 'published' ? 'Published ✓'
              : dest === 'processing' ? 'Processing'
              : comingSoon ? 'Upcoming / Coming Soon' : 'Draft'}</b></div>
          <div className="sxac-kv"><span className="bn">Watch source</span>
            <b className="bn">{isSeries
              ? `${readyEps}/${episodes.length} episode Ready`
              : sourceReady ? 'Ready ✓' : 'None — stays in Draft'}</b></div>
          <div className="sxac-kv"><span>Rows</span>
            <b>{rows.length ? rows.join(', ') : '—'}</b></div>
          {f.sxId ? (
            <div className="sxac-kv"><span>SX ID</span>
              <b><span className="sxid">{f.sxId}</span></b></div>
          ) : null}
          {missingLabels.length ? (
            <div className="sxac-warn bn" style={{ marginTop: 12 }} role="alert">
              <span><b>Missing before publish:</b> {missingLabels.join(', ')}.
                Fill these in Content Details.</span>
            </div>
          ) : (
            <p className="bn" style={{ margin: '12px 0 0', color: 'var(--muted)', fontSize: 13 }}>
              Publish when ready — if processing is pending, it
              goes live automatically when complete.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
