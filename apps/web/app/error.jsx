'use client';
// Public-site error boundary: a render/runtime crash shows this
// honest screen (with Retry + Reload) instead of Next's blank
// "This page could not load". A chunk-load error almost always
// means the tab is holding JS from before a deploy — reload ONCE
// automatically (sessionStorage guard, never a reload loop).
import { useEffect } from 'react';

const CHUNK_RE = /ChunkLoadError|Loading chunk|Failed to load chunk|error loading dynamically imported module|Importing a module script failed/i;
const GUARD_KEY = 'sx-web-chunk-reload';

export default function WebError({ error, reset }) {
  const isChunk = CHUNK_RE.test(
    `${error?.name || ''} ${error?.message || ''}`);

  useEffect(() => {
    console.error('[web] page error:', error);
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
      justifyContent: 'center', background: '#101013', color: '#f5f5f3',
      fontFamily: 'var(--font-manrope), Manrope, var(--font-hind), "Hind Siliguri", sans-serif', padding: 24,
    }}>
      <div style={{
        maxWidth: 460, width: '100%', background: '#18181d',
        border: '1px solid #222228', borderRadius: 16, padding: 28,
        textAlign: 'center',
      }}>
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 10 }}>
          এই পেজটা লোড হতে সমস্যা হয়েছে
        </div>
        <p style={{ color: '#b8b8c0', fontSize: 14.5, lineHeight: 1.6,
          margin: '0 0 6px' }}>
          {isChunk
            ? 'নতুন version এসেছে, এই tab-এ পুরনো ফাইল রয়ে গেছে। Reload করলেই ঠিক হয়ে যাবে।'
            : 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন, না হলে Reload করুন।'}
        </p>
        <p style={{ color: '#8a8a94', fontSize: 13, lineHeight: 1.6,
          margin: '0 0 20px' }}>
          {isChunk
            ? 'A new version was deployed and this tab still holds old files. Reloading fixes it.'
            : 'Something went wrong loading this page. Try again, or reload.'}
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center',
          flexWrap: 'wrap' }}>
          <button type="button" onClick={() => reset()} style={{
            background: '#ff5c3d', color: '#fff', border: 'none',
            borderRadius: 10, padding: '11px 22px', fontSize: 14.5,
            fontWeight: 700, cursor: 'pointer',
          }}>
            আবার চেষ্টা করুন (Retry)
          </button>
          <button type="button"
            onClick={() => window.location.reload()} style={{
              background: 'transparent', color: '#f5f5f3',
              border: '1px solid #33333c', borderRadius: 10,
              padding: '11px 22px', fontSize: 14.5, fontWeight: 700,
              cursor: 'pointer',
            }}>
            Reload
          </button>
        </div>
        {error?.digest ? (
          <p style={{ color: '#5c5c66', fontSize: 11.5, marginTop: 18,
            fontFamily: 'monospace' }}>
            ref: {error.digest}
          </p>
        ) : null}
      </div>
    </div>
  );
}
