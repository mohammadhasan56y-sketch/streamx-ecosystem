'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { apiGet, apiSend } from '@/lib/api';
import { toast } from '@/lib/utils/events';
import { lockScroll, unlockScroll } from '@/lib/utils/scroll-lock';
import { Icon, Logo } from '@/components/ui';
import NavSearch from './NavSearch';

/* Site shell (v1.0.26): no account at all — no Sign In/Register,
   no Account/My List/Premium/Coins, no bell, no profile avatar,
   no notifications/announcements. Header = logo, catalog nav,
   search, Request Title, Telegram. Footer stays short:
   Request Title / Help / Terms / Privacy / DMCA / Telegram. */
const NAV = [
  ['/', 'Home'], ['/movies', 'Movies'], ['/series', 'Series'],
  ['/animation', 'Animation'], ['/ott', 'OTT'],
];
/* Bottom nav carries every section (owner: no mobile 3-dot /
   hamburger menu — the bottom navigation is the menu). Search
   stays as the top-bar icon, so OTT takes the fifth pill and
   nothing the old menu held is lost: sections here, Request
   Title + Telegram in the top bar. */
const BOTTOM = [
  ['/', 'Home', 'home'], ['/movies', 'Movies', 'film'],
  ['/series', 'Series', 'tv'], ['/animation', 'Animation', 'spark'],
  ['/ott', 'OTT', 'ott'],
];

const REQ_TYPES = ['Movie', 'Series', 'Animation'];
/* Set once /public/request-search answers 404 (endpoint not live
   yet) so typing does not refetch a known-missing route. */
let requestSearchMissing = false;
const REQ_QUALITY = ['480p', '720p', '1080p', '4K'];

/* Request Title popup — opens DIRECTLY from the nav / footer /
   search-empty, no account needed (v1.0.26). Never via search or
   filter; the title never goes into the search box. */
