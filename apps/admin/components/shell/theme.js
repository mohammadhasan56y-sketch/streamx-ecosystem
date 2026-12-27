// Admin white/black theme. Black is the locked-preview default;
// white is an override layer (app/theme.css) keyed off
// <html data-theme="white">. The choice is saved in localStorage
// and re-applied before first paint by THEME_INIT_SCRIPT (injected
// in app/layout.jsx), so a saved white theme never flashes black
// on reload — and a first visit (nothing saved) is black.
export const THEME_KEY = 'streamx-admin-theme';

export const THEME_INIT_SCRIPT = `(function(){try{
var t=localStorage.getItem('${THEME_KEY}');
if(t!=='white'&&t!=='black')t='black';
var d=document.documentElement;
d.dataset.theme=t;
d.style.colorScheme=t==='white'?'light':'dark';
var m=document.querySelector('meta[name="theme-color"]');
if(m)m.setAttribute('content',t==='white'?'#ffffff':'#0b0b0d');
}catch(e){document.documentElement.dataset.theme='black';}})();`;

export function currentTheme() {
  if (typeof document === 'undefined') return 'black';
  return document.documentElement.dataset.theme === 'white'
    ? 'white' : 'black';
}

export function applyTheme(theme, save = true) {
  const t = theme === 'white' ? 'white' : 'black';
  const d = document.documentElement;
  d.dataset.theme = t;
  d.style.colorScheme = t === 'white' ? 'light' : 'dark';
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', t === 'white' ? '#ffffff' : '#0b0b0d');
  if (save) {
    try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode: theme still applies for this visit */ }
  }
  return t;
}
