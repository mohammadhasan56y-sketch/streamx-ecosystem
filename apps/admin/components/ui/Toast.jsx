'use client';
import { useEffect, useState } from 'react';

// Toast with three modes:
// - toast(msg) / toast(msg, true)  — normal / error, auto-hides.
// - toast(msg, false, {sticky:true, id}) — stays on screen with a
//   spinner while a long save (Publish, 30-60s) is running; call
//   toast(nextMsg, err, {id}) again to update it in place, and
//   dismissToast(id) / a final non-sticky toast with the same id
//   to finish it. The owner always sees what state the save is in.
let toastFn = null;
let dismissFn = null;
export function toast(msg, err = false, opts = {}) {
  if (toastFn) toastFn(msg, err, opts);
}
export function dismissToast(id) { if (dismissFn) dismissFn(id); }

export function ToastHost() {
  const [t, setT] = useState(null);
  useEffect(() => {
    toastFn = (msg, err, opts = {}) => {
      setT(prev => ({
        msg, err, sticky: !!opts.sticky, id: opts.id || null,
        k: opts.id && prev && prev.id === opts.id ? prev.k : Date.now(),
      }));
    };
    dismissFn = id => setT(prev => (prev && prev.id === id ? null : prev));
    return () => { toastFn = null; dismissFn = null; };
  }, []);
  useEffect(() => {
    if (!t || t.sticky) return undefined;
    const id = setTimeout(() => setT(null), t.err ? 8000 : 4200);
    return () => clearTimeout(id);
  }, [t]);
  if (!t) return null;
  return (
    <div key={t.k} className={`toast on${t.err ? ' err' : ''}`}
      role={t.err ? 'alert' : 'status'}
      aria-live={t.err ? 'assertive' : 'polite'}>
      {t.sticky ? <span className="spin" aria-hidden="true" style={{ marginRight: 9, verticalAlign: -2 }} /> : null}
      {t.msg}
    </div>
  );
}
