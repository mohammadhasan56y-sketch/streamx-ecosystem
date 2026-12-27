import './preview.css';
import './globals.css';
import { Archivo, Hind_Siliguri, Manrope } from 'next/font/google';
import { rootMetadata, rootViewport, siteJsonLd } from '@/lib/seo/metadata';
import Presence from '@/components/shell/Presence';

export const metadata = rootMetadata;

export const viewport = rootViewport;

/* Self-hosted fonts (next/font): same families/weights as the old
   Google Fonts stylesheet, but no render-blocking cross-origin CSS
   and no fonts.googleapis/gstatic round trips. Archivo + Manrope
   are variable fonts (one file per style covers every weight the
   design uses); Hind Siliguri is static, so its three weights are
   listed. display:swap + next/font's metric-matched fallback keep
   CLS near zero while a face loads. The CSS variables feed the
   existing font-family declarations in preview.css/globals.css
   (var(--font-archivo) etc. with the plain family name kept as
   fallback), so the locked design renders identically.
   Hind Siliguri is not preloaded: it only paints Bangla glyphs,
   and preloading 3 weights x 2 subsets would compete with the
   hero image for LCP bandwidth. */
const archivo = Archivo({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-archivo',
});
const manrope = Manrope({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-manrope',
});
const hindSiliguri = Hind_Siliguri({
  subsets: ['bengali', 'latin'],
  weight: ['400', '600', '700'],
  display: 'swap',
  preload: false,
  variable: '--font-hind',
});

/* Warm the two origins the first paint depends on: TMDB artwork
   (hero/card images) and the API (catalog fetch). The API origin
   comes from the same env the client uses; a same-origin or
   localhost API needs no preconnect. */
function apiOrigin() {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_API_URL || '');
    if (u.protocol !== 'https:') return null;
    return u.origin;
  } catch { return null; }
}

export default function RootLayout({ children }) {
  const api = apiOrigin();
  return (
    <html lang="en" suppressHydrationWarning
      className={`${archivo.variable} ${manrope.variable} ${hindSiliguri.variable}`}>
      <head>
        <link rel="preconnect" href="https://image.tmdb.org" />
        {api && <link rel="preconnect" href={api} crossOrigin="anonymous" />}
      </head>
      <body>
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(siteJsonLd()).replace(/</g, '\\u003c'),
          }} />
        {children}
        <Presence />
      </body>
    </html>
  );
}
