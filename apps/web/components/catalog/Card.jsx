'use client';
import { memo, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui';
import { artStyle, tmdbSized, tmdbSrcSet } from '@/lib/utils/art';
import { titleHref } from '@/lib/utils/title';
import { prefetchDetail, prefetchDetailIdle, seedDetail }
  from '@/features/title/detail-cache';

/* ---------- Card (owner v1.0.30: portrait poster everywhere) ----------
   Every movie/series/animation card — home rows, section rows,
   serial grids, Explore All, OTT, search, related — is the tall
   portrait poster (2:3) with the title under it, on PC exactly
   like mobile. The Netflix landscape 16:9 row card + floating
   hover-expand is gone (owner: আগের design-এ ফেরাও). Hover /
   keyboard focus shows the in-poster overlay: Play + details
   chevron with rating / age / runtime / quality (each only when
   the API really sent it). No My List / Like — no accounts. */
/* Watermark B: S-mark only, fixed poster top-right — 20px
   (globals.css). This is NOT the logo: no mark beside the
   STREAMX wordmark anywhere. Gradient id is per-card so 100+
   cards never share (or lose) one def. */
function PosterWatermark() {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <span className="p-sx" aria-hidden="true">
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
    </span>
  );
}

/* memo: rows render 100+ cards; a parent re-render (hero tick,
   slide tick) must not repaint every card. */
export const Card = memo(function Card({ t, rank }) {
  const router = useRouter();
  /* Artwork fallback chain: a broken poster URL falls back to
     the backdrop (cropped portrait by CSS), then the gradient
     slot — never a blank card (owner blank-poster finding). */
  const [artFail, setArtFail] = useState(0);
  useEffect(() => { setArtFail(0); }, [t.poster, t.backdrop]);
  const genres = Array.isArray(t.genres) ? t.genres : [];
  const cardRef = useRef(null);
  /* Prefetch the detail payload as the card nears the viewport so a
     click opens the detail page complete in one go. */
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        prefetchDetailIdle(t);
        io.disconnect();
      }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, t.slug, t.sxId]);
  const badge = (t.status === 'upcoming' || t.unreleased)
      ? { cls: 'soon', txt: t.release ? `Coming ${t.release}` : 'Coming Soon' }
    : t.comingSoon ? { cls: 'soon', txt: 'Coming Soon' }
    : t.newEp ? { cls: 'ep', txt: 'New Episode' }
    : t.isNew && t.status === 'ready' ? { cls: '', txt: 'New' } : null;
  const href = titleHref(t);
  /* Warm route chunk + detail payload on intent (hover / focus /
     pointerdown), priority-jumping the idle queue. Link prefetch
     stays OFF: with 100+ cards in the viewport Next would fire an
     RSC prefetch per card, competing with the detail/API fetches
     for the one title actually clicked. */
  const warm = () => {
    seedDetail(t);
    prefetchDetail(t, 1);
    try { router.prefetch(href); } catch { /* best-effort */ }
  };
  const play = (e) => {
    e.preventDefault(); e.stopPropagation(); seedDetail(t);
    router.push(`${titleHref(t)}?play=1`);
  };
  /* Portrait artwork always: poster first, backdrop only as the
     fallback. Truthful slot widths so TMDB serves w342 on phones
     / w500 on PC+DPR instead of the API default for every card;
     width/height reserve the 2:3 aspect (CLS guard).
     v1.0.41 scroll-cache: srcSet stops at w500 (a 112px phone
     slot never needs w780; oversized decodes are what Android/
     iOS discard under memory pressure, so scrolling back up
     re-decoded every poster gradually), and fetchPriority is
     left at the browser default instead of "low" — low put
     re-decodes of already-seen posters at the back of the
     queue. Lazy stays: below-fold posters still wait. */
  const portSrc = t.poster || t.backdrop;
  const fallbackSrc = portSrc === t.poster ? t.backdrop : t.poster;
  const artSrc = artFail === 0 ? portSrc
    : artFail === 1 ? fallbackSrc : null;
  const artwork = artSrc
    ? <img src={tmdbSized(artSrc, 342)}
        srcSet={tmdbSrcSet(artSrc, [342, 500])}
        sizes="(max-width: 820px) 112px, 188px"
        width={342} height={513}
        alt="" loading="lazy" decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setArtFail((n) => n + 1)} />
    : <div className="art" style={artStyle(t.id || t.title)} />;

  /* Outer is a <div>, not an <a>: the hover Play button cannot
     nest inside a link (invalid HTML, broken screen-reader /
     keyboard behaviour). A stretched link covers the card; the
     action button paints and clicks above it. */
  const card = (
    <div ref={cardRef} className="card"
      onMouseEnter={warm}
      onFocus={warm}
      onPointerDown={warm}>
      <Link href={href} prefetch={false} className="card-stretch"
        aria-label={t.title}
        onClick={() => seedDetail(t)} />
      <div className="poster">
        {artwork}
        <div className="shade" />
        <PosterWatermark />
        {genres[0] && <span className="p-genre">{genres[0]}</span>}
        {badge && <span className={`p-badge ${badge.cls}`}>{badge.txt}</span>}
        <div className="p-hover">
          <div className="acts">
            {t.playable && (
              <button type="button" className="icon-btn play-dot"
                aria-label={`Play ${t.title}`} onClick={play}>
                <Icon name="play" filled size={15} />
              </button>
            )}
            <span className="icon-btn" style={{ marginLeft: 'auto' }}
              aria-hidden="true"><Icon name="chevD" /></span>
          </div>
          <div className="m">
            {t.comingSoon
              ? <span className="chip soon">{(t.status === 'upcoming' || t.unreleased) && t.release ? `Coming ${t.release}` : 'Coming Soon'}</span>
              : <>
                  {t.rating != null && t.rating > 0
                    && <span className="star">★ {t.rating.toFixed(1)}</span>}
                  {t.age && <span className="chip">{t.age}</span>}
                  {t.duration && <span>{t.duration}</span>}
                  {t.quality && <span className="chip hd">{t.quality}</span>}
                  {t.year && <span>{t.year}</span>}
                </>}
          </div>
          {genres.length > 0 && (
            <div className="m m-genres">{genres.slice(0, 3).join(' · ')}</div>
          )}
        </div>
      </div>
      <div className="card-meta">
        <span className="t">{t.title}</span>
        {rank == null && (t.rating != null && t.rating > 0
          ? <span className="star">★ {t.rating.toFixed(1)}</span>
          : t.year ? <span>{t.year}</span> : null)}
      </div>
    </div>
  );

  if (rank != null) {
    return (
      <div className={`rank-card${rank >= 10 ? ' rank-10' : ''}`}>
        <span className="rank-num" aria-hidden="true">{rank}</span>
        {card}
      </div>
    );
  }
  return card;
});
