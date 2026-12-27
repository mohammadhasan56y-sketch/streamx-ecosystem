// Shared SEO metadata builders. Values are the exact strings the pages
// shipped with before the refactor; only the construction is shared.
export const rootMetadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://mystreamx.site'),
  title: {
    default: 'STREAMX — Watch Movies, Series & Animation',
    template: '%s · STREAMX',
  },
  description: 'Movies, series, Bangla natok and animation in HD. Made for Bangladesh, Watch Everywhere.',
  keywords: ['STREAMX', 'StreamX', 'movies', 'series', 'Bangla natok', 'animation', 'Bangla dub', 'Hindi dub', 'watch online Bangladesh'],
  alternates: { canonical: '/' },
  category: 'entertainment',
  referrer: 'strict-origin-when-cross-origin',
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: {
    type: 'website',
    siteName: 'STREAMX',
    url: '/',
    title: 'STREAMX — Watch Movies, Series & Animation',
    description: 'Movies, series, Bangla natok and animation in HD. Made for Bangladesh, Watch Everywhere.',
    locale: 'en_US',
    images: [{ url: '/icons/icon-512.png', width: 512, height: 512, alt: 'STREAMX' }],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['/icons/icon-512.png'],
    title: 'STREAMX — Watch Movies, Series & Animation',
    description: 'Movies, series, Bangla natok and animation in HD. Made for Bangladesh, Watch Everywhere.',
  },
  robots: {
    index: true, follow: true,
    googleBot: {
      index: true, follow: true,
      'max-image-preview': 'large', 'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  /* PWA / home-screen (owner v1.0.15): manifest + brand icons so
     Add to Home Screen installs STREAMX with the S-mark logo,
     standalone, dark theme. */
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'STREAMX',
    statusBarStyle: 'black-translucent',
    /* iOS launch (splash) images: S-mark centred on the theme
       background, one per iPhone/iPad portrait size, so opening the
       home-screen app shows the brand screen, not a blank page.
       Generated from icons/icon-maskable-512.png into public/splash. */
    startupImage: [
      { url: '/splash/apple-splash-1320x2868.png', media: '(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1206x2622.png', media: '(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1290x2796.png', media: '(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1179x2556.png', media: '(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1284x2778.png', media: '(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1170x2532.png', media: '(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1125x2436.png', media: '(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1242x2688.png', media: '(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
      { url: '/splash/apple-splash-828x1792.png', media: '(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
      { url: '/splash/apple-splash-750x1334.png', media: '(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
      { url: '/splash/apple-splash-2048x2732.png', media: '(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1668x2388.png', media: '(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
      { url: '/splash/apple-splash-1536x2048.png', media: '(device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
    ],
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { url: '/brand/streamx-favicon.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/icons/icon-192.png',
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  other: {
    'color-scheme': 'dark',
    'mobile-web-app-capable': 'yes',
    /* Next's appleWebApp.capable emits only the unprefixed
       mobile-web-app-capable; iOS Safari home-screen standalone
       still keys off the apple- prefixed tag, so emit it explicitly
       (v1.0.20: installed icon opened like a browser without it). */
    'apple-mobile-web-app-capable': 'yes',
  },
};

export const rootViewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#070d24',
};

// One public page's metadata: title/description/canonical +
// matching OG/Twitter (absolute URLs resolve via metadataBase).
export function pageMetadata({ title, description, path, openGraph = true }) {
  return {
    title,
    description,
    alternates: { canonical: path },
    ...(openGraph
      ? {
          openGraph: {
            type: 'website', siteName: 'STREAMX', locale: 'en_US',
            url: path, title: `${title} · STREAMX`, description,
            images: [{ url: '/icons/icon-512.png', width: 512, height: 512, alt: 'STREAMX' }],
          },
          twitter: {
            card: 'summary_large_image', images: ['/icons/icon-512.png'],
            title: `${title} · STREAMX`, description,
          },
        }
      : {}),
  };
}

/* Site-wide structured data (WebSite + Organization) so Google,
   Bing, Brave and AI answer engines read STREAMX as one entity
   with a working site search. Real values only. */
export function siteJsonLd() {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://mystreamx.site')
    .replace(/\/$/, '');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${base}/#website`,
        url: `${base}/`,
        name: 'STREAMX',
        alternateName: 'StreamX',
        description: 'Movies, series, Bangla natok and animation in HD. Made for Bangladesh, Watch Everywhere.',
        inLanguage: ['en', 'bn'],
        publisher: { '@id': `${base}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: `${base}/search?q={search_term_string}`,
          },
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'Organization',
        '@id': `${base}/#organization`,
        url: `${base}/`,
        name: 'STREAMX',
        alternateName: 'StreamX',
        slogan: 'Made for Bangladesh, Watch Everywhere',
        sameAs: ['https://t.me/MyStreamX02'],
      },
    ],
  };
}
