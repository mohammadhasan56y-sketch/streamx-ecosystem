'use client';
import { useState } from 'react';
import { Badge, toast } from '@/components/ui';
import { trailerEmbedUrl, safeTrailerLink } from './constants';

// Phase 2 right column: Media. Subtitle comes from
// OpenSubtitles automatically, trailer auto-fills from TMDB,
// poster/banner can be replaced from here too. The download
// system is OFF for now (owner 2026-12-26) — no download UI;
// a saved title's old download setting stays untouched in the
// payload until the owner turns the system back on.
const MAX_ART_BYTES = 1500 * 1024;

export function MediaDownloadCard({ f, set }) {
  const [showTrailer, setShowTrailer] = useState(false);
  const embedUrl = trailerEmbedUrl(f.trailer);
  const trailerLink = safeTrailerLink(f.trailer);
  const pickArt = (key, label) => e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast(`${label} must be an image file`, true); return;
    }
    if (file.size > MAX_ART_BYTES) {
      toast(`${label} is over 1.5 MB — compress it, or paste an image link in Content Details`, true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { set(key, String(reader.result)); toast(`${label} updated`); };
    reader.onerror = () => toast(`${label} could not be read`, true);
    reader.readAsDataURL(file);
  };
  return (
    <div className="card">
      <div className="chead"><h3>Media</h3></div>
      <div className="rowline" style={{ borderTop: 0 }}>
        <div className="grow"><b>Subtitle</b></div>
        <Badge tone="green">Auto ✓</Badge>
      </div>
      <div className="rowline">
        <div className="grow"><b>Trailer</b></div>
        {f.trailer ? <Badge tone="green">Auto ✓</Badge> : null}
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
      {!f.trailer ? (
        <div className="field" style={{ margin: '4px 0 10px' }}>
          <span>Trailer (YouTube link)</span>
          <input className="inp" placeholder="https://www.youtube.com/watch?v=…"
            value={f.trailer || ''}
            onChange={e => set('trailer', e.target.value)} />
        </div>
      ) : null}
      <div className="rowline">
        {f.poster && !String(f.poster).startsWith('blob:')
          ? <img src={f.poster} alt="" width={34} height={50}
              style={{ width: 34, height: 50, borderRadius: 6, flex: 'none', objectFit: 'cover' }} />
          : <span style={{ width: 34, height: 50, borderRadius: 6, flex: 'none', background: 'var(--raise)' }} />}
        <div className="grow"><b>Poster &amp; Banner</b></div>
        <label className="btn sm bn">Poster
          <input type="file" accept="image/*" hidden
            onChange={pickArt('poster', 'Poster')} /></label>
        <label className="btn sm bn">Banner
          <input type="file" accept="image/*" hidden
            onChange={pickArt('banner', 'Banner')} /></label>
      </div>

    </div>
  );
}
