'use client';
// Admin error boundary: a render/runtime crash shows this honest
// screen (with Retry + Reload) instead of Next's blank
// "This page could not load". A chunk-load error almost always
// means the tab is holding JS from before a deploy — reload ONCE
// automatically (sessionStorage guard, never a reload loop).
import { useEffect } from 'react';

const CHUNK_RE = /ChunkLoadError|Loading chunk|Failed to load chunk|error loading dynamically imported module|Importing a module script failed/i;
const GUARD_KEY = 'sx-admin-chunk-reload';

export default function AdminError({ error, reset }) {
  const isChunk = CHUNK_RE.test(
    `${error?.name || ''} ${error?.message || ''}`);

  useEffect(() => {
    // Surface the real error in the console for diagnosis; the
    // screen itself stays plain-language.
    console.error('[admin] page error:', error);
    if (!isChunk) return;
    try {
      if (sessionStorage.getItem(GUARD_KEY)) return; // already tried
      sessionStorage.setItem(GUARD_KEY, '1');
    } catch { /* storage blocked: fall through to manual buttons */ return; }
    window.location.reload();
  }, [error, isChunk]);

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', background: 'var(--bg,#101013)', color: 'var(--text,#f5f5f3)',
      fontFamily: 'var(--font-manrope), var(--font-hind), sans-serif', padding: 24,
    }}>
      <div style={{
        maxWidth: 460, width: '100%', background: 'var(--modal-bg,#18181d)',
        border: '1px solid var(--line2,#222228)', borderRadius: 16, padding: 28,
        textAlign: 'center',
      }}>
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 10 }}>
          This page failed to load
        </div>
        <p style={{ color: 'var(--muted,#b8b8c0)', fontSize: 14.5, lineHeight: 1.6,
          margin: '0 0 6px' }}>
          {isChunk
            ? 'A new version was deployed and this tab still holds old files. Reloading fixes it.'
            : 'Something went wrong loading this page. Your data is safe — try again, or reload.'}
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center',
          flexWrap: 'wrap' }}>
          <button type="button" onClick={() => reset()} style={{
            background: '#ff5c3d', color: '#fff', border: 'none',
            borderRadius: 10, padding: '11px 22px', fontSize: 14.5,
            fontWeight: 700, cursor: 'pointer',
          }}>
            Retry
          </button>
          <button type="button"
            onClick={() => window.location.reload()} style={{
              background: 'transparent', color: 'var(--text,#f5f5f3)',
              border: '1px solid var(--line2,#33333c)', borderRadius: 10,
              padding: '11px 22px', fontSize: 14.5, fontWeight: 700,
              cursor: 'pointer',
            }}>
            Reload
          </button>
        </div>
        {error?.digest ? (
          <p style={{ color: 'var(--faint,#5c5c66)', fontSize: 11.5, marginTop: 18,
            fontFamily: 'monospace' }}>
            ref: {error.digest}
          </p>
        ) : null}
      </div>
    </div>
  );
}
