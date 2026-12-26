'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { I, Badge, Empty, Skeleton, LoadError } from '@/components/ui';
import { cachedDashboard, loadDashboard, setCachedDashboard } from '@/components/shell/authCache';
import { visibleAlerts } from '@/lib/utils/alerts';
import { apiGet } from '@/lib/api';
import { relTimeAgo } from '@/lib/utils/format';

// Dashboard = ONLY total / pending / failed / alerts / Recent
// Activity (latest 8) / Today Tasks (preview-2, owner
// 2026-12-26). Today Tasks is derived from the same real
// attention counts — never a sample list. Online-now, plays,
// catalog breakdown and storage/worker stay off this page.
export default function Page() {
  const router = useRouter();
  const [d, setD] = useState(() => cachedDashboard() || undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    // The shell already fetched /admin/dashboard once for nav
    // counts + bell — share that response instead of fetching
    // again. A light presence poll (30s, visible tab only)
    // keeps total / pending / failed / alerts current; the
    // full payload (recent activity) is not refetched.
    let live = true;
    let lastAt = 0;
    const apply = x => { if (!live) return; if (x) { lastAt = Date.now(); setD(x); setCachedDashboard(x); setLoadFailed(false); } else if (!cachedDashboard()) setLoadFailed(true); };
    loadDashboard(apiGet).then(apply);
    const load = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      apiGet('/admin/presence').then(p => {
        if (!live || !p) return;
        lastAt = Date.now();
        setD(prev => {
          if (!prev) return prev;
          const c = p.counts || {};
          const ac = p.alert_counts || {};
          const next = { ...prev,
            counts: { ...(prev.counts || {}), ...c,
              requests: ac.requests ?? c.requests ?? prev.counts?.requests,
              apiKeys: ac.token ?? c.apiKeys ?? prev.counts?.apiKeys },
            catalog: { ...(prev.catalog || {}),
              ...(c.total != null ? { total: c.total, movies: c.movies,
                series: c.series, animation: c.animation,
                ready: c.ready, upcoming: c.upcoming } : {}) },
            alerts: Array.isArray(p.alerts) ? p.alerts : prev.alerts,
            alert_counts: { ...(prev.alert_counts || {}), ...ac },
            stats: { ...(prev.stats || {}),
              totalTitles: c.total ?? prev.stats?.totalTitles,
              total_titles: c.total ?? prev.stats?.total_titles,
              pending: p.pending ?? prev.stats?.pending,
              pending_total: p.pending ?? prev.stats?.pending_total },
            needs_attention: { ...(prev.needs_attention || {}),
              broken_source: c.broken ?? p.brokenSource ?? prev.needs_attention?.broken_source,
              draft_processing: c.draft_processing ?? prev.needs_attention?.draft_processing,
              processing_failed: c.processing_failed ?? prev.needs_attention?.processing_failed,
              requests: ac.requests ?? prev.needs_attention?.requests
                ?? prev.needs_attention?.user_requests,
              no_source: c.no_source ?? prev.needs_attention?.no_source,
              ...(p.pending != null ? { pending_total: p.pending } : {}) },
            attention: { ...(prev.attention || {}),
              broken: c.broken ?? p.brokenSource ?? p.broken_source ?? prev.attention?.broken,
              processing: c.draft_processing ?? prev.attention?.processing,
              requests: ac.requests ?? prev.attention?.requests,
              noSource: c.no_source ?? prev.attention?.noSource,
              failed: c.processing_failed ?? prev.attention?.failed } };
          setCachedDashboard(next);
          return next;
        });
      });
    };
    const id = setInterval(load, 30000);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastAt > 30000) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  const s = (d && d.stats) || {};
  // ONE field per number (same truth as Library counts):
  // total = catalog Movies+Series+Animation (all non-trash),
  // pending = the API pending_total (broken + draft/processing
  // incl. failed + requests + no-source), failed = processing
  // failed only, alerts = the bell alert_counts sum.
  const attRaw = (d && d.attention) || {};
  const needs = (d && d.needs_attention) || {};
  const att = {
    broken: attRaw.broken ?? needs.broken_source,
    processing: attRaw.processing ?? needs.draft_processing,
    requests: attRaw.requests ?? needs.requests ?? needs.user_requests,
    noSource: attRaw.noSource ?? needs.no_source,
    failed: attRaw.failed ?? needs.processing_failed
      ?? (d && d.counts ? d.counts.processing_failed : null),
  };
  const catalog = (d && d.catalog) || {};
  const catalogTotal = [catalog.movies, catalog.series, catalog.animation]
    .every(v => v != null)
    ? catalog.movies + catalog.series + catalog.animation : null;
  const totalTitles = catalogTotal
    ?? (d && d.counts ? d.counts.total : null) ?? s.totalTitles;
  const readyTitles = catalog.ready ?? s.readyTitles;
  const attVals = [att.broken, att.processing, att.requests, att.noSource];
  const pendingKnown = attVals.some(v => v != null)
    || needs.pending_total != null || s.pending_total != null;
  const pending = needs.pending_total ?? s.pending_total ?? s.pending
    ?? attVals.reduce((sum, v) => sum + (Number(v) || 0), 0);
  const alertCounts = (d && d.alert_counts) || {};
  const alertVals = [alertCounts.token, alertCounts.broken_source,
    alertCounts.processing_failed, alertCounts.requests]
    .filter(v => v != null);
  const alertTotal = alertVals.length
    ? alertVals.reduce((sum, v) => sum + (Number(v) || 0), 0)
    : [att.broken, att.failed, att.requests]
      .some(v => v != null)
      ? [att.broken, att.failed, att.requests]
        .reduce((sum, v) => sum + (Number(v) || 0), 0) : null;
  // Alert rows: the API alert list (same as the bell), falling
  // back to the attention counts when a payload carries no list.
  const apiAlerts = visibleAlerts(d && d.alerts);
  const alertRows = apiAlerts.length ? apiAlerts.map(a => ({
    label: a.title || a.label || 'Alert',
    count: a.count ?? null, href: a.href || '/library',
  })) : [
    ['Broken source', att.broken, '/library/broken'],
    ['Processing failed', att.failed, '/library/failed'],
    ['Pending requests', att.requests, '/requests'],
    ['API token needs attention', alertCounts.token, '/api-keys'],
  ].filter(([, n]) => n > 0)
    .map(([label, count, href]) => ({ label, count, href }));
  // Dedupe activity in the UI as a second line of defence (the
  // API also dedupes): same text at the same time is one event.
  const feed = (() => {
    const seen = new Set(); const out = [];
    for (const f of visibleAlerts(d && d.activity)) {
      const at = f.at || f.time || '';
      const key = f.id != null ? `id:${f.id}`
        : `${String(f.title || f.text || f.label || '').trim().toLowerCase()}|${String(at).slice(0, 19)}`;
      if (seen.has(key)) continue;
      seen.add(key); out.push(f);
      if (out.length >= 8) break;
    }
    return out;
  })();
  const num = v => (d === undefined || d === null || v == null ? '—' : v);
  // Today Tasks: the API today_tasks pipeline (same counts as
  // the cards, incl. episode-due); derived fallback only when a
  // payload carries no task list.
  const apiTasks = (d && (d.today_tasks || d.tasks)) || null;
  const todayTasks = (Array.isArray(apiTasks) ? apiTasks : [
    ['Fix broken sources', att.broken, '/library/broken'],
    ['Retry failed processing', att.failed, '/library/failed'],
    ['Review pending requests', att.requests, '/requests'],
    ['Add missing watch sources', att.noSource, '/library/draft'],
  ].filter(([, n]) => n > 0)
    .map(([text, badge, href]) => ({ text, badge, href })))
    .map(t => ({ text: t.text || t.label || 'Task',
      badge: t.badge ?? t.count ?? null, href: t.href || '/library' }));

  return (
    <AdminShell active="dashboard" title="Dashboard"
      headRight={<Link className="btn primary" href="/add-content">{I.plus}Add Content</Link>}>
      {loadFailed && d === undefined ? (
        <div className="card mb"><LoadError error="Dashboard data could not be loaded — API unreachable or session expired"
          what="the dashboard" onRetry={() => { setLoadFailed(false); loadDashboard(apiGet).then(x => { if (x) { setD(x); setCachedDashboard(x); } else setLoadFailed(true); }); }} /></div>
      ) : null}

      <div className="grid g4">
        {[
          ['Total titles', totalTitles, I.film, 'var(--blue)', '/library/all',
            readyTitles != null ? `${readyTitles} Ready` : 'Movies + Series + Animation'],
          ['Pending', pendingKnown ? pending : null, I.activity, 'var(--amber-text)', '/library/draft',
            'Needs attention'],
          ['Failed', att.failed, I.alert, 'var(--red)', '/library/failed',
            'Needs Retry'],
          ['Alerts', alertTotal, I.bell || I.alert, 'var(--violet)', null,
            'Open alerts below'],
        ].map(([label, n, icon, color, href, sub]) => (
          <button type="button" key={label} className="attn" style={{ '--c': color }}
            onClick={() => { if (href) router.push(href); }}>
            <span className="ico">{icon}</span>
            <span><b>{num(n)}</b>
              <span className="t" style={{ display: 'block' }}>{label}</span>
              <span className="t" style={{ display: 'block', fontWeight: 500 }}>{sub}</span></span>
            {href ? I.chevR : null}
          </button>
        ))}
      </div>

      <div className="grid g21 mt">
        <div className="card">
          <div className="chead"><div><h3>Recent activity</h3></div>
            <span className="sp livepill"><span className={d ? 'dot green' : 'dot grey'} />{d ? 'LIVE' : 'Checking'}</span></div>
          <div className="feed">
          {d === undefined ? <Skeleton variant="list" rows={8} label="Loading activity…" />
            : feed.length === 0 ? <Empty text="No activity yet" /> : feed.map((f, i) => (
            <div className="fitem" key={f.id ?? i} style={{ '--c': f.color || 'var(--blue)' }}>
              <span className="ico">{I.activity}</span>
              <span style={{ minWidth: 0 }}>{f.title ? <b>{f.title} </b> : null}{f.text || f.label || ''}</span>
              <time>{relTimeAgo(f.at || f.time)}</time>
            </div>
          ))}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 14, alignContent: 'start', minWidth: 0 }}>
        <div className="card">
          <div className="chead"><div><h3>Today Tasks</h3></div>
            {todayTasks.length ? <Badge tone="amber">{todayTasks.length}</Badge> : null}</div>
          {d === undefined ? <Skeleton variant="list" rows={3} label="Loading tasks…" />
            : todayTasks.length === 0 ? <Empty text="Nothing pending today" />
            : todayTasks.map((t, i) => (
              <button type="button" key={`${t.text}-${i}`} className="sres"
                onClick={() => router.push(t.href)}>
                <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 13.5 }}>{t.text}</b></span>
                {t.badge != null ? <Badge tone="amber">{t.badge}</Badge> : null}
                {I.chevR}
              </button>
            ))}
        </div>
        <div className="card">
          <div className="chead"><div><h3>Alerts</h3></div>
            {alertTotal > 0 ? <Badge tone="amber">{alertTotal}</Badge> : null}</div>
          {d === undefined ? <Skeleton variant="list" rows={3} label="Loading alerts…" />
            : alertRows.length === 0 ? <Empty text="No alerts — everything is fine" />
            : alertRows.map((a, i) => (
              <button type="button" key={`${a.label}-${i}`} className="sres"
                onClick={() => router.push(a.href)}>
                <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 13.5 }}>{a.label}</b></span>
                {a.count != null ? <Badge tone="amber">{a.count}</Badge> : null}
                {I.chevR}
              </button>
            ))}
        </div>
        </div>
      </div>
    </AdminShell>
  );
}
