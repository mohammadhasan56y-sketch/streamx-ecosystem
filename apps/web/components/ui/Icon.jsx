/* ---------- icons (stroke currentColor) ----------
   Explicit pixel sizes are part of the locked preview: its icon set is
   sized per icon (search 21, telegram 20, play/info 22, …), and an
   unsized <svg> falls back to the browser default box, which is what
   made nav/hero icons render double-size. Every icon therefore carries
   its preview size as width/height; callers may override with `size`
   (e.g. card hover play = playSm 15, episode ring = 15). */
const P = {
  play: 'M8 5v14l11-7z',
  chevD: 'M6 9l6 6 6-6',
  chevL: 'M15 5l-7 7 7 7',
  chevR: 'M9 5l7 7-7 7',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm4.5 10.5L21 21',
  bell: 'M18 16v-5a6 6 0 1 0-12 0v5l-2 3h16l-2-3zM10 21a2.2 2.2 0 0 0 4 0',
  x: 'M6 6l12 12M18 6L6 18',
  info: 'M12 11v6M12 7.5v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  download: 'M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14',
  share: 'M12 3v13m0-13L8 7m4-4l4 4M5 13v7h14v-7',
  back: 'M15 5l-7 7 7 7',
  home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z',
  film: 'M4 5h16v14H4zM4 9h16M4 15h16M8 5v14M16 5v14',
  tv: 'M3 7h18v12H3zM9 3l3 4 3-4',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 15l.9 2.6L22.5 18.5l-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  ott: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm6.5 4.5v5l4.5-2.5z',
  inbox: 'M3 13l3-8h12l3 8v6H3v-6zm0 0h6l1.5 2h3L15 13h6',
  tg: 'M21 4L3 11l6 2.5L11 20l3.5-4.5L19 19l2-15zM9 13.5L18 7',
  pause: 'M8 5v14M16 5v14',
  volume: 'M4 10v4h4l5 4V6l-5 4H4zm12.5-2a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14',
  mute: 'M4 10v4h4l5 4V6l-5 4H4zm13 1l5 5m0-5l-5 5',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  next: 'M6 5l8 7-8 7V5zm10 0v14',
};
/* Preview icon sizes (audit: play/info 22, search 21, tg 20,
   chevD 17, chevL/R 34, x 19, download 19, share 18, back 26,
   bottom-nav 22, Request Title inbox 19 in its pill). */
const SIZE = {
  play: 22, chevD: 17,
  chevL: 34, chevR: 34, search: 21, bell: 21, x: 19, info: 22,
  download: 19, share: 18, back: 26, home: 22, film: 22, tv: 22,
  spark: 22, inbox: 19, tg: 20, menu: 21, ott: 22,
};
export function Icon({ name, filled, size }) {
  const px = size || SIZE[name] || 20;
  return (
    <svg viewBox="0 0 24 24" width={px} height={px}
      style={{ flex: 'none', display: 'block' }}
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] || P.info} />
    </svg>
  );
}
