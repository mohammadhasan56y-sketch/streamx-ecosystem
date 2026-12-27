'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { I, Badge, Empty, Skeleton, LoadError, RecordModal, useResource, saveTo } from '@/components/ui';
import { relTimeAgo, dhakaDate } from '@/lib/utils/format';
import './requests.css';

// Poster from whichever field the API sent; a bare TMDB path
// (/abc.jpg) becomes a real image URL. Broken/missing poster falls
// back to the film tile — never a broken-image icon.
const posterOf = r => {
  const v = r.poster || r.poster_url || r.posterUrl || r.image
    || r.fulfilled_poster_url || r.library_poster_url
    || r.fulfilled_title?.poster_url || '';
  if (!v) return '';
  return v.startsWith('/') && !v.startsWith('/brand')
    ? `https://image.tmdb.org/t/p/w200${v}` : v;
};
function RequestPoster({ r }) {
  const [broken, setBroken] = useState(false);
  const src = posterOf(r);
  return src && !broken
    ? <img className="thumb" src={src} alt="" width={40} height={57} loading="lazy" decoding="async"
        onError={() => setBroken(true)} />
    : <span className="thumb">{I.film}</span>;
}

export default function Page() {
  const router = useRouter();
  const { data, items, error, reload, setData } = useResource('requests');
  const [recordOpen, setRecordOpen] = useState(false);
  // Dismissed in this session: leaves the main list at once and
  // lands in the Record popup (merged with any API record rows).
  const [sessionRecord, setSessionRecord] = useState([]);
  const allRequests = items || [];
  // Main list = still-actionable only. Dismissed (and already
  // added) requests leave this list; they live in Record.
  const requests = allRequests.filter(r => {
    const st = String(r.status || '').toLowerCase();
    return st !== 'dismissed' && st !== 'fulfilled' && st !== 'in_library';
  });
  const recordRows = [
    ...sessionRecord,
    ...((data && (data.records || data.record || data.history)) || []),
    ...allRequests.filter(r => ['dismissed', 'fulfilled', 'in_library']
      .includes(String(r.status || '').toLowerCase())),
  ].filter((r, i, a) => a.findIndex(x =>
    String(x.entity_id || x.id) === String(r.entity_id || r.id)
    && String(x.status || '') === String(r.status || '')) === i);
  const misses = (data && (Array.isArray(data.searchMisses)
    ? data.searchMisses : data.search_misses)) || [];
  // One pending truth: the API count, minus anything dismissed
  // in this session that the last fetch still counted — the
  // header can never say "3 pending" over a 2-card list.
  const listPending = requests.filter(r => String(r.status || 'pending')
    .toLowerCase() === 'pending').length;
  const apiPending = data?.pending_count ?? data?.badge_count
    ?? data?.counts?.pending ?? null;
  const pendingCount = apiPending == null ? listPending
    : Math.min(apiPending, Math.max(listPending,
        apiPending - sessionRecord.filter(r => r.status === 'dismissed').length));
  // Realtime: poll while visible (30s) and refresh the sidebar
  // badge with the same truth; hidden tab = no requests.
  useEffect(() => {
    const tick = () => {
      if (document.hidden) return;
      reload();
      window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
    };
    const id = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id);
      document.removeEventListener('visibilitychange', tick); };
  }, [reload]);
  const maxMiss = Math.max(1, ...misses.map(m => m.count ?? m.search_count ?? 0));

  return (
    <AdminShell active="requests" title="Requests"
      headRight={<>
        <button type="button" className="btn sm head-pill-btn" onClick={() => setRecordOpen(true)}>Record</button>
        <span className="livepill head-pill"><span className={items === undefined ? 'dot grey' : 'dot green'} />Realtime{items !== undefined ? ` · ${pendingCount} pending` : ''}</span>
      </>}>
      {items === undefined && error ? <div className="sxproto-req-panel"><LoadError error={error} what="requests" onRetry={reload} /></div>
        : items === undefined ? <div className="sxproto-req-panel"><Skeleton variant="list" rows={4} label="Loading requests…" /></div>
        : requests.length === 0
        ? <div className="sxproto-req-empty"><Empty text="No pending requests" action={<button type="button" className="btn sm" onClick={() => setRecordOpen(true)}>Open Record</button>} /></div>
        : <div className="sxproto-req-panel">
            <div className="sxproto-req-head" aria-hidden="true">
              <span>Title</span><span>Requester</span><span>Date</span>
              <span>People</span><span>Status</span><span>Action</span>
            </div>
            {requests.map((r, i) => {
              const st = String(r.status || '').toLowerCase();
              const added = !!(r.inLibrary || r.in_library
                || st === 'fulfilled' || st === 'in_library' || r.fulfilled_title_id);
              const dismissed = st === 'dismissed';
              const people = r.requesters ?? r.people ?? r.ip_count
                ?? r.count ?? r.request_count ?? null;
              return (
              <div className="sxproto-req-row" key={r.id ?? i}>
                <div className="sxproto-req-title">
                  <RequestPoster r={r} />
                  <div style={{ minWidth: 0 }}>
                    <b>{r.title || 'Untitled request'}{r.year ? ` (${r.year})` : ''}</b>
                    <span>{[r.type, r.quality,
                      (r.count ?? r.request_count)
                        ? `${r.count ?? r.request_count} request${(r.count ?? r.request_count) === 1 ? '' : 's'}` : null,
                    ].filter(Boolean).join(' · ')}</span>
                    {r.note || r.opinion || r.message ? (
                      <span className="sxproto-req-note">{r.note || r.opinion || r.message}</span>) : null}
                  </div>
                </div>
                <div className="sxproto-req-cell">
                  <span className="sxproto-req-k">Requester</span>
                  {r.name || r.requester_name || r.requester || 'Anonymous'}
                  {(r.contact || r.email || r.requester_email)
                    ? <span className="sxproto-req-sub">{r.contact || r.email || r.requester_email}</span> : null}
                </div>
                <div className="sxproto-req-cell">
                  <span className="sxproto-req-k">Date</span>
                  {(r.at || r.created_at) ? <>
                    {dhakaDate(r.at || r.created_at)}
                    <span className="sxproto-req-sub">{relTimeAgo(r.at || r.created_at)}</span>
                  </> : '—'}
                </div>
                <div className="sxproto-req-cell sxproto-req-num">
                  <span className="sxproto-req-k">People</span>
                  {people != null ? people : '—'}
                </div>
                <div className="sxproto-req-cell">
                  <span className="sxproto-req-k">Status</span>
                  {added ? <Badge tone="green">Added ✓ · In Library</Badge>
                    : dismissed ? <Badge>Dismissed</Badge>
                    : r.upcoming ? <Badge tone="violet">Upcoming</Badge>
                    : <Badge tone="amber">Pending</Badge>}
                </div>
                <div className="sxproto-req-actions">
                  {!added && !dismissed ? <>
                  <button type="button" className="btn sm" onClick={async () => {
                    // Instant: the row leaves the list on click;
                    // rollback if the server refuses.
                    const prev = data;
                    setData(d => (d && Array.isArray(d.items)
                      ? { ...d, items: d.items.filter(x => x.id !== r.id) } : d));
                    setSessionRecord(rec => [{ ...r, status: 'dismissed',
                      at: new Date().toISOString() }, ...rec]);
                    if (await saveTo('requests', { action: 'dismiss', id: r.id }, 'Dismissed — moved to Record')) {
                      reload(); // Record + pending count = server truth
                    } else {
                      setData(prev);
                      setSessionRecord(rec => rec.filter(x => x.id !== r.id));
                    }
                  }}>Dismiss</button>
                  <button type="button" className="btn primary sm"
                    onClick={() => {
                      const qs = new URLSearchParams({ q: r.title || '' });
                      if (r.year) qs.set('year', String(r.year));
                      if (r.type) qs.set('type', String(r.type).toLowerCase());
                      if (r.tmdb_id || r.tmdbId) qs.set('tmdbId', String(r.tmdb_id || r.tmdbId));
                      router.push(`/add-content?${qs}`);
                    }}>
                    {r.uncertain ? 'Review & add' : 'Add'}</button>
                  </> : null}
                </div>
              </div>
              );
            })}
          </div>}

      <div className="sxproto-req-panel sxproto-req-priority">
        <div className="chead"><h3>Priority — searched by 3+ people</h3></div>
        {items === undefined && !error ? <Skeleton variant="list" rows={2} label="Loading searches…" />
          : misses.length === 0 ? <Empty text="Nothing yet — a title shows here only when 3+ different people search it" /> : <>
          <div className="sxproto-req-head sxproto-req-head-p" aria-hidden="true">
            <span>Searched title</span><span>People · searches</span><span>Action</span>
          </div>
          {misses.map((m, i) => (
          <div className="sxproto-req-row sxproto-req-row-p" key={i}>
            <div style={{ minWidth: 0 }}>
              <b>“{m.query}”</b>
              <div className="small muted">{[m.type, m.language, 'Last 7 days'].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="sxproto-req-miss">
              <div className="bar"><i style={{ width: `${Math.round((((m.count ?? m.search_count) || 0) / maxMiss) * 100)}%` }} /></div>
              <span className="small muted">{`${m.ip_count ?? 0} people · ${m.count ?? m.search_count ?? 0} searches`}</span>
            </div>
            <button type="button" className="btn primary sm"
              onClick={() => router.push(`/add-content?q=${encodeURIComponent(m.query || '')}`)}>Add</button>
          </div>
        ))}</>}
      </div>
      {recordOpen ? (
        <RecordModal title="Request record" rows={recordRows}
          onClose={() => setRecordOpen(false)} />
      ) : null}
    </AdminShell>
  );
}
