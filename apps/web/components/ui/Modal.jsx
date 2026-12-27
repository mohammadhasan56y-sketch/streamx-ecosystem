'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { lockScroll, unlockScroll } from '@/lib/utils/scroll-lock';

/* ---------- Trailer popup ----------
   Smooth scale/fade in and out; outside click/touch and Escape
   close. The site behind stays visible, dimmed and blurred —
   solid dim where noBlur is set,
   no background blur.
   Focus: taken on open (first field, else close X), trapped
   while open, restored to the opener on close — keyboard and
   screen-reader users never tab into the page behind. */
export function Modal({ label, onClose, wide = false, lockClose = false, noBlur = false, children }) {
  /* lockClose (rewarded ad, preview §17.5): no X, backdrop and
     Escape cannot defeat the unskippable timer. */
  const [closing, setClosing] = useState(false);
  const cardRef = useRef(null);
  const timerRef = useRef(null);
  const close = useCallback(() => {
    if (closing || lockClose) return;
    setClosing(true);
    timerRef.current = window.setTimeout(onClose, 210);
  }, [closing, lockClose, onClose]);
  useEffect(() => () => clearTimeout(timerRef.current), []);
  useEffect(() => {
    lockScroll();
    const prev = document.activeElement;
    const el = cardRef.current;
    const focusables = () => (el
      ? [...el.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')]
        .filter((x) => x.offsetParent !== null || x === document.activeElement)
      : []);
    const field = el?.querySelector('input:not([disabled]),textarea:not([disabled]),select:not([disabled])');
    (field || focusables()[0] || el)?.focus?.();
    const onKey = (e) => {
      // Capture + stop: only the TOP popup answers Escape/Tab,
      // never the detail/request layer underneath it.
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      unlockScroll();
      window.removeEventListener('keydown', onKey, true);
      if (prev && prev !== document.body && prev.focus) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [close]);
  return (
    <div className={`overlay overlay-pop${noBlur ? ' no-blur' : ''}${closing ? ' closing' : ''}`}
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={cardRef} tabIndex={-1}
        className={`modal-card${wide ? ' modal-wide' : ''}`} role="dialog"
        aria-modal="true" aria-label={label}>
        {!lockClose && (
          <button type="button" className="close-x" aria-label="Close" onClick={close}><Icon name="x" /></button>
        )}
        {children}
      </div>
    </div>
  );
}
