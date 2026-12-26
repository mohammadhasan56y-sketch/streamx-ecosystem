'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { prefetchDetail, seedDetail }
  from '@/features/title/detail-cache';
import { Icon } from '@/components/ui';
import { artStyle, tmdbSized, tmdbSrcSet } from '@/lib/utils/art';
import { titleHref, typeLabel } from '@/lib/utils/title';


/* S mark in the hero corner (owner v1.0.19) — every size,
   mobile included. Same Watermark B geometry as the cards. */
function HeroMark() {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <span className="hero-sx" aria-hidden="true">
      <svg className="sx-mark" viewBox="0 0 100 100" focusable="false">
        <defs>
          <linearGradient id={`sxhero${gid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FF2D55" />
            <stop offset="0.52" stopColor="#FF3B30" />
            <stop offset="1" stopColor="#FF9500" />
          </linearGradient>
        </defs>
        <path d="M74 26 C64 13, 36 12, 28 27 C20 42, 33 50, 50 54 C69 58, 80 65, 72 79 C64 93, 35 92, 25 77"
          fill="none" stroke={`url(#sxhero${gid})`} strokeWidth="15"
          strokeLinecap="round" />
      </svg>
    </span>
  );
}

/* Hero outer border/glow colour follows the current movie
   (owner v1.0.19): sample the backdrop's dominant colour on a
   tiny canvas (saturated pixels weigh more, near-black/white
   ignored). CORS-blocked or missing artwork falls back to a
   deterministic hue from the title — never a broken frame. */
const toneCache = new Map();
function fallbackTone(seed) {
  let h = 0;
  const s = String(seed || 'streamx');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return {
    c1: `hsla(${h} 78% 58% / .55)`,
    c2: `hsla(${(h + 55) % 360} 82% 52% / .38)`,
    glow: `hsla(${h} 85% 45% / .34)`,
    ring: `hsla(${h} 85% 60% / .28)`,
  };
}
function sampleTone(src) {
  /* Only TMDB artwork is sampled: it serves CORS headers, so the
     canvas read succeeds silently. Any other poster host (Bunny /
     R2 / custom) may answer without CORS or with an invalid
     Cross-Origin-Resource-Policy value — a crossOrigin request to
     it logs a console CORS/CORP error on every hero slide. Those
     hosts keep the deterministic title-hue fallback instead. */
  let host = '';
  try { host = new URL(src).hostname.toLowerCase(); } catch { return Promise.resolve(null); }
  if (host !== 'image.tmdb.org') return Promise.resolve(null);
  if (toneCache.has(src)) return Promise.resolve(toneCache.get(src));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 24; c.height = 14;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 14);
        const d = ctx.getImageData(0, 0, 24, 14).data;
        let r = 0; let g = 0; let b = 0; let wSum = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i]; const G = d[i + 1]; const B = d[i + 2];
          const mx = Math.max(R, G, B); const mn = Math.min(R, G, B);
          if (mx < 28 || (mx > 242 && mx - mn < 18)) continue;
          const w = 0.35 + (mx - mn) / 255;
          r += R * w; g += G * w; b += B * w; wSum += w;
        }
        if (!wSum) { resolve(null); return; }
        r = Math.round(r / wSum); g = Math.round(g / wSum);
        b = Math.round(b / wSum);
        const tone = {
          c1: `rgba(${r},${g},${b},.62)`,
          c2: `rgba(${Math.min(255, r + 40)},${g},${Math.min(255, b + 30)},.40)`,
          glow: `rgba(${r},${g},${b},.36)`,
          ring: `rgba(${r},${g},${b},.30)`,
        };
        toneCache.set(src, tone);
        resolve(tone);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = tmdbSized(src, 300); // colour sample only — never the full backdrop
  });
}