function RequestPopup({ prefill, onClose }) {
  const [title, setTitle] = useState(prefill.title || '');
  const [type, setType] = useState(REQ_TYPES.includes(prefill.type) ? prefill.type : 'Movie');
  const [year, setYear] = useState('');
  const [quality, setQuality] = useState('1080p');
  const [opinion, setOpinion] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  /* TMDB pick: poster+banner preview, year/type filled from the
     pick so they reach the API exactly (owner v1.0.11).
     Suggestions come ONLY from GET /public/request-search (TMDB).
     Owner v1.0.15: request typing must never pollute search —
     the old fallback ran the typed title through /public/search,
     logging request titles as catalog searches / no-results.
     The requested title never goes into the search box (preview
     §14.2); no request-search endpoint = no suggestions, typing
     stays local to this popup. */
  const [picked, setPicked] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const suggestTimer = useRef(null);
  const suggestSeq = useRef(0);

  function pickSuggestion(item) {
    setPicked(item);
    setTitle(item.title);
    if (item.year) setYear(String(item.year));
    if (REQ_TYPES.includes(item.type)) setType(item.type);
    setSuggestions([]); setSuggestOpen(false); setError('');
  }
  function onTitleChange(value) {
    setTitle(value); setError('');
    if (picked && value.trim() !== picked.title) setPicked(null);
    clearTimeout(suggestTimer.current);
    const q = value.trim();
    if (q.length < 2) {
      suggestSeq.current += 1;
      setSuggestions([]); setSuggestOpen(false); return;
    }
    const seq = suggestSeq.current += 1;
    suggestTimer.current = setTimeout(async () => {
      const imgUrl = (v, size) => {
        if (!v || typeof v !== 'string') return null;
        if (/^https?:\/\//i.test(v)) return v.replace(/^http:/i, 'https:');
        if (v.startsWith('//')) return `https:${v}`;
        if (v.startsWith('/')) return `https://image.tmdb.org/t/p/${size}${v}`;
        return null;
      };
      const norm = (raw, source) => (Array.isArray(raw) ? raw : [])
        .map((x) => {
          if (!x || !(x.title || x.name)) return null;
          const yr = x.year || (x.release_date || x.first_air_date
            ? String(x.release_date || x.first_air_date).slice(0, 4) : null);
          const kind = String(x.media_type || x.type || '').toLowerCase();
          return {
            title: x.title || x.name,
            year: yr && /^\d{4}$/.test(String(yr)) ? Number(yr) : null,
            type: kind.includes('anim') ? 'Animation'
              : (kind === 'tv' || kind.includes('series')) ? 'Series' : 'Movie',
            poster: imgUrl(x.poster_url || x.posterUrl || x.poster
              || x.poster_path, 'w185'),
            banner: imgUrl(x.banner_url || x.backdrop_url || x.backdropUrl
              || x.banner || x.backdrop || x.backdrop_path, 'w780'),
            tmdbId: x.tmdb_id ?? x.tmdbId ?? null,
            inLibrary: source === 'catalog',
          };
        }).filter(Boolean).slice(0, 6);
      let items = [];
      if (!requestSearchMissing) {
        const tmdb = await apiGet(
          `/public/request-search?q=${encodeURIComponent(q)}`);
        if (tmdb) items = norm(tmdb.items || tmdb.results || tmdb.titles, 'tmdb');
        else requestSearchMissing = true;
      }
      if (suggestSeq.current !== seq) return; // stale keystroke
      setSuggestions(items);
      setSuggestOpen(items.length > 0);
    }, 300);
  }
  const titleRef = useRef(null);
  useEffect(() => {
    lockScroll();
    if (titleRef.current) {
      titleRef.current.focus();
      const v = titleRef.current.value;
      titleRef.current.setSelectionRange(v.length, v.length);
    }
    return () => unlockScroll();
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (busy) return; // double Enter/click = one request
    const t = title.trim();
    if (!t) { setError('Please enter the title you want us to add.'); titleRef.current?.focus(); return; }
    if (year && (!/^\d{4}$/.test(year) || +year < 1900 || +year > 2035)) {
      setError('Please enter a valid release year, for example 2025.'); return;
    }
    setError(''); setBusy(true);
    const r = await apiSend('/public/requests', 'POST', {
      title: t, type, year: year ? Number(year) : null, quality,
      opinion: opinion.trim() || null,
      /* Optional contact (email / Telegram / phone) so the team
         can reach the requester — there is no account to notify. */
      contact: contact.trim() || null,
      /* Picked artwork/identity travels with the request so admin
         sees exactly which title was meant (requests.tmdb_id /
         poster_url columns already exist; banner_url is sent for
         the API to store when its column lands). */
      tmdb_id: picked?.tmdbId ?? null,
      poster_url: picked?.poster || null,
      banner_url: picked?.banner || null,
    });
    setBusy(false);
    if (r.ok) {
      setDone({ title: t, type, year, quality, picked });
      toast(`Request sent for “${t}” — our team will review it.`);
    } else {
      setError(r.error || 'Could not send the request. Please try again.');
    }
  }

  return (
    <div className="overlay overlay-pop" id="overlay" role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card req-card" role="dialog" aria-modal="true" aria-label="Request Title">
        <button type="button" className="close-x" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        {done ? (
          <div className="req-success">
            <div className="ok" aria-hidden="true">✓</div>
            <h3>Request sent</h3>
            <p>“{done.title}” is with our team. Keep an eye on STREAMX and our Telegram channel — new titles are announced there.</p>
            {done.picked && (done.picked.poster || done.picked.banner) && (
              <div className="req-preview" style={{ textAlign: 'left' }}>
                {done.picked.banner && (
                  <img className="rp-banner" src={done.picked.banner} alt=""
                    referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                )}
                <div className="rp-row">
                  {done.picked.poster && (
                    <img className="rp-poster" src={done.picked.poster} alt=""
                      referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <b>{done.title}</b>
                    <div className="rp-sub">{[done.type, done.year].filter(Boolean).join(' · ')}</div>
                  </div>
                </div>
              </div>
            )}
            <div className="req-summary">
              <span className="chip">{done.type}</span>
              {done.year && <span className="chip">{done.year}</span>}
              <span className="chip hd">{done.quality}</span>
              <span className="chip soon">Pending</span>
            </div>
            <div className="req-actions">
              <button type="button" className="btn btn-ghost"
                onClick={() => { setDone(null); setTitle(''); setYear(''); setOpinion(''); setContact(''); setPicked(null); }}>
                Request Another Title
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>Done</button>
            </div>
          </div>
        ) : (
          <>
            <h3>Request Title</h3>
            <p>Missing something on STREAMX? Tell us what to add — our team reviews every request.</p>
            <form onSubmit={submit} noValidate>
              <div className="req-field req-suggest">
                <label htmlFor="reqTitle">Title</label>
                <input id="reqTitle" name="title" ref={titleRef} type="text" autoComplete="off" maxLength={200}
                  placeholder="Movie, series or animation name" value={title}
                  className={error && !title.trim() ? 'err' : ''}
                  aria-expanded={suggestOpen}
                  onFocus={() => { if (suggestions.length) setSuggestOpen(true); }}
                  onBlur={() => setTimeout(() => setSuggestOpen(false), 150)}
                  onChange={(e) => onTitleChange(e.target.value)} />
                {suggestOpen && suggestions.length > 0 && (
                  <div className="req-suggest-list" role="listbox" aria-label="Title suggestions">
                    {suggestions.map((item, i) => (
                      <button key={`${item.tmdbId || item.title}-${i}`} type="button"
                        className="req-suggest-item" role="option" aria-selected="false"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pickSuggestion(item)}>
                        {item.poster
                          ? <img src={item.poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                          : <span style={{ width: 38, height: 57, flex: 'none' }} aria-hidden="true" />}
                        <span className="rs-meta">
                          <b>{item.title}</b>
                          <span>{[item.type, item.year, item.inLibrary ? 'Already on STREAMX' : null].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {picked && (picked.poster || picked.banner) && (
                <div className="req-preview">
                  {picked.banner && (
                    <img className="rp-banner" src={picked.banner} alt=""
                      referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  )}
                  <div className="rp-row">
                    {picked.poster && (
                      <img className="rp-poster" src={picked.poster} alt={`${picked.title} poster`}
                        referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <b>{picked.title}</b>
                      <div className="rp-sub">
                        {[picked.type, picked.year].filter(Boolean).join(' · ')}
                        {picked.inLibrary ? ' · Already on STREAMX' : ''}
                      </div>
                    </div>
                    <button type="button" className="btn btn-ghost rp-clear"
                      style={{ padding: '8px 14px', fontSize: 13 }}
                      onClick={() => setPicked(null)}>
                      Change
                    </button>
                  </div>
                </div>
              )}
              <div className="req-field">
                <label id="reqTypeLabel">Type</label>
                <div className="req-chips" role="radiogroup" aria-labelledby="reqTypeLabel">
                  {REQ_TYPES.map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={type === t}
                      className={type === t ? 'on' : ''} onClick={() => setType(t)}>{t}</button>
                  ))}
                </div>
              </div>
              <div className="req-field">
                <label htmlFor="reqYear">Release year <i>(optional)</i></label>
                <input id="reqYear" name="year" type="number" inputMode="numeric" min="1900" max="2035"
                  placeholder="e.g. 2025" value={year}
                  onChange={(e) => { setYear(e.target.value); setError(''); }} />
              </div>
              <div className="req-field">
                <label id="reqQualityLabel">Quality you want</label>
                <div className="req-chips" role="radiogroup" aria-labelledby="reqQualityLabel">
                  {REQ_QUALITY.map((q) => (
                    <button key={q} type="button" role="radio" aria-checked={quality === q}
                      className={quality === q ? 'on' : ''} onClick={() => setQuality(q)}>{q}</button>
                  ))}
                </div>
              </div>
              <div className="req-field">
                <label htmlFor="reqOpinion">Your opinion <i>(optional)</i></label>
                <textarea id="reqOpinion" name="opinion" maxLength={1000} placeholder="Language, dub or subtitle you want — or anything else about this title"
                  value={opinion} onChange={(e) => setOpinion(e.target.value)} />
              </div>
              <div className="req-field">
                <label htmlFor="reqContact">Contact <i>(optional)</i></label>
                <input id="reqContact" name="contact" type="text" autoComplete="email" maxLength={200}
                  placeholder="Email, Telegram or phone — only if you want a reply"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)} />
              </div>
              {error && <p className="req-error show" role="alert">{error}</p>}
              <button type="submit" className="btn btn-brand" style={{ width: '100%' }} disabled={busy}>
                {busy ? 'Sending…' : 'Send Request'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}


/* Detail routes light their section in the nav (mobile PWA:
   the bottom bar must always show where you are). */
function navActive(pathname, href) {
  if (href === '/') return pathname === '/';
  if (pathname === href || pathname.startsWith(`${href}/`)) return true;
  if (href === '/movies') return pathname.startsWith('/movie/');
  return false;
}

export default function Shell({ children }) {
  const pathname = usePathname() || '/';
  const [scrolled, setScrolled] = useState(false);
  const [request, setRequest] = useState(null); // prefill object when open
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(null);

  /* Scroll restoration: changing page always lands at the TOP
     instantly, never down at the footer where the previous page
     was scrolled. Browser Back/Forward (popstate) keeps its
     restored place; detail popups never move the page behind
     them. Same-page nav tap scrolls to top too. */
  const prevPathRef = useRef(pathname);
  const popNavRef = useRef(false);
  useEffect(() => {
    const onPop = () => { popNavRef.current = true; };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const prev = prevPathRef.current;
    prevPathRef.current = pathname;
    const isTopPage = ['/', '/movies', '/series', '/animation',
      '/ott', '/search'].includes(pathname)
      || pathname.startsWith('/rows/');
    if (!isTopPage) return undefined;
    if (popNavRef.current) {
      popNavRef.current = false;
      return undefined;
    }
    if (prev === pathname) return undefined;
    const toTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    toTop();
    const raf = requestAnimationFrame(toTop);
    const timer = setTimeout(toTop, 60);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [pathname]);
  const navTap = (href) => () => {
    if (href === pathname) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  };

  /* Request Title opens directly for everyone — no sign-in gate. */
  const openRequest = useCallback((prefill = {}) => {
    setRequest(prefill);
  }, []);

  /* Transparent nav over hero; once scrolled, a soft scrim fades
     in behind the pills so cards never collide with the nav. */
  useEffect(() => {
    let raf = 0;
    let last = false;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = window.scrollY > 24;
        if (next !== last) { last = next; setScrolled(next); }
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);

  useEffect(() => {
    const onToast = (e) => {
      setToastMsg(e.detail);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToastMsg(''), 3200);
    };
    const onRequest = (e) => { openRequest(e.detail || {}); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setRequest(null); }
    };
    window.addEventListener('sx-toast', onToast);
    window.addEventListener('sx-request', onRequest);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('sx-toast', onToast);
      window.removeEventListener('sx-request', onRequest);
      window.removeEventListener('keydown', onKey);
    };
  }, [openRequest]);


  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <nav id="topNav" aria-label="Main" className={scrolled ? 'solid' : ''}>
        <Link href="/" className="logo-link" aria-label="STREAMX home"><Logo /></Link>
        <div className="nav-links">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href} onClick={navTap(href)}
              aria-current={navActive(pathname, href) ? 'page' : undefined}
              className={navActive(pathname, href) ? 'active' : ''}>{label}</Link>
          ))}
        </div>
        <div className="nav-right">
          <NavSearch />
          <Link href="/search" className="nav-icon nav-search-link" aria-label="Search"><Icon name="search" /></Link>
          <button type="button" className="nav-req" onClick={() => openRequest({})}
            aria-label="Request a title">
            <Icon name="inbox" /><span className="req-label">Request Title</span>
          </button>
          <a className="nav-icon tg" href="https://t.me/MyStreamX02" target="_blank" rel="noopener noreferrer"
            aria-label="STREAMX on Telegram"><Icon name="tg" /></a>
        </div>
      </nav>

      <main id="main-content">{children}</main>

      <footer className="site-footer">
        <div className="footer-shell">
          <div className="footer-simple">
            <div className="footer-brand">
              <Link href="/" className="logo-link" aria-label="STREAMX home"><Logo style={{ fontSize: 21 }} /></Link>
              <span className="footer-caption">© 2026 STREAMX — Made for Bangladesh, Watch Everywhere</span>
            </div>
            <nav className="footer-links" aria-label="Footer">
              <button type="button" onClick={() => openRequest({})}>Request Title</button>
              <Link href="/help">Help</Link>
              <Link href="/terms">Terms</Link>
              <Link href="/privacy">Privacy</Link>
              <Link href="/dmca">DMCA</Link>
              <a className="footer-tg" href="https://t.me/MyStreamX02" target="_blank" rel="noopener noreferrer">
                <Icon name="tg" size={18} /><span>Join Telegram</span>
              </a>
            </nav>
          </div>
        </div>
      </footer>

      <nav id="bottomNav" aria-label="Mobile">
        {BOTTOM.map(([href, label, icon]) => (
          <Link key={href} href={href} onClick={navTap(href)}
            aria-current={navActive(pathname, href) ? 'page' : undefined}
            className={navActive(pathname, href) ? 'active' : ''}>
            <Icon name={icon} />{label}
          </Link>
        ))}
      </nav>

      {request && <RequestPopup prefill={request} onClose={() => setRequest(null)} />}
      <div id="toast" className={toastMsg ? 'show' : ''} role="status" aria-live="polite">{toastMsg}</div>
    </>
  );
}
