/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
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
    ];
  },
};
