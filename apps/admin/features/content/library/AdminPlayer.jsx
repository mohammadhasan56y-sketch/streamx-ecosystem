'use client';
import { useEffect, useRef, useState } from 'react';
import { Modal, Badge } from '@/components/ui';

// Admin custom player popup for own-storage / direct sources
// (Direct upload, Remote file, R2, Oracle, Bunny, Mux, Cloudflare
// Stream). Embed sources never come here — Library sends those to
// Public view (new tab) instead.
//
// Playback: native <video> (MP4/WebM everywhere, HLS natively on
// Safari/iOS). On browsers without native HLS, hls.js is loaded
// once from CDN at runtime; if that is blocked the popup says so
// honestly and offers the raw source link — never a fake player.
let hlsLoading = null;
function loadHlsJs() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!hlsLoading) {
    hlsLoading = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
      s.onload = () => resolve(window.Hls || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }
  return hlsLoading;
}

const fmt = sec => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60),
    s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
};

export function AdminPlayer({ title, onClose }) {
  const videoRef = useRef(null);
  const wrapRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [errorDetail, setErrorDetail] = useState('');
  const [buffering, setBuffering] = useState(true);
  const url = title?.sourceUrl || title?.source_url || '';
  const isHls = /\.m3u8(\?|#|$)/i.test(url);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !url) return;
    let hls = null;
    let cancelled = false;
    const nativeHls = v.canPlayType('application/vnd.apple.mpegurl');
    if (isHls && !nativeHls) {
      loadHlsJs().then(Hls => {
        if (cancelled) return;
        if (Hls && Hls.isSupported()) {
          hls = new Hls();
          hls.loadSource(url);
          hls.attachMedia(v);
          hls.on(Hls.Events.ERROR, (_e, d) => {
            if (d && d.fatal) {
              setBuffering(false);
              setError(d.type === 'networkError'
                ? 'HLS stream could not be loaded — network/CORS problem: the playlist or segments are unreachable from this browser, or the CDN does not allow this admin origin.'
                : 'HLS stream failed while decoding — the segments may use a codec this browser cannot play.');
              setErrorDetail(`hls.js: ${d.type || 'error'}${d.details ? ` · ${d.details}` : ''}${d.response?.code ? ` · HTTP ${d.response.code}` : ''}`);
            }
          });
        } else {
          setError('This browser cannot play HLS here and the HLS helper could not load. Open the source link below, or check it on the public site.');
          setBuffering(false);
        }
      });
    } else {
      v.src = url;
    }
    return () => { cancelled = true; if (hls) hls.destroy(); };
  }, [url, isHls]);

  // Honest failure reason: what the browser actually reported,
  // plus a CORS/network probe. A cross-origin file without CORS
  // headers fails the probe AND the <video> load; a reachable file
  // in an unsupported container (MKV/HEVC…) passes the probe but
  // the video element rejects it — those are different fixes.
  const diagnose = async (code) => {
    const codeText = { 1: 'playback aborted', 2: 'network error while loading',
      3: 'decode error (codec not supported by this browser)',
      4: 'format/container not supported by this browser (e.g. MKV)' }[code]
      || 'unknown media error';
    let probe = '';
    try {
      const r = await fetch(url, { method: 'GET',
        headers: { Range: 'bytes=0-0' }, credentials: 'omit' });
      if (r.body) r.body.cancel().catch(() => {});
      probe = r.ok || r.status === 206
        ? `The file IS reachable (HTTP ${r.status}) — so this is a format/codec problem in this browser, not the link. Check it on the public site / another browser.`
        : `The server answered HTTP ${r.status} for the file — the link may be expired, moved, or blocked.`;
    } catch {
      probe = 'The file could not be fetched from this browser at all — likely CORS (the storage/CDN does not allow this admin origin), a dead host, or a network block. Fix CORS on the storage bucket/CDN or replace the source.';
    }
    setErrorDetail(`Browser said: ${codeText}${code ? ` (media error ${code})` : ''}. ${probe}`);
  };

  // Loading forever is also a failure: say so instead of spinning.
  useEffect(() => {
    if (!url || !buffering || error) return;
    const id = setTimeout(() => {
      setBuffering(false);
      setError('Video is taking too long to load — it may be blocked (CORS), very slow, or in a format this browser cannot play.');
      diagnose(0);
    }, 20000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, buffering, error]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => setError('Playback was blocked — press play again.'));
    else v.pause();
  };
  const seekBy = d => {
    const v = videoRef.current;
    if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + d));
  };
  const fullscreen = () => {
    const el = wrapRef.current;
    if (el && el.requestFullscreen) el.requestFullscreen().catch(() => {});
  };

  const publicState = title?.adult ? 'Hidden · 18+ Adult'
    : String(title?.status || '').toLowerCase() === 'upcoming'
      ? 'Coming Soon' : 'Play';

  return (
    <Modal title={title?.title || 'Player'} sub={title?.sxId || ''} ppwide onClose={onClose}>
      <div ref={wrapRef} className="sxplayer">
        {url ? (
          <video ref={videoRef} playsInline preload="metadata"
            poster={title?.banner || title?.poster || undefined}
            onClick={toggle}
            onPlay={() => { setPlaying(true); setBuffering(false); }}
            onPause={() => setPlaying(false)}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => setBuffering(false)}
            onCanPlay={() => setBuffering(false)}
            onLoadedMetadata={e => setDur(e.currentTarget.duration || 0)}
            onDurationChange={e => setDur(e.currentTarget.duration || 0)}
            onTimeUpdate={e => setTime(e.currentTarget.currentTime || 0)}
            onError={e => {
              if (!isHls) {
                const code = e.currentTarget.error?.code || 0;
                setError('Video could not be loaded in this admin player.');
                setBuffering(false);
                diagnose(code);
              }
            }} />
        ) : (
          <div className="sxplayer-empty">No playable source link for this title yet.</div>
        )}
        {url && !playing && !error ? (
          <button type="button" className="sxplayer-bigplay" aria-label="Play" onClick={toggle}>▶</button>
        ) : null}
        {url && buffering && !error ? <span className="spin sxplayer-spin" /> : null}
        {url ? (
          <div className="sxplayer-bar">
            <button type="button" className="sxplayer-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
              {playing ? '❚❚' : '▶'}
            </button>
            <button type="button" className="sxplayer-btn" aria-label="Back 10 seconds" onClick={() => seekBy(-10)}>−10s</button>
            <button type="button" className="sxplayer-btn" aria-label="Forward 10 seconds" onClick={() => seekBy(10)}>+10s</button>
            <span className="sxplayer-time mono">{fmt(time)} / {fmt(dur)}</span>
            <input className="sxplayer-seek" type="range" min="0" max={dur || 0} step="0.1"
              value={Math.min(time, dur || 0)} aria-label="Seek"
              onChange={e => {
                const v = videoRef.current;
                const t = Number(e.target.value);
                setTime(t);
                if (v) v.currentTime = t;
              }} />
            <button type="button" className="sxplayer-btn" aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={() => {
                const v = videoRef.current;
                if (v) { v.muted = !v.muted; setMuted(v.muted); }
              }}>{muted ? 'Muted' : 'Sound'}</button>
            <button type="button" className="sxplayer-btn" aria-label="Fullscreen" onClick={fullscreen}>⛶</button>
          </div>
        ) : null}
      </div>
      {error ? <div className="pp-note red" style={{ marginTop: 12 }}>
        <span><b>{error}</b>{errorDetail ? <span style={{ display: 'block', marginTop: 4 }}>{errorDetail}</span> : null}</span>
      </div> : null}
      <div className="rowline" style={{ marginTop: 12 }}>
        <div className="grow"><b>Public: {publicState}</b>
          <div className="small muted" style={{ wordBreak: 'break-all' }}>
            {title?.sourceLabel || title?.source || 'Direct source'}
            {url ? <> · <a href={url} target="_blank" rel="noreferrer">Open source link</a></> : null}
          </div>
        </div>
        <Badge tone="green">{title?.quality || (isHls ? 'HLS · Auto' : 'Auto')}</Badge>
      </div>
    </Modal>
  );
}
