'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { apiGet, apiSend } from '@/lib/api';
import { I, ToastHost } from '@/components/ui';
import { NAV } from './nav';
import { useDhakaClock } from './useDhakaClock';
import { SearchPopup } from './SearchPopup';
import { ThemeToggle } from './ThemeToggle';
import { AlertsModal } from './AlertsModal';
import { visibleAlerts } from '@/lib/utils/alerts';
import { cachedAuth, rememberAuth, forgetAuth, authVerified,
  cachedDashboard, loadDashboard, clearDashboardCache } from './authCache';

// Admin frame for every section: sidebar nav, topbar (search, LIVE Dhaka
// clock, alerts bell), page head. Section pages render inside `children`.
function DhakaClock() {
  const clock = useDhakaClock();
  return <span className="mono">{clock}</span>;
}

// `wide` may still be passed by older callers — it is ignored:
// every page renders wide now (see the <main> below).
export default function AdminShell({ active, title, headRight, hideHead, children }) {
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [dash, setDash] = useState(() => cachedDashboard());
  // Auth gate with cache: a confirmed session (module/sessionStorage)
  // renders immediately — no "Checking sign-in…" flash on page clicks.
  // First mount of a page-load still re-verifies with the server in the
  // background; unauthenticated or first-run visitors go to /login.
  const cached = cachedAuth();
  const [auth, setAuth] = useState(cached ? 'ok' : 'checking'); // checking|ok|offline
  const [adminName, setAdminName] = useState(cached?.username || 'Owner');

  useEffect(() => {
    if (authVerified()) return; // already confirmed this page-load
    let alive = true;
    apiSend('/auth/status', 'GET').then(r => {
      if (!alive) return;
      if (!r.ok || !r.data || r.data.connected === false) {
        if (!cachedAuth()) setAuth('offline');
        return;
      }
      if (!r.data.authenticated) {
        forgetAuth(); clearDashboardCache();
        router.replace('/login'); return;
      }
      const name = r.data.admin?.username || 'Owner';
      rememberAuth(name); setAdminName(name); setAuth('ok');
    });
    return () => { alive = false; };
  }, [router]);

  useEffect(() => {
    if (auth === 'ok' && !dash) loadDashboard(apiGet).then(d => { if (d) setDash(d); });
  }, [auth, dash]);

  // Sidebar badges must not lag a mutation: any successful save
  // (saveTo / Publish) fires sx-dashboard-stale and the counts
  // refetch immediately. Navigating sections also revalidates
  // counts older than the shared 2-minute cache.
  useEffect(() => {
    if (auth !== 'ok') return;
    const refresh = force => loadDashboard(apiGet, force)
      .then(d => { if (d) setDash(d); });
    const onStale = () => refresh(true);
    window.addEventListener('sx-dashboard-stale', onStale);
    // Dashboard page poll merged fresh counts into the shared
    // cache: bell + sidebar badges take them at once, not on the
    // next 60s tick.
    const onUpdated = () => { const d = cachedDashboard(); if (d) setDash(d); };
    window.addEventListener('sx-dashboard-updated', onUpdated);
    refresh(false);
    // Realtime sidebar badges (Requests / Library …):
    // one light dashboard refresh a minute while the tab is
    // visible, plus on return to the tab (throttled) — a new
    // request shows in the badge without a page reload. Hidden
    // tab = no requests (egress).
    let lastRefresh = Date.now();
    const tick = () => {
      if (document.hidden || Date.now() - lastRefresh < 30000) return;
      lastRefresh = Date.now();
      refresh(true);
    };
    const id = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.removeEventListener('sx-dashboard-stale', onStale);
      window.removeEventListener('sx-dashboard-updated', onUpdated);
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [auth, active]);

  useEffect(() => {
    document.title = title ? `${title} · STREAMX Admin` : 'STREAMX Admin';
  }, [title]);

  const logout = async () => {
    forgetAuth(); clearDashboardCache();
    await apiSend('/auth/logout', 'POST', {});
    router.replace('/login');
  };
  // Drawer open = page behind it does not scroll (mobile).
  useEffect(() => {
    if (!drawer) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [drawer]);

  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); setSearchOpen(true);
      }
      if (e.key === 'Escape') setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (auth !== 'ok') {
    return (
      <main className="bscreen" style={{ minHeight: '100dvh' }}>
        <div className="lcard" style={{ textAlign: 'center' }}>
          <div className="brand" style={{ justifyContent: 'center', padding: '0 0 8px' }}>
            <span className="wordmark" style={{ fontSize: 24 }}>STREAM<i>X</i></span></div>
          <h2>STREAMX Admin</h2>
          <div className="lsub">{auth === 'offline'
            ? 'Database/API not connected yet — check the API deployment, then reload.'
            : 'Checking sign-in…'}</div>
          {auth === 'checking' ? <span className="spin" /> : null}
        </div>
      </main>
    );
  }

  const counts = (dash && dash.counts) || {};
  // Bell: only alerts for sections that still exist — a stale
  // API payload must never badge/link a removed section.
  const alerts = visibleAlerts(dash && dash.alerts);

  return (
    <div className="shell">
      <a className="skip-link" href="#admin-main">Skip to content</a>
      <div className={`scrim${drawer ? ' on' : ''}`} aria-hidden="true" onClick={() => setDrawer(false)} />
      <aside className={`side${drawer ? ' on' : ''}`}>
        <div className="brand"><div><span className="wordmark">STREAM<i>X</i></span><span>Admin Panel</span></div></div>
        <div className="livepill" style={{ justifyContent: 'center' }}><span className={dash ? 'dot green' : 'dot grey'} /><span>{dash ? 'Realtime' : 'Connecting…'}</span></div>
        <nav id="nav" aria-label="Admin">
          {NAV.map(([group, items]) => (
            <div key={group} className="navgroup">
              <div>{group}</div>
              {items.map(([id, label, href, icon, countKey, tone]) => (
                <Link key={id} href={href} className={`nav${active === id ? ' on' : ''}`}
                  aria-current={active === id ? 'page' : undefined}
                  onClick={() => setDrawer(false)}>
                  {icon}{label}
                  {countKey && counts[countKey] > 0 ? <span className={`n ${tone || ''}`}>{counts[countKey]}</span> : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidefoot">
          <div className="sidefoot-row">
            <div className="avatar">{adminName.charAt(0).toUpperCase()}</div>
            <div className="sidefoot-who"><b>{adminName}</b>
              <span className="faint">admin.mystreamx.site</span></div>
            <button type="button" className="btn ghost sm logout-btn" onClick={logout}>Log out</button>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button type="button" className="iconbtn burger" aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>{I.burger}</button>
          <button type="button" className="iconbtn wide topsearch" aria-label="Search titles" title="Search (Ctrl + K)" onClick={() => setSearchOpen(true)}>
            {I.search}<span className="topsearch-ph">Title or SX ID…</span><span className="kbdhint">Ctrl K</span>
          </button>
          <span className="spacer" />
          <span className="livepill clockpill" title="Dhaka time"><span className={dash ? 'dot green' : 'dot grey'} /><span className="lt">{dash ? 'LIVE' : '…'}</span><DhakaClock /></span>
          <ThemeToggle />
          <button type="button" className="iconbtn" aria-label={alerts.length ? `Admin alerts, ${alerts.length} new` : 'Admin alerts'} title="Admin alerts" onClick={() => setBellOpen(true)}>
            {I.bell}
            {alerts.length > 0 ? <span className="n">{alerts.length}</span> : null}
          </button>
          <div className="avatar" aria-hidden="true">{adminName.charAt(0).toUpperCase()}</div>
        </header>
        {/* Owner (v1.0.25): EVERY admin page is full-cover wide —
            Dashboard, Add Content, Rows, all of them.
            No 1320px cap / side gaps anywhere; the
            `wide` prop stays accepted for existing callers but no
            longer changes anything. The .content-wide rules (incl.
            mobile safe-area padding) live at the end of globals.css. */}
        <main className="content content-wide" id="admin-main">
          {/* hideHead: the page brings its own head (Add Content's
              phase stepper) — no duplicate page heading above it.
              `title` still sets the browser tab title. */}
          {hideHead ? null : (
            <div className="phead"><div><h1>{title}</h1></div>
              {headRight ? <div className="sp">{headRight}</div> : null}</div>
          )}
          {children}
        </main>
      </div>
      <ToastHost />
      {searchOpen ? <SearchPopup onClose={() => setSearchOpen(false)} router={router} /> : null}
      {bellOpen ? <AlertsModal alerts={alerts} onClose={() => setBellOpen(false)} router={router} /> : null}
    </div>
  );
}
