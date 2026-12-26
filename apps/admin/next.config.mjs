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
      // Service worker + manifest must never sit in a long cache:
      // a stale worker would pin an old shell after a deploy.
    ];
  },
};
