'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { lockScroll, unlockScroll } from '@/lib/utils/scroll-lock';

/* ---------- Player overlay (preview §13, owner v1.0.15) ----------
   Embed source  -> sandboxed iframe inside the preview
     .embed-frame (inset from the chrome, never under it), top
     bar + bottom bar with back/title/fullscreen, so the viewer
     can ALWAYS get out of any embed. Loading state until the
     frame loads; a frame that never loads says so honestly
     with Retry/Back instead of sitting black.
   Direct source -> native <video> with STREAMX custom controls
     (preview §13.2: top back/title, center play, bottom times +
     seek + play/mute/speed/title/PiP/fullscreen), honest
     loading/buffering spinner and error state — never a silent
     black 0:00. HLS plays natively where supported (Safari/iOS);
     other browsers get an honest message. Title/back never
     overlap: back is flex-none, title ellipsises (globals.css). */
function PlayerWatermark() {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <div className="player-watermark" aria-hidden="true">
      <svg className="sx-mark" viewBox="0 0 100 100" focusable="false">
        <defs>
          <linearGradient id={`sxwm${gid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FF2D55" />
            <stop offset="0.52" stopColor="#FF3B30" />
            <stop offset="1" stopColor="#FF9500" />
          </linearGradient>
        </defs>
        <path d="M74 26 C64 13, 36 12, 28 27 C20 42, 33 50, 50 54 C69 58, 80 65, 72 79 C64 93, 35 92, 25 77"
          fill="none" stroke={`url(#sxwm${gid})`} strokeWidth="15"
          strokeLinecap="round" />
      </svg>
    </div>
  );
}

const fmt = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
};
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
/* Playback defaults (v1.0.26: no account/profile prefs — the
   same sensible defaults for every guest). */
const PREFS = {
  speed: '1', doubleTapSkip: '10', skipIntro: 'manual',
  subtitleSize: 'medium', subtitleBackground: 'shadow',
  subtitleStyle: 'classic', pip: true,
};

