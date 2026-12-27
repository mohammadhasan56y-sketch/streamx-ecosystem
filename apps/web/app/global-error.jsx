'use client';
/* Root-layout crash boundary: error.jsx cannot catch a failure
   in layout.jsx itself, so this owns its own <html>/<body> with
   inline styles only (globals.css may be the thing that died). */
export default function GlobalError({ error, reset }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#101013', color: '#f5f5f3',
        fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ minHeight: '100dvh', display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div style={{ maxWidth: 440, textAlign: 'center' }}>
            <h1 style={{ fontSize: 22 }}>STREAMX could not load</h1>
            <p style={{ color: '#b8b8c0', lineHeight: 1.6 }}>
              Something went wrong starting the app. Try again, or reload.
            </p>
            <button type="button" onClick={() => reset()}
              style={{ background: '#ff5c3d', color: '#fff', border: 'none',
                borderRadius: 10, padding: '11px 22px', fontWeight: 700,
                cursor: 'pointer', marginRight: 10 }}>
              Try Again
            </button>
            <button type="button" onClick={() => window.location.reload()}
              style={{ background: 'transparent', color: '#f5f5f3',
                border: '1px solid #33333c', borderRadius: 10,
                padding: '11px 22px', fontWeight: 700, cursor: 'pointer' }}>
              Reload
            </button>
            {error?.digest ? (
              <p style={{ color: '#5c5c66', fontSize: 11.5,
                fontFamily: 'monospace' }}>ref: {error.digest}</p>
            ) : null}
          </div>
        </div>
      </body>
    </html>
  );
}
