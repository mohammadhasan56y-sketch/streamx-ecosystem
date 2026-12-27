'use client';
/* Root-layout crash boundary: error.jsx cannot catch a failure
   in layout.jsx itself, so this owns its own <html>/<body> with
   inline styles only (globals.css may be the thing that died).
   Theme: black default, white when the saved admin theme says
   so — read straight from localStorage, no CSS variables here. */
import { useEffect, useState } from 'react';

export default function GlobalError({ error, reset }) {
  const [white, setWhite] = useState(false);
  useEffect(() => {
    try {
      setWhite(localStorage.getItem('streamx-admin-theme') === 'white');
    } catch { /* storage blocked: stay black */ }
  }, []);
  const c = white
    ? { bg: '#f4f4f7', text: '#141419', muted: '#4e4e59',
        faint: '#666672', line: 'rgba(17,17,20,.18)' }
    : { bg: '#101013', text: '#f5f5f3', muted: '#b8b8c0',
        faint: '#5c5c66', line: '#33333c' };
  return (
    <html lang="en">
      <body style={{ margin: 0, background: c.bg, color: c.text,
        fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ minHeight: '100dvh', display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div style={{ maxWidth: 440, textAlign: 'center' }}>
            <h1 style={{ fontSize: 22 }}>STREAMX Admin could not load</h1>
            <p style={{ color: c.muted, lineHeight: 1.6 }}>
              Something went wrong starting the app. Try again, or reload.
            </p>
            <button type="button" onClick={() => reset()}
              style={{ background: '#ff5c3d', color: '#fff', border: 'none',
                borderRadius: 10, padding: '11px 22px', fontWeight: 700,
                cursor: 'pointer', marginRight: 10 }}>
              Try Again
            </button>
            <button type="button" onClick={() => window.location.reload()}
              style={{ background: 'transparent', color: c.text,
                border: `1px solid ${c.line}`, borderRadius: 10,
                padding: '11px 22px', fontWeight: 700, cursor: 'pointer' }}>
              Reload
            </button>
            {error?.digest ? (
              <p style={{ color: c.faint, fontSize: 11.5,
                fontFamily: 'monospace' }}>ref: {error.digest}</p>
            ) : null}
          </div>
        </div>
      </body>
    </html>
  );
}