export function Player({ title, source, episode, onClose }) {
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const hideTimer = useRef(null);
  const clickTimer = useRef(null);
  const prefs = PREFS;
  const [phase, setPhase] = useState('loading'); // loading|ready|buffering|error
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [speed, setSpeed] = useState(() => Number(prefs?.speed) || 1);
  const [showSkip, setShowSkip] = useState(false);
  const [controlsOn, setControlsOn] = useState(true);
  const [retryTick, setRetryTick] = useState(0);
  const [embedLoaded, setEmbedLoaded] = useState(false);
  const [embedFailed, setEmbedFailed] = useState(false);
  /* Audio default follows the title's listing order (owner
     v1.0.18): the first audio language listed on the detail
     page is the default track, not a guessed/original one.
     Source audio_tracks (when the API sends them) merge in
     listing order too. */
  const audioOptions = (() => {
    const seen = new Set();
    const out = [];
    const push = (v) => {
      const label = String(
        (v && typeof v === 'object'
          ? (v.label || v.language || v.name || v.lang) : v) || '').trim();
      if (label && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase()); out.push(label);
      }
    };
    (Array.isArray(title.audio) ? title.audio : []).forEach(push);
    (Array.isArray(source?.audio_tracks)
      ? source.audio_tracks : []).forEach(push);
    (Array.isArray(source?.audio) ? source.audio : []).forEach(push);
    return out;
  })();
  const [audioSel, setAudioSel] = useState(null);
  const audioDefault = audioOptions[0] || null;
  const audioCurrent = audioSel && audioOptions.includes(audioSel)
    ? audioSel : audioDefault;
  const [audioMenu, setAudioMenu] = useState(false);
  /* Apply the selected/default audio to real media tracks when
     the browser exposes them (HLS/native); embed players keep
     their own audio and are never claimed otherwise. */
  const applyAudioTrack = useCallback((label) => {
    const v = videoRef.current;
    if (!v || !label || !v.audioTracks || !v.audioTracks.length) return;
    try {
      const CODE = { bangla: 'bn', bengali: 'bn', hindi: 'hi',
        english: 'en', korean: 'ko', turkish: 'tr', urdu: 'ur',
        tamil: 'ta', telugu: 'te', japanese: 'ja', chinese: 'zh' };
      const want = label.toLowerCase().replace(/\s*dub$/, '').trim();
      const code = CODE[want] || want.slice(0, 2);
      let matched = -1;
      for (let i = 0; i < v.audioTracks.length; i += 1) {
        const tr = v.audioTracks[i];
        const name = `${tr.label || ''} ${tr.language || ''}`.toLowerCase();
        if (name.includes(want) || String(tr.language || '').toLowerCase().startsWith(code)) {
          matched = i; break;
        }
      }
      /* Listing default = first listed audio; if track metadata
         does not name it, the first track is that default —
         never leave every track disabled (silent player). */
      if (matched < 0 && label === audioOptions[0]) matched = 0;
      if (matched < 0) return;
      for (let i = 0; i < v.audioTracks.length; i += 1) {
        v.audioTracks[i].enabled = i === matched;
      }
    } catch { /* audioTracks unsupported: default track plays */ }
  }, [audioOptions]);
  const introEnd = Number(source?.intro_end_sec ?? title.introEndSec ?? 0) || 0;
  const url = source?.stream_url || source?.embed_url || source?.url || null;
  const kind = String(source?.kind || '').toLowerCase();
  const isEmbed = kind.includes('embed') || kind.includes('iframe')
    || (!!source?.embed_url && !source?.stream_url);
  /* Embed exact-host + sandbox (server allowlist is the truth;
     this is the last line of defense in the browser): the
     iframe renders only for an https URL whose hostname exactly
     equals the server-sent embed_host and is not this site's own
     host (a same-host frame with allow-scripts +
     allow-same-origin could escape the sandbox). Sandbox tokens
     are filtered to the safe set — never popups/forms/top
     navigation, whatever a payload claims. */
  const embedCheck = (() => {
    if (!isEmbed || !url) return { ok: false, host: null };
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase().replace(/\.$/, '');
      const own = typeof window !== 'undefined'
        ? window.location.hostname.toLowerCase() : '';
      const expected = source?.embed_host
        ? String(source.embed_host).toLowerCase() : null;
      return { host,
        ok: u.protocol === 'https:' && !!host && host !== own
          && !u.username && !u.password && !u.port
          && (!expected || host === expected) };
    } catch { return { ok: false, host: null }; }
  })();
  const embedSandbox = (() => {
    const SAFE = ['allow-scripts', 'allow-same-origin',
      'allow-presentation'];
    const sent = String(source?.sandbox || '').split(/\s+/)
      .filter((t) => SAFE.includes(t));
    return sent.length ? [...new Set(sent)].join(' ')
      : SAFE.join(' ');
  })();
  const isHls = url && /\.m3u8(\?|$)/i.test(url);
  const hlsBlocked = !isEmbed && isHls && typeof document !== 'undefined'
    && !document.createElement('video')
      .canPlayType('application/vnd.apple.mpegurl');

  useEffect(() => {
    lockScroll();
    const prev = document.activeElement;
    stageRef.current?.querySelector('.embed-back, .p-btn')?.focus?.();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockScroll();
      window.removeEventListener('keydown', onKey);
      if (prev && prev !== document.body && prev.focus) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [onClose]);

  /* Embed load watchdog: no onLoad in 20s = honest failure with
     Retry/Back, never an endless black frame. */
  useEffect(() => {
    if (!isEmbed || embedLoaded) return undefined;
    const t = setTimeout(() => setEmbedFailed(true), 20000);
    return () => clearTimeout(t);
  }, [isEmbed, embedLoaded, retryTick]);

  const pokeControls = useCallback(() => {
    setControlsOn(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!isEmbed && videoRef.current && !videoRef.current.paused) {
        setControlsOn(false);
      }
    }, 3000);
  }, [isEmbed]);
  useEffect(() => {
    pokeControls();
    return () => clearTimeout(hideTimer.current);
  }, [pokeControls, playing]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      v.play().catch(() => setPhase('ready'));
    } else v.pause();
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch { /* fullscreen unavailable: player stays inline */ }
  }, []);

  /* Keyboard (preview §13.4): space/k play, arrows skip, m mute,
     f fullscreen. Embed keeps its own keys; Esc always exits. */
  useEffect(() => {
    if (isEmbed) return undefined;
    const onKey = (e) => {
      const v = videoRef.current;
      if (!v || e.metaKey || e.ctrlKey || e.altKey) return;
      /* Never steal keys from a field or a focused control:
         Space on a focused button must click THAT button once,
         arrows on the seek slider are the slider's own. */
      const t = e.target;
      if (t && (t.isContentEditable
        || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === ' ' && t && /^(BUTTON|A)$/.test(t.tagName)) return;
      if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft')
        && t?.getAttribute?.('role') === 'slider') return;
      const skip = Number(prefs?.doubleTapSkip) || 10;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowRight') v.currentTime = Math.min(v.duration || 0, v.currentTime + skip);
      else if (e.key === 'ArrowLeft') v.currentTime = Math.max(0, v.currentTime - skip);
      else if (e.key === 'm') { v.muted = !v.muted; setMuted(v.muted); }
      else if (e.key === 'f') toggleFullscreen();
      pokeControls();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEmbed, prefs, togglePlay, toggleFullscreen, pokeControls]);

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setTime(v.currentTime || 0);
    if (introEnd) {
      if (prefs?.skipIntro === 'auto' && v.currentTime < introEnd
        && v.currentTime > 0.5) {
        v.currentTime = introEnd;
      }
      setShowSkip(prefs?.skipIntro === 'manual' && v.currentTime < introEnd);
    }
  };
  const onProgress = () => {
    const v = videoRef.current;
    try {
      if (v && v.buffered.length) {
        setBuffered(v.buffered.end(v.buffered.length - 1));
      }
    } catch { /* buffered ranges unavailable */ }
  };

  const seekTo = (clientX, el) => {
    const v = videoRef.current;
    if (!v || !dur) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    v.currentTime = ratio * dur;
    setTime(v.currentTime);
  };

  const sub = episode
    ? `Season ${episode.season ?? 1} · Episode ${episode.episode ?? episode.number ?? ''}`.trim()
    : `${title.year || ''}${title.genres.length ? ` · ${title.genres.join(', ')}` : ''}`;
  const pct = dur ? Math.min(100, (time / dur) * 100) : 0;
  const bufPct = dur ? Math.min(100, (buffered / dur) * 100) : 0;
  const showSpinner = !isEmbed && url && !hlsBlocked
    && (phase === 'loading' || phase === 'buffering');

  /* No STREAMX title over the player (owner): only the back
     arrow (half inch lower, globals.css) + episode sub-label.
     The title stays in aria-labels for screen readers. */
  const topBar = (
    <div className="player-top">
      <button type="button" className="p-btn player-back" aria-label="Back" onClick={onClose}>
        <Icon name="back" />
      </button>
      {episode && <span className="player-sub">{sub}</span>}
      <span style={{ flex: 1 }} />
      {title.quality && <span className="chip hd" style={{ flex: 'none' }}>{title.quality}</span>}
    </div>
  );

  /* Embed player (owner v1.0.19): ONLY the embed + one back
     arrow, 48px below the old top-bar position. No STREAMX
     title, no top/bottom bars, no watermark over the partner
     player — its own controls are never overridden twice.
     Loading/failure states stay (honest, with Retry/Back). */
  if (isEmbed && url && !embedCheck.ok) {
    return (
      <div id="player" role="dialog" aria-modal="true"
        aria-label={`Player: ${title.title}`} ref={stageRef}>
        <div className="embed-only">
          <div className="player-msg"><div className="box">
            <h2>This player is not available</h2>
            <p>The partner player for this title did not pass StreamX safety checks, so it was not loaded. Please go back and pick another title.</p>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Back to Title
            </button>
          </div></div>
          <button type="button" className="embed-back" aria-label="Back"
            onClick={onClose}>
            <Icon name="back" size={22} />
          </button>
        </div>
      </div>
    );
  }
  if (isEmbed && url) {
    return (
      <div id="player" role="dialog" aria-modal="true"
        aria-label={`Player: ${title.title}`} ref={stageRef}>
        <div className="embed-only">
          {!embedFailed && (
            <iframe key={retryTick}
              src={url}
              title={`${title.title} player`}
              sandbox={embedSandbox}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => { setEmbedLoaded(true); setEmbedFailed(false); }} />
          )}
          {!embedLoaded && !embedFailed && (
            <div className="player-msg" role="status" aria-label="Loading player">
              <div className="box">
                <div className="auth-spinner" style={{ margin: '0 auto 14px' }} />
                <p>Loading player…</p>
              </div>
            </div>
          )}
          {embedFailed && (
            <div className="player-msg"><div className="box">
              <h2>This player could not load</h2>
              <p>The partner player did not respond. Check your connection and try again, or go back and pick another title.</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-brand"
                  onClick={() => {
                    setEmbedFailed(false); setEmbedLoaded(false);
                    setRetryTick((n) => n + 1);
                  }}>
                  Try Again
                </button>
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  Back to Title
                </button>
              </div>
            </div></div>
          )}
          <button type="button" className="embed-back" aria-label="Back"
            onClick={onClose}>
            <Icon name="back" size={22} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div id="player" role="dialog" aria-modal="true"
      aria-label={`${playing && !isEmbed ? 'Playing' : 'Player'}: ${title.title}`}
      ref={stageRef}>
      <div className={`player-stage${controlsOn || isEmbed ? '' : ' controls-hidden'}`}
        onMouseMove={pokeControls} onTouchStart={pokeControls}>
        {!url ? (
          <div className="player-msg"><div className="box">
            <h2>No playable source yet</h2>
            <p>This title does not have a watch source attached right now. Please check back later.</p>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Back to Title</button>
          </div></div>
        ) : isEmbed ? (
          <div className="embed-frame">
            {!embedFailed && (
              <iframe key={retryTick}
                src={url}
                title={`${title.title} player`}
                sandbox={embedSandbox}
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={() => { setEmbedLoaded(true); setEmbedFailed(false); }} />
            )}
            {!embedLoaded && !embedFailed && (
              <div className="player-msg" role="status" aria-label="Loading player">
                <div className="box">
                  <div className="auth-spinner" style={{ margin: '0 auto 14px' }} />
                  <p>Loading player…</p>
                </div>
              </div>
            )}
            {embedFailed && (
              <div className="player-msg"><div className="box">
                <h2>This player could not load</h2>
                <p>The partner player did not respond. Check your connection and try again, or go back and pick another title.</p>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-brand"
                    onClick={() => {
                      setEmbedFailed(false); setEmbedLoaded(false);
                      setRetryTick((n) => n + 1);
                    }}>
                    Try Again
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={onClose}>
                    Back to Title
                  </button>
                </div>
              </div></div>
            )}
            {embedLoaded && !embedFailed && (
              /* Iframe load is NOT proof of playback (cross-origin
                 embed state is unknowable) — never label it
                 "Playing" (owner v1.0.18). */
              <span className="embed-note">Partner player</span>
            )}
          </div>
        ) : hlsBlocked ? (
          <div className="player-msg"><div className="box">
            <h2>This stream needs a different browser</h2>
            <p>Your browser cannot play this HLS stream natively yet. Try Safari on iPhone, iPad or Mac — full HLS support for every browser is on the way.</p>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Back to Title</button>
          </div></div>
        ) : (
          <video key={retryTick} ref={videoRef} src={url} autoPlay playsInline
            poster={title.backdrop || title.poster || undefined}
            onLoadStart={() => { setPhase('loading'); setPlaying(false); }}
            onWaiting={() => { setPhase('buffering'); setPlaying(false); }}
            onCanPlay={() => setPhase('ready')}
            onPlaying={() => { setPhase('ready'); setPlaying(true); }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setPhase('error')}
            onLoadedMetadata={(e) => {
              setDur(e.currentTarget.duration || 0);
              e.currentTarget.playbackRate = speed;
              applyAudioTrack(audioCurrent);
              e.currentTarget.play().catch(() => setPhase('ready'));
            }}
            onDurationChange={(e) => setDur(e.currentTarget.duration || 0)}
            onTimeUpdate={onTimeUpdate}
            onProgress={onProgress}
            onClick={() => {
              clearTimeout(clickTimer.current);
              clickTimer.current = setTimeout(togglePlay, 260);
            }}
            onDoubleClick={(e) => {
              clearTimeout(clickTimer.current);
              const v = videoRef.current;
              if (!v) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const skip = Number(prefs?.doubleTapSkip) || 10;
              v.currentTime = Math.max(0, v.currentTime
                + (e.clientX - rect.left > rect.width / 2 ? skip : -skip));
            }} />
        )}

        {prefs && (
          <style>{`.player-stage video::cue{font-size:${{ small: 14, medium: 18, large: 23 }[prefs.subtitleSize] || 18}px;background:${{ none: 'transparent', shadow: 'rgba(0,0,0,.55)', solid: '#000' }[prefs.subtitleBackground] || 'rgba(0,0,0,.55)'};font-family:${prefs.subtitleStyle === 'serif' ? 'Georgia,serif' : 'var(--font-manrope),Manrope,sans-serif'}}`}</style>
        )}

        {showSpinner && (
          <div className="player-center" role="status"
            aria-label={phase === 'loading' ? 'Loading video' : 'Buffering'}>
            <div style={{ textAlign: 'center', color: '#e8e8ea', fontWeight: 700 }}>
              <div className="auth-spinner" style={{ margin: '0 auto 12px' }} />
              {phase === 'loading' ? 'Loading…' : 'Buffering…'}
            </div>
          </div>
        )}
        {!isEmbed && url && !hlsBlocked && phase === 'error' && (
          <div className="player-msg"><div className="box">
            <h2>This video could not load</h2>
            <p>The stream did not respond. Check your connection and try again, or go back and pick another title.</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-brand"
                onClick={() => { setPhase('loading'); setRetryTick((n) => n + 1); }}>
                Try Again
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Back to Title
              </button>
            </div>
          </div></div>
        )}
        {!isEmbed && url && !hlsBlocked && phase === 'ready' && !playing && (
          <div className="player-center">
            <button type="button" className="big-play"
              aria-label="Play" onClick={togglePlay}>
              <Icon name="play" filled size={36} />
            </button>
          </div>
        )}

        {showSkip && !isEmbed && (
          <button type="button" className="btn btn-glass skip-intro-btn"
            onClick={() => { if (videoRef.current) videoRef.current.currentTime = introEnd; }}>
            Skip Intro
          </button>
        )}
        <div className="player-vignette" aria-hidden="true" />
        <PlayerWatermark />
        {topBar}

        {isEmbed && url ? (
          <div className="player-bottom">
            <div className="player-controls">
              <button type="button" className="p-btn" aria-label="Back" onClick={onClose}>
                <Icon name="back" size={24} />
              </button>
              <span style={{ flex: 1 }} />
              <button type="button" className="p-btn" aria-label="Fullscreen"
                onClick={toggleFullscreen}>
                <Icon name="expand" size={22} />
              </button>
            </div>
          </div>
        ) : url && !hlsBlocked && phase !== 'error' && (
          <div className="player-bottom">
            <div className="p-times">
              <span>{fmt(time)}</span>
              <span>{dur ? `-${fmt(dur - time)}` : '0:00'}</span>
            </div>
            <div className="seek" role="slider" aria-label="Seek"
              aria-valuemin={0} aria-valuemax={Math.round(dur) || 0}
              aria-valuenow={Math.round(time)}
              aria-valuetext={`${fmt(time)} of ${fmt(dur)}`} tabIndex={0}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                seekTo(e.clientX, e.currentTarget);
              }}
              onPointerMove={(e) => {
                if (e.buttons) seekTo(e.clientX, e.currentTarget);
              }}>
              <div className="rail">
                <div className="buf" style={{ width: `${bufPct}%` }} />
                <div className="fillbar" style={{ width: `${pct}%` }} />
                <div className="knob" style={{ left: `${pct}%` }} />
              </div>
            </div>
            <div className="player-controls">
              <button type="button" className="p-btn"
                aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
                <Icon name={playing ? 'pause' : 'play'} filled={!playing} size={26} />
              </button>
              <button type="button" className="p-btn vol-btn"
                aria-label={muted ? 'Unmute' : 'Mute'}
                onClick={() => {
                  const v = videoRef.current;
                  if (v) { v.muted = !v.muted; setMuted(v.muted); }
                }}>
                <Icon name={muted ? 'mute' : 'volume'} size={24} />
              </button>
              <button type="button" className="p-btn hide-mobile-p"
                aria-label={`Playback speed ${speed}x`}
                style={{
                  fontFamily: 'var(--font-archivo),Archivo,sans-serif', fontWeight: 900,
                  fontSize: 14, minWidth: 44, width: 'auto',
                }}
                onClick={() => {
                  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
                  setSpeed(next);
                  if (videoRef.current) videoRef.current.playbackRate = next;
                }}>
                {speed}x
              </button>
              {playing && phase === 'ready' && (
                <span className="embed-note" role="status"
                  style={{ position: 'static', flex: 'none' }}>Playing</span>
              )}
              {audioOptions.length > 0 && (
                <span style={{ position: 'relative', flex: 'none' }}>
                  <button type="button" className="p-btn"
                    aria-label={`Audio: ${audioCurrent || 'Default'}`}
                    aria-haspopup={audioOptions.length > 1 || undefined}
                    aria-expanded={audioMenu || undefined}
                    style={{
                      fontSize: 12.5, fontWeight: 900, width: 'auto',
                      padding: '0 10px', maxWidth: 130,
                      overflow: 'hidden', textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    onClick={() => {
                      if (audioOptions.length > 1) {
                        setAudioMenu((v) => !v);
                      }
                    }}>
                    {audioCurrent}
                  </button>
                  {audioMenu && audioOptions.length > 1 && (
                    <span role="menu" aria-label="Audio language"
                      style={{
                        position: 'absolute', bottom: 'calc(100% + 10px)',
                        right: 0, display: 'flex',
                        flexDirection: 'column', minWidth: 150,
                        maxWidth: 'calc(100vw - 24px)', padding: 6,
                        borderRadius: 12, background: 'rgba(16,16,20,.96)',
                        border: '1px solid rgba(255,255,255,.16)',
                        boxShadow: '0 18px 50px rgba(0,0,0,.7)',
                      }}>
                      {audioOptions.map((label) => (
                        <button key={label} type="button" role="menuitemradio"
                          aria-checked={label === audioCurrent}
                          className="menu-item"
                          style={{
                            borderRadius: 8, padding: '10px 12px',
                            fontWeight: label === audioCurrent ? 900 : 600,
                          }}
                          onClick={() => {
                            setAudioSel(label);
                            setAudioMenu(false);
                            applyAudioTrack(label);
                          }}>
                          {label}{label === audioDefault ? ' · Default' : ''}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
              )}
              <span style={{ flex: 1 }} />
              {prefs?.pip && typeof document !== 'undefined'
                && document.pictureInPictureEnabled && (
                <button type="button" className="p-btn hide-mobile-p"
                  aria-label="Picture in picture"
                  style={{ fontSize: 12.5, fontWeight: 900, width: 'auto', padding: '0 10px' }}
                  onClick={async () => {
                    try {
                      if (document.pictureInPictureElement) {
                        await document.exitPictureInPicture();
                      } else await videoRef.current?.requestPictureInPicture();
                    } catch { /* PiP unavailable */ }
                  }}>
                  PiP
                </button>
              )}
              <button type="button" className="p-btn" aria-label="Fullscreen"
                onClick={toggleFullscreen}>
                <Icon name="expand" size={22} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
