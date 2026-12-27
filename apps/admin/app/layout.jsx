import './preview.css';
import './globals.css';
import './theme.css';
import './prototype.css';
import { THEME_INIT_SCRIPT } from '@/components/shell/theme';
import { Archivo, Manrope, Hind_Siliguri, JetBrains_Mono }
  from 'next/font/google';

// Locked-preview design: preview.css is the verbatim <style> cascade from
// streamx-admin-panel-preview/index.html (all 20 blocks, original order).
// globals.css is only a small production supplement (see its header).
// Fonts: same four families/weights the preview loaded from Google
// Fonts, now self-hosted via next/font (no render-blocking Google
// stylesheet, no third-party request, display:swap, preloaded).
// globals.css maps the preview font stacks onto these variables.
// Only Manrope (body text) preloads; the other families load on
// first use via @font-face swap, so 11 font preloads do not
// compete with the page's own JS/CSS on first paint.
/* Archivo/Manrope/JetBrains are variable fonts: no weight list
   = one file per family covering every preview weight, instead
   of 4-5 static files (Manrope's all preloaded). Hind Siliguri
   is static, so its weights stay listed, unpreloaded. */
const archivo = Archivo({ subsets: ['latin'], preload: false,
  display: 'swap', variable: '--font-archivo' });
const manrope = Manrope({ subsets: ['latin'],
  display: 'swap', variable: '--font-manrope' });
const hind = Hind_Siliguri({ subsets: ['latin', 'bengali'],
  weight: ['400', '500', '600', '700'], preload: false,
  display: 'swap', variable: '--font-hind' });
const jetbrains = JetBrains_Mono({ subsets: ['latin'], preload: false,
  display: 'swap', variable: '--font-jetbrains' });

export const metadata = { title: 'STREAMX Admin', robots: { index: false, follow: false },
  icons: { icon: '/brand/streamx-favicon.svg', shortcut: '/brand/streamx-favicon.svg' },
  /* Home-screen admin on iPhone runs full-cover like the public
     site: standalone + black-translucent status bar, so the
     safe-area insets in globals.css are the real island /
     home-indicator insets, not 0. */
  appleWebApp: { capable: true, title: 'STREAMX Admin',
    statusBarStyle: 'black-translucent' },
  other: { 'apple-mobile-web-app-capable': 'yes',
    'mobile-web-app-capable': 'yes' } };

/* v1.0.20 responsive: without viewport-fit=cover the safe-area
   insets report 0 on iPhone, so topbar/sidebar/modals slid under
   the notch/status bar. themeColor matches the admin --bg. */
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0b0b0d',
};

export default function RootLayout({ children }) {
  return (
    /* data-theme="black" is the default (locked preview); the
       beforeInteractive script swaps in the saved white/black
       choice from localStorage before first paint, so there is
       no flash of the wrong theme. suppressHydrationWarning
       because that script legitimately changes <html> attributes
       before React hydrates. */
    <html lang="en" data-theme="black" suppressHydrationWarning className={
      `${archivo.variable} ${manrope.variable} ${hind.variable} ${jetbrains.variable}`}>
      <body>
        {/* Raw inline script (not next/script): it must run
            synchronously while the body is still parsing, before
            any admin content paints — next/script queues inline
            code for its async runtime, which can flash black. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
