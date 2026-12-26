'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Modal shell. Focus is taken ONCE on mount and restored ONCE on
// unmount. onClose is kept in a ref: pages pass inline
// onClose={() => ...} (a new function every render), and when this
// effect depended on onClose it re-ran on EVERY keystroke in a form
// field — cleanup restored focus to the opener button, then the
// effect focused the first control. That was the "typing loses
// focus after one character" bug in Add Provider / every modal form.
export function Modal({ title, sub, onClose, children, foot, wide, ppwide }) {
  const ref = useRef(null);
  // Portal to <body>: the overlay is position:fixed, but any
  // ancestor with a transform/filter/animation (page-enter
  // animation on .content, card hover transforms) becomes its
  // containing block and drags the "centred" popup to the bottom
  // of the page with Save off-screen (Media Server popups).
  // Rendered at body level, fixed means the viewport — always.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!mounted) return undefined; // portal not in the DOM yet
    const prev = document.activeElement;
    /* Background must not scroll under the popup (mobile). */
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const el = ref.current;
    const focusables = () => el ? [...el.querySelectorAll(
      'button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),a[href]')]
      .filter(x => x.offsetParent !== null) : [];
    // Prefer the first form field over the ✕ button so typing can
    // start immediately; fall back to the first focusable control.
    const fields = el ? [...el.querySelectorAll('input,select,textarea')].filter(x => !x.disabled && x.type !== 'hidden') : [];
    const f = focusables();
    if (fields.length) fields[0].focus({ preventScroll: true });
    else if (f.length) f[0].focus({ preventScroll: true });
    const onKey = e => {
      /* Capture + stop: a Confirm over a form modal answers
         Escape/Tab alone; the modal underneath stays open. */
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab') {
        const list = focusables(); if (!list.length) return;
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (prev && prev !== document.body && prev.focus) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [mounted]);
  if (!mounted) return null;
  return createPortal(
    <div className="overlay on" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={`modal${wide ? ' wide' : ''}${ppwide ? ' ppwide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="mhead">
          <div style={{ flex: 1, minWidth: 0 }}><h3>{title}</h3>{sub ? <div className="hsub">{sub}</div> : null}</div>
          <button type="button" className="dots" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="mbody">{children}</div>
        {foot ? <div className="mfoot">{foot}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
