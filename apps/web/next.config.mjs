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
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Service worker + manifest must never sit in a long cache:
      // a stale worker would pin an old shell after a deploy.
      { source: '/sw.js', headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Service-Worker-Allowed', value: '/' },
      ] },
      { source: '/manifest.webmanifest', headers: [
        { key: 'Cache-Control', value: 'public, max-age=3600' },
      ] },
    ];
  },
};
