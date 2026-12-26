'use client';
import { useEffect, useState } from 'react';
import { THEME_KEY, applyTheme, currentTheme } from './theme';

// White/black theme switch (topbar + login). The saved theme is
// already on <html data-theme> before paint (layout init script);
// this button only flips it and saves the choice to localStorage.
// Icon/label name the theme you switch TO: sun + "White" while
// black is active, moon + "Black" while white is active.
const SUN = (
  <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5 5l1.6 1.6M17.4 17.4 19 19M19 5l-1.6 1.6M6.6 17.4 5 19" />
  </svg>
);
const MOON = (
  <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />
  </svg>
);

export function ThemeToggle() {
  // SSR/first render assumes the black default; the effect syncs
  // to the pre-paint script's value without a hydration mismatch.
  const [theme, setTheme] = useState('black');

  useEffect(() => {
    setTheme(currentTheme());
    // Another admin tab flipped the theme: follow it here too.
    const onStorage = e => {
      if (e.key !== THEME_KEY) return;
      setTheme(applyTheme(e.newValue === 'white' ? 'white' : 'black', false));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const next = theme === 'white' ? 'black' : 'white';
  return (
    <button type="button" className="iconbtn themetoggle"
      aria-pressed={theme === 'white'}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => setTheme(applyTheme(next))}>
      {theme === 'white' ? MOON : SUN}
      <span className="themelabel">{next === 'white' ? 'White' : 'Black'}</span>
    </button>
  );
}