/* ---------- Hero (rotating, top titles from API only) ---------- */
export function Hero({ items, animationOnly = false }) {
  const router = useRouter();
  // Intent-warm like Card: seed + priority detail + route
  // chunk on hover/pointerdown, no viewport Link prefetch.
  const warm = (t) => {
    seedDetail(t);
    prefetchDetail(t, 1);
    try { router.prefetch(titleHref(t)); } catch { /* ignore */ }
  };
  /* Hero never carries a manual Adult title (hidden everywhere).
     Animation lives only on the Animation page (owner v1.0.15):
     every other hero drops animation titles, the Animation hero
     keeps animation only — enforced here, not just by callers. */
  const slides = (items || [])
    .filter((t) => t.playable && t.adult !== true
      && (animationOnly ? t.isAnim : !t.isAnim))
    .slice(0, 5);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0); // manual nav restarts the timer
  const [tone, setTone] = useState(null);
  const toneFor = useRef(null);
  useEffect(() => {
    if (slides.length < 2 || paused) return undefined;
    // Auto-advance stops for reduced-motion viewers entirely;
    // hover/focus pause it (WCAG 2.2.2), manual nav restarts it.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    const id = setInterval(() => {
      if (!document.hidden) setIdx((i) => (i + 1) % slides.length);
    }, 6500);
    return () => clearInterval(id);
  }, [slides.length, paused, tick]);
  const go = (i) => { setIdx(i); setTick((n) => n + 1); };
  const cur = Math.min(idx, Math.max(0, slides.length - 1));
  const curSlide = slides[cur] || null;
  /* Border/glow re-colours per slide: sampled backdrop tone,
     title-hue fallback while sampling / when CORS blocks it. */
  useEffect(() => {
    if (!curSlide) return undefined;
    const src = curSlide.backdrop || curSlide.poster || null;
    toneFor.current = src;
    setTone(fallbackTone(curSlide.id || curSlide.title));
    if (!src) return undefined;
    let live = true;
    sampleTone(src).then((sampled) => {
      if (live && sampled && toneFor.current === src) setTone(sampled);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curSlide?.id, curSlide?.backdrop, curSlide?.poster]);
  if (!slides.length) return null;
  return (
    <div className="hero-zone" role="region" aria-roledescription="carousel"
      aria-label="Featured titles"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      style={tone ? {
      '--hero-c1': tone.c1, '--hero-c2': tone.c2,
      '--hero-glow': tone.glow, '--hero-ring': tone.ring,
    } : undefined}>
      <div className="hero-frame">
        <div className="hero">
          <HeroMark />
          {slides.map((t, i) => (
            <div key={`${t.id}-${i}`} className={`hero-slide${i === cur ? ' on' : ''}`}
              aria-hidden={i !== cur} inert={i !== cur || undefined}
              style={artStyle(t.id || t.title)}>
              {t.backdrop || t.poster
                ? <img className="bg" src={t.backdrop || t.poster} alt=""
                    srcSet={tmdbSrcSet(t.backdrop || t.poster, [780, 1280])}
                    sizes="100vw" width={1280} height={720}
                    loading={i === 0 ? 'eager' : 'lazy'} decoding="async"
                    referrerPolicy="no-referrer"
                    fetchPriority={i === 0 ? 'high' : 'low'}
                    onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                : <div className="art" style={{ position: 'absolute', inset: 0, ...artStyle(t.id || t.title) }} />}
              <div className="shade" />
              <div className="hero-content">
                {/* Simple hero (owner v1.0.31): category/genre,
                    name, rating, year only — no overview/story
                    text, no artist or extra meta lines. */}
                <div className="hero-kicker">
                  <span>{(t.genres.length > 0
                    ? t.genres.slice(0, 2).join(' · ')
                    : typeLabel(t)).toUpperCase()}</span>
                </div>
                <h2 className="hero-title">{t.title}</h2>
                <div className="hero-meta">
                  {t.rating != null && t.rating > 0
                    && <span className="star">★ {t.rating.toFixed(1)}</span>}
                  {t.year && <span>{t.year}</span>}
                </div>
                <div className="hero-actions">
                  <Link className="btn btn-play" prefetch={false} href={`${titleHref(t)}?play=1`}
                    onMouseEnter={() => warm(t)} onPointerDown={() => warm(t)}><Icon name="play" filled /> Play</Link>
                  <Link className="btn btn-glass" prefetch={false} href={titleHref(t)}
                    onMouseEnter={() => warm(t)} onPointerDown={() => warm(t)}><Icon name="info" /> More Info</Link>
                </div>
              </div>
            </div>
          ))}
          {slides.length > 1 && (
            <>
              <button type="button" className="hero-arrow prev" aria-label="Previous"
                onClick={() => go((cur - 1 + slides.length) % slides.length)}><Icon name="chevL" /></button>
              <button type="button" className="hero-arrow next" aria-label="Next"
                onClick={() => go((cur + 1) % slides.length)}><Icon name="chevR" /></button>
              <div className="hero-dots">
                {slides.map((t, i) => (
                  <button key={`${t.id}-${i}`} type="button" className={i === cur ? 'on' : ''}
                    aria-label={`Slide ${i + 1}: ${t.title}`}
                    aria-current={i === cur || undefined}
                    onClick={() => go(i)} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
