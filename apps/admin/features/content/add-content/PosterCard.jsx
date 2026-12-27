'use client';
import { useState } from 'react';
import { Badge, toast } from '@/components/ui';
import { trailerEmbedUrl, safeTrailerLink } from './constants';

// Poster & banner art, trailer link.
// Precise art grid (owner 2026-12-26): poster exactly 2:3,
// banner exactly 16:9, upload buttons aligned under each art,
// links in a 2-column grid — same sizes on PC and mobile.
// Uploads are read as data URLs (capped): the old code stored a
// blob: object URL in the form and submitted THAT — a dead link
// the moment the tab closed. Separate buttons per artwork: the
// old single button could never replace the poster once both
// were set, and could never upload a banner first.
const MAX_ART_BYTES = 1500 * 1024;
export function PosterCard({ f, set, flag }) {
  const [showTrailer, setShowTrailer] = useState(false);
  const embedUrl = trailerEmbedUrl(f.trailer);
  const trailerLink = safeTrailerLink(f.trailer);
  const pick = (key, label) => e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast(`${label} must be an image file`, true); return;
    }
    if (file.size > MAX_ART_BYTES) {
      toast(`${label} is over 1.5 MB — compress it, or paste an image link below`, true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { set(key, String(reader.result)); toast(`${label} uploaded`); };
    reader.onerror = () => toast(`${label} could not be read`, true);
    reader.readAsDataURL(file);
  };
  const sourceOf = v => !v ? ''
    : v.startsWith('data:') ? 'Uploaded'
    : /image\.tmdb\.org/.test(v) ? 'TMDB' : 'Link';
  const linkValue = v => (v && !v.startsWith('data:') && !v.startsWith('blob:') ? v : '');
  const art = (key, label, cls) => (
    <div className={`sxac-art ${cls}${f[key] ? '' : ' p1'}`}
      style={f[key] ? { backgroundImage: `url(${f[key]})` } : undefined}>
      <span className="art-tag">{label}</span>
      {key === 'poster'
        ? <b className="sxac-art-title">{f.title || 'No poster'}</b> : null}
      {f[key] ? <button type="button" className="dots sxac-art-x"
        aria-label={`Remove ${label.toLowerCase()}`}
        onClick={() => set(key, '')}>✕</button> : null}
    </div>
  );
  return (
    <div className="card sx-poster-card">
      <div className="chead"><h3>Poster &amp; banner
        {flag('poster') ? <span className="warnmark">Required</span> : null}</h3>
        <span className="sp">
          {f.poster ? <Badge tone="green">Poster {sourceOf(f.poster)} ✓</Badge> : null}
          {f.banner ? <Badge tone="green">Banner {sourceOf(f.banner)} ✓</Badge> : null}
        </span></div>
      <div className="sxac-artgrid">
        <div className="sxac-artcol">
          {art('poster', 'Poster', 'poster')}
          <label className="btn sm sxac-artbtn">
            {f.poster ? 'Replace poster' : 'Upload poster'}
            <input type="file" accept="image/*" hidden
              onChange={pick('poster', 'Poster')} /></label>
        </div>
        <div className="sxac-artcol">
          {art('banner', 'Banner', 'banner')}
          <label className="btn sm sxac-artbtn">
            {f.banner ? 'Replace banner' : 'Upload banner'}
            <input type="file" accept="image/*" hidden
              onChange={pick('banner', 'Banner')} /></label>
        </div>
      </div>
      <div className="sxac-linkgrid">
        <div className="field"><span>Poster link</span>
          <input className="inp" placeholder="https://… (or upload above)"
            value={linkValue(f.poster)}
            onChange={e => set('poster', e.target.value)} /></div>
        <div className="field"><span>Banner link</span>
          <input className="inp" placeholder="https://… (or upload above)"
            value={linkValue(f.banner)}
            onChange={e => set('banner', e.target.value)} /></div>
        <div className="field full"><span>Trailer (YouTube link)</span>
          <input className="inp" placeholder="https://www.youtube.com/watch?v=…"
            value={f.trailer || ''}
            onChange={e => set('trailer', e.target.value)} /></div>
      </div>
      {f.trailer && (embedUrl || trailerLink) ? (
        <div className="sxac-trailerrow">
          {embedUrl ? (
            <button type="button" className="btn sm bn"
              aria-expanded={showTrailer}
              onClick={() => setShowTrailer(v => !v)}>
              {showTrailer ? 'Hide trailer' : '▶ Watch trailer'}</button>
          ) : null}
          {trailerLink ? (
            <a className="btn sm bn" href={trailerLink}
              target="_blank" rel="noreferrer">Open trailer link ↗</a>
          ) : null}
          <button type="button" className="btn sm bn sxac-clearart"
            onClick={() => { set('poster', ''); set('banner', '');
              toast('Poster & banner cleared'); }}>
            Clear poster &amp; banner</button>
          {showTrailer && embedUrl ? (
            <iframe title="Trailer preview" src={embedUrl}
              loading="lazy" allowFullScreen
              allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation"
              className="sxac-trailerframe" />
          ) : null}
        </div>
      ) : (
        <div className="sxac-trailerrow">
          <button type="button" className="btn sm bn"
            onClick={() => { set('poster', ''); set('banner', '');
              toast('Poster & banner cleared'); }}>
            Clear poster &amp; banner</button>
        </div>
      )}
    </div>
  );
}
