'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { I, Badge, Empty, Skeleton, LoadError, RecordModal, useResource, saveTo } from '@/components/ui';
import { relTimeAgo } from '@/lib/utils/format';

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
      {items === undefined && error ? <div className="card"><LoadError error={error} what="requests" onRetry={reload} /></div>
        : items === undefined ? <div className="card"><Skeleton variant="list" rows={4} label="Loading requests…" /></div>
        : requests.length === 0
        ? <div className="card empty-card"><Empty text="No pending requests" action={<button type="button" className="btn sm" onClick={() => setRecordOpen(true)}>Open Record</button>} /></div>
        : <div style={{ display: 'grid', gap: 14 }}>
            {requests.map((r, i) => {
              const st = String(r.status || '').toLowerCase();
              const added = !!(r.inLibrary || r.in_library
                || st === 'fulfilled' || st === 'in_library' || r.fulfilled_title_id);
              const dismissed = st === 'dismissed';
              return (
              <div className="pcard" key={r.id ?? i} style={{ flexWrap: 'wrap' }}>
                <RequestPoster r={r} />
                <div style={{ flex: 1, minWidth: 180 }}>
                  <b style={{ overflowWrap: 'anywhere' }}>{r.title || 'Untitled request'}{r.year ? ` (${r.year})` : ''}</b>
                  <div className="small muted" style={{ overflowWrap: 'anywhere', lineHeight: 1.55 }}>
                    {[r.year ? `Year ${r.year}` : 'Year not sent',
                      r.type, r.quality,
                      (r.count ?? r.request_count)
                        ? `${r.count ?? r.request_count} request${(r.count ?? r.request_count) === 1 ? '' : 's'}` : null,
                      r.requesters != null
                        ? `${r.requesters} requester${r.requesters === 1 ? '' : 's'}` : null,
                      (r.at || r.created_at)
                        ? `${relTimeAgo(r.at || r.created_at)}` : null,
                    ].filter(Boolean).join(' · ')}
                  </div>
                  {/* Requests are anonymous (v1.0.26, no user
                      accounts): name/email are optional fields
                      the visitor may leave — shown only when sent. */}
                  <div className="small muted" style={{ overflowWrap: 'anywhere', lineHeight: 1.55 }}>
                    Requested by {r.name || r.requester_name
                      || r.requester || 'Anonymous'}
                    {(r.contact || r.email || r.requester_email)
                      ? ` · ${r.contact || r.email || r.requester_email}` : ''}
                  </div>
                  {r.note || r.opinion || r.message ? (
                    <div className="small muted" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                      {r.note || r.opinion || r.message}
                    </div>) : null}
                  {(added || dismissed || r.upcoming) ? (
                    <div className="req-badges">
                      {added ? <Badge tone="green">Added ✓ · In Library</Badge> : null}
                      {dismissed && !added ? <Badge>Dismissed</Badge> : null}
                      {r.upcoming ? <Badge tone="violet">Upcoming</Badge> : null}
                    </div>) : null}
                </div>
                {!added && !dismissed ? <span className="req-actions">
                  <button type="button" className="btn sm" onClick={async () => {
                    // Instant: the card leaves the list on click;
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
                </span> : null}
              </div>
              );
            })}
          </div>}

      <div className="card mt">
        <div className="chead"><h3>Searches with no results</h3></div>
        {items === undefined && !error ? <Skeleton variant="list" rows={2} label="Loading searches…" />
          : misses.length === 0 ? <Empty text="No missed searches this week" /> : misses.map((m, i) => (
          <div className="cat" key={i}>
            <div style={{ flex: 1, minWidth: 160 }}>
              <b>“{m.query}”</b>
              <div className="small muted">{[m.type, m.language, 'Last 7 days'].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="bar" style={{ width: 110 }}><i style={{ width: `${Math.round((((m.count ?? m.search_count) || 0) / maxMiss) * 100)}%` }} /></div>
            <span className="small muted" style={{ whiteSpace: 'nowrap' }}>{`${m.count ?? m.search_count ?? 0} search${(m.count ?? m.search_count ?? 0) === 1 ? '' : 'es'}`}</span>
            <button type="button" className="btn primary sm"
              onClick={() => router.push(`/add-content?q=${encodeURIComponent(m.query || '')}`)}>Add</button>
          </div>
        ))}
      </div>
      {recordOpen ? (
        <RecordModal title="Request record" rows={recordRows}
          onClose={() => setRecordOpen(false)} />
      ) : null}
    </AdminShell>
  );
}
