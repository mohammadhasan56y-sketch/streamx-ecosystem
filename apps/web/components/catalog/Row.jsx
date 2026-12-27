'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui';
import { Card } from './Card';
import { brandText } from '@/lib/utils/title';

/* ---------- Row ----------
   Below-fold rows lazy-render their cards (perf v1.0.20): a home
   page can carry ~27 rows x 20+ cards, and mounting every Card
   up front (each with its own IntersectionObserver + hover
   handlers) taxed hydration/INP and fired hundreds of lazy-image
   candidates. Cards now mount when the row comes within 1400px
   of the viewport (v1.0.41: earlier, so posters start loading
   before the row scrolls into view instead of gradually in
   front of the owner); until then skeleton posters in the exact
   card slots reserve the row's height, so nothing shifts when
   the real cards land (the swap happens off-screen anyway).
   The heading/See All render immediately, so anchors and
   find-in-page on row titles keep working. */
export function Row({ title, items, seeAll, rank, chip, minItems = 1, id }) {
  const trackRef = useRef(null);
  const sectionRef = useRef(null);
  const [near, setNear] = useState(false);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);
  useEffect(() => {
    if (near) return undefined;
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return undefined;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setNear(true);
        io.disconnect();
      }
    }, { rootMargin: '1400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  /* Owner v1.0.15: a row the API sent always renders, even with
     1-2 cards — dedupe/thin rules never make it disappear. A
     rank row under 10 renders plain (no fake Top 10 ranks). */
  if (!items || items.length < minItems) return null;
  const showRank = rank && items.length >= 10;
  const syncArrows = () => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  };
  useEffect(() => {
    syncArrows();
    window.addEventListener('resize', syncArrows);
    return () => window.removeEventListener('resize', syncArrows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, items]);
  const scroll = (dir) => {
    const el = trackRef.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.82,
      behavior: reduced ? 'auto' : 'smooth' });
  };
  return (
    <section className="row" id={id} ref={sectionRef}>
      <div className="row-head">
        <h2>{brandText(title)}</h2>
        {chip && <span className="chip new">{chip}</span>}
        {seeAll && <Link className="see" href={seeAll.href}>{seeAll.label} ›</Link>}
      </div>
      <button type="button" className="row-arrow prev" aria-label={`Scroll ${title} left`} disabled={!canPrev} onClick={() => scroll(-1)}><Icon name="chevL" /></button>
      <div className="row-track" ref={trackRef} onScroll={syncArrows} aria-label={title}>
        {near
          ? items.map((t, i) => (
            <Card key={`${t.id}-${i}`} t={t}
              rank={showRank ? i + 1 : null} />
          ))
          : items.slice(0, 8).map((t, i) => (
            <div key={`skl-${t.id}-${i}`} aria-hidden="true"
              className="card">
              <div className="poster skl" />
              <div className="card-meta"><span className="skl skl-line" style={{ display: 'block', width: '70%' }} /></div>
            </div>
          ))}
      </div>
      <button type="button" className="row-arrow next" aria-label={`Scroll ${title} right`} disabled={!canNext} onClick={() => scroll(1)}><Icon name="chevR" /></button>
    </section>
  );
}
