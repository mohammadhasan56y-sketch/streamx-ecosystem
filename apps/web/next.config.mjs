/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  /* Valid CORP value only (owner console: "Cross-Origin-Resource-
     Policy header value invalid" blocks the resource). Our pages/
     assets may be embedded cross-origin (share previews, PWA);
     the invalid value came from an artwork host, so artwork is
     also loaded no-referrer and never CORS-sampled off TMDB. */
  { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(self)' },
];
export default {
  poweredByHeader: false,
  compress: true,
  reactStrictMode: true,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // v1.0.48 CSS-not-loading fix: prerendered HTML sat in the
      // Vercel CDN for ~20h (Age header) referencing CSS chunks from
      // an old deploy; after a new deploy those chunks can 404 and
      // the page renders unstyled. HTML must always revalidate so
      // it references the current deploy's chunks. Static chunks
      // keep their immutable cache (excluded below).
      { source: '/((?!_next/static|icons|splash|manifest.webmanifest|sw.js).*)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'CDN-Cache-Control', value: 'no-store' },
        ] },
      // Service worker + manifest must never sit in a long cache:
      // a stale worker would pin an old shell after a deploy.
      { source: '/sw.js', headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Service-Worker-Allowed', value: '/' },
      ] },
      // Brand icons/splash are versioned by deploy; long cache is
      // safe and keeps repeat visits off the network.
      { source: '/icons/:path*', headers: [
        { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
      ] },
      { source: '/splash/:path*', headers: [
        { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
      ] },
      { source: '/manifest.webmanifest', headers: [
        { key: 'Cache-Control', value: 'public, max-age=3600' },
      ] },
    ];
  },
};
